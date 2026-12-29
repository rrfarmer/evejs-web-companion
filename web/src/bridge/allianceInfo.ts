// The native alliance registry sends packed identity and public rows, and a
// CRowset for rankings. Older saved reads can contain KeyVal or util.Row.
//
// ⚠ VALUE ENCODING: alliance / corp / char ids stay as data (R7d), plain numbers here
// (all < 2^53). FILETIMEs (startDate, newPrimeHourValidAfter, newCapitalSystemValidAfter)
// cross as {type:"long"} and EXCEED 2^53 (e.g. 134274243506850000) — kept as decimal
// STRINGS, never coerced to a JS number. dictatorial/allowWar/deleted are 0/1 flags.

import { isKeyValValue, isListValue, isPackedRowValue, readCRowset, readRowField, type JsonValue } from "./wire.ts";

export function isRecord(value: unknown): value is Record<string, JsonValue> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A number, a numeric string, or a {type:"long"} wrapper -> number; null otherwise. */
export function toNumOrNull(value: JsonValue | undefined): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && /^-?\d+$/.test(value)) {
    return Number(value);
  }
  if (isRecord(value) && value.type === "long") {
    const inner = (value as { value?: unknown }).value;
    if (typeof inner === "number") return inner;
    if (typeof inner === "string" && /^-?\d+$/.test(inner)) return Number(inner);
  }
  return null;
}

export function toNum(value: JsonValue | undefined): number {
  return toNumOrNull(value) ?? 0;
}

export function toStr(value: JsonValue | undefined): string {
  if (typeof value === "string") return value;
  // Native human text can be Unicode; GetPublicInfo now preserves it instead
  // of sending UTF8 bytes to the retail client's CP1252 label conversion.
  return isRecord(value) && value.type === "wstring" && typeof value.value === "string" ? value.value : "";
}

/**
 * A retail long / FILETIME (or bare int, or numeric string) as a raw decimal STRING —
 * never a JS number, because these can exceed 2^53. `null` for absent / non-numeric.
 */
export function longToDecimalString(value: JsonValue | undefined): string | null {
  if (typeof value === "number" && Number.isInteger(value)) {
    return String(value);
  }
  if (typeof value === "string" && /^-?\d+$/.test(value)) {
    return value;
  }
  if (isRecord(value) && value.type === "long") {
    const inner = (value as { value?: unknown }).value;
    if (typeof inner === "number" && Number.isInteger(inner)) return String(inner);
    if (typeof inner === "string" && /^-?\d+$/.test(inner)) return inner;
  }
  return null;
}

/** One alliance identity record (GetAlliance / GetAlliancePublicInfo / a ranked row). */
export interface AllianceInfo {
  readonly allianceID: number | null;
  readonly allianceName: string;
  readonly shortName: string;
  readonly executorCorpID: number | null;
  readonly creatorCorpID: number | null;
  readonly creatorCharID: number | null;
  readonly warFactionID: number | null;
  readonly description: string;
  readonly url: string | null;
  /** FILETIME — raw decimal string (may exceed 2^53). */
  readonly startDate: string | null;
  readonly memberCount: number;
  readonly dictatorial: boolean;
  readonly allowWar: boolean;
  readonly currentCapital: number | null;
  readonly currentPrimeHour: number;
  readonly newPrimeHour: number;
  /** FILETIME — raw decimal string. */
  readonly newPrimeHourValidAfter: string | null;
  readonly deleted: boolean;
}

/** The two sovereignty-capital fields carried by the KeyVal reads (not the Row list). */
export interface AllianceInfoExtra extends AllianceInfo {
  readonly currentCapitalSystem: number | null;
  readonly newCapitalSystem: number | null;
  /** FILETIME — raw decimal string. */
  readonly newCapitalSystemValidAfter: string | null;
}

type FieldReader = (key: string) => JsonValue | undefined;

function buildAllianceInfo(read: FieldReader): AllianceInfo {
  const flag = (key: string) => read(key) === true || toNum(read(key)) !== 0;
  return {
    allianceID: toNumOrNull(read("allianceID")),
    allianceName: toStr(read("allianceName")),
    shortName: toStr(read("shortName")),
    executorCorpID: toNumOrNull(read("executorCorpID")),
    creatorCorpID: toNumOrNull(read("creatorCorpID")),
    creatorCharID: toNumOrNull(read("creatorCharID")),
    warFactionID: toNumOrNull(read("warFactionID")),
    description: toStr(read("description")),
    url: typeof read("url") === "string" ? (read("url") as string) : null,
    startDate: longToDecimalString(read("startDate")),
    memberCount: toNum(read("memberCount")),
    dictatorial: flag("dictatorial"),
    allowWar: flag("allowWar"),
    currentCapital: toNumOrNull(read("currentCapital")),
    currentPrimeHour: toNum(read("currentPrimeHour")),
    newPrimeHour: toNum(read("newPrimeHour")),
    newPrimeHourValidAfter: longToDecimalString(read("newPrimeHourValidAfter")),
    deleted: flag("deleted"),
  };
}

/** Decode the alliance registry's single-row identity and public reads. */
export function decodeAllianceInfo(
  result: JsonValue | null | undefined,
): AllianceInfoExtra | null {
  if (!isKeyValValue(result) && !isPackedRowValue(result)) return null;
  const read: FieldReader = key => readRowField(result, key);
  if (!toNumOrNull(read("allianceID"))) return null;
  return {
    ...buildAllianceInfo(read),
    currentCapitalSystem: toNumOrNull(read("currentCapitalSystem")),
    newCapitalSystem: toNumOrNull(read("newCapitalSystem")),
    newCapitalSystemValidAfter: longToDecimalString(read("newCapitalSystemValidAfter")),
  };
}

/**
 * Read a util.Row (`{type:"object", name:"util.Row", args.dict[header, line]}`) into a
 * `{column: cell}` field reader. `null` when the value is not a util.Row. header/line
 * arrive as {type:"list"} wrappers (GetRankedAlliances) but bare arrays are tolerated.
 */
function utilRowReader(row: JsonValue): FieldReader | null {
  if (!isRecord(row) || row.type !== "object" || row.name !== "util.Row") {
    return null;
  }
  const args = row.args;
  const entries =
    isRecord(args) && Array.isArray((args as { entries?: unknown }).entries)
      ? ((args as { entries: readonly JsonValue[] }).entries)
      : [];
  const byKey = (key: string): JsonValue | undefined => {
    const entry = entries.find((e) => Array.isArray(e) && e[0] === key);
    return Array.isArray(entry) ? (entry[1] as JsonValue) : undefined;
  };
  const cells = (value: JsonValue | undefined): readonly JsonValue[] =>
    Array.isArray(value) ? value : isListValue(value) ? value.items : [];
  const header = cells(byKey("header")).map((c) => (typeof c === "string" ? c : String(c)));
  const line = cells(byKey("line"));
  if (header.length === 0) {
    return null;
  }
  return (key) => {
    const index = header.indexOf(key);
    return index >= 0 ? (line[index] ?? null) : undefined;
  };
}

/**
 * Decode allianceRegistry.GetRankedAlliances -> the alliance-browser identity rows (the
 * 18-column scheme; no sovereignty-capital extras). `[]` is a real "no alliances" answer.
 */
export function decodeRankedAlliances(
  result: JsonValue | null | undefined,
): AllianceInfo[] {
  const packed = readCRowset(result);
  if (packed) {
    return packed.map(row => buildAllianceInfo(key => readRowField(row, key)))
      .filter(alliance => alliance.allianceID != null && alliance.allianceID > 0);
  }
  if (!isListValue(result)) {
    return [];
  }
  const rows: AllianceInfo[] = [];
  for (const item of result.items) {
    const read = utilRowReader(item);
    if (read) {
      rows.push(buildAllianceInfo(read));
    }
  }
  return rows;
}
