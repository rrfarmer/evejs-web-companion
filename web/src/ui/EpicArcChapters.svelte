<script lang="ts">
  import type { AppFlow } from "../app/flow.ts";
  import { formatTemplate, plainText, type TemplateArguments } from "../bridge/clientWords.ts";
  import type { EpicArcChapterMission, EpicArcView } from "../bridge/epicArcs.ts";
  import { labelEscaped } from "../bridge/labelMarkup.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import OwnerPicture from "./OwnerPicture.svelte";
  import { portraitDefaultPath, portraitUrl } from "./ownerImages.ts";
  import { clientTexture } from "./skillGroupIcons.ts";

  let { store, flow, arc, onTalk }: {
    store: ClientStore; flow: AppFlow; arc: EpicArcView; onTalk: (id: number) => void | Promise<void>;
  } = $props();
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // svelte-ignore state_referenced_locally
  const names = store.names;
  // svelte-ignore state_referenced_locally
  const agents = store.agents;
  // svelte-ignore state_referenced_locally
  const imageServer = flow.imageServer;
  const labels = {
    chapter: "UI/Agency/EpicArcChapter", accepted: "UI/Agency/EpicArcMissionAccepted", offered: "UI/Agency/EpicArcMissionOffered",
    completed: "UI/Agency/EpicArcComplete", unavailable: "UI/Agency/EpicArcMissionUnavailable",
    firstUnavailable: "UI/Agency/EpicArcMissionUnavailableFirst", conceal: "UI/Menusvc/MenuHints/Unavailable",
    talk: "UI/Chat/StartConversationAgent", done: "UI/Generic/Completed",
  } as const;
  let expanded = $state<number | null>(null);
  let lastArc: number | null = null;
  let lastCurrent: number | null = null;
  $effect(() => {
    if (lastArc !== arc.epicArcID || lastCurrent !== arc.currentChapterID) {
      lastArc = arc.epicArcID;
      lastCurrent = arc.currentChapterID;
      expanded = lastCurrent;
    }
  });
  $effect(() => {
    const ids = new Set<number>();
    for (const chapter of arc.chapters) {
      ids.add(chapter.id);
      for (const mission of chapter.missions) {
        if (mission.nameID) ids.add(mission.nameID);
        if (mission.descriptionID) ids.add(mission.descriptionID);
      }
    }
    flow.requestWords([...Object.values(labels), ...[...ids].map(id => `#${id}`)]);
    if (arc.activeAgentID) {
      flow.loadImageServer();
      flow.requestAgentRecord(arc.activeAgentID);
      flow.requestAgentSolarSystem(arc.activeAgentID);
      flow.requestNames([{ kind: "agent", id: arc.activeAgentID }, { kind: "localizedAgent", id: arc.activeAgentID }]);
    }
  });
  const agentID = $derived(arc.activeAgentID);
  const agent = $derived(agentID === null ? null : $agents.agentRecords[agentID]);
  const systemID = $derived(agentID === null ? null : $agents.agentSolarSystems[agentID] ?? agent?.solarSystemID ?? null);
  $effect(() => {
    if (agent?.corporationID) flow.requestNames([{ kind: "owner", id: agent.corporationID }]);
    if (systemID !== null) flow.requestNames([{ kind: "system", id: systemID }, { kind: "localizedSystem", id: systemID }]);
  });
  const name = $derived(agentID === null ? "" : resolvedName($names.resolved, "agent", agentID, ""));
  const localName = $derived(agentID === null ? null : $names.resolved[`localizedAgent:${agentID}`]);
  const agentName = $derived(localName ? `${localName}*` : name);
  const portraits = $derived(agentID === null ? [] : [portraitUrl($imageServer, agentID, 128), clientTexture(portraitDefaultPath(128))]
    .filter((url): url is string => !!url));
  const word = (label: string, args: TemplateArguments = {}, fallback = "") => plainText(formatTemplate(
    $words.templates[label] ?? fallback, args, { nameOf: (kind, id) => resolvedName($names.resolved, kind, id, "") },
  ));
  function hint(mission: EpicArcChapterMission, title: string): string {
    const state = mission.state === "unavailable" && mission.firstInArc ? labels.firstUnavailable : labels[mission.state];
    const args: TemplateArguments = mission.completedDate ? { completeTime: { type: "long", value: mission.completedDate } } : { agent: mission.agentID };
    return [mission.nameID ? title : "", mission.descriptionID ? word(`#${mission.descriptionID}`) : "", word(state, args)]
      .filter(Boolean).join("\n");
  }
</script>

{#if arc.chapters.length}
  <div class="arc-chapters">
    {#each arc.chapters as chapter, index (chapter.id)}
      {@const title = word(`#${chapter.id}`)}
      {@const current = chapter.id === arc.currentChapterID}
      {@const completed = chapter.missions.every(mission => mission.state === "completed")}
      <button type="button" class="arc-chapter" class:current data-chapter-id={chapter.id} aria-expanded={expanded === chapter.id}
        onclick={() => expanded = expanded === chapter.id ? null : chapter.id}>
        <span aria-hidden="true">{expanded === chapter.id ? "▾" : "▸"}</span>
        <span>{word(labels.chapter, { chapterNum: index + 1, numChapters: arc.chapters.length, chapterName: labelEscaped(title) }, "{chapterNum}/{numChapters} {chapterName}")}</span>
        {#if completed}<span class="arc-done" aria-label={word(labels.done, {}, "Completed")}>✓</span>{/if}
      </button>
      {#if expanded === chapter.id}
        <ul class="arc-missions" data-chapter-missions={chapter.id}>
          {#each chapter.missions as mission (mission.missionID)}
            {@const missionName = mission.nameID ? word(`#${mission.nameID}`) : word(labels.conceal, {}, "Unavailable")}
            <li class="arc-mission" data-mission-state={mission.state} title={hint(mission, missionName)}>
              <span class:arc-done={mission.state === "completed"} aria-hidden="true">{mission.state === "completed" ? "✓" : mission.state === "unavailable" ? "○" : "●"}</span>
              <span>{missionName}</span>
            </li>
            {#if mission.missionID === arc.activeMissionID && agentID !== null && agentName}
              <li class="arc-agent-row">
                <button type="button" class="arc-agent" title={word(labels.talk, {}, "Start Conversation")}
                  ondblclick={() => void onTalk(agentID)} onclick={event => { if (event.detail === 0) void onTalk(agentID); }}>
                  <OwnerPicture name={agentName} urls={portraits} size={40} />
                  <span><strong>{agentName}</strong>
                    {#if systemID !== null}<small>{resolvedName($names.resolved, "system", systemID, "")}</small>{/if}
                    {#if agent?.corporationID}<small>{resolvedName($names.resolved, "owner", agent.corporationID, "")}</small>{/if}
                  </span>
                </button>
              </li>
            {/if}
          {/each}
        </ul>
      {/if}
    {/each}
  </div>
{/if}

<style>
  .arc-chapters { display: grid; gap: 4px; }
  .arc-chapter { display: flex; align-items: center; gap: 8px; width: 100%; text-align: left; padding: 6px 8px; }
  .arc-chapter.current { font-weight: 600; }
  .arc-missions { margin: 0 0 4px 14px; padding: 1px 0 1px 12px; list-style: none; border-left: 1px solid #fff3; }
  .arc-mission { display: flex; align-items: center; gap: 8px; min-height: 26px; }
  .arc-mission[data-mission-state="unavailable"] { opacity: .65; }
  .arc-done { color: #8dc169; }
  .arc-agent-row { margin: 2px 0 4px 16px; }
  .arc-agent { display: flex; align-items: center; gap: 8px; text-align: left; padding: 4px 8px; }
  .arc-agent strong, .arc-agent small { display: block; }
</style>
