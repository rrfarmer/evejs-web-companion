/**
 * ListSurroundingsBtn.GetMenu for a solar system (listSurroundingsBtn.py 153 to 250, groupByType), shared by the Map
 * Browser's system level and the location info panel's header button: Show Info on the system, its Asteroid Belts,
 * Planets, Stargates and Stations (each a group with things, by its label), its Structures (past ten split by group:
 * ExpandCategoryMenu), each thing by celestial index, orbit index and name (ExpandTypeMenu) under _GetEntryName - a
 * planet '<name> (<its type>)', a station's moon in its short form, the home station in CRYO_BLUE - each with its own
 * submenu; then the tail every level shares (a line, Clear All Autopilot Waypoints with waypoints, a line, Show Nearest
 * Location and Show System Sovereignty). The Map Browser's static map items carry no station orbit index (natively its
 * Jita IV stations M10 before M4); the info panel's dynamic ones do (M4 before M10) - keepStationOrbit.
 */
import type { SystemObjectRow } from "../app/api.ts";
import type { AppFlow } from "../app/flow.ts";
import { formatTemplate, plainText } from "../bridge/clientWords.ts";
import { intToRoman } from "../bridge/locationsList.ts";
import type { StructureMapEntry } from "../bridge/structures.ts";
import type { ContextEntry } from "../play/contextMenu.ts";
import type { ClientStore } from "../store/clientStore.ts";
import { resolvedName } from "../store/names.ts";
import { locationInfoSetting, setLocationInfoSetting } from "./locationInfoSettings.ts";

export const celestialGroupNames: Readonly<Record<number, string>> = { 7: "Planet", 8: "Moon", 9: "Asteroid Belt", 10: "Stargate", 15: "Station" };
export const celestialNameWords: Readonly<Record<number, readonly [string, string]>> = {
  7: ["UI/Locations/LocationPlanetFormatter", "{[location]solarSystemID.rawName} {romanCelestialIndex}"],
  8: ["UI/Locations/LocationMoonFormatter", "{[location]solarSystemID.rawName} {romanCelestialIndex} - Moon {orbitIndex}"],
  9: ["UI/Locations/LocationAsteroidBeltFormatter", "{[location]solarSystemID.rawName} {romanCelestialIndex} - Asteroid Belt {orbitIndex}"],
};

const groups: readonly (readonly [number, string, string])[] = [[9, "UI/Common/LocationTypes/AsteroidBelts", "Asteroid Belts"],
  [7, "UI/Common/LocationTypes/Planets", "Planets"], [10, "UI/Common/LocationTypes/Stargates", "Stargates"], [15, "UI/Common/LocationTypes/Stations", "Stations"]];
const planetTypeWords: Readonly<Record<number, readonly [string, string]>> = { 2016: ["UI/PI/PlanetType/Barren", "Barren"], 2017: ["UI/PI/PlanetType/Storm", "Storm"],
  2015: ["UI/PI/PlanetType/Lava", "Lava"], 73911: ["UI/PI/PlanetType/Scorched", "Scorched"], 30889: ["UI/PI/PlanetType/Shattered", "Shattered"],
  11: ["UI/PI/PlanetType/Temperate", "Temperate"], 12: ["UI/PI/PlanetType/Ice", "Ice"], 13: ["UI/PI/PlanetType/Gas", "Gas"],
  2014: ["UI/PI/PlanetType/Oceanic", "Oceanic"], 2063: ["UI/PI/PlanetType/Plasma", "Plasma"] };
const structuresWord = ["UI/Common/LocationTypes/Structures", "Structures"] as const;
const tailWords = ["UI/Neocom/ClearAllAutopilotWaypoints", "UI/Locations/ShowNearestLocation", "UI/Locations/ShowSystemSovereignty"] as const;

/** Every word these menus ask for. */
export const systemSurroundingsWords = [...groups.map(([, path]) => path), ...Object.values(planetTypeWords).map(([path]) => path),
  "UI/Locations/LocationMoonLong", "UI/Locations/LocationMoonShort", structuresWord[0], ...tailWords,
  ...Object.values(celestialNameWords).map(([path]) => path), "UI/Commands/ShowInfo", "UI/Neocom/ListItemsInSystem"];

export type Word = (path: string, fallback: string) => string;

/** A thing in a system as the menu takes it. */
export interface SurroundingThing {
  readonly id: number;
  readonly name: string;
  readonly typeID: number;
  readonly groupID: number | null;
  readonly station: boolean;
  readonly structure: boolean;
  readonly celestialIndex: number;
  readonly orbitIndex: number;
}

/** A celestial's name as the map names it (its own name, a station's, a gate's destination, else the formatter). */
export function celestialRowName(row: SystemObjectRow, solarSystemID: number, systemName: string, station: boolean,
  templates: Readonly<Record<string, string | null>>, resolved: Parameters<typeof resolvedName>[0], destinationName: (id: number) => string | undefined): string {
  if (row.name) return row.name;
  if (station) return resolvedName(resolved, "station", row.itemID, String(row.itemID));
  const typeName = resolvedName(resolved, "type", row.typeID, celestialGroupNames[row.groupID ?? 0] ?? String(row.itemID));
  if (row.groupID === 10 && row.destinationID) return destinationName(row.destinationID) ?? typeName;
  const formatter = celestialNameWords[row.groupID ?? 0];
  if (!formatter || !row.celestialIndex || row.celestialIndex >= 40) return typeName;
  const [path, fallback] = formatter;
  return plainText(formatTemplate(templates[path] ?? fallback, { solarSystemID, typeID: row.typeID,
    romanCelestialIndex: intToRoman(row.celestialIndex), orbitIndex: row.orbitIndex ?? 0 },
    { nameOf: (_, id) => id === solarSystemID ? systemName : typeName }));
}

export function isStationID(id: number): boolean {
  return id >= 60_000_000 && id < 64_000_000;
}

/** The system's map rows and structures as menu things. */
export function systemThings(rows: readonly SystemObjectRow[], structures: readonly StructureMapEntry[], name: (row: SystemObjectRow, station: boolean) => string): SurroundingThing[] {
  return [
    ...rows.map((row) => {
      const station = isStationID(row.itemID);
      return { id: row.itemID, name: name(row, station), typeID: row.typeID, groupID: station ? 15 : row.groupID, station, structure: false,
        celestialIndex: row.celestialIndex ?? 0, orbitIndex: row.orbitIndex ?? 0 };
    }),
    ...structures.map((s) => ({ id: s.structureID, name: s.itemName, typeID: s.typeID, groupID: s.groupID, station: false, structure: true,
      celestialIndex: s.celestialIndex ?? 0, orbitIndex: s.orbitIndex ?? 0 })),
  ];
}

/** The menu's head: Show Info on the system and the groups. */
export function systemSurroundingsEntries(o: {
  things: readonly SurroundingThing[]; word: Word; homeStationID: number | null; keepStationOrbit: boolean;
  showSystemInfo: () => void; sub: (thing: SurroundingThing) => (ContextEntry | null)[]; groupName: (groupID: number) => string;
}): (ContextEntry | null)[] {
  const entryName = (t: SurroundingThing): string => {
    if (t.groupID === 7) { const p = planetTypeWords[t.typeID]; return p ? `${t.name} (${o.word(p[0], p[1])})` : t.name; }
    if (t.station) {
      const long = o.word("UI/Locations/LocationMoonLong", "Moon") + " ", short = o.word("UI/Locations/LocationMoonShort", "M");
      return t.name.split(long).join(short).split(long.toLowerCase()).join(short.toLowerCase());
    }
    return t.name || "no name!";
  };
  const typeMenu = (list: readonly SurroundingThing[]): ContextEntry[] => list
    .map((t) => ({ t, name: entryName(t), at: [t.celestialIndex, t.station && !o.keepStationOrbit ? 0 : t.orbitIndex] as const }))
    .sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1] || a.name.toLowerCase().localeCompare(b.name.toLowerCase()))
    .map(({ t, name }) => ({ label: name, ...(t.station && t.id === o.homeStationID ? { color: "#58A7BF" } : {}), sub: o.sub(t) }));
  const entries: (ContextEntry | null)[] = [{ path: "UI/Commands/ShowInfo", label: o.word("UI/Commands/ShowInfo", "Show Info"), info: true, run: o.showSystemInfo }];
  const structures = o.things.filter((t) => t.structure);
  const split = structures.length > 10;
  const grouped = groups.map(([group, path, fallback]) => ({ label: o.word(path, fallback), list: o.things.filter((t) => !t.structure && t.groupID === group) }));
  if (!split) grouped.push({ label: o.word(structuresWord[0], structuresWord[1]), list: structures });
  for (const g of grouped.filter((x) => x.list.length).sort((a, b) => a.label.localeCompare(b.label))) entries.push({ label: g.label, sub: typeMenu(g.list) });
  if (split) {
    const byGroup = new Map<number, SurroundingThing[]>();
    for (const t of structures) byGroup.set(t.groupID ?? 0, [...(byGroup.get(t.groupID ?? 0) ?? []), t]);
    const sub = [...byGroup].map(([group, list]) => ({ label: o.groupName(group), sub: typeMenu(list) }))
      .sort((a, b) => a.label.toLowerCase().localeCompare(b.label.toLowerCase()));
    entries.push({ label: o.word(structuresWord[0], structuresWord[1]), sub });
  }
  return entries;
}

/** The tail every level's menu ends with. */
export function surroundingsTailEntries(store: ClientStore, flow: AppFlow, word: Word): (ContextEntry | null)[] {
  const entries: (ContextEntry | null)[] = [null];
  if (flow.waypoints.get().length) entries.push({ path: tailWords[0], label: word(tailWords[0], "Clear All Waypoints"), run: () => flow.clearWaypoints() });
  entries.push(null);
  const characterID = store.station.get().online?.characterID;
  for (const [path, name, fallback] of [[tailWords[1], "SystemInfoShowNearest", "Show Nearest Location"],
    [tailWords[2], "SystemInfoShowSovereignty", "Show System Sovereignty"]] as const) {
    const on = locationInfoSetting(characterID, name);
    entries.push({ path, label: word(path, fallback), checkbox: true, checked: on, run: () => setLocationInfoSetting(characterID, name, !on) });
  }
  return entries;
}
