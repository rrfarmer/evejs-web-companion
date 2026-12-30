import { filetimeToUnixMs } from "./activity.ts";
import type { InventoryItemRow } from "../store/types.ts";
import type { DogmaStatic } from "./dogma/location.ts";
import type { BoundDogmaAllInfo } from "./boundDogma.ts";
import { isListValue, readDictPairs, readKeyVal, unwrapLong, unwrapReal } from "./wire.ts";

// Build 3724492, moonmining/const.py and the half-hour scheduler in planningCont.py.
export const MIN_MOON_PULL_SECONDS = 518460;
export const MAX_MOON_PULL_SECONDS = 4838400;
export const MOON_FRACTURE_MS = 30_000;
export const MOON_PLAN_STEP_MS = 30 * 60_000;
export const MOON_PLAN_HOUR_MS = 2 * MOON_PLAN_STEP_MS;
export const MOON_PLAN_BLOCK_MS = 4 * MOON_PLAN_HOUR_MS;
export const MOON_PLAN_SPAN_MS = MAX_MOON_PULL_SECONDS * 1000;
export const MOON_PLAN_ZOOM_MS = 96 * MOON_PLAN_HOUR_MS;
const MOON_YIELD_PER_DAY_M3 = 720_000;
export const MOON_YIELD_ATTRIBUTE_ID = 2704;

export interface MoonRefinery {
  readonly id: number;
  readonly name: string;
  readonly ownerID: number | null;
  readonly canControl: boolean;
}

export interface MoonResource {
  readonly typeID: number;
  readonly fraction: number;
}

export interface MoonPlanRange {
  readonly startAtMs: number;
  readonly maxAtMs: number;
}

export function moonPlanRange(openedAtMs: number): MoonPlanRange {
  return {
    startAtMs: (Math.floor(openedAtMs / MOON_PLAN_BLOCK_MS) + 1) * MOON_PLAN_BLOCK_MS,
    maxAtMs: Math.floor((openedAtMs + MOON_PLAN_SPAN_MS) / MOON_PLAN_HOUR_MS) * MOON_PLAN_HOUR_MS,
  };
}

export function moonPlanMinimum(nowMs: number): number {
  // The native picker preserves two minutes for the Start confirmation.
  return nowMs + (MIN_MOON_PULL_SECONDS + 120) * 1000;
}

export function snapMoonPlanTime(atMs: number, nowMs: number, range: MoonPlanRange, stepMs = MOON_PLAN_STEP_MS): number {
  return Math.min(range.maxAtMs, Math.max(moonPlanMinimum(nowMs), Math.round(atMs / stepMs) * stepMs));
}

/** SchedulingService uses complete fuel hours from the last UTC hour,
 * truncating the sum of adjusted service rates once before division. */
export function moonFuelExpiry(nowMs: number, fuelPerDay: number, rows: readonly Pick<InventoryItemRow,
  "flagID" | "locationID" | "groupID" | "quantity" | "ownerID">[], structureID: number, ownerID: number): number | null {
  if (!Number.isFinite(fuelPerDay) || fuelPerDay < 0) return null;
  const rate = Math.trunc(fuelPerDay / 24);
  let units = 0;
  for (const row of rows) {
    if (row.flagID !== 172 || row.groupID !== 1136 || row.ownerID !== ownerID || row.locationID !== structureID) continue;
    if (!Number.isSafeInteger(row.quantity) || row.quantity <= 0) return null;
    units += row.quantity;
  }
  const hours = rate ? Math.min(876_600, Math.floor(units / rate)) : 0;
  return (Math.floor(nowMs / MOON_PLAN_HOUR_MS) + hours) * MOON_PLAN_HOUR_MS;
}

export function moonPlanFuelBlock(fuelAtMs: number | null, range: MoonPlanRange): number | null {
  if (fuelAtMs === null || fuelAtMs < range.startAtMs || fuelAtMs >= range.startAtMs + MOON_PLAN_SPAN_MS) return null;
  return Math.floor(fuelAtMs / MOON_PLAN_BLOCK_MS) * MOON_PLAN_BLOCK_MS;
}

export interface MoonOrePricing {
  readonly unitVolume: number;
  readonly unitPrice: number;
}

export interface MoonPull {
  readonly id: number | null;
  readonly startedAtMs: number;
  readonly readyAtMs: number;
  readonly automaticAtMs: number;
  readonly yieldMultiplier: number | null;
}

export interface MoonSchedule {
  readonly pull: MoonPull | null;
  readonly calendarEventID: number | null;
  readonly nowMs: number;
}

export interface CorporationMoonPull {
  readonly id: number | null;
  readonly structureID: number;
  readonly solarSystemID: number;
  readonly moonID: number | null;
  readonly readyAtMs: number;
  readonly automaticAtMs: number | null;
}

export interface CorporationMoonExtraction extends CorporationMoonPull {
  readonly name: string;
  readonly typeID: number;
  readonly profileID: number | null;
  readonly jumps: number | null;
  readonly security: number | null;
}

export interface CorporationMoonSchedule {
  readonly extractions: readonly CorporationMoonExtraction[];
  readonly profiles: readonly { id: number; name: string }[];
  readonly nowMs: number;
}

export function moonMiningID(value: unknown): number | null {
  const id = Number(unwrapLong(value));
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function decodeMoonResources(result: unknown): MoonResource[] {
  return readDictPairs(result).flatMap(([type, amount]) => {
    const typeID = moonMiningID(type);
    const fraction = unwrapReal(amount);
    return typeID !== null && fraction !== null && fraction > 0 && fraction <= 1 ? [{ typeID, fraction }] : [];
  }).sort((a, b) => b.fraction - a.fraction || a.typeID - b.typeID);
}

function positiveYieldMultiplier(value: unknown): number | null {
  const multiplier = unwrapReal(value);
  return multiplier !== null && multiplier > 0 ? multiplier : null;
}

export function moonRefineryHull(dogma: BoundDogmaAllInfo | null, structureID: number) {
  return dogma?.ships.find(item => moonMiningID(item.itemID) === structureID && item.categoryID === 65 &&
    (item.typeID === 35835 || item.typeID === 35836)) ?? null;
}

export function moonRefineryYieldMultiplier(dogma: BoundDogmaAllInfo | null, structureID: number, facts?: DogmaStatic | null): number | null {
  const refinery = moonRefineryHull(dogma, structureID);
  if (!refinery?.typeID) return null;
  const instance = refinery.attributes.find(attribute => attribute.attributeID === MOON_YIELD_ATTRIBUTE_ID);
  // An unmodified refinery need not carry 2704 in GetAllInfo. Dogma falls
  // through to the type, then the attribute definition. Do not mask a bad
  // live value, or substitute another hull's base yield on a failed read.
  if (instance) return positiveYieldMultiplier(instance.value);
  const type = facts?.types[refinery.typeID];
  if (!type) return null;
  const base = type.attributes.find(([id]) => id === MOON_YIELD_ATTRIBUTE_ID);
  return positiveYieldMultiplier(base ? base[1] : facts?.attributes[MOON_YIELD_ATTRIBUTE_ID]?.defaultValue);
}

export function estimateMoonOutput(resources: readonly MoonResource[], durationSeconds: number, multiplier: number,
  pricing: ReadonlyMap<number, MoonOrePricing> = new Map()) {
  const yieldVolume = MOON_YIELD_PER_DAY_M3 * durationSeconds / 86_400 * multiplier;
  const ores = resources.map(ore => {
    const volume = ore.fraction * yieldVolume;
    const quote = pricing.get(ore.typeID);
    // The installed calculator values fractional ore units before formatting the ISK.
    const price = quote ? volume / quote.unitVolume * quote.unitPrice : null;
    return { ...ore, volume, price };
  });
  return {
    ores,
    totalVolume: ores.reduce((sum, ore) => sum + ore.volume, 0),
    totalPrice: ores.reduce<number | null>((sum, ore) => sum === null || ore.price === null ? null : sum + ore.price, 0),
  };
}

function decodeMoonPull(row: unknown): MoonPull | null {
  // The controlled schedule is scoped to the gunner's session. EveSharper
  // supplies the three timestamps and yield, without an extraction identifier.
  const rawID = readKeyVal(row, "extractionID");
  const id = moonMiningID(rawID);
  if (rawID !== undefined && id === null) return null;
  const readTime = (key: string) => filetimeToUnixMs(unwrapLong(readKeyVal(row, key)));
  const startedAtMs = readTime("startMoveTime");
  const readyAtMs = readTime("chunkAvailableTime");
  const automaticAtMs = readTime("naturalDecayTime");
  const yieldMultiplier = positiveYieldMultiplier(readKeyVal(row, "yieldMultiplier"));
  return startedAtMs !== null && readyAtMs !== null && automaticAtMs !== null &&
    startedAtMs < readyAtMs && automaticAtMs >= readyAtMs ? { id, startedAtMs, readyAtMs, automaticAtMs, yieldMultiplier } : null;
}

/** A replacement or a reschedule invalidates the action the pilot saw. */
export function sameMoonPull(left: MoonPull, right: MoonPull | null): boolean {
  return right !== null && left.id === right.id && left.startedAtMs === right.startedAtMs &&
    left.readyAtMs === right.readyAtMs && left.automaticAtMs === right.automaticAtMs;
}

export function decodeMoonSchedule(result: unknown, structureID: number, nowMs: number): MoonSchedule {
  const pair = Array.isArray(result) ? result : isListValue(result) ? result.items : [];
  if (pair.length === 2 && pair[0] === null && pair[1] === null) return { pull: null, calendarEventID: null, nowMs };
  const pull = decodeMoonPull(pair[0]);
  const source = readKeyVal(pair[0], "structureID");
  if (pair.length !== 2 || (source !== undefined && moonMiningID(source) !== structureID) || pull === null) {
    throw new Error("The refinery returned an unreadable moon schedule.");
  }
  return { pull, calendarEventID: moonMiningID(pair[1]), nowMs };
}

export function decodeCorporationMoonPulls(result: unknown, corporationID: number): CorporationMoonPull[] {
  const rows: readonly unknown[] | null = Array.isArray(result) ? result : isListValue(result) ? result.items : null;
  if (rows === null) throw new Error("The corporation moon schedule could not be read.");
  // GetExtractionsForCorp returns a short row. The caller joins its structure
  // and system to GetMyCorporationStructures to verify ownership.
  return rows.flatMap((row): CorporationMoonPull[] => {
    const structureID = moonMiningID(readKeyVal(row, "structureID"));
    const solarSystemID = moonMiningID(readKeyVal(row, "solarSystemID"));
    const moonID = moonMiningID(readKeyVal(row, "moonID"));
    const owner = readKeyVal(row, "ownerID");
    if (!structureID || !solarSystemID || (owner !== undefined && moonMiningID(owner) !== corporationID)) return [];
    const readyAtMs = filetimeToUnixMs(unwrapLong(readKeyVal(row, "chunkAvailableTime")));
    if (readyAtMs === null) return [];
    const pull = decodeMoonPull(row);
    if (moonID === null && (owner === undefined || !pull)) return [];
    return [{ id: pull?.id ?? null, structureID, solarSystemID, moonID, readyAtMs, automaticAtMs: pull?.automaticAtMs ?? null }];
  }).sort((a, b) => a.readyAtMs - b.readyAtMs || a.structureID - b.structureID);
}

export function moonPullDuration(readyAtMs: number, nowMs: number): number | null {
  const duration = Math.ceil((readyAtMs - nowMs) / 1000);
  return duration >= MIN_MOON_PULL_SECONDS && duration <= MAX_MOON_PULL_SECONDS ? duration : null;
}

export function hasMoonStationManagerRole(corpRole: string | null): boolean {
  return (BigInt(corpRole ?? "0") & 2048n) !== 0n;
}

export function canManageMoonPull(ownerID: number | null, corporationID: number | null, corpRole: string | null): boolean {
  return ownerID !== null && ownerID === corporationID && hasMoonStationManagerRole(corpRole);
}

export function moonPullStage(pull: MoonPull | null, nowMs: number, fracturing: boolean): "idle" | "pulling" | "ready" | "fracturing" {
  if (pull === null) return "idle";
  if (fracturing) return "fracturing";
  return pull.readyAtMs > nowMs ? "pulling" : "ready";
}
