import {
  buildSlots,
  slotFlagOf,
  loadFitting,
  decodeDroneLimits,
  decodeFlightStatus,
  decodeSpaceSnapshot,
  getDrones,
  getFlightStatus,
  getSpaceSnapshot,
} from "../../../web/src/plugin-api/flying.ts";
import type { PluginRunContext } from "../../../web/src/plugin-api/backend.ts";
import type { PilotSession } from "../../../web/src/plugin-api/pilotSession.ts";
import type { FleetSetup } from "./runtime.ts";
import type { Member } from "./operation.ts";
import { assertFleetDroneDeparture, fleetDronesInSpace, recallFleetDrones } from "./droneRecall.ts";
import type { BeltDroneRecovery } from "./droneBayOverflow.ts";
import { FleetObservationUnavailable, fleetReadFailed } from "./stopSignal.ts";
import { decodeModuleObservation } from "../shared/moduleObservation.ts";
import { checkModuleShutdown, requestModuleShutdown, type ModuleShutdowns } from "./moduleShutdown.ts";

export type FleetSettlementOptions = {
  expectedDrones?: readonly number[];
  report?: (message: string) => void;
  parkAfterRecallFailure?: () => Promise<void>;
  dockBeforeModuleSettlement?: () => Promise<void>;
  verifyRetainedModules?: () => Promise<void>;
  attemptedShutdowns?: ModuleShutdowns;
  beltRecovery?: BeltDroneRecovery;
};

export type InactiveProof = {
  source: "native-fitted-modules";
  characterID: number;
  shipID: number;
  observedAt: number;
  modules: { moduleID: number; typeID: number; flagID: number }[];
};
const positive = (n: unknown): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n > 0;

export async function nativeQuiescence(
  run: PluginRunContext,
  session: PilotSession,
  member: Member,
  current: () => void,
  attemptedShutdowns?: ModuleShutdowns,
  systemID?: number,
) {
  const options = { ...session.flow.requestOptions(), baseUrl: run.baseUrl, fetch: run.fetch };
  const bounded = (run.setup as unknown as FleetSetup)?.haulMode === "SELF_UNLOAD" &&
    member.role === "MINER";
  current();
  const fit = await loadFitting(options);
  current();
  if (fit.activeShipID !== null && fit.activeShipID !== member.shipID)
    throw Error("Native fitted modules are unavailable.");
  for (const code of Object.values(fit.errors))
    if (code !== null && !(fit.activeShipID === null && code === "NO_ACTIVE_SHIP"))
      fleetReadFailed(Object.assign(Error("Native fitted modules are unavailable."), { code }));
  if (fit.activeShipID === null)
    throw new FleetObservationUnavailable("Native module fitting is temporarily unreadable.");
  const raw = fit.slots as { type?: unknown; items?: unknown[] } | null;
  if (!raw || raw.type !== "list" || !Array.isArray(raw.items))
    throw Error("Native fitted module list is unreadable.");
  const ids: number[] = [];
  for (const value of raw.items) {
    const item = value as any,
      row = item?.type === "packedrow" ? item.fields : item;
    if (!row || ![7, 8].includes(Number(row.categoryID)))
      throw Error("Fitted item category is unknown.");
    if (Number(row.categoryID) === 7) {
      if (!positive(row.itemID) || ids.includes(row.itemID))
        throw Error("Fitted module identity is unknown.");
      ids.push(row.itemID);
    }
  }
  const slots = buildSlots(fit.slots, fit.shipInfo, fit.online),
    modules = slots.flatMap((s) => (s.module ? [s.module.itemID] : []));
  if (ids.length !== modules.length || ids.some((id) => !modules.includes(id)))
    throw Error("Fitted module projection is incomplete.");
  const checkModule = async (slot: (typeof slots)[number]) => {
    if (!slot.module) return null;
    const flagID = slotFlagOf(slot.family, slot.index);
    if (!flagID) throw Error("Fitted module flag is unavailable.");
    const { itemID: moduleID, typeID } = slot.module,
      identity = { moduleID, typeID, ownerID: run.characterID, shipID: member.shipID, flagID };
    const effects = async () => {
      current();
      const raw = await session.flow.flying.bridgeAsk("dogmaIM", "ItemGetInfo", [moduleID]).catch(fleetReadFailed);
      current();
      return decodeModuleObservation(raw, identity).effects.filter(
        (effect) => effect.effectID !== 16,
      );
    };
    let active = await effects(),
      refusal = "";
    if (attemptedShutdowns && !active.length) attemptedShutdowns.delete(moduleID);
    if (attemptedShutdowns && active.length) {
      const attempt = attemptedShutdowns.get(moduleID);
      if (active.length === 1 || attempt) {
        const duration = Math.max(0, ...active.map((effect) => effect.durationMs));
        checkModuleShutdown(attemptedShutdowns, moduleID, Date.now());
        const canSend = active.length === 1;
        // Check the held location before attempting a write, outside the uncertain-write fence.
        if (canSend && (!attempt || (attempt.retryAt !== null && Date.now() >= attempt.retryAt))) {
          const flight = decodeFlightStatus((await getFlightStatus(options).catch(fleetReadFailed)).flight);
          current();
          if (flight.shipID !== null && flight.shipID !== member.shipID)
            throw Error("The original ship's flight changed before module shutdown.");
          if (
            !flight.inSpace ||
            flight.docked ||
            flight.shipID === null ||
            (systemID !== undefined && flight.solarSystemID !== systemID) ||
            (flight.transition && flight.transition.phase !== "ready")
          )
            throw new FleetObservationUnavailable("The original ship's flight changed before module shutdown.");
          const failure = await requestModuleShutdown(
            attemptedShutdowns,
            moduleID,
            duration,
            Date.now,
            current,
            () => session.flow.flying.switchModuleOff(moduleID, { typeID }),
            bounded,
          );
          if (failure) refusal = " Shutdown response: " + failure;
          active = await effects();
          if (!active.length) attemptedShutdowns.delete(moduleID);
        } else await requestModuleShutdown(attemptedShutdowns, moduleID, duration, Date.now, current, undefined, bounded);
      }
    }
    if (active.length)
      throw Object.assign(
        Error(
          `A fitted module remains active. Module ${moduleID}, effects ${active.map((e) => e.effectID).join(", ")}.` +
            refusal,
        ),
        { code: attemptedShutdowns?.has(moduleID) ? "MCC_MODULE_SHUTDOWN_PENDING" : undefined },
      );
    return { moduleID, typeID, flagID };
  };
  const checked: InactiveProof["modules"] = [];
  if (bounded && attemptedShutdowns) {
    // switchModuleOff watches a deferred effect until its cycle ends.
    // Let each fitted module receive its own shutdown during that same interval.
    const observations = await Promise.allSettled(slots.map(checkModule));
    for (const observation of observations) {
      if (observation.status === "rejected") throw observation.reason;
      if (observation.value) checked.push(observation.value);
    }
  } else {
    for (const slot of slots) {
      const observation = await checkModule(slot);
      if (observation) checked.push(observation);
    }
  }
  return {
    source: "native-fitted-modules" as const,
    characterID: run.characterID,
    shipID: member.shipID,
    observedAt: Date.now(),
    modules: checked,
  };
}

/** Strict no-active-module/no-drones proof for the raw slice; unsafe flights pause for native recovery. */
export async function settleFleetMember(
  run: PluginRunContext,
  session: PilotSession,
  current: () => void,
  droneOptions?: FleetSettlementOptions,
): Promise<{ modulesInactive: true; dronesSafe: true; observedAt: number }> {
  const setup = run.setup as unknown as FleetSetup,
    member = setup.members?.find((m) => m.characterID === run.characterID);
  if (!member) throw Error("Fleet pilot is outside the operation roster.");
  const options = { ...session.flow.requestOptions(), baseUrl: run.baseUrl, fetch: run.fetch };
  const attemptedShutdowns = droneOptions?.attemptedShutdowns;
  current();
  const flight = decodeFlightStatus((await getFlightStatus(options).catch(fleetReadFailed)).flight);
  current();
  if (
    attemptedShutdowns &&
    (flight.shipID === null ||
      (flight.shipID === member.shipID &&
        ((flight.inSpace && flight.solarSystemID === null) ||
          (flight.transition && flight.transition.phase !== "ready"))))
  )
    throw new FleetObservationUnavailable("The held ship's flight is not ready for settlement.");
  const retained = droneOptions?.verifyRetainedModules;
  const observation =
    retained && flight.inSpace ? await session.flow.flying.readObservation().catch(fleetReadFailed) : null;
  const drones = observation ?? (await getDrones(options).catch(fleetReadFailed));
  current();
  const out = fleetDronesInSpace(drones.inSpace);
  const controlled = out?.some((row) => row.controlled);
  if (
    attemptedShutdowns &&
    flight.shipID === member.shipID &&
    (drones.activeShipID === null ||
      (drones.activeShipID === member.shipID && (drones.inSpace === null || drones.bay === null)))
  )
    throw new FleetObservationUnavailable("The held ship's drone state is temporarily unreadable.");
  if (
    flight.shipID !== member.shipID ||
    drones.activeShipID !== member.shipID ||
    !Array.isArray(drones.bay) ||
    !out ||
    (!droneOptions && controlled) ||
    ["bay", "shipInfo", "inSpace"].some(
      (key) => !Object.hasOwn(drones.errors, key) || drones.errors[key] !== null,
    )
  )
    throw Error("Drone or held-ship settlement is unknown; recall/reconciliation is required.");
  if (retained) {
    if (flight.transition && flight.transition.phase !== "ready")
      throw Object.assign(Error("The held ship is still changing location."), {
        code: "SESSION_CHANGE_IN_PROGRESS",
      });
    if (observation) {
      const scene = decodeSpaceSnapshot(observation.space);
      if (
        !scene.inSpace ||
        scene.shipID !== member.shipID ||
        scene.solarSystemID !== flight.solarSystemID ||
        (scene.ship &&
          (scene.ship.itemID !== member.shipID ||
            (scene.ship.characterID != null && scene.ship.characterID !== run.characterID)))
      )
        throw Error("The drone scene does not match the held pilot, ship and system.");
      const noDroneCapacity =
        decodeDroneLimits(drones.shipInfo).droneBandwidth === 0 &&
        drones.bay.length === 0 &&
        !controlled;
      if ((scene.stateValid === false || !scene.ship) && !noDroneCapacity)
        throw Object.assign(
          Error("The held ship's drone scene is not ready; drone disposition is unverified."),
          { code: "SESSION_CHANGE_IN_PROGRESS" },
        );
    } else if (!flight.docked || !(flight.stationID ?? flight.structureID) || controlled)
      throw Error("A stable native dock and no in-space drones are required to settle this ship.");
  }
  const dockBeforeModuleSettlement = flight.inSpace ? droneOptions?.dockBeforeModuleSettlement : undefined;
  let parkAfterRecall = false;
  if (droneOptions && (controlled || droneOptions.expectedDrones?.length)) {
    const result = await recallFleetDrones(run, session, member.shipID, current, {
      pendingLaunch: droneOptions.expectedDrones,
      onProgress: droneOptions.report,
      beltRecovery: droneOptions.beltRecovery,
    });
    parkAfterRecall = result.stillControlled.length > 0 &&
      !!(dockBeforeModuleSettlement || droneOptions.parkAfterRecallFailure);
    const warning = parkAfterRecall
      ? "Drone return did not finish. Leaving drone IDs " +
        result.unrecovered.join(", ") +
        " behind for Stop."
      : assertFleetDroneDeparture(result);
    if (warning) droneOptions.report?.(warning);
  }
  const dockAndVerify = async (park: () => Promise<void>) => {
    await park();
    current();
    const [dock, after] = await Promise.all([getFlightStatus(options), getDrones(options)]).catch(fleetReadFailed);
    current();
    const observed = decodeFlightStatus(dock.flight);
    if (
      !observed.docked ||
      observed.shipID !== member.shipID ||
      !(observed.stationID ?? observed.structureID) ||
      after.activeShipID !== member.shipID ||
      after.errors?.inSpace !== null ||
      !Array.isArray(after.inSpace) ||
      after.inSpace.some((row) => (row as { controlled?: unknown })?.controlled !== false)
    )
      throw Error("The held ship's docking or controlled-drone disposition is still unknown.");
  };
  if (dockBeforeModuleSettlement) {
    await dockAndVerify(dockBeforeModuleSettlement);
  } else if (retained) {
    await retained();
    current();
    const after = decodeFlightStatus((await getFlightStatus(options).catch(fleetReadFailed)).flight);
    current();
    if (
      after.shipID !== flight.shipID ||
      after.solarSystemID !== flight.solarSystemID ||
      after.inSpace !== flight.inSpace ||
      after.docked !== flight.docked ||
      after.stationID !== flight.stationID ||
      after.structureID !== flight.structureID ||
      (after.transition && after.transition.phase !== "ready")
    )
      throw Object.assign(
        Error("The held ship's location changed during settlement; it will be checked again."),
        { code: "SESSION_CHANGE_IN_PROGRESS" },
      );
  } else if (flight.inSpace) {
    const space = decodeSpaceSnapshot((await getSpaceSnapshot(options).catch(fleetReadFailed)).space);
    current();
    if (
      (space.shipID !== null && space.shipID !== member.shipID) ||
      (space.ship &&
        (space.ship.itemID !== member.shipID ||
          (space.ship.characterID != null && space.ship.characterID !== run.characterID)))
    )
      throw Error("Native module shutdown is unknown; settlement is required.");
    if (
      attemptedShutdowns &&
      (space.stateValid === false ||
        !space.inSpace ||
        space.shipID === null ||
        space.solarSystemID === null ||
        !space.ship)
    )
      throw new FleetObservationUnavailable("The held ship's module state is temporarily unreadable.");
    if (space.stateValid === false || space.shipID === null || !space.ship)
      throw Error("Native module shutdown is unknown; settlement is required.");
    if (attemptedShutdowns && space.solarSystemID !== flight.solarSystemID)
      throw new FleetObservationUnavailable("The held ship changed system during settlement.");
    const active = space.ship.activeModuleIDs;
    // A projected active list can lag the exact effects after a cycle ends.
    if (!active || (attemptedShutdowns && (active.length || attemptedShutdowns.size)))
      await nativeQuiescence(
        run,
        session,
        member,
        current,
        attemptedShutdowns,
        attemptedShutdowns ? (space.solarSystemID ?? undefined) : undefined,
      ).catch(fleetReadFailed);
    else if (active.length)
      throw Error("Native module shutdown is unknown; settlement is required.");
  } else if (!flight.docked || (flight.stationID ?? flight.structureID) === null)
    throw Error("The pilot's physical location is unknown.");
  if (parkAfterRecall && !dockBeforeModuleSettlement)
    await dockAndVerify(droneOptions!.parkAfterRecallFailure!);
  attemptedShutdowns?.clear();
  return { modulesInactive: true, dronesSafe: true, observedAt: Date.now() };
}
