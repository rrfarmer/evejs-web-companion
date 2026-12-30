import type { HudHold } from "./shipHud.ts";

export const TRACK_HOLD = "UI/Inflight/Submenus/TrackHoldBay";
export const TRACKED_HOLD = "UI/Inflight/Submenus/HoldOrBayTracked";
export const TRACKED_HOLD_COLOR = "rgb(69, 184, 255)";

export function holdKey(pilotID: number | undefined, typeID: number | null) {
  return pilotID && typeID ? `flight.pilot.${pilotID}.cargoHoldForShipType${typeID}` : null;
}

/** Mining holds and the other ship bays arrive separately. Use cargo while
 * waiting without overwriting a pilot's saved choice for that hull type. */
export function trackedHold(holds: readonly HudHold[], preferred: string) {
  return holds.find(h => h.key === preferred) ?? holds.find(h => h.key === "cargo") ?? holds[0];
}

export function holdRatio(hold: HudHold): number | null {
  if (hold.used === null || hold.capacity === null || !Number.isFinite(hold.used) || !Number.isFinite(hold.capacity)) return null;
  return hold.capacity <= 0 ? 0 : Math.max(0, hold.used / hold.capacity);
}

/** LeftSideButtonCargo clips the 36 px glow to the filled part of the 32 px icon.
 * An overloaded hold can legitimately read over 100% in its tooltip. */
export function holdGlow(hold: HudHold | undefined) {
  const raw = hold && holdRatio(hold);
  const fill = Math.min(1, raw ?? 0);
  return { top: 2 + Math.ceil(32 * (1 - fill)), opacity: raw == null ? 0 : Math.max(0.4, fill) * 0.6 };
}

export function holdChanged(before: HudHold | undefined, now: HudHold | undefined): boolean {
  return !!before && !!now && before.key === now.key && holdRatio(before) !== null && holdRatio(now) !== null &&
    (before.used !== now.used || before.capacity !== now.capacity);
}

export function holdRows(holds: readonly HudHold[], preferred: string) {
  const current = trackedHold(holds, preferred);
  return holds.map(h => {
    const ratio = holdRatio(h);
    return { label: h.label, value: ratio === null ? "—" : (100 * ratio).toFixed(2) + "%",
      ...(current === h ? { color: TRACKED_HOLD_COLOR } : {}) };
  });
}

export function holdMenu(holds: readonly HudHold[], preferred: string, format: (name: string) => string,
  choose: (key: string) => void) {
  const current = trackedHold(holds, preferred);
  return holds.map(h => ({ label: h === current ? format(h.label) : h.label, run: () => choose(h.key) }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" }));
}
