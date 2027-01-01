import { pseudoSecurity, rawSecurityRgb, securityClass, SECURITY_CLASS, shownSecurity } from "../bridge/systemSecurity.ts";
import type { JsonValue } from "../bridge/wire.ts";
import type { SystemGraph } from "../nav/routeSolver.ts";
import type { GateStatus } from "../store/types.ts";
import type { createStarterTravel } from "./starterTravel.ts";

type MapMethod = "GetTriglavianMinorVictorySystems" | "GetEdencomFortressSystems" | "GetEdencomMinorVictorySystems";

/** mapSvc memoizes all three lists. Gate checks and path avoidance consult
 * the same systems even when the corresponding avoidance box is off. */
export function invasionSystems(read: (method: MapMethod) => Promise<readonly number[]>) {
  const kept = new Map<MapMethod, Promise<readonly number[]>>();
  function systems(method: MapMethod) {
    const pending = kept.get(method);
    if (pending) return pending;
    const request = read(method).catch(() => {
      if (kept.get(method) === request) kept.delete(method);
      return [];
    });
    kept.set(method, request);
    return request;
  }
  return {
    triglavian: () => systems("GetTriglavianMinorVictorySystems"),
    async edencom() {
      const [forts, victories] = await Promise.all([systems("GetEdencomFortressSystems"), systems("GetEdencomMinorVictorySystems")]);
      return [...forts, ...victories];
    },
    reset: () => kept.clear(),
  };
}

const fields = (values: Record<string, JsonValue>): JsonValue => ({ type: "dict", entries: Object.entries(values) });

function atMaximum(pair: readonly [number, number] | null | undefined): boolean {
  return !!pair && pair[0] > 0 && pair[0] === pair[1];
}

/** Only a change that adds or retires a prompt invalidates the decision.
 * Ownership, traffic icons and intermediate stages can update independently. */
export function insurgencyChanged(a?: GateStatus, b?: GateStatus): boolean {
  return atMaximum(a?.corruption) !== atMaximum(b?.corruption)
    || atMaximum(a?.suppression) !== atMaximum(b?.suppression);
}

interface WarningOptions {
  readonly graph: () => Promise<Pick<SystemGraph, "security" | "parentOf">>;
  readonly starter?: ReturnType<typeof createStarterTravel>;
  readonly modified: (id: number) => number | undefined;
  readonly invasions: Pick<ReturnType<typeof invasionSystems>, "edencom" | "triglavian">;
  readonly criminal: () => boolean;
  readonly ask: (key: string, values: JsonValue, fallback: string, buttons: "okcancel" | "yesno",
    prompt?: { suppressAnswer: "ok" }) => Promise<boolean>;
  readonly changed: () => void;
}

/** stargate.client.jump_checks. The security boundary uses the destination's
 * modified level. Criminal re-entry checks the two base system classes. */
export function createGateWarnings(options: WarningOptions) {
  let asking = false;
  return async function approve(origin: number, destination: number, current: () => boolean,
    gate?: () => GateStatus | undefined): Promise<boolean> {
    const allowed = () => current() && options.starter?.canEnter(destination) !== false;
    if (asking || !allowed()) return false;
    asking = true;
    try {
      const graph = await options.graph();
      if (!allowed()) return false;
      const from = graph.security(origin), to = graph.security(destination);
      const level = () => options.modified(destination) ?? (to === null ? null : pseudoSecurity(to));
      const ss = level(), status = gate?.();
      const valid = () => {
        if (!allowed()) return false;
        if (level() === ss && !insurgencyChanged(status, gate?.())) return true;
        options.changed();
        return false;
      };
      if (from !== null && ss !== null) {
        const start = securityClass(from), end = securityClass(ss);
        const rating = shownSecurity(ss).toFixed(1);
        if (start >= SECURITY_CLASS.high && end <= SECURITY_CLASS.low) {
          if (!await options.ask("ConfirmJumpToUnsafeSS", fields({ ss }),
            `You are about to enter a system with security status ${rating}. Continue?`, "okcancel") || !valid()) return false;
        } else if (end === SECURITY_CLASS.safe && start !== SECURITY_CLASS.safe) {
          const color = "#ff" + rawSecurityRgb(ss).map(c => Math.round(c * 255).toString(16).padStart(2, "0")).join("");
          if (!await options.ask("ConfirmJumpToSafeSec", fields({ color, ss }),
            `You are entering a system with elevated security (${rating}). Continue?`, "okcancel") || !valid()) return false;
        }
      }
      const triglavian = await options.invasions.triglavian();
      if (!valid()) return false;
      if (triglavian.includes(destination)) {
        if (!await options.ask("ConfirmJumpToTriglavianSS", fields({ customicon: "res:/ui/Texture/WindowIcons/triglavians.png" }),
          "You are about to enter a Triglavian minor victory system. Continue?", "okcancel", { suppressAnswer: "ok" }) || !valid()) return false;
      }
      const edencom = await options.invasions.edencom();
      if (!valid()) return false;
      if (edencom.includes(destination)) {
        if (!await options.ask("ConfirmJumpToEdencomSS", fields({}),
          "You are about to enter an EDENCOM system. Continue?", "okcancel", { suppressAnswer: "ok" }) || !valid()) return false;
      }
      if (atMaximum(status?.corruption)) {
        if (!await options.ask("ConfirmJumpToMaxCorruption", fields({}),
          "Corruption has reached the maximum stage in your destination system. Continue?", "okcancel") || !valid()) return false;
      }
      if (atMaximum(status?.suppression)) {
        if (!await options.ask("ConfirmJumpToMaxSuppression", fields({}),
          "Suppression has reached the maximum stage in your destination system. Continue?", "okcancel") || !valid()) return false;
      }
      if (from !== null && to !== null && securityClass(from) <= SECURITY_CLASS.low &&
        securityClass(to) >= SECURITY_CLASS.high && options.criminal()) {
        if (!await options.ask("JumpCriminalConfirm", fields({}),
          "You are flagged as a criminal. Jump into high security space anyway?", "yesno") || !valid()) return false;
      }
      if (options.starter && !await options.starter.leave(graph, origin, destination, valid)) return false;
      return valid();
    } finally {
      asking = false;
    }
  };
}
