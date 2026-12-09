<script lang="ts">
  import { getContext, onDestroy } from "svelte";
  // A mission's page as the client's job board shows it (jobboard features/agent_missions/page.AgentMissionPage over
  // bridge/missionPage.ts): the title and state, Start Conversation and Close, the time left, the important-mission
  // warning, the agent's and corporation's cards, the briefing, the objectives, collateral, granted items, the rewards
  // and the bonus (its timer), the reduced-rewards banner, the extra information. Shows store.agents.missionPage
  // (flow.openMissionDetails); in the Agents & Missions window (the journal's Read Details) and in the job board window
  // (an agent mission's card), where it has the board's Back.
  import { isSessionLost } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow, SeparateMissionDetails } from "../app/flow.ts";
  import { openAgentMissionJob, openEpicArcJob, openJobBoardBrowse } from "./jobBoardRequests.ts";
  import { loadContentTags } from "../app/api.ts";
  import { PRIMARY_MISSION_FEATURE_TAGS, sortContentTags } from "../bridge/jobBoardTags.ts";
  import { fleetMissionLink, FLEET_MISSION_DRAG_HINT, FLEET_MISSION_LINK_LABEL } from "../bridge/fleetMissionLink.ts";
  import { resolvedName, type NameRef } from "../store/names.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { securityStatusColor, shownSecurity } from "../bridge/systemSecurity.ts";
  import { missionItemName, missionItemNameRefs } from "../bridge/journalMission.ts";
  import type { MissionMessage } from "../bridge/missionObjectives.ts";
  import { questionMarkup, questionText, wordsNameRefs, type ClientWording } from "../bridge/questions.ts";
  import { sessionPlace } from "../bridge/sessionPlace.ts";
  import { locationClipboardText, objectiveSystemIDs, type PlaceRun } from "../bridge/locationWrapper.ts";
  import type { BookmarkPlace } from "../bridge/locationsList.ts";
  import { isStation } from "../bridge/placeChanges.ts";
  import { missionBookmarkSystem } from "../bridge/showInfoLink.ts";
  import { celestialRouteEntries, isDeprecatedStationType, isWaypointPlace } from "../nav/waypoints.ts";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import { PAGE_WORD_LABELS, missionPage, pageAgentToLocate, pageMessageIDs, pageNameRefs, pageSystemIDs, type MissionPage, type MissionPageInput, type PagePanel, type PageRewards, type PageSteps, type StepState } from "../bridge/missionPage.ts";
  import { filetimeOf } from "../bridge/journalWords.ts";
  import { showInfo } from "./showInfo.ts";
  import LabelText from "./LabelText.svelte";
  import { LINK_WORDS, missionLinkFollower, startLinkDrag } from "./linkFollowers.ts";
  import BookmarkWindow from "./BookmarkWindow.svelte";
  import HomeStationPanel from "./HomeStationPanel.svelte";
  import { mapLocationMenu, mapLocationMenuWords } from "./mapLocationMenu.ts";
  import OwnerPicture from "./OwnerPicture.svelte";
  import { portraitDefaultPath, portraitUrl } from "./ownerImages.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import { labelEscaped } from "../bridge/labelMarkup.ts";
  import type { ContactScope } from "../bridge/contacts.ts";
  import type { ContactAction } from "./contactAction.ts";
  import ContactActionDialog from "./ContactActionDialog.svelte";
  import { agentMissionTrackable, isAgentMissionTracked, toggleTrackedAgentMission, trackedJobsChanged } from "./jobTracking.ts";

  let { store, flow, onBack, details, onShowSystem, onShowMapBrowser }: {
    store: ClientStore; flow: AppFlow; onBack?: () => void; details?: SeparateMissionDetails;
    onShowSystem?: (id: number) => void; onShowMapBrowser?: (id: number) => void;
  } = $props();
  // svelte-ignore state_referenced_locally
  const agents = store.agents;
  // svelte-ignore state_referenced_locally
  const names = store.names;
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // svelte-ignore state_referenced_locally
  const station = store.station;
  // svelte-ignore state_referenced_locally
  const fleet = store.fleet;
  // svelte-ignore state_referenced_locally
  const flight = store.flight;
  // svelte-ignore state_referenced_locally
  const standings = store.standings;
  // svelte-ignore state_referenced_locally
  const skills = store.skills;
  // svelte-ignore state_referenced_locally
  const imageServer = flow.imageServer;
  // svelte-ignore state_referenced_locally
  const ownerLogos = flow.ownerLogos;
  const place = $derived(sessionPlace($flight.status, $station.online));
  const separatePage = $derived(details?.page);
  const missionDetails = $derived(details ? $separatePage ?? null : $agents.missionPage);
  const opportunities = $derived(!!onBack || !!details);
  const missionTagIDs = $derived(opportunities ? missionDetails?.record?.contentTagIDs : undefined);
  let tagFacts = $state.raw<Awaited<ReturnType<typeof loadContentTags>>>({});
  const missionTags = $derived.by(() => {
    const tags = (missionTagIDs ?? []).flatMap(id => {
      const fact = tagFacts[id];
      const title = fact?.title ? plainText($words.templates[`#${fact.title}`] ?? "") : "";
      return fact && title ? [{ id, title, type: fact.type, icon: PRIMARY_MISSION_FEATURE_TAGS.has(id) ? fact.icon : null }] : [];
    });
    const important = new Set([
      tags.find(tag => tag.type === "feature")?.id,
      tags.find(tag => tag.type === "career_path")?.id,
    ].filter((id): id is string => id !== undefined));
    return sortContentTags(tags, important);
  });
  $effect(() => {
    const ids = missionTagIDs;
    if (!ids?.length) return;
    let current = true;
    void loadContentTags(ids).then(facts => {
      if (!current) return;
      tagFacts = facts;
      flow.requestWords(Object.values(facts).flatMap(tag => tag?.title ? [`#${tag.title}`] : []));
    }).catch(() => {});
    return () => { current = false; };
  });
  const fleetOwnerID = $derived(missionDetails?.fleetOwnerID);
  const fleetStateLabel = "UI/Opportunities/OtherCharactersOpportunity";
  const epicArcLabel = ["UI/Opportunities/ViewEpicArc", "View Epic Arc"] as const;
  const epicArcChanged = flow.epicArcsChanged;
  const epicMissionID = $derived(opportunities && fleetOwnerID === undefined && missionTagIDs?.includes("feature_epic_arcs")
    ? missionDetails?.contentID ?? null : null);
  const epicAgentID = $derived(epicMissionID === null ? null : missionDetails?.agentID ?? null);
  let parentArcID = $state<number | null>(null);
  $effect(() => {
    void $epicArcChanged;
    const missionID = epicMissionID, agentID = epicAgentID;
    parentArcID = null;
    if (missionID === null || agentID === null) return;
    let current = true;
    void flow.epicArcs().then(result => {
      if (!current) return;
      parentArcID = result?.arcs.find(arc => arc.activeMissionID === missionID && arc.activeAgentID === agentID)?.epicArcID ?? null;
    }).catch(() => {});
    return () => { current = false; };
  });
  const fleetOwnerState = $derived(fleetOwnerID === undefined ? "" : plainText(formatTemplate(
    $words.templates[fleetStateLabel] ?? "{characterID}'s Opportunity",
    { characterID: fleetOwnerID }, { nameOf: () => resolvedName($names.resolved, "character", fleetOwnerID, "") },
  )));
  const openSeparate = getContext<((flow: AppFlow, agentID: number, fleetOwnerID?: number) => void) | undefined>("openSeparateMissionDetails");
  const openSeparateArc = getContext<((flow: AppFlow, arcID: number) => void) | undefined>("openSeparateEpicArc");
  function viewEpicArc(arcID: number, shift: boolean): void {
    if (shift && openSeparateArc) openSeparateArc(flow, arcID);
    else openEpicArcJob(arcID);
  }
  const headerSystemWords = {
    here: ["UI/Generic/CurrentSystem", "Current System"],
    unreachable: ["UI/Generic/NoGateToGateRouteShort", "No Route"],
    jumps: ["UI/Common/NumJumps", "{numJumps} Jumps"],
  } as const;
  const headerSystemID = $derived(opportunities && missionDetails
    ? $agents.agentSolarSystems[missionDetails.agentID] ?? null
    : null);
  const headerSystemName = $derived(headerSystemID === null ? "" :
    resolvedName($names.resolved, "system", headerSystemID, ""));
  const headerLocalizedSystemName = $derived(headerSystemID === null ? null :
    $names.resolved[`localizedSystem:${headerSystemID}`] ?? null);
  const headerJumps = $derived(headerSystemID === null || place.solarSystemID === null
    ? undefined
    : headerSystemID === place.solarSystemID ? 0 : $names.autopilotJumps[`${place.solarSystemID}:${headerSystemID}`]);
  const headerDistance = $derived.by(() => {
    if (headerJumps === undefined) return "";
    const [key, fallback] = headerJumps === 0 ? headerSystemWords.here : headerJumps === null
      ? headerSystemWords.unreachable : headerSystemWords.jumps;
    return plainText(formatTemplate($words.templates[key] ?? fallback, { numJumps: headerJumps ?? 0 }, { nameOf: () => "" }));
  });

  $effect(() => {
    const agentID = missionDetails?.agentID;
    if (opportunities && agentID !== undefined) flow.requestAgentSolarSystem(agentID);
  });

  $effect(() => {
    if (headerSystemID === null) return;
    flow.requestNames([{ kind: "system", id: headerSystemID }, { kind: "localizedSystem", id: headerSystemID }]);
    flow.requestSystemSecurity([headerSystemID]);
  });
  let busy = $state(false);
  let error = $state("");
  const briefingLimit = 100;
  let briefingBody: HTMLDivElement | undefined = $state();
  let briefingExpanded = $state(false);
  let briefingOverflows = $state(false);
  const briefingKey = $derived(missionDetails
    ? `${missionDetails.agentID}:${missionDetails.contentID}:${missionDetails.missionState}`
    : null);

  $effect(() => {
    if (briefingKey === null || !opportunities || !briefingBody) return;
    briefingExpanded = false;
  });

  $effect(() => {
    const body = briefingBody;
    if (!body || !opportunities) {
      briefingOverflows = false;
      return;
    }
    const measure = () => { briefingOverflows = body.getBoundingClientRect().height > briefingLimit; };
    const observer = new ResizeObserver(measure);
    observer.observe(body);
    measure();
    return () => observer.disconnect();
  });

  function revealFocusedBriefingLink(event: FocusEvent): void {
    if (!opportunities || briefingExpanded || !briefingOverflows || !briefingBody || !(event.target instanceof HTMLElement)) return;
    if (event.target.getBoundingClientRect().bottom > briefingBody.getBoundingClientRect().top + briefingLimit) {
      briefingExpanded = true;
    }
  }
  async function run(action: () => Promise<void>): Promise<void> {
    if (busy) return;
    busy = true;
    error = "";
    try {
      await action();
    } catch (cause) {
      error = isSessionLost(cause) ? "The live session ended (idle timeout or another client took over)." : panelErrorWords(cause);
    } finally {
      busy = false;
    }
  }
  const saysName = (kind: NameRef["kind"], id: number): string => resolvedName($names.resolved, kind, id, `${kind} ${id}`);
  const agentName = (agentID: number | null): string => resolvedName($names.resolved, "agent", agentID, "—");
  const hasWords = (key: string): boolean => typeof $words.templates[key] === "string";
  const importantItemName = (id: number) => missionItemName($names.resolved, id);
  const showInfoLabel = "UI/Commands/ShowInfo";
  const stationMenuLabels = {
    info: [showInfoLabel, "Show Info"],
    destination: ["UI/Inflight/SetDestination", "Set Destination"],
    add: ["UI/Inflight/AddWaypoint", "Add Waypoint"],
    remove: ["UI/Inflight/RemoveWaypoint", "Remove Waypoint"],
    save: ["UI/Inflight/BookmarkLocation", "Save Location…"],
    home: ["UI/Menusvc/SetHomeStation", "Set Home Station"],
    copy: ["/Carbon/UI/Controls/Common/Copy", "Copy"],
  } as const;
  const locationMenu = new ContextMenu();
  const missionMenuLabels = {
    agent: ["UI/Agents/Agent", "Agent"],
    location: ["UI/Common/Location", "Location"],
    view: ["UI/Opportunities/ViewOpportunity", "View Opportunity"],
    track: ["UI/Common/Track", "Track"],
    untrack: ["UI/Common/Untrack", "Untrack"],
  } as const;
  const openConversationWindow = getContext<((flow: AppFlow, id: number) => void) | undefined>("openJournalConversation");
  const ownerMenuLabels = {
    talk: ["UI/Chat/StartConversationAgent", "Start Conversation"],
    addAgent: ["UI/PeopleAndPlaces/AddToAddressbook", "Add to Address Book"],
    removeAgent: ["UI/PeopleAndPlaces/RemoveFromAddressbook", "Remove from Address Book"],
  } as const;
  const contactMenuLabels = {
    contact: [
      ["UI/PeopleAndPlaces/AddContact", "Add Contact"], ["UI/PeopleAndPlaces/EditContact", "Edit Contact"],
      ["UI/PeopleAndPlaces/RemoveContact", "Remove Contact"],
    ],
    corpcontact: [
      ["UI/PeopleAndPlaces/AddCorpContact", "Add Corporation Contact"], ["UI/PeopleAndPlaces/EditCorpContact", "Edit Corporation Contact"],
      ["UI/PeopleAndPlaces/RemoveCorpContact", "Remove Corporation Contact"],
    ],
    alliancecontact: [
      ["UI/PeopleAndPlaces/AddAllianceContact", "Add Alliance Contact"], ["UI/PeopleAndPlaces/EditAllianceContact", "Edit Alliance Contact"],
      ["UI/PeopleAndPlaces/RemoveAllianceContact", "Remove Alliance Contact"],
    ],
  } as const;
  let bookmark = $state<BookmarkPlace | null>(null);
  let homeStationID = $state<number | null>(null);
  let ownerContact = $state<(ContactAction & { scope: ContactScope }) | null>(null);
  onDestroy(() => locationMenu.close());

  function menuWord([path, fallback]: readonly [string, string]): string {
    return plainText($words.templates[path] ?? "") || fallback;
  }

  function menuEntry(words: readonly [string, string], run: NonNullable<ContextEntry["run"]>): ContextEntry {
    return { path: words[0], label: menuWord(words), run };
  }

  function ownerInfoEntry(kind: "agent" | "corporation", id: number): ContextEntry {
    return { ...menuEntry(stationMenuLabels.info, () => showInfo(kind === "agent"
      ? { kind: "character", characterID: id } : { kind: "corporation", corporationID: id })), info: true };
  }

  function talkToAgent(id: number): void {
    if (openConversationWindow) openConversationWindow(flow, id);
    else void run(() => flow.openConversation(id));
  }

  async function corporationContactEntries(id: number, name: string): Promise<ContextEntry[]> {
    const online = $station.online;
    const roles = BigInt(online?.corpRole ?? "0");
    const scopes: ContactScope[] = ["contact"];
    if ((roles & (1n | 17179869184n)) !== 0n) {
      scopes.push("corpcontact");
      if (online?.allianceID && await flow.saveForAllianceOffered().catch(() => false)) scopes.push("alliancecontact");
    }
    const books = await Promise.all(scopes.map(async scope => ({ scope, book: await flow.addressBook(scope).catch(() => null) })));
    return books.flatMap(({ scope, book }) => {
      if (!book) return [];
      const [add, edit, remove] = contactMenuLabels[scope];
      const exists = book.contacts.some(contact => contact.contactID === id);
      const manage = menuEntry(exists ? edit : add, () => { ownerContact = { kind: "manage", ownerID: id, name, book, scope }; });
      return exists ? [manage, menuEntry(remove, () => { ownerContact = { kind: "remove", ownerID: id, name, book, scope }; })] : [manage];
    });
  }

  async function agentMenuEntries(id: number): Promise<ContextEntry[]> {
    const record = $agents.agentRecords[id];
    const location = record?.stationID ?? record?.solarSystemID ?? null;
    const entries = [menuEntry(ownerMenuLabels.talk, () => talkToAgent(id))];
    if (location !== null) {
      const station = isStation(location);
      const route = celestialRouteEntries(location, isWaypointPlace(location), place.locationID, flow.waypoints.get());
      if (route.setDestination) entries.push(menuEntry(stationMenuLabels.destination, () => flow.setDestination(location)));
      if (route.addWaypoint) entries.push(menuEntry(stationMenuLabels.add, () => flow.addWaypoint(location)));
      if (route.removeWaypoint) entries.push(menuEntry(stationMenuLabels.remove, () => flow.clearWaypoints(location)));
      entries.push(menuEntry(stationMenuLabels.save, () => {
        homeStationID = null;
        bookmark = {
          itemID: location, askIfKnown: true,
          name: () => nameWithAgents(station ? "station" : "system", location),
          typeName: () => plainText($words.templates[station ? "UI/Common/LocationTypes/Station" : "UI/Common/SolarSystem"] ?? (station ? "Station" : "Solar System")),
        };
      }));
    }
    const book = await flow.addressBook().catch(() => null);
    if (book) {
      const exists = book.agents.some(agent => agent.agentID === id);
      entries.push(menuEntry(exists ? ownerMenuLabels.removeAgent : ownerMenuLabels.addAgent, () => {
        void run(async () => {
          if (!exists) return flow.addAgentToAddressBook(id);
          if (!await flow.askDialog("RemoveAgents", null, "Remove the selected agent from the address book?")) return;
          await flow.deleteContacts([id]);
          const folders = flow.agentFolders();
          flow.keepAgentFolders({
            ...folders,
            folders: folders.folders.map(folder => ({ ...folder, groupItems: folder.groupItems.filter(agentID => agentID !== id) })),
          });
        });
      }));
    }
    return entries;
  }

  function openOwnerMenu(event: MouseEvent | KeyboardEvent, kind: "agent" | "corporation", id: number,
    url: string, name: string, displayName: string, textLink: boolean): void {
    event.preventDefault();
    event.stopPropagation();
    const target = event.currentTarget as HTMLElement;
    const box = target.getBoundingClientRect();
    const mouse = event instanceof MouseEvent && (event.clientX !== 0 || event.clientY !== 0);
    const entries = [ownerInfoEntry(kind, id)];
    const copy = textLink ? [null, menuEntry(stationMenuLabels.copy, () => {
      void navigator.clipboard.writeText(`<a href="${url}">${labelEscaped(displayName)}</a>`).catch(() => {});
    })] : [];
    const update = locationMenu.open(mouse ? event.clientX : box.left, mouse ? event.clientY : box.bottom, [...entries, ...copy]);
    const actions = kind === "agent" ? agentMenuEntries(id) : corporationContactEntries(id, name);
    void actions.then(rows => { if (target.isConnected) update([...entries, null, ...rows, ...copy]); }).catch(() => {});
  }

  function briefingFollower(url: string, text: string) {
    return missionLinkFollower(url, flow, label => plainText($words.templates[label] ?? LINK_WORDS[label] ?? ""), text,
      place.locationID !== null && place.locationID !== place.solarSystemID
        ? { store, menu: locationMenu, onShowSystem, onShowMapBrowser } : undefined);
  }

  function agentPortraits(id: number): string[] {
    const portrait = portraitUrl($imageServer, id, 64);
    const silhouette = clientTexture(portraitDefaultPath(64));
    return portrait ? [portrait, silhouette] : [silhouette];
  }

  function headerSystemActions(systemID: number): (ContextEntry | null)[] {
    const localized = $names.resolved[`localizedSystem:${systemID}`] ?? undefined;
    return mapLocationMenu(store, flow, systemID, () => localized ?? headerSystemName, saved => {
      homeStationID = null;
      bookmark = saved;
    }, onShowSystem, onShowMapBrowser, 5, localized);
  }

  function headerMenuAnchor(event: MouseEvent | KeyboardEvent): readonly [number, number] {
    event.preventDefault();
    event.stopPropagation();
    if (event instanceof MouseEvent && (event.clientX !== 0 || event.clientY !== 0)) return [event.clientX, event.clientY];
    const bounds = (event.target as HTMLElement).getBoundingClientRect();
    return [bounds.left, bounds.bottom];
  }

  function openHeaderSystemMenu(event: MouseEvent | KeyboardEvent, systemID: number): void {
    locationMenu.open(...headerMenuAnchor(event), headerSystemActions(systemID));
  }

  function openMissionHeaderMenu(event: MouseEvent | KeyboardEvent, id: number): void {
    if (!opportunities) return;
    const target = event.currentTarget as HTMLElement;
    const agent = $names.resolved[`localizedAgent:${id}`];
    const agentLabel = agent ? agent + "*" : agentName(id);
    const agentRow = (actions: readonly (ContextEntry | null)[]): ContextEntry => ({
      label: `${menuWord(missionMenuLabels.agent)}: ${agentLabel}`, hint: agent ? agentName(id) : undefined, sub: actions,
    });
    const entries: (ContextEntry | null)[] = [];
    if (headerSystemID !== null && headerSystemName) {
      const systemLabel = headerLocalizedSystemName ? headerLocalizedSystemName + "*" : headerSystemName;
      entries.push({ label: `${menuWord(missionMenuLabels.location)}: ${systemLabel}`,
        hint: headerLocalizedSystemName ? headerSystemName : undefined, sub: headerSystemActions(headerSystemID) }, null);
    }
    const owner = fleetOwnerID;
    if (owner === undefined) {
      entries.push({ ...menuEntry(ownerMenuLabels.talk, () => talkToAgent(id)),
        icon: "res:/UI/Texture/eveicon/control_icons/start_conversation_16px.png" });
      const arcID = parentArcID;
      if (arcID !== null) entries.push(menuEntry(epicArcLabel, click => viewEpicArc(arcID, click?.shiftKey === true)));
      entries.push(null);
    }
    entries.push(menuEntry(missionMenuLabels.view, click => {
      if (owner !== undefined || (click?.shiftKey && openSeparate)) openSeparate?.(flow, id, owner);
      else if (details) openAgentMissionJob(id);
      else void run(() => flow.openMissionDetails(id));
    }));
    const mission = trackableMission;
    if (mission) entries.push({ ...menuEntry(missionTrackWords, () => toggleTrackedAgentMission(characterID, mission)),
      icon: missionTrackIcon });
    const info = ownerInfoEntry("agent", id);
    const update = locationMenu.open(...headerMenuAnchor(event), [agentRow([info]), ...entries]);
    void agentMenuEntries(id).then(actions => {
      if (target.isConnected) update([agentRow([info, null, ...actions]), ...entries]);
    }).catch(() => {});
  }

  function openLocationMenu(event: MouseEvent | KeyboardEvent, link: NonNullable<PlaceRun["link"]>, text: string, runs: readonly PlaceRun[]): void {
    const { itemID, typeID } = link;
    if (typeID !== 5 && !isStation(itemID)) return;
    event.preventDefault();
    event.stopPropagation();
    const target = event.currentTarget as HTMLElement;
    const bounds = target.getBoundingClientRect();
    const pointer = event instanceof MouseEvent && (event.clientX !== 0 || event.clientY !== 0);
    const x = pointer ? event.clientX : bounds.left;
    const y = pointer ? event.clientY : bounds.bottom;
    const entry = (key: keyof typeof stationMenuLabels, run: () => void): ContextEntry => {
      const [path, fallback] = stationMenuLabels[key];
      return { path, label: plainText($words.templates[path] ?? fallback), run };
    };
    const copy = entry("copy", () => { void navigator.clipboard.writeText(locationClipboardText(runs)).catch(() => {}); });
    if (typeID === 5) {
      const missionBookmark = link.url ? missionBookmarkSystem(link.url) !== null : false;
      const systemName = $names.resolved["localizedSystem:" + itemID] ?? undefined;
      const actions = mapLocationMenu(store, flow, itemID, () => systemName ?? text, missionBookmark ? null : saved => {
        homeStationID = null;
        bookmark = saved;
      }, onShowSystem, onShowMapBrowser, 5, systemName);
      locationMenu.open(x, y, [...actions, null, copy]);
      return;
    }
    const route = celestialRouteEntries(itemID, isWaypointPlace(itemID), place.solarSystemID, flow.waypoints.get());
    const deprecated = isDeprecatedStationType(typeID);
    const entries: (ContextEntry | null)[] = [
      { ...entry("info", () => showInfo({ kind: "spaceObject", itemID, typeID })), info: true }, null,
    ];
    if (route.setDestination) entries.push(entry("destination", () => flow.setDestination(itemID)));
    if (route.addWaypoint) entries.push(entry("add", () => flow.addWaypoint(itemID)));
    if (route.removeWaypoint) entries.push(entry("remove", () => flow.clearWaypoints(itemID)));
    if (!deprecated) entries.push(entry("save", () => {
      homeStationID = null;
      flow.requestNames([{ kind: "type", id: typeID }]);
      bookmark = {
        itemID, askIfKnown: true,
        name: () => $names.resolved["localizedStation:" + itemID] ?? nameWithAgents("station", itemID),
        typeName: () => nameWithAgents("type", typeID),
      };
    }));
    const update = locationMenu.open(x, y, [...entries, null, copy]);
    if (!deprecated && place.stationID !== null) {
      void flow.marketOrderLocation(itemID, 0).then(location => {
        if (location?.kind !== "station" || location.triglavian || !target.isConnected) return;
        update([...entries, null, entry("home", () => { bookmark = null; homeStationID = itemID; }), null, copy]);
      }).catch(() => {});
    }
  }
  // The client's words name an agent as a character ({[character]agentID.name}); this page keeps agents' names under
  // their own kind.
  const isAgentID = (id: number): boolean => id >= 3_000_000 && id < 4_000_000;
  const nameWithAgents = (kind: NameRef["kind"], id: number): string => (kind === "owner" && isAgentID(id) ? agentName(id) : saysName(kind, id));
  // A place's name has its system's security rating before it (bridge/locationWrapper.ts).
  const securityOf = (solarSystemID: number): number | null => $names.systemSecurity[solarSystemID] ?? null;
  // And, where it is not low security, the outlaw's warning, by the pilot's own security status.
  const ownSecurityStatus = (): number | null => {
    const kept = $station.ownSecurityStatus;
    if (kept === null) flow.requestOwnSecurityStatus();
    return kept;
  };
  function close(): void { flow.closeMissionDetails(); onBack?.(); }

  // The mission's page, which the journal's "Read Details" opens: the client's job board's page of it
  // (bridge/missionPage.ts), in the client's words.
  const pageInput = $derived.by<MissionPageInput | null>(() => {
    const held = missionDetails;
    return held === null ? null : {
      missionState: held.missionState,
      important: held.important,
      expirationTime: typeof held.expirationTime === "string" && /^-?\d+$/.test(held.expirationTime) ? BigInt(held.expirationTime) : null,
      missionTitleID: held.missionTitleID,
      missionTitle: held.missionTitle,
      objectives: held.objectives,
      record: held.record,
      acceptTime: typeof held.acceptTime === "string" && /^\d+$/.test(held.acceptTime) ? BigInt(held.acceptTime) : null,
      agent: $agents.agentRecords[held.agentID] ?? null,
      agentSolarSystemID: $agents.agentSolarSystems[held.agentID] ?? null,
      standings: $standings.char === null ? null : new Map($standings.char.map((row) => [row.fromID, row.standing])),
      skillLevel: $skills.skills === null ? null : ((levels) => (typeID: number) => levels.get(typeID) ?? 0)(new Map($skills.skills.map((skill) => [skill.typeID, skill.level]))),
    };
  });
  // Everything said about a mission is filled with the mission's keywords and then its agent's own IDs
  // (AgentMissionJob._message_arguments).
  function pageClient(agentID: number, contentID: number | null): ClientWording {
    const row = $agents.agentRecords[agentID] ?? $agents.agents.find((agent) => agent.agentID === agentID) ?? null;
    return {
      templates: $words.templates,
      playerID: fleetOwnerID ?? $station.online?.characterID ?? null,
      extra: {
        ...(((contentID === null ? null : $agents.missionKeywords[`${agentID}:${contentID}`]) ?? {}) as NonNullable<ClientWording["extra"]>),
        agentID,
        agentCorpID: row?.corporationID ?? undefined,
        agentStationID: row?.stationID ?? undefined,
        agentLocation: row?.stationID ?? undefined,
      },
    };
  }
  const byNumber = (messageID: number): { label: null; parameters: null; text: null; messageID: number } => ({ label: null, parameters: null, text: null, messageID });
  // The time left runs down while the page is on show. The clock hangs on whether a page is open and on
  // nothing else: anything else the agents' store is told would start its wait again, and it would never strike.
  let pageClock = $state(Date.now());
  const pageOpen = $derived(missionDetails !== null);
  const characterID = $derived($station.online?.characterID ?? null);
  const fleetLink = $derived.by(() => {
    const page = pageShown, owner = fleetOwnerID ?? characterID;
    if (!opportunities || !$fleet.authoritativeFleetID || !page?.page.title || owner === null) return null;
    const local = $names.resolved[`localizedAgent:${page.agentID}`];
    const name = local ? local + "*" : agentName(page.agentID);
    if (name === "—") return null;
    return fleetMissionLink(page.agentID, owner, name, page.page.title, $words.templates[FLEET_MISSION_LINK_LABEL]);
  });
  const fleetLinkHint = $derived(plainText($words.templates[FLEET_MISSION_DRAG_HINT] ?? "") || "Drag to share this opportunity");
  const trackableMission = $derived.by(() => {
    const { journal } = $agents;
    const held = missionDetails;
    if (!opportunities || !journal || !held || characterID === null || fleetOwnerID !== undefined) return undefined;
    return [...journal.active, ...journal.offered].find(mission =>
      mission.agentID === held.agentID && mission.missionID === held.contentID &&
      mission.missionState === held.missionState && agentMissionTrackable(mission, pageClock));
  });
  const missionTracked = $derived.by(() => {
    void $trackedJobsChanged;
    return trackableMission !== undefined && isAgentMissionTracked(characterID, trackableMission);
  });
  const missionTrackWords = $derived(missionTracked ? missionMenuLabels.untrack : missionMenuLabels.track);
  const missionTrackIcon = $derived(missionTracked
    ? "res:/UI/Texture/eveicon/control_icons/camera_untrack_16px.png"
    : "res:/UI/Texture/eveicon/system_icons/visibility_16px.png");
  $effect(() => {
    if (!pageOpen) {
      return;
    }
    pageClock = Date.now();
    // Each second, as the bonus's countdown counts seconds (TimerCont looks twice a second).
    const ticking = setInterval(() => { pageClock = Date.now(); }, 1_000);
    return () => clearInterval(ticking);
  });
  const pageShown = $derived.by<{ readonly agentID: number; readonly page: MissionPage } | null>(() => {
    const held = missionDetails;
    if (held === null || pageInput === null) {
      return null;
    }
    const client = pageClient(held.agentID, held.contentID);
    const page = missionPage(pageInput, {
      templates: $words.templates,
      nameOf: nameWithAgents,
      importantItemName,
      localizedStation: id => $names.resolved["localizedStation:" + id] ?? null,
      locationID: place.locationID,
      stationID: place.stationID,
      solarSystemID: place.solarSystemID,
      now: filetimeOf(pageClock),
      // The mission's name is its message with nothing filled in.
      messageText: (messageID) => (hasWords(`#${messageID}`) ? questionText(byNumber(messageID), nameWithAgents, { templates: $words.templates }) : null),
      sayOfMission: (messageID) => questionMarkup(byNumber(messageID), nameWithAgents, { ...client, importantItemName }),
      say: (message) => message.text ?? questionMarkup({ label: message.label, parameters: message.parameters, text: null, messageID: message.messageID ?? undefined }, nameWithAgents, pageClient(held.agentID, message.contentID ?? held.contentID)),
      securityOf,
      ownSecurityStatus,
      // From where the pilot is now, by the autopilot's route.
      jumpsTo: (solarSystemID) => (place.solarSystemID === null ? undefined : $names.autopilotJumps[`${place.solarSystemID}:${solarSystemID}`]),
    });
    return { agentID: held.agentID, page };
  });
  $effect(() => {
    const held = missionDetails;
    if (held === null || pageInput === null) {
      return;
    }
    const dungeons = (held.objectives?.dungeons ?? []).map((dungeon) => dungeon.briefingMessage).filter((message): message is MissionMessage => message !== null);
    const divisionNameID = pageInput.agent?.divisionNameID ?? null;
    const numbered = [...pageMessageIDs(held.record), ...(held.missionTitleID !== null && held.missionTitleID > 0 ? [held.missionTitleID] : []), ...(divisionNameID === null ? [] : [divisionNameID])];
    flow.requestWords([
      ...PAGE_WORD_LABELS,
      FLEET_MISSION_LINK_LABEL, FLEET_MISSION_DRAG_HINT, fleetStateLabel, epicArcLabel[0],
      ...Object.values(missionMenuLabels).map(([path]) => path),
      ...mapLocationMenuWords,
      ...Object.values(headerSystemWords).map(([path]) => path),
      ...Object.values(stationMenuLabels).map(([path]) => path),
      ...Object.values(ownerMenuLabels).map(([path]) => path),
      ...Object.values(contactMenuLabels).flatMap(labels => labels.map(([path]) => path)),
      "UI/Common/LocationTypes/Station",
      ...numbered.map((id) => `#${id}`),
      ...dungeons.map((message) => message.label ?? (message.messageID === null ? null : `#${message.messageID}`)).filter((key): key is string => key !== null),
    ]);
    for (const message of dungeons) {
      if (message.contentID !== null) {
        flow.requestMissionKeywords(held.agentID, message.contentID);
      }
    }
    // The names in the steps and the rewards, and those the mission's own text is filled with.
    const said = pageMessageIDs(held.record).map(byNumber);
    const refs: NameRef[] = [
      { kind: "agent" as const, id: held.agentID }, { kind: "localizedAgent" as const, id: held.agentID }, { kind: "ownerType" as const, id: held.agentID },
      ...pageNameRefs(pageInput), ...wordsNameRefs(said, pageClient(held.agentID, held.contentID)),
    ]
      .map((ref) => (ref.kind === "owner" && isAgentID(ref.id) ? { kind: "agent" as const, id: ref.id } : ref));
    const corporationID = pageInput.agent?.corporationID;
    if (corporationID != null) refs.push({ kind: "localizedCorporation", id: corporationID });
    flow.requestNames(missionItemNameRefs(refs));
    flow.loadImageServer();
    flow.loadOwnerLogos();
    // The banner about reduced rewards turns on where the agent is, which the client asks the server.
    const agentToLocate = pageAgentToLocate(pageInput);
    if (agentToLocate !== null) {
      flow.requestAgentSolarSystem(agentToLocate);
    }
    flow.requestSystemSecurity(pageSystemIDs(pageInput));
  });
  // How far each place is, from where the pilot is now. This hangs on the counts held as well as on the page:
  // when the autopilot's settings change the counts are forgotten, and nothing else would ask for them again
  // (seen live on 2026-10-09: the distances went blank and stayed so).
  const jumpsHeld = $derived($names.autopilotJumps);
  $effect(() => {
    void jumpsHeld;
    const held = missionDetails;
    if (held !== null && place.solarSystemID !== null) {
      const systems = held.objectives === null ? [] : objectiveSystemIDs(held.objectives);
      if (headerSystemID !== null && headerSystemID !== place.solarSystemID && !systems.includes(headerSystemID)) systems.push(headerSystemID);
      if (systems.length) flow.requestAutopilotJumps(place.solarSystemID, systems);
    }
  });
  const STEP_MARKS: Readonly<Record<StepState, readonly [string, string]>> = { done: ["✓", "done"], open: ["○", "not yet"], failed: ["✕", "failed"] };
</script>

{#snippet ownerCard(kind: "agent" | "corporation", id: number, typeID: number, name: string, urls: readonly string[], top: string | null, bottom: string | null, low = false)}
  {@const local = $names.resolved[`${kind === "agent" ? "localizedAgent" : "localizedCorporation"}:${id}`]}
  {@const displayName = local ? local + "*" : name}
  {@const url = `showinfo:${typeID}//${id}`}
  {@const follower = briefingFollower(url, displayName)}
  <div class="mission-page-card {kind}">
    <button type="button" class="mission-owner-image" class:portrait={kind === "agent"} aria-label={displayName}
      title={displayName} draggable="true" onclick={follower?.follow}
      oncontextmenu={event => openOwnerMenu(event, kind, id, url, name, displayName, false)}
      onkeydown={event => { if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) openOwnerMenu(event, kind, id, url, name, displayName, false); }}
      ondragstart={event => startLinkDrag(event, url, displayName)}>
      <OwnerPicture name={displayName} {urls} size={64} />
    </button>
    <div class="mission-owner-lines">
      {#if top}<span class="mission-page-card-line" class:standing={kind === "corporation"} class:low>{top}</span>{/if}
      <button type="button" class="mission-page-card-name evelink showInfo" title={local ? name : follower?.hint}
        oncontextmenu={event => openOwnerMenu(event, kind, id, url, name, displayName, true)}
        onkeydown={event => { if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) openOwnerMenu(event, kind, id, url, name, displayName, true); }}
        draggable="true" onclick={follower?.follow} ondragstart={event => startLinkDrag(event, url, displayName)}>{displayName}</button>
      {#if bottom}<span class="mission-page-card-line minor">{bottom}</span>{/if}
    </div>
  </div>
{/snippet}

{#snippet pageSteps(group: PageSteps)}
  {#if group.steps.length > 0}
    {#if group.briefing}
      <p class="mission-block-text mission-steps-briefing" style="white-space: pre-line">{group.briefing}</p>
    {/if}
    <ul class="mission-rows mission-steps">
      {#each group.steps as step}
        <li class="mission-step {step.kind}">
          <span class="mission-mark {step.state}" title={STEP_MARKS[step.state][1]}>{STEP_MARKS[step.state][0]}</span>
          {#if step.title}<span class="mission-row-label">{step.title}</span>{/if}
          {#if step.where}<span class="mission-step-where">{step.where}</span>{/if}
          {#if step.place && step.place.length > 0}
            <!-- LocationWrapper: the rating in its colour, the name a link to the place's information, the warning in red. -->
            <span class="mission-row-text mission-place">
              {#each step.place as run}
                {#if run.link}
                  {@const link = run.link}
                  <button type="button" class="evelink showInfo" title={link.hint ?? plainText($words.templates[showInfoLabel] ?? LINK_WORDS[showInfoLabel])}
                    draggable="true" onclick={() => showInfo({ kind: link.typeID === 5 ? "mapLocation" : "spaceObject", itemID: link.itemID, typeID: link.typeID })}
                    oncontextmenu={event => openLocationMenu(event, link, run.text, step.place ?? [])}
                    onkeydown={event => { if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) openLocationMenu(event, link, run.text, step.place ?? []); }}
                    ondragstart={event => startLinkDrag(event, link.url ?? `showinfo:${link.typeID}//${link.itemID}`, run.text)}>{run.text}</button>
                {:else if run.color}
                  <span style:color={run.color}>{run.text}</span>
                {:else}
                  {run.text}
                {/if}
              {/each}
            </span>
          {:else if step.cargoLink}
            {@const link = step.cargoLink}
            <span class="mission-row-text">
              <button type="button" class="evelink showInfo" title={plainText($words.templates[showInfoLabel] ?? LINK_WORDS[showInfoLabel])}
                draggable="true" onclick={() => showInfo({ kind: "type", typeID: link.typeID })}
                ondragstart={event => startLinkDrag(event, `showinfo:${link.typeID}`, step.text)}><LabelText markup={link.markup} inline /></button>
            </span>
          {:else}
            <span class="mission-row-text">{step.text}</span>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
{/snippet}

{#snippet pagePanel(kind: string, panel: PagePanel | null)}
  {#if panel}
    <div class="mission-page-panel {kind}">
      {#if panel.title}<h3 class="mission-block-title">{panel.title}</h3>{/if}
      {#if panel.text}<p class="note">{panel.text}</p>{/if}
      <p class="mission-page-panel-items">{panel.items}</p>
    </div>
  {/if}
{/snippet}

{#snippet pageRewards(kind: string, group: PageRewards | null)}
  {#if group}
    <div class="mission-page-rewards {kind}">
      {#if group.title}
        <h3 class="mission-block-title">
          {group.title}
          {#if group.timer}
            <!-- TimerCont: a gauge of the bonus's time left and the time, the bonus's line as its hint. -->
            <span class="mission-bonus-timer" class:expired={group.timer.expired} title={group.hint ?? undefined}>
              <span class="mission-bonus-gauge" style="--left: {group.timer.left}" aria-hidden="true"></span>
              {group.timer.text}
            </span>
          {/if}
        </h3>
      {/if}
      {#if group.hint && !group.timer}<p class="mission-block-text">{group.hint}</p>{/if}
      <ul class="mission-rows">
        {#each group.rewards as reward}
          <li><span class="mission-row-text">{reward}</span></li>
        {/each}
      </ul>
    </div>
  {/if}
{/snippet}

{#if pageShown}
  {@const page = pageShown.page}
  {@const pageAgentID = pageShown.agentID}
  <section class="mission-page">
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions (the header handles a context menu without intercepting primary actions) -->
    <header class="mission-page-header" role="group" oncontextmenu={event => openMissionHeaderMenu(event, pageAgentID)}
      onkeydown={event => {
        if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) openMissionHeaderMenu(event, pageAgentID);
      }}>
      {#if fleetLink}
        {@const link = fleetLink}
        <button type="button" class="mission-fleet-link" draggable="true" aria-label={fleetLinkHint} title={fleetLinkHint}
          ondragstart={event => startLinkDrag(event, link.url, link.text)}>
          <img alt="" src={clientTexture("res:/UI/Texture/eveicon/system_icons/link_16px.png")} />
        </button>
      {/if}
      {#if headerSystemID !== null && headerSystemName}
        {@const systemID = headerSystemID}
        {@const security = securityOf(systemID)}
        <button type="button" class="mission-page-system" aria-haspopup="menu"
          onclick={() => showInfo({ kind: "mapLocation", typeID: 5, itemID: systemID })}
          oncontextmenu={event => openHeaderSystemMenu(event, systemID)}
          onkeydown={event => {
            if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) openHeaderSystemMenu(event, systemID);
          }}>
          {#if headerDistance}<span class="system-distance">{headerDistance}</span>{/if}
          <span class="system-name" title={headerLocalizedSystemName ? headerSystemName : undefined}>{headerLocalizedSystemName ? headerLocalizedSystemName + "*" : headerSystemName}</span>
          {#if security !== null}<span class="system-security" style:color={securityStatusColor(security)}>{shownSecurity(security).toFixed(1)}</span>{/if}
        </button>
      {/if}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex (the heading opens its context menu with Shift+F10) -->
      <h2 class="mission-page-title" tabindex={opportunities ? 0 : undefined}>
        {page.title ?? "Mission"}
        {#if fleetOwnerState}<span class="mission-page-state offered" data-mission-owner={fleetOwnerID}>{fleetOwnerState}</span>
        {:else if page.state?.text}<span class="mission-page-state {page.state.kind}">{page.state.text}</span>{/if}
      </h2>
      {#if missionTags.length}
        <div class="mission-content-tags">
          {#each missionTags as tag (tag.id)}
            <button type="button" class="mission-content-tag" data-content-tag={tag.id} onclick={() => openJobBoardBrowse(tag.id)}>
              {#if tag.icon}<img alt="" src={clientTexture(tag.icon)} />{/if}
              {tag.title}
            </button>
          {/each}
        </div>
      {/if}
      <p class="controls">
        {#if trackableMission}
          {@const mission = trackableMission}
          <button type="button" class="mission-page-track" class:tracked={missionTracked} aria-pressed={missionTracked}
            onclick={() => toggleTrackedAgentMission(characterID, mission)}>
            <img alt="" src={clientTexture(missionTrackIcon)} />
            {menuWord(missionTrackWords)}
          </button>
        {/if}
        {#if fleetOwnerID === undefined}
          <button type="button" class="mission-page-talk" disabled={busy} onclick={() => talkToAgent(pageAgentID)}>
            {page.talk ?? "Start conversation"}
          </button>
        {/if}
        {#if parentArcID !== null}
          {@const arcID = parentArcID}
          <button type="button" class="mission-page-epic-arc" onclick={event => viewEpicArc(arcID, event.shiftKey)}>{menuWord(epicArcLabel)}</button>
        {/if}
        {#if !details}<button type="button" class="link mission-page-close" onclick={close}>{onBack ? "Back" : "Close"}</button>{/if}
      </p>
    </header>
    {#if $words.available === false}
      <p class="note mission-page-wordless">The mission's details are worded with the retail client's own text, which this server has no client to read from.</p>
    {/if}
    {#if page.expires}
      <p class="note mission-page-expires">{page.expires}</p>
    {/if}
    {#if page.important}
      <p class="note mission-warning">{page.important}</p>
    {/if}
    {#if page.agent}
      {@const corporationID = pageInput?.agent?.corporationID}
      <div class="mission-page-cards">
        {@render ownerCard("agent", pageAgentID, Number($names.resolved["ownerType:" + pageAgentID]) || 1373,
          page.agent.name, agentPortraits(pageAgentID), page.agent.level, page.agent.division)}
        {#if page.corporation && corporationID != null}
          {@const logo = $ownerLogos?.corporations[corporationID]}
          {@render ownerCard("corporation", corporationID, 2, page.corporation.name, logo ? [clientTexture(logo)] : [],
            page.corporation.standing, page.corporation.faction, page.corporation.standingLow)}
        {/if}
      </div>
    {/if}
    {#if page.briefing}
      {#if page.briefing.title}<h3 class="mission-block-title">{page.briefing.title}</h3>{/if}
      <div class="mission-briefing-viewport" class:collapsible={opportunities}
        style:max-height={opportunities && !briefingExpanded ? briefingLimit + "px" : undefined}>
        <div class="mission-block-text mission-page-briefing" bind:this={briefingBody} onfocusin={revealFocusedBriefingLink}>
          {#if page.briefing.markup}<LabelText markup={page.briefing.markup} followerOf={briefingFollower} />{:else}{page.briefing.text}{/if}
        </div>
      </div>
      {#if opportunities && briefingOverflows}
        <button type="button" class="mission-briefing-toggle" class:expanded={briefingExpanded}
          aria-label={page.briefing.title ?? "Mission briefing"} aria-expanded={briefingExpanded}
          onclick={() => { briefingExpanded = !briefingExpanded; }}>
          <span aria-hidden="true"></span>
        </button>
      {/if}
    {/if}
    {#if page.objectives}
      {#if page.objectives.title}<h3 class="mission-block-title">{page.objectives.title}</h3>{/if}
      {@render pageSteps(page.objectives.general)}
      {@render pageSteps(page.objectives.extra)}
    {/if}
    {@render pagePanel("collateral", page.collateral)}
    {@render pagePanel("granted", page.granted)}
    {@render pageRewards("rewards", page.rewards)}
    {@render pageRewards("bonus", page.bonusRewards)}
    {#if page.reducedRewards}
      <p class="note mission-page-banner" role="note">{page.reducedRewards}</p>
    {/if}
    {#if page.extra}
      {#if page.extra.title}<h3 class="mission-block-title">{page.extra.title}</h3>{/if}
      <div class="mission-block-text mission-page-extra" style="white-space: pre-line; margin-block: 1em">
        {#if page.extra.markup}<LabelText markup={page.extra.markup} followerOf={briefingFollower} />{:else}{page.extra.text}{/if}
      </div>
    {/if}
  </section>
{/if}
{#if error}<p class="error">{error}</p>{/if}
{#if bookmark}
  <BookmarkWindow {store} {flow} place={bookmark} onDone={() => bookmark = null} />
{/if}
{#if homeStationID !== null}
  <HomeStationPanel {store} {flow} targetStationID={homeStationID} onClose={() => homeStationID = null} />
{/if}
{#if ownerContact}
  <ContactActionDialog {store} {flow} action={ownerContact} contactType={ownerContact.scope} done={() => ownerContact = null} />
{/if}

<style>
  .mission-content-tags { display: flex; flex-wrap: wrap; gap: 8px; }
  .mission-content-tag { display: inline-flex; align-items: center; gap: 4px; min-height: 28px; border-radius: 6px; }
  .mission-content-tag img { width: 16px; height: 16px; }
  .mission-page-header { position: relative; }
  .mission-fleet-link { float: right; display: grid; place-items: center; width: 22px; min-height: 22px; padding: 0; cursor: grab; }
  .mission-fleet-link img { width: 16px; height: 16px; pointer-events: none; }
  .mission-page-system { display: inline-flex; align-items: center; gap: .45rem; margin-bottom: .4rem; }
  .mission-page-system .system-distance { opacity: .75; }
  .mission-page-system .system-security { font-variant-numeric: tabular-nums; }
  .mission-page-track { display: inline-flex; align-items: center; gap: 4px; }
  .mission-page-track:not(.tracked):not(:hover) { background: transparent; }
  .mission-page-track img { width: 16px; height: 16px; }
  .mission-briefing-viewport { margin-block: 1em; }
  .mission-briefing-viewport.collapsible { overflow: clip; margin-bottom: 0; }
  .mission-page-briefing { margin: 0; white-space: pre-line; }
  .mission-briefing-toggle {
    display: flex; align-items: center; gap: 12px; width: 100%; height: 20px; min-height: 20px; margin-top: 4px; padding: 0;
    border: 0; background: transparent; color: inherit; cursor: pointer; opacity: .7;
  }
  .mission-briefing-toggle:hover, .mission-briefing-toggle:focus-visible { opacity: 1; }
  .mission-briefing-toggle::before, .mission-briefing-toggle::after { content: ""; flex: 1; border-top: 1px solid currentColor; opacity: .4; }
  .mission-briefing-toggle span { position: relative; width: 12px; height: 12px; }
  .mission-briefing-toggle.expanded span { transform: rotate(180deg); }
  .mission-briefing-toggle span::before, .mission-briefing-toggle span::after {
    content: ""; position: absolute; left: 3px; top: 1px; width: 5px; height: 5px;
    border: solid currentColor; border-width: 0 1px 1px 0; transform: rotate(45deg);
  }
  .mission-briefing-toggle span::after { top: 5px; }
  .mission-page-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr)); gap: 0.75rem; }
  .mission-page-card { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 0.65rem; align-items: center; }
  .mission-owner-image { display: flex; padding: 0; border: 0; background: transparent; cursor: pointer; }
  .mission-owner-image.portrait { border-radius: 50%; overflow: hidden; }
  .mission-owner-lines { display: flex; flex-direction: column; align-items: flex-start; min-width: 0; }
  .mission-owner-lines .mission-page-card-name { text-align: left; white-space: normal; }
</style>
