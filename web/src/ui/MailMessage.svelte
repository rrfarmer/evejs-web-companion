<script lang="ts">
  import { getContext } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { MailHeaderRow, MailOpenMessage } from "../store/types.ts";
  import { isAllianceOwner, isCorporationOwner } from "../bridge/mail.ts";
  import { mailBodyLines } from "../bridge/mailMarkup.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import { LINK_WORDS, linkFollowerOf, startLinkDrag } from "./linkFollowers.ts";
  import { FLEET_MISSION_LINK_HINT, parseFleetMissionLink } from "../bridge/fleetMissionLink.ts";
  import { openAgentMissionJob } from "./jobBoardRequests.ts";
  import { dragCharacter } from "./characterDrag.ts";

  let {
    store, flow, message, header, sender, audience, date,
    openSkillPlanLink = null, openInventoryFilterLink = null,
  }: {
    store: ClientStore;
    flow: AppFlow;
    message: MailOpenMessage;
    header: MailHeaderRow | null;
    sender: string;
    audience: string;
    date: string;
    openSkillPlanLink?: ((url: string) => void) | null;
    openInventoryFilterLink?: ((url: string) => void) | null;
  } = $props();

  const words = $derived(store.words);
  const station = $derived(store.station);
  const health = $derived(store.health);
  const openJournalMission = getContext<((flow: AppFlow, agentID: number, fleetOwnerID?: number) => void) | undefined>("openJournalMission");
  const openSeparateMission = getContext<((flow: AppFlow, agentID: number, fleetOwnerID: number) => void) | undefined>("openSeparateMissionDetails");
  function word(label: string, own: string): string {
    const template = $words.templates[label];
    return typeof template === "string" ? template : own;
  }
  function followerOf(url: string, text: string) {
    const mission = parseFleetMissionLink(url);
    const own = mission?.characterID === $station.online?.characterID;
    if (mission && (own || openSeparateMission)) {
      return {
        kind: "showInfo",
        hint: plainText(word(FLEET_MISSION_LINK_HINT, "Open Opportunity")),
        follow: () => {
          if ($health.jobBoardMode !== "full" && openJournalMission) {
            openJournalMission(flow, mission.agentID, own ? undefined : mission.characterID);
          } else if (own) openAgentMissionJob(mission.agentID);
          else openSeparateMission?.(flow, mission.agentID, mission.characterID);
        },
      };
    }
    return linkFollowerOf(url, flow, openSkillPlanLink, (label) => word(label, LINK_WORDS[label] ?? ""), text, openInventoryFilterLink);
  }
</script>

<div class="mail-message" data-mail-message={message.messageID}>
  <h2>{header ? header.title || "(no subject)" : "Message"}</h2>
  {#if header}
    <p class="note">
      <!-- The date as the reading pane writes it, FmtDate(sentDate, 'ls') (mailSvc.py 1092), as the list does. -->
      From
      {#if header.senderID > 0 && header.senderID !== header.toListID
          && !isCorporationOwner(header.senderID) && !isAllianceOwner(header.senderID)}
        <span role="group" draggable="true" ondragstart={event => {
          if (header) dragCharacter(event, header.senderID, sender);
        }}>{sender}</span>,
      {:else}{sender},{/if} to {audience},
      {date || "—"}.
    </p>
  {/if}
  {#if message.unreadable}
    <!-- The body arrived but would not inflate. Say so; show no garbage. -->
    <p class="error">This message arrived damaged and cannot be read.</p>
  {:else}
    <!-- The body's markup as the client's reading pane shows it: its lines, and in them runs as marked. -->
    <div class="mail-body">
      {#each mailBodyLines(message.body) as line, place (place)}
        <p class="mail-line">{#each line as run, at (at)}{@const follower = run.link === null ? null : followerOf(run.link, run.text)}{#if follower !== null}<button
              type="button"
              class="evelink {follower.kind}"
              class:mail-italic={run.italic}
              title={follower.hint}
              draggable="true"
              ondragstart={(event) => startLinkDrag(event, run.link ?? "", run.text)}
              onclick={follower.follow}>{run.text}</button>{:else}<span
              class:mail-bold={run.bold}
              class:mail-italic={run.italic}
              class:mail-underline={run.underline || run.link !== null}
              title={run.link ?? undefined}>{run.text}</span>{/if}{/each}</p>
      {/each}
    </div>
  {/if}
  {#if message.markedRead === null}
    <p class="note">
      This message could not be marked as read just now, so it may still
      show as unread.
    </p>
  {/if}
</div>

<style>
  .mail-message { overflow-wrap: anywhere; min-width: 0; text-align: left; }
  .mail-message h2 { margin: 0 0 4px; }
  .mail-message p.note { margin: 0 0 7px; }
  .mail-body { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.4; }
  .mail-line { margin: 0; min-height: 1lh; }
  .mail-bold { font-weight: bold; }
  .mail-italic { font-style: italic; }
  .mail-underline { text-decoration: underline; }
</style>
