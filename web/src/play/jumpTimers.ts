import { unwrapLong } from "../bridge/wire.ts";
import { filetimeToMs } from "../space/crimewatch.ts";

export interface JumpTimers {
  readonly activationMs: number | null;
  readonly fatigueMs: number | null;
  readonly updatedMs: number | null;
}

export type JumpTimerKind = "jumpActivation" | "jumpFatigue";
export interface JumpTimerView {
  readonly kind: JumpTimerKind;
  readonly remainingMs: number;
  readonly maxMs: number;
}

/** GetTimers and OnJumpTimersUpdated carry the same three wall-clock FILETIMEs.
 * Three Nones are a real empty reading. Ignore malformed or partial messages. */
export function decodeJumpTimers(raw: unknown): JumpTimers | null {
  if (!Array.isArray(raw) || raw.length !== 3) return null;
  const values: (number | null)[] = [];
  for (const value of raw) {
    if (value === null) { values.push(null); continue; }
    const ticks = unwrapLong(value);
    if (ticks === null || ticks <= 0n || ticks > 0x7fff_ffff_ffff_ffffn) return null;
    values.push(filetimeToMs(String(ticks)));
  }
  const [activationMs = null, fatigueMs = null, updatedMs = null] = values;
  if ((activationMs !== null || fatigueMs !== null) && updatedMs === null) return null;
  return { activationMs, fatigueMs, updatedMs };
}

/** TimerContainer attaches fatigue first. Each ring starts at the last jump,
 * expires independently, and keeps running through docking and session changes. */
export function jumpTimerViews(timers: JumpTimers | null, nowMs: number): JumpTimerView[] {
  if (!timers || timers.updatedMs === null) return [];
  const updated = timers.updatedMs;
  const views: JumpTimerView[] = [];
  function add(kind: JumpTimerKind, end: number | null) {
    if (end !== null && end > nowMs && end > updated) {
      views.push({ kind, remainingMs: end - nowMs, maxMs: end - updated });
    }
  }
  add("jumpFatigue", timers.fatigueMs);
  add("jumpActivation", timers.activationMs);
  return views;
}

/** JumpTimerFatigueHint uses the active hull's maximum range and fatigue
 * multiplier. Omit the forecast until the relevant attributes have loaded. */
export function nextActivation(remainingMs: number, attributes?: Readonly<Record<number, number | null>> | null) {
  const range = attributes?.[867];
  // The static dogma default for jumpFatigueMultiplier is 1 on ordinary carriers.
  const multiplier = attributes?.[1971] ?? 1;
  if (!Number.isFinite(remainingMs) || remainingMs <= 0 || range == null || !Number.isFinite(range) || range < 0 ||
    !Number.isFinite(multiplier) || multiplier < 0) return null;
  const minimum = Math.max(60, remainingMs / 10000);
  const byDistance = (1 + range * multiplier) * 60;
  return { minimum, maximum: Math.max(minimum, byDistance) };
}

export function jumpInterval(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds)), m = Math.floor(s / 60), h = Math.floor(m / 60);
  const part = (value: number) => String(value).padStart(2, "0");
  return (h > 0 ? part(h) + ":" : "") + part(m % 60) + ":" + part(s % 60);
}
