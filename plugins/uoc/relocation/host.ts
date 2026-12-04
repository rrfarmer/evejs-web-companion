import type { BackendRun, PluginRunReport } from "../../../web/src/plugin-api/backend.ts";
import { decodeFlightStatus, getFlightStatus } from "../../../web/src/plugin-api/flying.ts";
import { createPilotSession, type PilotSession } from "../../../web/src/plugin-api/pilotSession.ts";
import { wrapRunFetch } from "../shared/runFetch.ts";
import { atRelocationDestination, relocationDestination } from "./model.ts";

export function createRelocationRun(attach = createPilotSession): BackendRun {
  return {
    check(setup) {
      const destination = relocationDestination(setup);
      return destination
        ? {
            ok: true,
            name: "Fleet Relocation",
            setup: destination,
            policy: { riskClasses: [], restartSafe: true },
          }
        : { ok: false, refusal: "Choose a station, an Upwell structure or a solar system." };
    },
    start(run) {
      const destination = relocationDestination(run.setup);
      if (!destination || run.held.characterID !== run.characterID)
        throw Error("The relocation destination or held pilot is unavailable.");
      const cancel = new AbortController(), signal = cancel.signal;
      const fetch = wrapRunFetch(run.fetch, (send) => (input, init, priority) => {
        const caller = init?.signal ?? (input instanceof Request ? input.signal : undefined);
        const requestSignal = caller ? AbortSignal.any([signal, caller]) : signal;
        requestSignal.throwIfAborted();
        return send(input, { ...init, signal: requestSignal }, priority);
      });
      let session: PilotSession | undefined;
      let release: (() => void) | undefined;
      let stoppedByCore = false;

      const work = async (): Promise<PluginRunReport> => {
        run.report({ status: "running", phase: "Checking location" });
        session = await attach({ ...run, fetch });
        signal.throwIfAborted();
        const { store, flow } = session;
        if (store.station.get().online?.characterID !== run.characterID)
          throw Error("Bot Host holds a different pilot.");

        const options = { ...flow.requestOptions(), baseUrl: run.baseUrl, fetch, signal };
        const response = await fetch(new URL("/api/map/resolve/" + destination.id, run.baseUrl));
        const place = await response.json();
        signal.throwIfAborted();
        const resolvedID = destination.kind === "structure" ? place?.structureID :
          destination.kind === "station" ? place?.stationID : place?.solarSystemID;
        if (
          !response.ok || place?.kind !== destination.kind ||
          place.solarSystemID !== destination.systemID || resolvedID !== destination.id
        )
          throw Error("The selected destination could not be verified.");

        const flight = decodeFlightStatus((await getFlightStatus(options)).flight);
        signal.throwIfAborted();
        const dockID = destination.kind === "structure" ? flight.structureID : flight.stationID;
        if (
          flight.inSpace !== flight.docked &&
          (!flight.transition || flight.transition.phase === "ready") &&
          atRelocationDestination(
            { solarSystemID: flight.solarSystemID, dockID: flight.docked ? dockID : null },
            destination,
          )
        )
          return { status: "stopped", phase: "Already there", readout: { remainingJumps: 0 } };

        release = flow.flying.holdShip("plugin:uoc", "Fleet Relocation", () => {
          const stillOnline = store.station.get().online?.characterID === run.characterID;
          cancel.abort(stillOnline
            ? "Fleet Relocation no longer holds the ship."
            : "The held pilot session ended or changed.");
        }).release;
        run.report({ status: "running", phase: "Planning route" });
        // Travel checks Upwell docking access for this held pilot before departure.
        const start = await flow.startRoute(destination.id);
        signal.throwIfAborted();
        if (!start.started) throw Error(start.reason);

        let unsubscribe: (() => void) | undefined;
        let onAbort: (() => void) | undefined;
        let last = "";
        try {
          await new Promise<void>((resolve, reject) => {
            onAbort = () => reject(signal.reason);
            signal.addEventListener("abort", onAbort, { once: true });
            unsubscribe = store.travel.subscribe((travel) => {
              if (signal.aborted) return;
              if (travel.status === "arrived") {
                const expectedDock = destination.kind === "system" ? null : destination.id;
                if (travel.destinationSystemID === destination.systemID &&
                    travel.destinationStationID === expectedDock) resolve();
                else reject(Error("Travel did not confirm arrival at the selected destination."));
                return;
              }
              if (travel.status !== "running") {
                reject(Error(travel.failureReason ?? "Travel stopped before reaching the destination."));
                return;
              }
              const phase = travel.action || travel.phase || "Travelling";
              const readout = {
                remainingJumps: travel.remainingJumps,
                totalJumps: travel.totalJumps,
                currentSystemName: travel.currentSystemName,
              };
              const key = JSON.stringify([phase, readout]);
              if (last === key) return;
              last = key;
              run.report({ status: "running", phase, readout });
            });
          });
        } finally {
          if (onAbort) signal.removeEventListener("abort", onAbort);
          unsubscribe?.();
        }
        // Travel confirms the exact dock from flight status on station and structure routes.
        return {
          status: "stopped",
          phase: destination.kind === "system" ? "Arrived" : "Docked",
          readout: { remainingJumps: 0 },
        };
      };
      const done = work()
        .catch((error: unknown): PluginRunReport => ({
          status: "error",
          phase: "Relocation failed",
          why: error instanceof Error ? error.message : String(error),
        }))
        .then((result) => {
          release?.();
          session?.flow.setLivePush(false);
          if (stoppedByCore) return;
          // A lost hold ends Travel, but Bot Host still needs a terminal report to release the pilot.
          run.report(signal.aborted
            ? { status: "stopped", phase: "Relocation interrupted", why: String(signal.reason) }
            : result);
        });
      return {
        async stop() {
          stoppedByCore = true;
          cancel.abort();
          release?.();
          await done;
        },
      };
    },
  };
}
