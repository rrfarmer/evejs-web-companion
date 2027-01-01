import { pseudoSecurity, securityClass, SECURITY_CLASS, shownSecurity } from "../bridge/systemSecurity.ts";
import { createSignal, readonlySignal } from "../store/signals.ts";

type Levels = ReadonlyMap<number, number>;

/** The initial securityMgr rows arrive with the pilot's flight status. The
 * notice stream can overtake that response, including after a reconnect. */
export function createLiveSecurity() {
  const levels = createSignal<Levels>(new Map());
  const announced = new Set<number>();
  return {
    levels: readonlySignal(levels),
    seed(rows: readonly (readonly [number, number])[] | undefined) {
      if (!rows?.length) return;
      const current = levels.get();
      let next: Map<number, number> | undefined;
      for (const [id, level] of rows) {
        if (!announced.has(id) && current.get(id) !== level) (next ??= new Map(current)).set(id, level);
      }
      if (next) levels.set(next);
    },
    notice(id: number | null, level: unknown) {
      if (!id || !Number.isSafeInteger(id) || id < 0 || typeof level !== "number" || !Number.isFinite(level)) return;
      announced.add(id);
      const value = pseudoSecurity(level);
      if (levels.get().get(id) !== value) levels.set(new Map(levels.get()).set(id, value));
    },
    resync() { announced.clear(); },
    reset() {
      announced.clear();
      if (levels.get().size) levels.set(new Map());
    },
  };
}

export const securityModifierWords = [
  "UI/Map/StarMap/SecurityStatusPositiveModifier", "UI/Map/StarMap/SecurityStatusNegativeModifier",
] as const;

export interface SecurityModifier {
  readonly glyph: string;
  readonly color: string;
  readonly hint: string;
}

/** security/client/fonticons.py. A change within a class still gets the grey
 * symbol if the displayed tenth changed. The printed status stays at base. */
export function securityModifier(base: number | null, effective: number | undefined,
  word: (key: string, args: Record<string, number>) => string): SecurityModifier | null {
  if (base === null || effective === undefined) return null;
  const displayed = shownSecurity(effective);
  const delta = Math.round((displayed - shownSecurity(base)) * 10) / 10;
  if (!delta) return null;
  const hint = word(securityModifierWords[delta > 0 ? 0 : 1], {
    [delta > 0 ? "increase" : "decrease"]: Math.abs(delta), modifiedStatus: displayed,
  }) || `Security ${delta > 0 ? "increased" : "decreased"} by ${Math.abs(delta).toFixed(1)} to ${displayed.toFixed(1)}`;
  const from = Math.min(securityClass(base), SECURITY_CLASS.high);
  const to = Math.min(securityClass(effective), SECURITY_CLASS.high);
  if (from === to) return { glyph: "e", color: "grey", hint };
  if (to === SECURITY_CLASS.zero) return { glyph: from === SECURITY_CLASS.high ? "a" : "b", color: "red", hint };
  if (to === SECURITY_CLASS.high) return { glyph: from === SECURITY_CLASS.zero ? "d" : "c", color: "aqua", hint };
  return { glyph: from > to ? "b" : "c", color: "orange", hint };
}
