import type { StarMapData } from "../app/api.ts";
import type { Session } from "../app/sessions.ts";
import { METRES_PER_LIGHT_YEAR, type CynoMode } from "../bridge/capitalNavigation.ts";
import { formatTemplate, plainText } from "../bridge/clientWords.ts";
import type { CynoDestination, CynoOrder } from "../bridge/cynoTravel.ts";
import { shipCynoOffers } from "../bridge/fleetBeaconMenu.ts";
import type { CynoBeaconStructure } from "../bridge/structures.ts";
import { resolvedName } from "../store/names.ts";
import type { FleetCenterState } from "../store/types.ts";
import type { ContextEntry } from "./contextMenu.ts";

const actions = [
  ["jump", "UI/Inflight/Submenus/JumpTo", "Jump To"],
  ["bridge", "UI/Inflight/Submenus/BridgeTo", "Bridge To"],
  ["group", "UI/Inflight/Submenus/ConduitJumpTo", "Conduit Jump To"],
] as const;
const moduleLabel = "UI/Fleet/FleetSubmenus/ModuleCynoBeaconLabel";
const mobileLabel = "UI/Fleet/FleetSubmenus/DeployableCynoBeaconLabel";
const structureLabel = "UI/Fleet/FleetSubmenus/StructureCynoBeaconLabel";
const none = "UI/Inflight/NoDestination";
const fieldNames = new Map<number, readonly [string, string]>([
  [21094, ["UI/Fleet/CynoStandard", "Standard"]],
  [28650, ["UI/Fleet/CynoCovert", "Covert"]],
  [52696, ["UI/Fleet/CynoIndustrial", "Industrial"]],
] as const);
export const CYNO_WORDS = [moduleLabel, mobileLabel, structureLabel, none, ...actions.map(a => a[1]),
  ...Array.from(fieldNames.values(), ([path]) => path)];

type Word = (path: string, fallback: string, args?: Record<string, string | number>) => string;
type Rows = (ContextEntry | null)[];
type Pilot = Pick<Session, "store" | "flow">;
interface Targets {
  readonly source: number;
  readonly range: number;
  readonly fleet: FleetCenterState;
  readonly map: StarMapData | null;
  readonly directory: readonly CynoBeaconStructure[] | null;
  readonly nameOf: (kind: "owner" | "system", id: number) => string;
  readonly word: Word;
  readonly choose: (destination: CynoDestination) => void;
}

const known = (system: number) => system >= 30_000_000 && system <= 30_999_999;

/** menusvc._GetCynoTargetSubMenus. Fleet fields are offered independently
 * of structure range. A fleet may have multiple devices from one owner. */
export function cynoDestinations({ source, range, fleet, map, directory, nameOf, word, choose }: Targets): Rows {
  const rows: Rows = [];
  const stars = new Map(map?.systems.map(system => [system[0], system]));
  const home = stars.get(source);
  const fleetID = fleet.authoritativeFleetID;
  type Item = { key: string; entry: ContextEntry };
  const item = (key: string, label: string, destination: CynoDestination): Item =>
    ({ key, entry: { label, run: () => choose(destination) } });
  const byName = (a: Item, b: Item) => a.key.localeCompare(b.key);
  if (fleetID) {
    const members: Item[] = [], devices: Item[] = [];
    for (const [key, beacon] of Object.entries(fleet.jumpBeacons ?? {})) {
      const system = beacon.solarSystemID, characterID = Number(key);
      if (!characterID || !system || !beacon.beaconID || system === source) continue;
      const fleetMemberName = nameOf("owner", characterID);
      const systemName = stars.get(system)?.[7] || nameOf("system", system);
      const type = fieldNames.get(beacon.typeID ?? 0);
      const cynoType = type ? word(type[0], type[1]) : "";
      const label = word(moduleLabel, [fleetMemberName, systemName, cynoType].filter(Boolean).join(" · "),
        { fleetMemberName, system, cynoType });
      members.push(item(fleetMemberName, label, { kind: "member", fleetID, characterID, beacon }));
    }
    for (const [key, beacon] of Object.entries(fleet.deployableBeacons ?? {})) {
      const system = beacon.solarSystemID;
      if (system === source) continue;
      const fleetMemberName = nameOf("owner", beacon.ownerID);
      const systemName = stars.get(system)?.[7] || nameOf("system", system);
      const label = word(mobileLabel, fleetMemberName + " · " + systemName + " · Mobile beacon", { fleetMemberName, system });
      devices.push(item(fleetMemberName, label, { kind: "mobile", fleetID, deployableID: Number(key), beacon }));
    }
    rows.push(...members.sort(byName).map(x => x.entry), ...devices.sort(byName).map(x => x.entry));
  }

  const structures: Item[] = [];
  if (home && directory && known(source) && range > 0 && Number.isFinite(range)) {
    for (const beacon of directory) {
      const system = beacon.solarSystemID, star = stars.get(system);
      if (!star || system === source || !known(system)) continue;
      // uix.GetLightYearDistance defaults to truncating to tenths in this
      // menu. Capital Navigation asks for full precision for its estimates.
      const distance = Math.sqrt((star[1] - home[1]) ** 2 + (star[2] - home[2]) ** 2 + (star[3] - home[3]) ** 2) / METRES_PER_LIGHT_YEAR;
      if (!Number.isFinite(distance) || Math.trunc(distance * 10) / 10 > range) continue;
      const systemName = star[7] || nameOf("system", system);
      const structureName = beacon.itemName || systemName;
      structures.push(item(systemName, word(structureLabel, structureName, { structureName }), { kind: "structure", beacon }));
    }
  }
  if (structures.length) {
    if (rows.length) rows.push(null);
    structures.sort(byName);
    if (structures.length <= 20) rows.push(...structures.map(x => x.entry));
    else for (let start = 0; start < structures.length; start += 20) {
      const chunk = structures.slice(start, start + 20);
      rows.push({ label: chunk[0]!.key[0] + " ... " + chunk.at(-1)!.key[0], sub: chunk.map(x => x.entry) });
    }
  }
  if (!map || !directory) {
    if (rows.length) rows.push(null);
    rows.push({ label: "Structure beacons unavailable", disabled: "Reopen the menu to try again." });
  }
  if (!rows.length) rows.push({ label: word(none, "No Destination"), disabled: "No active beacons" });
  return rows;
}

/** Only hovering the submenu reads the accessible structures. The menu action
 * captures the original hull and origin, even while the directory is loading. */
export function shipCynoMenu({ store, flow }: Pilot, shipID: number, failed: (error: unknown) => void): ContextEntry[] {
  const flight = store.flight.get().status;
  if (!flight?.solarSystemID || flight.shipID !== shipID) return [];
  const source = flight.solarSystemID;
  const fit = store.fitting.get();
  const attributes = fit.activeShipID === shipID ? fit.shipAttributes : null;
  const offers = shipCynoOffers(flight, store.dogma.get().allInfo, attributes);
  if (!offers.jump) return [];
  const nameOf = (kind: "owner" | "system", id: number) => {
    const names = store.names.get().resolved;
    return resolvedName(names, kind, id, kind === "owner" ? resolvedName(names, "character", id, String(id)) : String(id));
  };
  const word: Word = (path, fallback, args = {}) => {
    const template = store.words.get().templates[path];
    return template ? plainText(formatTemplate(template, args, {
      nameOf: (kind, id) => kind === "owner" ? nameOf("owner", id) : nameOf("system", id),
    })).trim() || fallback : fallback;
  };
  async function open(how: CynoMode): Promise<Rows> {
    const [directory, map] = await Promise.all([
      flow.readCynoBeacons().catch(() => null), flow.loadStarMap().catch(() => null),
    ]);
    const current = store.flight.get().status;
    if (current?.shipID !== shipID || current.solarSystemID !== source || !current.inSpace) {
      return [{ label: "Ship or system changed", disabled: "Reopen the ship menu." }];
    }
    const choose = (destination: CynoDestination) => {
      const order: CynoOrder = { shipID, source, destination, how };
      void flow.travelToCyno(order).catch(failed);
    };
    return cynoDestinations({ source, range: attributes?.[867] ?? 0, directory, map, fleet: store.fleet.get(), nameOf, word, choose });
  }
  return actions.filter(([mode]) => offers[mode]).map(([mode, path, fallback]) => ({
    label: word(path, fallback), path,
    sub: [{ label: "Loading beacons…", disabled: "Reading the beacon directory" }],
    loadSub: () => open(mode),
  }));
}
