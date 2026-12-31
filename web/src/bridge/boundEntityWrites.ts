// The local game port binds these calls to the current solar system and ship.
// Preserve each reply so the pilot can see refusals for individual drones.
import { isListValue, unwrapLong, type JsonValue } from "./wire.ts";
import type { Ask } from "./ask.ts";

/**
 * Sends these drones to salvage `targetID`, or any wreck they may where it is `null` (nought is taken for none).
 * With no drones nothing is asked. Answers what the server says of the drones that could not, as it came. Fails as
 * the call fails.
 */
export async function salvageWithDrones(act: Ask, droneIDs: readonly number[], targetID: number | null): Promise<JsonValue> {
  if (droneIDs.length === 0) return null;
  return act("entity", "CmdSalvage", [[...droneIDs], targetID === 0 ? null : targetID]);
}

/**
 * Sets these drones on `targetID`. With no drones nothing is asked. Answers what the server says of the drones that
 * could not, as it came. Fails as the call fails.
 */
export async function engageWithDrones(act: Ask, droneIDs: readonly number[], targetID: number): Promise<JsonValue> {
  if (droneIDs.length === 0) return null;
  return act("entity", "CmdEngage", [[...droneIDs], targetID]);
}

/**
 * droneFunctions.Assist / Guard: these drones assist or guard the fleet member `charID` (the pilot first, then the
 * drones, the other way round from CmdEngage). With no drones nothing is asked. Answers what the server says of the
 * drones that could not, as it came.
 */
export async function droneFleetOrder(act: Ask, kind: "assist" | "guard", charID: number, droneIDs: readonly number[]): Promise<JsonValue> {
  if (droneIDs.length === 0) return null;
  return act("entity", kind === "assist" ? "CmdAssist" : "CmdGuard", [charID, [...droneIDs]]);
}

/**
 * Sets these mining drones on `targetID`, to mine it until told otherwise. With no drones nothing is asked. Answers
 * what the server says of the drones that could not, as it came. Fails as the call fails.
 */
export async function mineWithDrones(act: Ask, droneIDs: readonly number[], targetID: number): Promise<JsonValue> {
  if (droneIDs.length === 0) return null;
  return act("entity", "CmdMineRepeatedly", [[...droneIDs], targetID]);
}

/**
 * Sends these drones home to the drone bay; the server scoops each that reaches the ship. With no drones nothing is
 * asked. Answers what the server says of the drones that could not, as it came. Fails as the call fails.
 */
export async function returnDronesToBay(act: Ask, droneIDs: readonly number[]): Promise<JsonValue> {
  if (droneIDs.length === 0) return null;
  return act("entity", "CmdReturnBay", [[...droneIDs]]);
}

/**
 * Sends these drones home to orbit the ship (eveCommands.CmdDronesReturnAndOrbit: entity.CmdReturnHome(droneIDs)).
 * With no drones nothing is asked. Answers what the server says of the drones that could not.
 */
export async function returnDronesHome(act: Ask, droneIDs: readonly number[]): Promise<JsonValue> {
  if (droneIDs.length === 0) return null;
  return act("entity", "CmdReturnHome", [[...droneIDs]]);
}

/**
 * Abandons these drones (droneFunctions.AbandonDrone: entity.CmdAbandonDrone(droneIDs), after ConfirmAbandonDrone):
 * they stay in space, no longer the pilot's. With no drones nothing is asked.
 */
export async function abandonDrones(act: Ask, droneIDs: readonly number[]): Promise<JsonValue> {
  if (droneIDs.length === 0) return null;
  return act("entity", "CmdAbandonDrone", [[...droneIDs]]);
}

/** droneFunctions.RealScoopToDroneBay sends one sequence of IDs.
 * The flight controller handles approach for one drone and verifies the bay after dispatch. */
export async function scoopDrones(act: Ask, droneIDs: readonly number[]): Promise<JsonValue> {
  if (droneIDs.length === 0) return null;
  if (!droneIDs.every((droneID) => Number.isSafeInteger(droneID) && droneID > 0)) {
    throw new Error("That drone could not be identified.");
  }
  return act("ship", "ScoopDrone", [[...droneIDs]]);
}

// eveMisc.LaunchFromShip sends (itemID, quantity) pairs, None and False.
// The game port preserves the pairs. The flight controller sends behavior settings
// before launch and waits for the scene to catch up with the result afterwards.

/** A stack of drones in the bay to launch, and how many of it. */
export interface DronesToLaunch {
  readonly itemID: number;
  readonly quantity: number;
}

/** What a launch answered: the drones that came out, and what the server said of each that did not. */
export interface Launched {
  readonly droneIDs: readonly number[];
  readonly refusals: readonly JsonValue[];
  /** The answer's own pairs: each stack launched (its itemID) and the drones it became (OnItemLaunch's ids). */
  readonly byStack: ReadonlyMap<number, readonly number[]>;
}

/**
 * Launches these stacks, as the client's launch does. With none nothing is asked. Answers what the server said, as
 * it came. Fails as the call fails.
 */
export async function launchDrones(act: Ask, stacks: readonly DronesToLaunch[]): Promise<JsonValue> {
  const asked = stacks.filter((stack) => Number.isSafeInteger(stack.itemID) && stack.itemID > 0 && stack.quantity > 0);
  if (asked.length === 0) return null;
  return act("ship", "LaunchDrones", [asked.map((stack) => [stack.itemID, stack.quantity]), null, false]);
}

/**
 * The launch's answer as the client reads it (eveMisc.LaunchFromShip, 41 to 49): each stack's new drones, and a
 * tuple for each that did not launch. Null where the answer is no dict.
 */
export function decodeLaunched(answer: JsonValue): Launched | null {
  const dict = answer !== null && typeof answer === "object" && !Array.isArray(answer) && (answer as { type?: unknown }).type === "dict"
    ? (answer as { entries?: unknown }).entries : null;
  if (!Array.isArray(dict)) return null;
  const entries = dict as readonly JsonValue[];
  const droneIDs: number[] = [];
  const refusals: JsonValue[] = [];
  const byStack = new Map<number, number[]>();
  for (const entry of entries) {
    if (!Array.isArray(entry)) continue;
    const stackID = Number(unwrapLong(entry[0] as JsonValue) ?? Number.NaN);
    const seq = entry[1];
    const items: readonly JsonValue[] = isListValue(seq) ? seq.items : Array.isArray(seq) ? seq : [];
    for (const each of items) {
      if (Array.isArray(each)) {
        refusals.push(each);
        continue;
      }
      const id = Number(unwrapLong(each) ?? Number.NaN);
      if (Number.isSafeInteger(id) && id > 0) {
        droneIDs.push(id);
        if (Number.isSafeInteger(stackID) && stackID > 0) byStack.set(stackID, [...(byStack.get(stackID) ?? []), id]);
      }
    }
  }
  return { droneIDs, refusals, byStack };
}

// The pilot can reconnect to drones left behind by the original launcher.
// Explicit abandonment releases ownership, so retrieval then requires a scoop.

/** appConst.py 2069: the most drones one reconnection asks for. */
export const MAX_DRONE_RECONNECTS = 25;

/**
 * Asks the ship to take control of these drones again. With no drones nothing is asked. Answers what the server
 * says of the drones it would not take, as it came. Fails as the call fails.
 */
export async function reconnectToDrones(act: Ask, droneIDs: readonly number[]): Promise<JsonValue> {
  if (droneIDs.length === 0) return null;
  if (!droneIDs.every((droneID) => Number.isSafeInteger(droneID) && droneID > 0)) {
    throw new Error("That drone could not be identified.");
  }
  return act("entity", "CmdReconnectToDrones", [droneIDs.slice(0, MAX_DRONE_RECONNECTS)]);
}
