<script lang="ts">
  // The Location part of a market order's menu (entries.py OrderEntry.GetMenu, marketbase's order rows): what the client
  // offers on the station, structure or system that an order is in, and the windows its entries open (Save Location, Set
  // Home Station, Set Name).
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName, type NameKind } from "../store/names.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import type { BookmarkPlace } from "../bridge/locationsList.ts";
  import { hasMoonStationManagerRole } from "../bridge/moonMining.ts";
  import type { JsonValue } from "../bridge/wire.ts";
  import { avoidanceItems } from "../nav/autopilotSettings.ts";
  import { celestialRouteEntries, isDeprecatedStationType, isWaypointPlace } from "../nav/waypoints.ts";
  import type { ContextEntry } from "../play/contextMenu.ts";
  import { AVOID_WORDS, avoidEntryWords } from "./avoidLocation.ts";
  import BookmarkWindow from "./BookmarkWindow.svelte";
  import HomeStationPanel from "./HomeStationPanel.svelte";
  import NamePopup from "./NamePopup.svelte";
  import { showInfo } from "./showInfo.ts";

  let { store, flow, onShowSystem, onShowMapBrowser, onOpenStructureProfile }: {
    store: ClientStore; flow: AppFlow; onShowSystem?: (systemID: number) => void; onShowMapBrowser?: (systemID: number) => void;
    onOpenStructureProfile?: (structureID: number) => void;
  } = $props();

  // svelte-ignore state_referenced_locally
  const words = store.words, names = store.names;
  const WORDS = {
    info: ["UI/Commands/ShowInfo", "Show Info"],
    destination: ["UI/Inflight/SetDestination", "Set Destination"],
    add: ["UI/Inflight/AddWaypoint", "Add Waypoint"],
    remove: ["UI/Inflight/RemoveWaypoint", "Remove Waypoint"],
    bookmark: ["UI/Inflight/BookmarkLocation", "Save Location…"],
    map: ["UI/Commands/ShowLocationOnMap", "Show on Map"],
    mapBrowser: ["UI/Inflight/ShowInMapBrowser", "Show in Mapbrowser (Solar System)"],
    home: ["UI/Menusvc/SetHomeStation", "Set Home Station"],
    travel: ["UI/Fleet/FleetBroadcast/Commands/BroadcastTravelTo", "Broadcast: Travel To"],
    editProfile: ["UI/Commands/EditProfileForStructure", "Edit Profile for Structure"],
    setName: ["UI/Commands/SetName", "Set Name"],
    nameCaption: ["UI/Menusvc/SetName", "Set Name"],
    nameLabel: ["UI/Menusvc/TypeInNewName", "Type in new name"],
    ok: ["UI/Common/Buttons/OK", "OK"],
    cancel: ["UI/Common/Buttons/Cancel", "Cancel"],
    system: ["UI/Common/LocationTypes/SolarSystem", "Solar System"],
  } as const;
  // svelte-ignore state_referenced_locally
  flow.requestWords([...Object.values(WORDS).map(([path]) => path), ...Object.values(AVOID_WORDS)]);

  let bookmark = $state<BookmarkPlace | null>(null);
  let homeStationID = $state<number | null>(null);
  /** menuFunctions._SetStructureName's NamePopup: the structure, its fixed "<system> - " prefix and the name it starts with. */
  let naming = $state<{ readonly structureID: number; readonly prefix: string; readonly value: string } | null>(null);

  const nameOf = (kind: NameKind, id: number): string => resolvedName($names.resolved, kind, id, "");
  function word(label: string, args: Readonly<Record<string, JsonValue>> = {}): string {
    const template = $words.templates[label];
    return typeof template === "string" ? plainText(formatTemplate(template, args, { nameOf })) : "";
  }
  function entry(key: keyof typeof WORDS, run?: () => void): ContextEntry {
    const [path, fallback] = WORDS[key];
    return { path, label: word(path) || fallback, run };
  }
  function attempt(action: () => Promise<void>): void {
    void action().catch(cause => {
      if (cause?.code === "SESSION_REQUEST_RETIRED") return;
      const note = cause instanceof Error ? cause.message : String(cause);
      flow.sayDialog("CustomNotify", { type: "dict", entries: [["notify", note]] }, note);
    });
  }
  /** The place's entries, as OrderEntry.GetMenu's Location submenu has them. */
  export function entries(place: NonNullable<Awaited<ReturnType<AppFlow["marketOrderLocation"]>>>): ContextEntry[] {
    const { id, typeID, systemID } = place;
    const answer: ContextEntry[] = [];
    const flight = store.flight.get().status;
    const online = store.station.get().online;
    const here = flight?.solarSystemID ?? online?.solarSystemID ?? null;
    const waypoint = isWaypointPlace(id, place.kind === "structure");
    const route = celestialRouteEntries(id, waypoint, here, flow.waypoints.get());
    const info = typeID === null ? null : { ...entry("info", () => showInfo(place.kind === "system"
      ? { kind: "mapLocation", typeID, itemID: id } : { kind: "spaceObject", typeID, itemID: id })), info: true };
    // OrderEntry.GetMenu's Location submenu (3698585): Show Info leads for a station and a structure alike
    if (place.kind !== "system" && info) answer.push(info);
    if (route.setDestination) answer.push(entry("destination", () => flow.setDestination(id)));
    if (route.addWaypoint) answer.push(entry("add", () => flow.addWaypoint(id)));
    if (route.removeWaypoint) answer.push(entry("remove", () => flow.clearWaypoints(id)));
    const deprecated = typeID !== null && isDeprecatedStationType(typeID);
    const ownStructure = place.structure?.inSpace === true && online != null && place.structure.ownerID === online.corporationID;
    // celestialCheckers.OfferSetName: the owner corporation's Station Manager (2048) or Director (1), the structure in space
    const prefixSystem = systemID === null ? "" : resolvedName($names.resolved, "system", systemID, "");
    if (ownStructure && prefixSystem && (BigInt(online.corpRole ?? "0") & 2049n) !== 0n) {
      answer.push(entry("setName", () => {
        bookmark = null;
        homeStationID = null;
        // deployment.GetStructureNamePrefix: "<solar system> - ", put before a current name that lacks it
        const prefix = `${prefixSystem} - `;
        const current = nameOf("station", id);
        naming = { structureID: id, prefix, value: current.startsWith(prefix) ? current : prefix + current };
      }));
    }
    if (ownStructure && hasMoonStationManagerRole(online!.corpRole) && onOpenStructureProfile) {
      answer.push(entry("editProfile", () => onOpenStructureProfile(id)));
    }
    if (typeID !== null && waypoint && !deprecated && store.fleet.get().availability === "ready") {
      answer.push({
        ...entry("travel", () => attempt(() => flow.broadcastTravelToLocation(id, typeID))),
        icon: "res:/UI/Texture/classes/Fleet/Broadcast/16/travelTo.png",
      });
    }
    // A station's Save Location precedes Set Home Station in the installed menu (13897)
    if (place.kind !== "structure" && typeID !== null && !deprecated) answer.push(entry("bookmark", () => {
      homeStationID = null;
      flow.requestNames([{ kind: "type", id: typeID }]);
      bookmark = { itemID: id, name: () => place.kind === "system" ? nameOf("system", id) : nameOf("station", id), typeName: () => nameOf("type", typeID), askIfKnown: true };
    }));
    const docked = flight?.docked ?? (online?.stationID != null || online?.structureID != null);
    // celestialCheckers.OfferSetHomeStation: a station or an in-space dockable structure, never in a Triglavian system
    if (place.kind !== "system" && docked && !deprecated && !place.triglavian &&
        (place.kind !== "structure" || place.structure?.inSpace === true)) answer.push(entry("home", () => {
      bookmark = null;
      homeStationID = id;
    }));
    if (place.kind === "system" && isWaypointPlace(id)) {
      if (systemID !== null && onShowSystem) answer.push(entry("map", () => onShowSystem?.(systemID)));
      if (systemID !== null && onShowMapBrowser) {
        const [path, fallback] = WORDS.mapBrowser;
        const locationType = word("UI/Common/LocationTypes/SolarSystem") || "Solar System";
        answer.push({ path, label: word(path, { locationType }) || fallback, run: () => onShowMapBrowser?.(systemID) });
      }
      const avoided = avoidanceItems(flow.autopilotSettings()).includes(id);
      answer.push({
        path: avoided ? AVOID_WORDS.stopAvoiding : AVOID_WORDS.avoid,
        label: avoidEntryWords(avoided, id, $words.templates, (kind, key) =>
          resolvedName($names.resolved, kind, key, kind === "typeGroup" ? "Solar System" : String(key))),
        run: () => { if (avoided) flow.stopAvoidingLocation(id); else flow.avoidLocation(id); },
      });
    }
    if (place.kind === "system" && info) answer.push(info);
    return answer;
  }
</script>

{#if bookmark}
  <BookmarkWindow {store} {flow} place={bookmark} onDone={() => bookmark = null} />
{/if}
{#if homeStationID !== null}
  {#key homeStationID}
    <HomeStationPanel {store} {flow} targetStationID={homeStationID} onClose={() => homeStationID = null} />
  {/key}
{/if}
{#if naming !== null}
  {@const held = naming}
  {#key held.structureID}
    <NamePopup caption={word(WORDS.nameCaption[0]) || WORDS.nameCaption[1]}
      label={word(WORDS.nameLabel[0]) || WORDS.nameLabel[1]}
      value={held.value} prefix={held.prefix} maxLength={32 + held.prefix.length}
      refusal={null} okWord={word("UI/Common/Buttons/OK")} cancelWord={word("UI/Common/Buttons/Cancel")}
      onok={(text) => {
        // _SetStructureName._CheckLen: at least MIN_STRUCTURE_NAME_LEN (3) after the prefix, refused with CharNameTooShort
        if (text.length - held.prefix.length < 3) {
          flow.sayDialog("CharNameTooShort", { type: "dict", entries: [] }, "The name is too short.");
          return;
        }
        const structureID = held.structureID;
        naming = null;
        attempt(async () => { await flow.renameStructure(structureID, text); });
      }}
      oncancel={() => (naming = null)} />
  {/key}
{/if}
