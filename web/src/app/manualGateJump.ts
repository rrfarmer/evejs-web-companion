import { gateToll, type GateTariffs } from "../bridge/stargateToll.ts";
import type { JsonValue } from "../bridge/wire.ts";
import type { GateLock } from "./gateLockFlow.ts";
import type { GateStatus } from "../store/types.ts";
import { insurgencyChanged } from "./gateWarnings.ts";
import { formatWholeIsk } from "../ui/isk.ts";
import { jumpInterval } from "../play/jumpTimers.ts";

export interface GateVisit {
  readonly shipID: number;
  readonly systemID: number;
  readonly typeID: number;
  readonly destinationGateID: number;
  readonly destinationSystemID: number;
  readonly mass: number;
  readonly gateStatus?: GateStatus;
}

interface GateOptions {
  readonly visit: (gateID: number) => GateVisit | null;
  readonly warnings?: (fromSystemID: number, toSystemID: number, current: () => boolean,
    gate: () => GateStatus | undefined) => Promise<boolean>;
  readonly tariffs: () => Promise<GateTariffs | null>;
  readonly warFactionID: () => number | null;
  readonly restricted: (systemID: number) => boolean;
  readonly lock: () => GateLock | null;
  readonly serverNow: () => number;
  readonly firstWarning: () => boolean;
  readonly names: (kind: "system" | "faction", ids: readonly number[]) => Promise<string[]>;
  readonly ask: (key: string, values: JsonValue, fallback: string, buttons: "yesno" | "ok") => Promise<boolean>;
  readonly say: (key: string, values: JsonValue, fallback: string, kind: "notify" | "warning") => void;
}

const UE_LOCID = 3;
const fields = (values: Record<string, JsonValue>): JsonValue => ({ type: "dict", entries: Object.entries(values) });

/** GateJumpSvc.JumpThroughGate runs these checks after approach, before
 * PerformSessionChange. Autopilot sends the bound command directly. */
export function createManualGateJump(options: GateOptions) {
  let loaded: GateTariffs | null = null;
  let asking = false;

  return async function approve(gateID: number, farGateID: number, current: () => boolean): Promise<boolean> {
    if (asking || !current()) return false;
    const initial = options.visit(gateID);
    if (!initial || initial.destinationGateID !== farGateID) return false;
    const { shipID, systemID, typeID, destinationSystemID: destination } = initial;

    function visit() {
      const gate = current() && options.visit(gateID);
      return gate && gate.systemID === systemID && gate.shipID === shipID && gate.typeID === typeID &&
        gate.destinationGateID === farGateID && gate.destinationSystemID === destination ? gate : null;
    }

    function denied() {
      const lock = options.lock();
      if (!lock || lock.systemID !== systemID || lock.gateID === gateID) return false;
      const remaining = lock.expiresMs - options.serverNow();
      if (remaining <= 0) return false;
      options.say("CantJumpEmanationLockedToAnotherGate", fields({
        gateName: [UE_LOCID, lock.gateID], timeLeft: Math.ceil(remaining * 10000),
      }), `Use the gate you entered through for the next ${jumpInterval(remaining / 1000)}.`, "warning");
      return true;
    }

    function unavailable() {
      const notify = "The gate fee could not be verified. Try the jump again.";
      options.say("CustomNotify", fields({ notify }), notify, "notify");
      return false;
    }

    asking = true;
    try {
      if (options.warnings && (!await options.warnings(systemID, destination, () => !!visit(), () => visit()?.gateStatus) || !visit())) return false;
      if (denied()) return false;
      loaded ??= await options.tariffs().catch(() => null);
      if (!visit()) return false;
      const tariff = loaded?.get(typeID);
      if (!loaded && options.restricted(destination)) return unavailable();
      const quote = () => {
        const gate = visit();
        return tariff && gate ? gateToll(tariff, gate.mass, options.warFactionID()) : null;
      };
      const cost = quote();
      if (tariff && !cost) return unavailable();
      if (tariff && cost && cost.amount > 0) {
        const amount = formatWholeIsk(String(cost.amount), "round");
        const factionNames = cost.aligned ? "" : (await options.names("faction", tariff.alignmentRestrictionList)).join(", ");
        if (!visit()) return false;
        const details: Record<string, string> = cost.aligned ? { amount } : { amount, factionNames };
        const dialog = cost.aligned ? "GateTollConfirmAligned" : "GateTollConfirmUnAligned";
        if (!await options.ask(dialog, fields(details), `Pay ${amount} to jump through this stargate?`, "yesno")) return false;
        if (!visit() || denied()) return false;
      }
      if (options.restricted(destination)) {
        const [system = String(destination)] = await options.names("system", [destination]);
        if (!visit()) return false;
        const args = fields({ system });
        const fallback = `After entering ${system}, you can only leave through your arrival gate for six hours.`;
        if (options.firstWarning()) {
          if (!await options.ask("EmanationLockFirstWarning", args, fallback, "ok")) return false;
        } else {
          options.say("EmanationLockEnterGateToRestrictedSystemNotification", args, fallback, "notify");
        }
      }
      const finalVisit = visit();
      if (!finalVisit || denied()) return false;
      if (insurgencyChanged(initial.gateStatus, finalVisit.gateStatus)) {
        const notify = "The destination’s insurgency status changed. Try the jump again.";
        options.say("CustomNotify", fields({ notify }), notify, "notify");
        return false;
      }
      // A module or militia change while the question was open can change the price.
      if (cost) {
        const final = quote();
        if (!final || cost.amount !== final.amount || cost.aligned !== final.aligned) {
          options.say("JumpBrideCostHasChanged", null, "The gate fee changed. Try the jump again.", "warning");
          return false;
        }
      }
      return true;
    } finally {
      asking = false;
    }
  };
}
