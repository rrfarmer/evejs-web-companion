<script lang="ts">
  import { onDestroy } from "svelte";
  import type { StarMapData, SystemObjectRow } from "../app/api.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { intToRoman, type BookmarkPlace } from "../bridge/locationsList.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import { celestialRouteEntries, isDeprecatedStationType } from "../nav/waypoints.ts";
  import { showInfo } from "./showInfo.ts";
  import { mapBrowserConnections, type MapBrowserConnection } from "./mapBrowserConnections.ts";
  import { solarGeometry } from "./mapBrowserSolarGeometry.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import BookmarkWindow from "./BookmarkWindow.svelte";
  import HomeStationPanel from "./HomeStationPanel.svelte";
  import { mapLocationMenu, mapLocationMenuWords } from "./mapLocationMenu.ts";
  import { notify } from "./notices.ts";

  let { store, flow, request, onClose, onShowLocation, onShowSystemInBrowser, viewingPlanetID, onViewPlanet, onLeavePlanet }: {
    store: ClientStore; flow: AppFlow; request: { systemID: number };
    onClose: () => void; onShowLocation: (locationID: number) => void;
    onShowSystemInBrowser: (systemID: number) => void;
    viewingPlanetID: number | null; onViewPlanet: (planetID: number) => void; onLeavePlanet: () => void;
  } = $props();
  const names = $derived(store.names);
  const words = $derived(store.words);
  const auth = $derived(store.session);
  const labelBase = "UI/Map/MapBrowser/";
  const universeLabel = "UI/Common/LocationTypes/Universe";
  const showAbstractLabel = "UI/Map/Map2D/menuShowAbstract";
  const showPhysicalLabel = "UI/Map/Map2D/menuShowNonAbstract";
  const cannotShiftSelect = "UI/Map/MapBrowser/CannotShiftSelect";
  const celestialWords = {
    location: ["UI/Map/Map2D/menuLocationEntry", "{locationName} {groupName}"],
    info: ["UI/Commands/ShowInfo", "Show Info"],
    destination: ["UI/Inflight/SetDestination", "Set Destination"],
    waypoint: ["UI/Inflight/AddWaypoint", "Add Waypoint"],
    removeWaypoint: ["UI/Inflight/RemoveWaypoint", "Remove Waypoint"],
    travelTo: ["UI/Fleet/FleetBroadcast/Commands/BroadcastTravelTo", "Broadcast: Travel to"],
    saveLocation: ["UI/Inflight/BookmarkLocation", "Save Location..."],
    bookmarkLabel: ["UI/PeopleAndPlaces/NewBookmarkLocationLabel", "{loc} ({group})"],
    home: ["UI/Menusvc/SetHomeStation", "Set Home Station"],
    viewPlanet: ["UI/PI/Common/ViewInPlanetMode", "View in Planet Mode"],
    leavePlanet: ["UI/PI/Common/ExitPlanetMode", "Exit Planet Mode"],
  } as const;
  const celestialGroupNames: Readonly<Record<number, string>> = { 7: "Planet", 8: "Moon", 9: "Asteroid Belt", 10: "Stargate", 15: "Station" };
  const celestialNameWords: Readonly<Record<number, readonly [string, string]>> = {
    7: ["UI/Locations/LocationPlanetFormatter", "{[location]solarSystemID.rawName} {romanCelestialIndex}"],
    8: ["UI/Locations/LocationMoonFormatter", "{[location]solarSystemID.rawName} {romanCelestialIndex} - Moon {orbitIndex}"],
    9: ["UI/Locations/LocationAsteroidBeltFormatter", "{[location]solarSystemID.rawName} {romanCelestialIndex} - Asteroid Belt {orbitIndex}"],
  };
  const sectionLabels = ["ListRegions", "ListConstellations", "ListSolarSystems", "ListCelestials"] as const;
  type Point = { id: number; name: string; x: number; y?: number; z: number; typeID: number; station?: boolean;
    groupID?: number | null; orbitID?: number | null };
  let data = $state.raw<StarMapData | null>(null);
  let objects = $state.raw<readonly SystemObjectRow[]>([]);
  let selection = $state<readonly number[]>([]);
  let shownList = $state<number | null>(null);
  let bookmark = $state.raw<BookmarkPlace | null>(null);
  let homeStationID = $state<number | null>(null);
  let error = $state(false);
  let solarPlotWidth = $state(0);
  let alignment = $state<"left" | "right">("right");
  let abstract = $state(false);
  const mapMenu = new ContextMenu();
  onDestroy(() => mapMenu.close());
  const alignmentPreference = $derived(`evejs.user.${$auth.accountID ?? "local"}.mapbrowseralign`);
  const abstractPreference = $derived(`evejs.user.${$auth.accountID ?? "local"}.solarsystemmapabstract`);
  const label = (key: string, fallback: string, name = "") =>
    plainText(formatTemplate($words.templates[key] ?? fallback, { name }, { nameOf: () => name }));

  function showInWorldMap(id: number) {
    if ((id >= 11_000_000 && id < 12_000_000) || (id >= 21_000_000 && id < 22_000_000) ||
        (id >= 31_000_000 && id < 32_000_000)) {
      const char = store.character.get().selectedCharacterID;
      flow.sayDialog("MapShowWormholeSpaceInfo", { type: "dict", entries: [["char", char]] },
        "Your current location does not translate to known coordinates in your local NEOCOM database.");
      return;
    }
    onShowLocation(id);
  }

  $effect(() => {
    let current = true;
    error = false;
    void flow.loadStarMap().then(result => {
      if (current) { data = result; error = result.systems.length === 0; }
    }).catch(() => { if (current) error = true; });
    flow.requestWords([...mapLocationMenuWords, ...Object.values(celestialWords).map(([path]) => path),
      ...Object.values(celestialNameWords).map(([path]) => path), universeLabel, showAbstractLabel, showPhysicalLabel, cannotShiftSelect,
      "UI/Neocom/ClearAllAutopilotWaypoints", "UI/Locations/ShowNearestLocation", "UI/Locations/ShowSystemSovereignty", ...surroundingSystemWords, ...["MapBrowser", "CloseMapBrowser", "ShowInWorldMap", "AlignLeft", "AlignRight",
      "NameRegion", "NameConstellation", "NameSolarSystem", ...sectionLabels].map(key => labelBase + key)]);
    return () => { current = false; };
  });
  $effect(() => {
    const key = alignmentPreference;
    try { alignment = localStorage.getItem(key) === "left" ? "left" : "right"; }
    catch { alignment = "right"; }
  });
  $effect(() => {
    const key = abstractPreference;
    try { abstract = localStorage.getItem(key) === "1"; }
    catch { abstract = false; }
  });
  $effect(() => {
    const system = data?.systems.find(row => row[0] === request.systemID);
    selection = system ? [system[5], system[6], system[0]] : [];
    shownList = null;
  });
  $effect(() => {
    const selectedSystem = selection[2];
    let current = true;
    objects = [];
    if (selectedSystem !== undefined) void flow.mapSystemObjects(selectedSystem, true).then(result => {
      if (!current) return;
      objects = result.objects;
      flow.requestNames(result.objects.map(row => row.itemID >= 60_000_000 && row.itemID < 64_000_000
        ? { kind: "station", id: row.itemID } : { kind: "type", id: row.typeID }));
      flow.requestNames([...new Set(result.objects.map(row => row.typeID))].map(id => ({ kind: "typeGroup", id })));
    }).catch(() => {});
    return () => { current = false; };
  });

  const region = $derived(data?.regions?.find(row => row[0] === selection[0]));
  const constellation = $derived(data?.constellations?.find(row => row[0] === selection[1]));
  const system = $derived(data?.systems.find(row => row[0] === selection[2]));
  const connections = $derived(data ? mapBrowserConnections(data) : null);
  const regionPoints = $derived((data?.regions ?? []).map(([id, x, , z, name]) => ({ id, x, z, name, typeID: 3 as const })));
  const constellationPoints = $derived((data?.constellations ?? []).map(([id, x, , z, name, region]) => ({ id, x, z, name, typeID: 4 as const, region })));
  const systemPoints = $derived((data?.systems ?? []).map(([id, x, , z, , , constellation, name]) => ({ id, x, z, name: name ?? String(id), typeID: 5 as const, constellation })));
  const panels = $derived.by(() => {
    const result: { name: string; title: string; id: number; selected?: number; points: Point[];
      edges?: ReadonlyMap<string, MapBrowserConnection>; neighbors?: readonly Point[] }[] = [];
    if (!data) return result;
    result.push({
      name: label(universeLabel, "Universe"), title: label(labelBase + sectionLabels[0], "List Regions"),
      id: 9, selected: selection[0], points: regionPoints,
      edges: connections?.universe,
    });
    if (region) result.push({
      name: label(labelBase + "NameRegion", "Region: {name}", region[4]),
      title: label(labelBase + sectionLabels[1], "List Constellations", region[4]), id: region[0], selected: selection[1],
      points: constellationPoints.filter(point => point.region === region[0]),
      edges: connections?.regions.get(region[0]), neighbors: constellationPoints,
    });
    if (constellation) result.push({
      name: label(labelBase + "NameConstellation", "Constellation: {name}", constellation[4]),
      title: label(labelBase + sectionLabels[2], "List Solar Systems", constellation[4]), id: constellation[0], selected: selection[2],
      points: systemPoints.filter(point => point.constellation === constellation[0]),
      edges: connections?.constellations.get(constellation[0]), neighbors: systemPoints,
    });
    if (system) {
      const name = system[7] ?? String(system[0]);
      const points = objects.flatMap(row => {
        if (!row.position) return [];
        const station = row.itemID >= 60_000_000 && row.itemID < 64_000_000;
        return [{ id: row.itemID, typeID: row.typeID, name: celestialName(row, system[0], name, station),
          station, groupID: row.groupID, orbitID: row.orbitID,
          x: row.position[0], y: row.position[1], z: row.position[2] }];
      });
      result.push({ name: label(labelBase + "NameSolarSystem", "Solar System: {name}", name),
        title: label(labelBase + sectionLabels[3], "List Celestials", name), id: system[0], points });
    }
    return result;
  });

  function celestialName(row: SystemObjectRow, solarSystemID: number, systemName: string, station: boolean): string {
    if (row.name) return row.name;
    if (station) return resolvedName($names.resolved, "station", row.itemID, String(row.itemID));
    const typeName = resolvedName($names.resolved, "type", row.typeID, celestialGroupNames[row.groupID ?? 0] ?? String(row.itemID));
    if (row.groupID === 10 && row.destinationID) return data?.systems.find(other => other[0] === row.destinationID)?.[7] ?? typeName;
    const formatter = celestialNameWords[row.groupID ?? 0];
    if (!formatter || !row.celestialIndex || row.celestialIndex >= 40) return typeName;
    const [path, fallback] = formatter;
    return plainText(formatTemplate($words.templates[path] ?? fallback, { solarSystemID, typeID: row.typeID,
      romanCelestialIndex: intToRoman(row.celestialIndex), orbitIndex: row.orbitIndex ?? 0 },
      { nameOf: (_, id) => id === solarSystemID ? systemName : typeName }));
  }

  function project(points: readonly Point[], edges?: ReadonlyMap<string, MapBrowserConnection>, neighbors?: readonly Point[]) {
    if (points.length === 0) return { points: [], lines: [] };
    const xs = points.map(point => point.x), zs = points.map(point => point.z);
    const left = Math.min(...xs), right = Math.max(...xs), bottom = Math.min(...zs), top = Math.max(...zs);
    const range = Math.max(right - left, top - bottom, 1);
    const position = (point: Point, outside = false) => ({ ...point, outside,
      left: 50 + 76 * (point.x - (right + left) / 2) / range,
      top: 54 - 76 * (point.z - (top + bottom) / 2) / range,
    });
    const projected = new Map(points.map(point => [point.id, position(point)]));
    const lines = [];
    for (const [from, to, group] of edges?.values() ?? []) {
      for (const id of [from, to]) {
        if (projected.has(id)) continue;
        const point = neighbors?.find(row => row.id === id);
        if (point) projected.set(id, position(point, true));
      }
      const a = projected.get(from), b = projected.get(to);
      if (a && b) lines.push({ a, b, group });
    }
    return { points: [...projected.values()], lines };
  }
  function trackSolarWidth(node: HTMLElement, solar: boolean) {
    if (!solar) return;
    const measure = () => { solarPlotWidth = node.clientWidth; };
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    measure();
    return { destroy: () => observer.disconnect() };
  }
  function select(index: number, point: Point, shiftKey: boolean): void {
    if (index === 0) selection = [point.id];
    else if (index === 1) {
      const parent = constellationPoints.find(row => row.id === point.id);
      if (parent) selection = [parent.region, point.id];
    } else if (index === 2) {
      const parent = data?.systems.find(row => row[0] === point.id);
      if (parent) {
        selection = [parent[5], parent[6], point.id];
        if (shiftKey) {
          const info = label(cannotShiftSelect, "You cannot Shift-select solar systems.");
          flow.sayDialog("CustomInfo", { info }, info);
        }
      }
    }
    else showInfo({ kind: "spaceObject", itemID: point.id, typeID: point.typeID });
    shownList = null;
  }
  function celestialEntry(key: keyof typeof celestialWords, args?: Record<string, string | number>, name = ""): ContextEntry {
    const [path, fallback] = celestialWords[key];
    return { path, label: plainText(formatTemplate($words.templates[path] ?? fallback, args ?? {}, { nameOf: () => name })) };
  }
  function celestialGroupName(point: Point): string {
    return resolvedName($names.resolved, "typeGroup", point.typeID, celestialGroupNames[point.groupID ?? 0] ?? "");
  }
  function celestialMenu(point: Point, here: number | null): (ContextEntry | null)[] {
    const entries: (ContextEntry | null)[] = [{ ...celestialEntry("info"), info: true, run: () => select(3, point, false) }];
    const isStation = point.station && !isDeprecatedStationType(point.typeID);
    const eligibleStation = isStation && selection[0] !== 10_000_070;
    if (eligibleStation) {
      const route = celestialRouteEntries(point.id, true, here, flow.waypoints.get());
      if (route.setDestination) entries.push({ ...celestialEntry("destination"), run: () => flow.setDestination(point.id) });
      if (route.addWaypoint) entries.push({ ...celestialEntry("waypoint"), run: () => flow.addWaypoint(point.id) });
      if (route.removeWaypoint) entries.push({ ...celestialEntry("removeWaypoint"), run: () => flow.clearWaypoints(point.id) });
    }
    if (!point.station || isStation) entries.push(null, {
      ...celestialEntry("saveLocation"), run: () => {
        const typeName = () => celestialGroupName(point);
        bookmark = { itemID: point.id, askIfKnown: true, typeName,
          name: () => celestialEntry("bookmarkLabel", { loc: point.id, group: typeName() }, point.name).label };
      },
    });
    if (isStation && store.fleet.get().availability === "ready") {
      const travel = celestialEntry("travelTo");
      entries.push({
        ...travel, icon: "res:/UI/Texture/classes/Fleet/Broadcast/16/travelTo.png",
        run: () => {
          void flow.broadcastTravelToLocation(point.id, point.typeID).catch(cause => {
            if (cause?.code !== "SESSION_REQUEST_RETIRED") notify({ kind: "danger", title: travel.label, detail: String(cause) });
          });
        },
      });
    }
    if (eligibleStation) entries.push({ ...celestialEntry("home"), run: () => { homeStationID = point.id; } });
    if (point.groupID === 7) entries.push(viewingPlanetID === point.id
      ? { ...celestialEntry("leavePlanet"), run: onLeavePlanet }
      : { ...celestialEntry("viewPlanet"), run: () => onViewPlanet(point.id) });
    return entries;
  }
  function layoutEntry(): ContextEntry {
    const path = abstract ? showPhysicalLabel : showAbstractLabel;
    return { path, label: label(path, abstract ? "Show Physical Layout" : "Show Abstract Layout"), run: () => {
      abstract = !abstract;
      try { localStorage.setItem(abstractPreference, abstract ? "1" : "0"); } catch { /* The open map still changes. */ }
    } };
  }
  /**
   * ListSurroundingsBtn.GetMenu (listSurroundingsBtn.py 153 to 250) for the universe, a region or a constellation level:
   * its items by name (lowercased), past 25 in groups of 25 each under its "first...last" letters (and nothing more),
   * else the first 30, each its location menu; then a line, Clear All Autopilot Waypoints while there are waypoints, a
   * line, and the location info panel's Show Nearest Location and Show System Sovereignty (character settings, on by
   * default). Natively (docked-mapbrowser-surroundings.py, 14515) The Forge listed 13 constellations and the two checkboxes.
   */
  const surroundingWords = ["UI/Neocom/ClearAllAutopilotWaypoints", "UI/Locations/ShowNearestLocation", "UI/Locations/ShowSystemSovereignty"];
  function surroundingsSetting(name: string): string {
    return `evejs.char.${store.station.get().online?.characterID ?? "local"}.${name}`;
  }
  function surroundingsChecked(name: string): boolean {
    try { return localStorage.getItem(surroundingsSetting(name)) !== "0"; } catch { return true; }
  }
  /** The tail of every level's menu: a line, Clear All Autopilot Waypoints while there are waypoints, a line, and the checkboxes. */
  function surroundingsTail(): (ContextEntry | null)[] {
    const entries: (ContextEntry | null)[] = [null];
    if (flow.waypoints.get().length) {
      entries.push({ path: surroundingWords[0], label: label(surroundingWords[0]!, "Clear All Waypoints"), run: () => flow.clearWaypoints() });
    }
    entries.push(null);
    for (const [path, name, fallback] of [[surroundingWords[1]!, "SystemInfoShowNearest", "Show Nearest Location"],
      [surroundingWords[2]!, "SystemInfoShowSovereignty", "Show System Sovereignty"]] as const) {
      const on = surroundingsChecked(name);
      entries.push({ path, label: label(path, fallback), checkbox: true, checked: on, run: () => {
        try { localStorage.setItem(surroundingsSetting(name), on ? "0" : "1"); } catch { /* not kept */ }
      } });
    }
    return entries;
  }
  const surroundingGroups: readonly (readonly [number, string, string])[] = [[9, "UI/Common/LocationTypes/AsteroidBelts", "Asteroid Belts"],
    [7, "UI/Common/LocationTypes/Planets", "Planets"], [10, "UI/Common/LocationTypes/Stargates", "Stargates"], [15, "UI/Common/LocationTypes/Stations", "Stations"]];
  const planetTypeWords: Readonly<Record<number, readonly [string, string]>> = { 2016: ["UI/PI/PlanetType/Barren", "Barren"], 2017: ["UI/PI/PlanetType/Storm", "Storm"],
    2015: ["UI/PI/PlanetType/Lava", "Lava"], 73911: ["UI/PI/PlanetType/Scorched", "Scorched"], 30889: ["UI/PI/PlanetType/Shattered", "Shattered"],
    11: ["UI/PI/PlanetType/Temperate", "Temperate"], 12: ["UI/PI/PlanetType/Ice", "Ice"], 13: ["UI/PI/PlanetType/Gas", "Gas"],
    2014: ["UI/PI/PlanetType/Oceanic", "Oceanic"], 2063: ["UI/PI/PlanetType/Plasma", "Plasma"] };
  const surroundingSystemWords = [...surroundingGroups.map(([, path]) => path), ...Object.values(planetTypeWords).map(([path]) => path),
    "UI/Locations/LocationMoonLong", "UI/Locations/LocationMoonShort"];
  /**
   * The solar system level (groupByType): Show Info on the system, then its Asteroid Belts, Planets, Stargates and Stations
   * (each a group with things, by its label), each thing by its celestial and orbit index then name (ExpandTypeMenu) under
   * _GetEntryName - a planet "<name> (<its type>)", a station's moon in its short form, the home station in CRYO_BLUE -
   * with its celestial menu under it (a station by its planet then its name: its map item has no orbit index - natively
   * Jita IV's M10 and M11 before M4); then the tail. Natively docked at Jita (14516): Show Info, Planets, Stargates,
   * Stations, the lines and the checkboxes. (Structures, anomalies, bookmarks, missions, operations, contracts and
   * mercenary dens come from in-space data this map has not.)
   */
  function systemSurroundings(panel: (typeof panels)[number]): (ContextEntry | null)[] {
    const flight = store.flight.get().status, online = store.station.get().online;
    const here = flight?.solarSystemID ?? online?.solarSystemID ?? null;
    const groupOf = (point: Point) => (point.station ? 15 : point.groupID ?? 0);
    const rowOf = (id: number) => objects.find(row => row.itemID === id) ?? null;
    const entryName = (point: Point): string => {
      const group = groupOf(point);
      if (group === 7) { const t = planetTypeWords[point.typeID]; return t ? `${point.name} (${label(t[0], t[1])})` : point.name; }
      if (group === 15) {
        const long = label("UI/Locations/LocationMoonLong", "Moon") + " ", short = label("UI/Locations/LocationMoonShort", "M");
        return point.name.split(long).join(short).split(long.toLowerCase()).join(short.toLowerCase());
      }
      return point.name || "no name!";
    };
    const typeMenu = (list: readonly Point[]): ContextEntry[] => list
      .map(point => { const row = rowOf(point.id); return { point, name: entryName(point), at: [row?.celestialIndex ?? 0, groupOf(point) === 15 ? 0 : row?.orbitIndex ?? 0] as const }; })
      .sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1] || a.name.toLowerCase().localeCompare(b.name.toLowerCase()))
      .map(({ point, name }) => ({ label: name, ...(point.station && point.id === homeStationID ? { color: "#58A7BF" } : {}), sub: celestialMenu(point, here) }));
    const entries: (ContextEntry | null)[] = [{ ...celestialEntry("info"), info: true, run: () => showInfo({ kind: "mapLocation", typeID: 5, itemID: panel.id }) }];
    const groups = surroundingGroups.map(([group, path, fallback]) => ({ label: label(path, fallback), list: panel.points.filter(point => groupOf(point) === group) }))
      .filter(group => group.list.length).sort((a, b) => a.label.localeCompare(b.label));
    for (const group of groups) entries.push({ label: group.label, sub: typeMenu(group.list) });
    return [...entries, ...surroundingsTail()];
  }
  function surroundingsMenu(index: number): (ContextEntry | null)[] {
    const panel = panels[index];
    if (!panel) return [];
    if (index === 3) return systemSurroundings(panel);
    const items = [...panel.points].sort((a, b) => {
      const x = a.name.toLowerCase(), y = b.name.toLowerCase();
      return x < y ? -1 : x > y ? 1 : 0;
    });
    const itemEntry = (point: (typeof items)[number]): ContextEntry => ({
      label: point.name || "no name!",
      sub: mapLocationMenu(store, flow, point.id, () => point.name, place => { bookmark = place; }, showInWorldMap, () => {
        if (point.typeID === 5) onShowSystemInBrowser(point.id);
        else if (point.typeID === 4 && selection[1] !== point.id) select(1, point, false);
      }, point.typeID as 3 | 4 | 5),
    });
    if (items.length > 25) {
      const groups: ContextEntry[] = [];
      for (let i = 0; i < items.length; i += 25) {
        const group = items.slice(i, i + 25);
        const letter = (name: string) => plainText(name).charAt(0) || "???";
        groups.push({ label: `${letter(group[0]!.name)}...${letter(group[group.length - 1]!.name)}`, sub: group.map(itemEntry) });
      }
      return groups;
    }
    return [...items.slice(0, 30).map(itemEntry), ...surroundingsTail()];
  }
  function openSurroundings(index: number, target: HTMLElement): void {
    const bounds = target.getBoundingClientRect();
    mapMenu.open(bounds.left, bounds.bottom, surroundingsMenu(index));
  }
  function openMapMenu(event: MouseEvent | KeyboardEvent): void {
    const target = event.target;
    if (!(target instanceof HTMLElement) || target.closest(".map-browser-choices")) return;
    // (the level's name label: its GetMenu the list button's - listbtn.GetMenu = listicon.GetMenu)
    const listButton = target.closest<HTMLElement>(".map-browser-list");
    const listIndex = listButton ? Number(listButton.dataset.level) : NaN;
    if (listButton && listIndex >= 0) { event.preventDefault(); openSurroundings(listIndex, listButton); return; }
    const bounds = target.getBoundingClientRect();
    const pointer = event instanceof MouseEvent && (event.clientX !== 0 || event.clientY !== 0);
    const x = pointer ? event.clientX : bounds.left;
    const y = pointer ? event.clientY : bounds.bottom;
    const marker = target.closest<HTMLElement>(".map-browser-point");
    const plot = target.closest<HTMLElement>(".map-browser-plot.solar");
    const flight = store.flight.get().status;
    const online = store.station.get().online;
    if (plot && (flight?.docked ?? ((online?.stationID ?? online?.structureID) != null))) {
      const points = panels[3]?.points ?? [];
      const picked = pointer ? [...plot.querySelectorAll<HTMLElement>("[data-map-item]")].filter(node => {
        const box = node.getBoundingClientRect();
        return Math.abs(box.left + box.width / 2 - x) <= 5 && Math.abs(box.top + box.height / 2 - y) <= 5;
      }) : marker ? [marker] : [];
      const hits = picked.flatMap(node => {
        const point = points.find(point => point.id === Number(node.dataset.mapItem));
        return point && point.groupID !== 6 ? [point] : [];
      });
      if (hits.length) {
        const here = flight?.solarSystemID ?? online?.solarSystemID ?? null;
        const entries = hits.length === 1 ? celestialMenu(hits[0]!, here) : hits.map(point => {
          const group = celestialGroupName(point);
          return { ...celestialEntry("location", { locationName: point.name,
            groupName: point.name.toLowerCase().includes(group.toLowerCase()) ? "" : group }), sub: celestialMenu(point, here) };
        }).sort((a, b) => a.label.localeCompare(b.label));
        event.preventDefault();
        mapMenu.open(x, y, [...entries, null, layoutEntry()]);
        return;
      }
    }
    if (marker && !plot) {
      const id = Number(marker.dataset.mapItem);
      const point = regionPoints.find(point => point.id === id)
        ?? constellationPoints.find(point => point.id === id) ?? systemPoints.find(point => point.id === id);
      if (!point) return;
      event.preventDefault();
      mapMenu.open(x, y, mapLocationMenu(store, flow, point.id, () => point.name, place => { bookmark = place; },
        showInWorldMap, () => {
          if (point.typeID === 5) onShowSystemInBrowser(point.id);
          else if (point.typeID === 4 && selection[1] !== point.id) select(1, point, false);
        }, point.typeID));
      return;
    }
    event.preventDefault();
    const next = alignment === "left" ? "right" : "left";
    const path = labelBase + (next === "left" ? "AlignLeft" : "AlignRight");
    const entries: (ContextEntry | null)[] = [{
      path, label: label(path, next === "left" ? "Align Left" : "Align Right"),
      run: () => {
        alignment = next;
        try { localStorage.setItem(alignmentPreference, next); } catch { /* The open panel still moves. */ }
      },
    }];
    if (target.closest(".map-browser-panel")?.querySelector(".solar")) {
      entries.push(null, layoutEntry());
    }
    mapMenu.open(x, y, entries);
  }
  function alignmentEvents(element: HTMLElement) {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) openMapMenu(event);
    };
    element.addEventListener("contextmenu", openMapMenu);
    element.addEventListener("keydown", onKey);
    return { destroy: () => {
      element.removeEventListener("contextmenu", openMapMenu);
      element.removeEventListener("keydown", onKey);
    } };
  }
</script>

<aside class="map-browser" class:left={alignment === "left"} aria-label={label(labelBase + "MapBrowser", "Map Browser")}
  use:alignmentEvents>
  <button class="map-browser-close" type="button" aria-label={label(labelBase + "CloseMapBrowser", "Close Map Browser")}
    title={label(labelBase + "CloseMapBrowser", "Close Map Browser")} onclick={onClose}>×</button>
  {#if error}<p role="status">Map data unavailable.</p>
  {:else if !data}<p role="status">Loading map…</p>
  {:else}
    {#each panels as panel, index (panel.id)}
      {@const solar = index === 3 ? solarGeometry(panel.points, solarPlotWidth, abstract) : null}
      {@const chart = project(panel.points, panel.edges, panel.neighbors)}
      <section class="map-browser-panel" aria-label={panel.name} data-location={panel.id}>
        <button class="map-browser-list" type="button" title={panel.title} data-level={index} aria-haspopup="menu"
          onclick={event => openSurroundings(index, event.currentTarget)}>{panel.name}</button>
        <button class="map-browser-world" type="button" title={label(labelBase + "ShowInWorldMap", "Show in world map")}
          aria-label={label(labelBase + "ShowInWorldMap", "Show in world map")} onclick={() => showInWorldMap(panel.id)}>
          <img src={clientTexture("res:/UI/Texture/Shared/arrowLeft.png")} alt="" />
        </button>
        <div class="map-browser-plot" class:solar={solar !== null} use:trackSolarWidth={index === 3}>
          {#if chart.lines.length}
            <svg class="map-browser-links" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              {#each chart.lines as { a, b, group } (`${a.id}:${b.id}`)}
                <line x1={a.left} y1={a.top} x2={b.left} y2={b.top} data-from={a.id} data-to={b.id} data-group={group}
                  vector-effect="non-scaling-stroke" />
              {/each}
            </svg>
          {/if}
          {#each solar?.orbits ?? [] as orbit (orbit.id)}
            <div class="map-browser-orbit" data-orbit={orbit.id} style:width={`${orbit.diameter}%`} aria-hidden="true"></div>
          {/each}
          {#each solar?.points ?? chart.points as point (point.id)}
            <button type="button" class="map-browser-point" class:selected={panel.selected === point.id} class:station={point.station} class:sun={point.groupID === 6}
              class:outside={"outside" in point && point.outside}
              class:satellite={"planetID" in point && point.planetID !== undefined}
              style:left={`${point.left}%`} style:top={`${point.top}%`} title={point.name} aria-label={point.name}
              aria-pressed={index < 3 ? panel.selected === point.id : undefined} data-map-item={point.id}
              onclick={event => select(index, point, event.shiftKey)}></button>
          {/each}
        </div>
        {#if shownList === index}
          <ul class="map-browser-choices">
            {#each [...panel.points].sort((a, b) => a.name.localeCompare(b.name)) as point (point.id)}
              <li><button type="button" onclick={event => select(index, point, event.shiftKey)}>{point.name}</button></li>
            {/each}
          </ul>
        {/if}
      </section>
    {/each}
  {/if}
</aside>

{#if bookmark}
  {#key bookmark.itemID}<BookmarkWindow {store} {flow} place={bookmark} onDone={() => { bookmark = null; }} />{/key}
{/if}
{#if homeStationID !== null}
  {#key homeStationID}<HomeStationPanel {store} {flow} targetStationID={homeStationID} onClose={() => { homeStationID = null; }} />{/key}
{/if}

<style>
  .map-browser { position: fixed; inset: 0 0 0 auto; width: min(calc(25dvh + 5px), 90vw); z-index: 18;
    box-sizing: border-box; overflow: auto; background: #101619ee; color: var(--color-text, white); border-inline-start: 1px solid #ffffff35; }
  .map-browser.left { inset: 0 auto 0 44px; border-inline-start: 0; border-inline-end: 1px solid #ffffff35; }
  .map-browser-panel { height: 25dvh; position: relative; box-sizing: border-box; border-bottom: 1px solid #ffffff30; overflow: hidden; }
  .map-browser-plot { position: absolute; inset: 1.5rem 0 0; background: radial-gradient(ellipse at center, #33586555, #0c171c55 65%, transparent); }
  .map-browser-plot.solar { inset: 0 0 auto; aspect-ratio: 1; }
  .map-browser-links { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .map-browser-links line { stroke-width: 1; stroke: #7fb77f; }
  .map-browser-links line[data-group="1"] { stroke: #7c9bc5; }
  .map-browser-links line[data-group="2"] { stroke: #ba8679; }
  .map-browser-orbit { position: absolute; left: 50%; top: 50%; aspect-ratio: 1; box-sizing: border-box;
    border: 1px solid #a7b7c370; border-radius: 50%; transform: translate(-50%, -50%); pointer-events: none; }
  .map-browser-close, .map-browser-list, .map-browser-world { position: absolute; z-index: 2; background: #101619; border: 1px solid #ffffff30; }
  .map-browser-close { right: 4px; top: 4px; z-index: 4; }
  .map-browser-list { left: 4px; top: 4px; max-width: calc(100% - 48px); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .map-browser-world { left: 2px; bottom: 2px; width: 16px; height: 16px; min-height: 0; padding: 0; border: 0;
    background: transparent; opacity: 0.5; }
  .map-browser-world img { display: block; width: 100%; height: 100%; }
  .map-browser-world:hover, .map-browser-world:focus-visible { opacity: 1; }
  .map-browser-point { position: absolute; padding: 0; min-height: 0; width: 7px; height: 7px; border: 1px solid #d6e6eb;
    background: #82b4bc; border-radius: 50%; transform: translate(-50%, -50%); }
  .map-browser-point.station { border-radius: 0; background: #af995c; }
  .map-browser-point.satellite { width: 4px; height: 4px; }
  .map-browser-point.outside { width: 4px; height: 4px; opacity: 0.75; }
  .map-browser-point.sun { background: #fff0c4; border-color: #fff5d8; box-shadow: 0 0 6px #f4cd8266; }
  .map-browser-point.selected, .map-browser-point:focus-visible, .map-browser-point:hover {
    background: #ffce57; border-color: #fff3b4; box-shadow: 0 0 0 3px #efb33b63; z-index: 1;
  }
  .map-browser-choices { position: absolute; inset: 2rem 4px 0; z-index: 3; background: #101619f8; margin: 0; padding: 4px;
    list-style: none; overflow: auto; }
  .map-browser-choices button { width: 100%; text-align: left; background: transparent; border: 0; }
</style>
