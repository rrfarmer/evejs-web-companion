// The ThreeJS client reads pilot origins from the local static export.
// Ancestry attributes describe the choice. The pilot's actual attributes
// arrive separately from the game service after character selection.

import {
  isKeyValValue,
  isListValue,
  readDictEntry,
  readKeyVal,
  readPlainJsonField,
  type JsonValue,
} from "./wire.ts";

/** Retail's per-ancestry attribute bonuses. Not applied by this world. */
export interface AncestryAttributes {
  readonly charisma: number;
  readonly intelligence: number;
  readonly memory: number;
  readonly perception: number;
  readonly willpower: number;
}

/** One playable race, and the corvette a character of it starts in. */
export interface CreationRace {
  readonly raceID: number;
  readonly raceName: string;
  readonly shipTypeID: number;
  readonly shipName: string;
}

/** The associated race must match on the native create call. */
export interface CreationBloodline {
  readonly bloodlineID: number;
  readonly bloodlineName: string;
  readonly raceID: number;
  readonly corporationID: number;
}

export interface CreationSchool {
  readonly schoolID: number;
  readonly raceID: number;
  readonly name: string;
  readonly corporationID: number;
  readonly solarSystemID: number;
}

/** One ancestry available to a particular bloodline. */
export interface CreationAncestry {
  readonly ancestryID: number;
  readonly bloodlineID: number;
  readonly name: string;
  readonly shortDescription: string;
  readonly description: string;
  readonly iconID: number | null;
  readonly attributes: AncestryAttributes;
}

/** The whole picker, already narrowed to what this world will accept. */
export interface CharCreationTables {
  readonly races: readonly CreationRace[];
  readonly bloodlines: readonly CreationBloodline[];
  readonly schools?: readonly CreationSchool[];
  /** Only ancestries whose bloodline this world actually has. */
  readonly ancestries: readonly CreationAncestry[];
}

/** One bloodline with its ancestries, the shape the picker renders. */
export interface BloodlineChoice {
  readonly bloodline: CreationBloodline;
  readonly ancestries: readonly CreationAncestry[];
}

function asInt(value: JsonValue | undefined): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.trunc(value);
  }
  if (typeof value === "string" && /^-?\d+$/.test(value)) {
    return Number(value);
  }
  return 0;
}

function asText(value: JsonValue | undefined): string {
  return typeof value === "string" ? value : "";
}

function listItems(dict: JsonValue | null | undefined, key: string): readonly JsonValue[] {
  const value = readDictEntry(dict, key);
  return isListValue(value) ? value.items : [];
}

function decodeRace(row: JsonValue, local: boolean): CreationRace | null {
  if (!local && !isKeyValValue(row)) {
    return null;
  }
  const get = local ? readPlainJsonField : readKeyVal;
  const raceID = asInt(get(row, "raceID"));
  if (raceID <= 0) {
    return null;
  }
  return {
    raceID,
    raceName: asText(get(row, "raceName")),
    shipTypeID: asInt(get(row, "shipTypeID")),
    shipName: asText(get(row, "shipName")),
  };
}

function decodeBloodline(row: JsonValue, local: boolean): CreationBloodline | null {
  if (!local && !isKeyValValue(row)) {
    return null;
  }
  const get = local ? readPlainJsonField : readKeyVal;
  const bloodlineID = asInt(get(row, "bloodlineID"));
  if (bloodlineID <= 0) {
    return null;
  }
  return {
    bloodlineID,
    bloodlineName: asText(get(row, "bloodlineName")),
    raceID: asInt(get(row, "raceID")),
    corporationID: asInt(get(row, "corporationID")),
  };
}

function decodeAncestry(row: JsonValue): CreationAncestry | null {
  const ancestryID = asInt(readPlainJsonField(row, "ancestryID"));
  const bloodlineID = asInt(readPlainJsonField(row, "bloodlineID"));
  if (ancestryID <= 0 || bloodlineID <= 0) {
    return null;
  }
  const attributes = readPlainJsonField(row, "attributes");
  const bonus = (key: string): number => asInt(readPlainJsonField(attributes, key));
  const iconID = asInt(readPlainJsonField(row, "iconID"));
  return {
    ancestryID,
    bloodlineID,
    name: asText(readPlainJsonField(row, "name")),
    shortDescription: asText(readPlainJsonField(row, "shortDescription")),
    description: asText(readPlainJsonField(row, "description")),
    iconID: iconID > 0 ? iconID : null,
    attributes: {
      charisma: bonus("charisma"),
      intelligence: bonus("intelligence"),
      memory: bonus("memory"),
      perception: bonus("perception"),
      willpower: bonus("willpower"),
    },
  };
}

/**
 * Decode the char-creation-info envelope into the picker's tables.
 *
 * The local export covers NPCs too. Limit schools, bloodlines and ancestries
 * to the playable origins selected by the bridge.
 */
export function decodeCharCreationTables(response: JsonValue): CharCreationTables {
  const origins = readPlainJsonField(response, "origins");
  const local = origins != null;
  const creationInfo = readPlainJsonField(response, "creationInfo") ?? null;
  const rows = (key: string): readonly JsonValue[] => {
    if (!local) return listItems(creationInfo, key);
    const items = readPlainJsonField(origins, key);
    return Array.isArray(items) ? items : [];
  };
  const races = rows("races")
    .map(row => decodeRace(row, local))
    .filter((race): race is CreationRace => race !== null);
  const bloodlines = rows("bloodlines")
    .map(row => decodeBloodline(row, local))
    .filter((bloodline): bloodline is CreationBloodline => bloodline !== null &&
      (!local || races.some(r => r.raceID === bloodline.raceID)));
  const schools = rows("schools").map(row => ({
    schoolID: asInt(readPlainJsonField(row, "schoolID")),
    raceID: asInt(readPlainJsonField(row, "raceID")),
    name: asText(readPlainJsonField(row, "name")),
    corporationID: asInt(readPlainJsonField(row, "corporationID")),
    solarSystemID: asInt(readPlainJsonField(row, "solarSystemID")),
  })).filter(s => s.schoolID > 0 && s.name && races.some(r => r.raceID === s.raceID));

  const worldBloodlineIDs = new Set(bloodlines.map((bloodline) => bloodline.bloodlineID));
  const rawAncestries = readPlainJsonField(response, "ancestries");
  const ancestries = (Array.isArray(rawAncestries) ? rawAncestries : [])
    .map(decodeAncestry)
    .filter((ancestry): ancestry is CreationAncestry => ancestry !== null)
    .filter((ancestry) => worldBloodlineIDs.has(ancestry.bloodlineID));

  return { races, bloodlines, ancestries, ...(local ? { schools } : {}) };
}

/** The bloodlines of one race, in table order. */
export function bloodlinesForRace(
  tables: CharCreationTables,
  raceID: number,
): readonly CreationBloodline[] {
  return tables.bloodlines.filter((bloodline) => bloodline.raceID === raceID);
}

/**
 * One race's bloodlines, each with its ancestries — what the picker draws.
 *
 * A bloodline without matching ancestry rows can still be selected. The
 * bridge uses the native no-ancestry value for this case.
 */
export function bloodlineChoicesForRace(
  tables: CharCreationTables,
  raceID: number,
): readonly BloodlineChoice[] {
  return bloodlinesForRace(tables, raceID).map((bloodline) => ({
    bloodline,
    ancestries: tables.ancestries.filter(
      (ancestry) => ancestry.bloodlineID === bloodline.bloodlineID,
    ),
  }));
}

/**
 * A ValidateNameEx code as something a player can act on.
 *
 * The codes are charService's VALIDATION_CODE (characterNameRuntime.js:5) and
 * the rules behind them are the server's, restated here only as prose: 3–37
 * characters, letters/digits/apostrophe/hyphen/space, at most two spaces and
 * never two in a row, no ccp-/gm-/isd- prefix, and not already taken.
 *
 * ⚠ null is NOT a verdict. It means the read did not answer (offline, refused,
 * in flight), and a screen that showed it as a rejection would be inventing one.
 * Callers get null back so they can stay quiet instead.
 */
export function nameValidationMessage(code: number | null): string | null {
  switch (code) {
    case 1:
      return null;
    case -1:
      return "That name is too short — three characters at least.";
    case -2:
      return "That name is too long — thirty-seven characters at most.";
    case -5:
      return "Letters, digits, apostrophes and hyphens only.";
    case -6:
      return "Two spaces at most — a first, middle and last name.";
    case -7:
      return "Two spaces in a row is not allowed.";
    case -101:
      return "That name is already taken.";
    case -102:
      return "That name is reserved.";
    default:
      return code === null ? null : "The server would not accept that name.";
  }
}

/** The bloodline an ancestry belongs to, or null when it names none of them. */
export function bloodlineForAncestry(
  tables: CharCreationTables,
  ancestryID: number,
): CreationBloodline | null {
  const ancestry = tables.ancestries.find((row) => row.ancestryID === ancestryID);
  if (!ancestry) {
    return null;
  }
  return (
    tables.bloodlines.find((row) => row.bloodlineID === ancestry.bloodlineID) ?? null
  );
}
