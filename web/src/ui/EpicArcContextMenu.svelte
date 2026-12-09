<script module lang="ts">
  import { ContextMenu } from "../play/contextMenu.ts";
  let activeMenu: ContextMenu | null = null;
</script>

<script lang="ts">
  import { getContext, onDestroy, type Snippet } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import { ARC_STARTED, type EpicArcView } from "../bridge/epicArcs.ts";
  import type { BookmarkPlace } from "../bridge/locationsList.ts";
  import type { ContextEntry } from "../play/contextMenu.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import BookmarkWindow from "./BookmarkWindow.svelte";
  import { openEpicArcJob } from "./jobBoardRequests.ts";
  import { mapLocationMenu, mapLocationMenuWords } from "./mapLocationMenu.ts";
  import { notify } from "./notices.ts";
  import { agentActionsLabels, opportunityAgentActions } from "./opportunityAgentMenu.ts";
  import { showInfo } from "./showInfo.ts";

  type MenuHandlers = {
    open: (event: MouseEvent) => void;
    key: (event: KeyboardEvent) => void;
    system: (event: MouseEvent | KeyboardEvent, id: number) => void;
  };
  let { store, flow, arc, onViewMission, onTalk, onShowSystem, onShowMapBrowser, children }: {
    store: ClientStore; flow: AppFlow; arc: EpicArcView;
    onViewMission: (agentID: number, separate: boolean) => void; onTalk: (agentID: number) => Promise<void>;
    onShowSystem?: (id: number) => void; onShowMapBrowser?: (id: number) => void;
    children: Snippet<[MenuHandlers]>;
  } = $props();
  // svelte-ignore state_referenced_locally
  const names = store.names;
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // svelte-ignore state_referenced_locally
  const agents = store.agents;
  const labels = {
    agent: ["UI/Agents/Agent", "Agent"], location: ["UI/Common/Location", "Location"],
    info: ["UI/Commands/ShowInfo", "Show Info"], talk: agentActionsLabels.talk,
    mission: ["UI/Opportunities/ViewActiveEpicArcMission", "View Mission"],
    view: ["UI/Opportunities/ViewOpportunity", "View Opportunity"],
  } as const;
  const openSeparate = getContext<((flow: AppFlow, arcID: number) => void) | undefined>("openSeparateEpicArc");
  const contextMenu = new ContextMenu();
  let bookmark = $state<BookmarkPlace | null>(null);
  onDestroy(() => {
    contextMenu.close();
    if (activeMenu === contextMenu) activeMenu = null;
  });
  $effect(() => {
    flow.requestWords([...mapLocationMenuWords, ...Object.values(labels).map(([path]) => path),
      ...Object.values(agentActionsLabels).map(([path]) => path), "UI/Common/LocationTypes/Station"]);
    if (!arc.activeAgentID) return;
    flow.requestAgentRecord(arc.activeAgentID);
    flow.requestAgentSolarSystem(arc.activeAgentID);
    flow.requestNames([{ kind: "agent", id: arc.activeAgentID }, { kind: "localizedAgent", id: arc.activeAgentID }]);
  });
  $effect(() => {
    if (arc.activeAgentID === null) return;
    const systemID = $agents.agentSolarSystems[arc.activeAgentID] ?? $agents.agentRecords[arc.activeAgentID]?.solarSystemID;
    const stationID = $agents.agentRecords[arc.activeAgentID]?.stationID;
    if (systemID != null) flow.requestNames([{ kind: "system", id: systemID }, { kind: "localizedSystem", id: systemID }]);
    if (stationID != null) flow.requestNames([{ kind: "station", id: stationID }]);
  });

  const word = ([path, fallback]: readonly [string, string]) => plainText($words.templates[path] ?? "") || fallback;
  const entry = (key: keyof typeof labels, run: ContextEntry["run"], icon?: string): ContextEntry =>
    ({ path: labels[key][0], label: word(labels[key]), run, icon });
  function anchor(event: MouseEvent | KeyboardEvent): [number, number] {
    event.preventDefault();
    event.stopPropagation();
    if (event instanceof MouseEvent && (event.clientX !== 0 || event.clientY !== 0)) return [event.clientX, event.clientY];
    const bounds = (event.target as HTMLElement).getBoundingClientRect();
    return [bounds.left, bounds.bottom];
  }
  function location(id: number) {
    const name = resolvedName($names.resolved, "system", id, `system ${id}`);
    const local = $names.resolved[`localizedSystem:${id}`] ?? undefined;
    return { label: local ? `${local}*` : name, hint: local ? name : undefined,
      entries: mapLocationMenu(store, flow, id, () => local ?? name, saved => bookmark = saved,
        onShowSystem, onShowMapBrowser, 5, local) };
  }
  function openAt(position: [number, number], entries: readonly (ContextEntry | null)[]) {
    if (activeMenu !== contextMenu) activeMenu?.close();
    activeMenu = contextMenu;
    return contextMenu.open(...position, entries);
  }
  function open(event: MouseEvent | KeyboardEvent): void {
    const target = event.currentTarget as HTMLElement;
    const position = anchor(event);
    const id = arc.activeAgentID;
    const entries: (ContextEntry | null)[] = [];
    const systemID = id === null ? null : $agents.agentSolarSystems[id] ?? $agents.agentRecords[id]?.solarSystemID;
    if (systemID != null) {
      const system = location(systemID);
      entries.push({ label: `${word(labels.location)}: ${system.label}`, hint: system.hint, sub: system.entries });
    }
    if (id !== null) {
      const run = (action: () => Promise<void>) => { void action().catch(cause => {
        if (cause?.code !== "SESSION_REQUEST_RETIRED") notify({ kind: "danger", title: String(cause) });
      }); };
      const talk = () => run(() => onTalk(id));
      if (entries.length) entries.push(null);
      if (arc.state === ARC_STARTED) entries.push(entry("mission", click => onViewMission(id, click?.shiftKey === true),
        "res:/UI/Texture/eveicon/category_icons/agent_mission_16px.png"));
      entries.push(entry("talk", talk, "res:/UI/Texture/eveicon/control_icons/start_conversation_16px.png"), null);
      const agent = resolvedName($names.resolved, "agent", id, `agent ${id}`);
      const local = $names.resolved[`localizedAgent:${id}`];
      const info = { ...entry("info", () => showInfo({ kind: "character", characterID: id })), info: true };
      const row = (sub: readonly (ContextEntry | null)[]): ContextEntry => ({
        label: `${word(labels.agent)}: ${local ? `${local}*` : agent}`, hint: local ? agent : undefined, sub,
      });
      entries.push(entry("view", viewArc));
      const update = openAt(position, [row([info]), ...entries]);
      void opportunityAgentActions(store, flow, id, talk, saved => bookmark = saved, run).then(actions => {
        if (target.isConnected && arc.activeAgentID === id) update([row([info, null, ...actions]), ...entries]);
      });
    } else {
      openAt(position, [entry("view", viewArc)]);
    }
  }
  function viewArc(click?: MouseEvent): void {
    if (click?.shiftKey && openSeparate) openSeparate(flow, arc.epicArcID);
    else openEpicArcJob(arc.epicArcID);
  }
  const handlers: MenuHandlers = {
    open,
    key: event => { if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) open(event); },
    system: (event, id) => { openAt(anchor(event), location(id).entries); },
  };
</script>

{@render children(handlers)}
{#if bookmark}<BookmarkWindow {store} {flow} place={bookmark} onDone={() => bookmark = null} />{/if}
