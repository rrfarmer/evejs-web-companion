import { fmtDist } from "../space/overview.ts";
import { SPEED_LABELS, SPEED_WORD_LABELS, speedNumber } from "../space/shipSpeed.ts";
import type { ShipHudState } from "./shipHud.ts";

export const SPEED_HINT = {
  current: "Tooltips/Hud/CurrentSpeed",
  blocked: "UI/Inflight/CanNotChangeSpeedWhileWarping",
  set: "UI/Inflight/ClickToSetSpeedTo",
  stop: "UI/Inflight/StopTheShip",
  full: "UI/Inflight/SetFullSpeed",
  changed: "UI/Inflight/SpeedChangedTo",
} as const;

export const LEGACY_SPEED_WORDS = [...SPEED_WORD_LABELS, ...Object.values(SPEED_HINT)];
type Word = ((label: string, args: Readonly<Record<string, unknown>>) => string | null) | null;
type State = Pick<ShipHudState, "speed" | "maxSpeed" | "warping">;

/** The dial, the tooltip and a speed order use the same precision. */
export function speedValue(speed: number, word?: Word): string {
  const raw = speedNumber(speed);
  if (raw === null) return "";
  return word?.(SPEED_LABELS.metresPerSecond, { speed: raw }) ||
    (speed >= 100 ? Math.trunc(speed).toLocaleString("en-US") : raw) + " m/s";
}

/** The command service formats a number. The gauge and full-speed button
 * supply a string that already includes the unit. */
export function speedChangeText(speed: number | null, shortcut: boolean, word?: Word): string {
  if (speed === null || !Number.isFinite(speed) || speed < 0) return "";
  const text = shortcut
    ? word?.("UI/Commands/SpeedChangedTo", { speed: speed >= 100 ? Math.trunc(speed) : speed })
    : word?.(SPEED_HINT.changed, { speed: speedValue(speed, word) });
  return text || "Speed changed to " + speedValue(speed, word);
}

export function speedDial(speed: number, warping: boolean, word?: Word): string {
  if (!warping) return speedValue(speed, word);
  const warpingMessage = word?.(SPEED_LABELS.warping, {}) || "Warping";
  return word?.(SPEED_LABELS.warpNotification, { warpingMessage }) || "(" + warpingMessage + ")";
}

export function fullSpeedHint(max: number | null, word?: Word): string {
  const maxSpeed = max === null ? "" : speedValue(max, word);
  if (!maxSpeed) return "Set full speed";
  return word?.(SPEED_HINT.full, { maxSpeed }) || "Set full speed (" + maxSpeed + ")";
}

/** The ship's speed is still available during warp, although the face of
 * the gauge shows the warp indication. Never guess a missing maximum. */
export function speedReading(state: State, portion: number, word?: Word) {
  const name = word?.(SPEED_HINT.current, {}) || "Current Speed";
  if (state.warping) {
    const value = Number.isFinite(state.speed) && state.speed >= 0 ? fmtDist(state.speed, 2) + "/s" : "—";
    const note = word?.(SPEED_HINT.blocked, {}) || "You cannot change speed while warping";
    return { name, value, note };
  }
  const value = speedValue(state.speed, word) || "—";
  const ratio = Math.max(0, Math.min(1, portion));
  const speed = state.maxSpeed !== null && state.maxSpeed > 0 ? speedValue(state.maxSpeed * ratio, word) : "";
  const note = speed ? word?.(SPEED_HINT.set, { speed }) || "Click to set speed to " + speed
    : "Set speed to " + Math.round(100 * ratio) + "%";
  return { name, value, note };
}
