import { filetimeToUnixMs } from "./activity.ts";
import { MOON_FRACTURE_MS, moonMiningID } from "./moonMining.ts";
import { readDictPairs, unwrapLong } from "./wire.ts";

export const STANDUP_MOON_DRILL = 45009;

export interface MoonDrillEffect {
  readonly structureID: number;
  readonly moduleID: number;
  readonly chunkID: number;
  readonly moonID: number;
  readonly phase: "tractor_phase" | "stasis_phase" | "fracture_phase";
  readonly startedAtSimMs: number;
}

// Destiny delivers PyStrings as byte buffers, even for graphicInfo keys.
function word(value: unknown): string {
  if (typeof value === "string") return value;
  if (value instanceof Uint8Array) return new TextDecoder().decode(value);
  const data = (value as { data?: unknown } | null)?.data;
  return Array.isArray(data) && data.length <= 64 && data.every(n => Number.isInteger(n) && n >= 0 && n <= 255)
    ? String.fromCharCode(...data) : "";
}

/** OnSpecialFX is also replayed in SetState when taking the control seat. */
export function decodeMoonDrillEffect(args: readonly unknown[]): MoonDrillEffect | null {
  if (Number(args[2]) !== STANDUP_MOON_DRILL || Number(args[7]) !== 1 || word(args[5]) !== "effects.MultiEffect") return null;
  const info = new Map(readDictPairs(args[13]).map(([k, v]) => [word(k), v]));
  if (word(info.get("sequence")) !== "moon_mining") return null;
  const phase = word(info.get("phase"));
  if (phase !== "tractor_phase" && phase !== "stasis_phase" && phase !== "fracture_phase") return null;
  const id = (v: unknown) => moonMiningID(typeof v === "bigint" ? String(v) : v);
  const structureID = id(args[0]), moduleID = id(args[1]), chunkID = id(args[3]), moonID = id(info.get("moonID"));
  const stamp: unknown = info.get("effectStarted") ?? args[12];
  const startedAtSimMs = filetimeToUnixMs(typeof stamp === "bigint" ? stamp : unwrapLong(stamp));
  if (!structureID || !moduleID || !chunkID || !moonID || startedAtSimMs === null) return null;
  return { structureID, moduleID, chunkID, moonID, phase, startedAtSimMs };
}

/** The effect's start is on the scene clock. The schedule and its deadline
 * are on the wall clock. Transfer the elapsed time between them once. */
export function fractureDeadline(effect: MoonDrillEffect, simNow: number, wallNow: number): number | null {
  const age = simNow - effect.startedAtSimMs;
  if (effect.phase !== "fracture_phase" || !Number.isFinite(age) || age < -2000 || age >= MOON_FRACTURE_MS) return null;
  return wallNow + MOON_FRACTURE_MS - Math.max(0, age);
}
