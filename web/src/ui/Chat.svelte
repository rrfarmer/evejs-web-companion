<script lang="ts">
  // Local/Corp and private conversations, each with its own roster and history.
  // The page's chatConversations controller owns private creation, invitations
  // and sending order; the BFF holds the XMPP connection. The active backlog is
  // polled while this panel is open, and the per-session invitation listener
  // keeps private membership current even when this panel is put away.
  //
  // A message is shown by its markup as the client's chat shows it (the editor's markup: bridge/mailMarkup.ts). Its
  // links are followed when clicked as the client's link registry follows them (ui/linkFollowers.ts: skill plans, Show
  // Info, the web), each in its colour and with its hint; any other link is underlined with its url as its hint. A link dragged onto the send box (a skill plan's share
  // button: SkillPlanDragData.get_link) is put in at the caret as its markup.
  import { getContext, onDestroy, onMount, tick, untrack } from "svelte";
  import { FLEET_MISSION_LINK_HINT, parseFleetMissionLink } from "../bridge/fleetMissionLink.ts";
  import { parseOpportunityLink } from "../bridge/opportunityLink.ts";
  import { openAgentMissionJob } from "./jobBoardRequests.ts";
  import { BridgeCallError } from "../bridge/callMethod.ts";
  import { createChatPoller } from "../app/chatPoll.ts";
  import { skipWhileBusy } from "../app/skipWhileBusy.ts";
  import { isSessionLost } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow } from "../app/flow.ts";
  import type { ChatChannel } from "../store/types.ts";
  import { resolvedName, type NameRef } from "../store/names.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import { mailBodyLines } from "../bridge/mailMarkup.ts";
  import { helpPointerLinksFromDrop, parseHelpPointerUrl } from "../bridge/helpPointerLink.ts";
  import { FLEET_BROADCAST_SETTINGS_DRAG, fleetBroadcastDragOf } from "../bridge/fleetBroadcastSettingsLink.ts";
  import { labelEscaped } from "../bridge/labelMarkup.ts";
  import { LINK_DRAG_TYPE } from "../bridge/skillPlanLink.ts";
  import { OVERVIEW_PROFILE_DRAG_TYPE } from "../bridge/overviewProfileLink.ts";
  import { ITEM_FILTER_DRAG_TYPE, readInventoryFilters, writeInventoryFilters } from "../bridge/inventoryFilters.ts";
  import { ASSET_ITEM_DRAG_MIME, decodeAssetItemDrag } from "./dragDrop.ts";
  import { droppedFittingDrag, isFittingDrag } from "./fittingDrag.ts";
  import type { DroppedLink } from "../app/flow.ts";
  import { contractLinksFromDrop, itemLinksFromDrop, LINK_WORDS, linkFollowerOf, startLinkDrag, type ItemLink } from "./linkFollowers.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { doubleClickOwner } from "./ownerDoubleClick.ts";
  import { dragCharacter } from "./characterDrag.ts";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import { CHAT_POINTERS } from "../play/uiPointer.ts";
  import { chatWordPattern } from "../bridge/chatWordFilters.ts";
  import ChatWordFilters from "./ChatWordFilters.svelte";
  import ChatModeration from "./ChatModeration.svelte";
  import ChatChannelSettings from "./ChatChannelSettings.svelte";
  import type { ChatMember } from "../store/types.ts";

  let { store, flow, unread, openSkillPlanLink = null, openInventoryFilterLink = null, openChannels }: {
    store: ClientStore;
    flow: AppFlow;
    unread?: ReadonlySet<string>;
    /** A skill plan's link in a message, clicked. */
    openSkillPlanLink?: ((url: string) => void) | null;
    openInventoryFilterLink?: ((url: string) => void) | null;
    openChannels?: () => void;
  } = $props();

  // svelte-ignore state_referenced_locally
  const chat = store.chat;
  const health = $derived(store.health);
  const openJournalMission = getContext<((flow: AppFlow, agentID: number, fleetOwnerID?: number) => void) | undefined>("openJournalMission");
  const openSeparateMission = getContext<((flow: AppFlow, agentID: number, fleetOwnerID?: number) => void) | undefined>("openSeparateMissionDetails");
  // svelte-ignore state_referenced_locally
  const conversations = flow.conversations.state;
  const activity = $derived(flow.conversations.activity);
  const bannedWords = $derived(chatWordPattern($activity.filters.bannedWords, true));
  const highlightedWords = $derived(chatWordPattern($activity.filters.highlightWords, true));
  const channelMenu = new ContextMenu();
  const BLINK_LABEL = "UI/Chat/BlinkOnNewActivity";
  const FILTERS_LABEL = "UI/Chat/ConfigureWordFiltersAndHighlights";
  const MOTD_LABEL = "UI/Chat/ReloadChannelMOTD";
  const GEAR_MOTD_LABEL = "UI/Chat/ReloadMOTD";
  const MOTD_CATEGORIES = new Set(["corp", "alliance", "fleet", "player", "system"]);
  const SETTINGS_LABEL = "UI/Chat/ChannelSettingsSection";
  const CONFIGURATION_LABEL = "UI/Chat/Configuration";
  const OPEN_CONFIGURATION_LABEL = "UI/Chat/OpenChannelSettingsWnd";
  const CHANNELS_LABEL = "UI/Neocom/ChatChannelsBtn";
  let displayedMotd = $state<{ room: string; pilotID: number | null; text: string } | null>(null);
  let wordFiltersOpen = $state(false);
  let moderation = $state<{ room: string; action: "mute" | "kick"; member: ChatMember } | null>(null);
  let settingsRoom = $state<string | null>(null);
  // svelte-ignore state_referenced_locally
  const names = store.names;
  // svelte-ignore state_referenced_locally
  const live = store.live;

  // R7d — resolve each channel's identity to a NAME: Local → its solar system,
  // Corp → the corporation. Batched + cached by the flow; the raw room string
  // (local_<systemID> / corp_<corpID>) is never rendered.
  $effect(() => {
    const refs: NameRef[] = [];
    if ($chat.local.solarSystemID) {
      refs.push({ kind: "system", id: $chat.local.solarSystemID });
    }
    if ($chat.corp.corporationID) {
      refs.push({ kind: "corporation", id: $chat.corp.corporationID });
    }
    if (refs.length > 0) {
      flow.requestNames(refs);
    }
  });

  // R10 — messages now arrive live over the push channel, so the backlog poll
  // drops to a slow safety net while the channel is delivering and snaps back
  // to the old fast cadence whenever it is not. The poll still covers roster
  // changes (which the channel does not carry) and keeps the held session warm.
  // ⚠ GUARDED. `createChatPoller` arms a plain interval, so without this a slow
  // chat read stacks up beat on beat and the requests it displaces from the
  // browser's connection pool are the ones that visibly fail. See
  // app/skipWhileBusy.ts.
  const chatBeat = skipWhileBusy(refresh);
  const poller = createChatPoller({
    status: () => store.get().live.status,
    refresh: () => void chatBeat(),
  });
  let busy = $state(false);
  let error = $state("");
  let draft = $state("");
  let drafts: Record<string, string> = {}, draftFor = "";
  const activeKey = $derived($conversations.active ?? $chat.activeChannel);
  // svelte-ignore state_referenced_locally
  const station = store.station;
  const pilotID = $derived($station.online?.characterID ?? null);
  $effect(() => {
    const key = `${pilotID}:${activeKey}`;
    untrack(() => { if (draftFor) drafts[draftFor] = draft; draftFor = key; draft = drafts[key] ?? ""; });
  });
  $effect(() => {
    if (settingsRoom && $chat.corp.roomName !== settingsRoom &&
        !$conversations.rooms.some(({ state }) => state.roomName === settingsRoom)) settingsRoom = null;
  });
  let sendBox = $state<HTMLInputElement | undefined>(undefined);

  // svelte-ignore state_referenced_locally
  const words = store.words;
  function linkWord(label: string): string {
    const template = $words.templates[label];
    return plainText(formatTemplate(typeof template === "string" ? template : LINK_WORDS[label] ?? "", {}, { nameOf: () => "" }));
  }

  function openChannelMenu(event: MouseEvent | KeyboardEvent, channel: string) {
    event.preventDefault();
    const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const pointer = event instanceof MouseEvent && (event.clientX || event.clientY) ? event : null;
    const state = channel === "local" || channel === "corp" ? store.chat.get()[channel] :
      flow.conversations.state.get().rooms.find(room => room.channel === channel)?.state;
    const room = state?.roomName;
    const fleet = store.fleet.get();
    const fleetMotd = channel === "fleet" && room === `fleet_${fleet.authoritativeFleetID}` && fleet.fleet
      ? fleet.fleet.motd.value ?? fleet.fleet.initState.value?.motd : undefined;
    const text = fleetMotd ?? state?.motd;
    const gear = event.type === "click";
    const motdLabel = gear ? GEAR_MOTD_LABEL : MOTD_LABEL;
    const entries: ContextEntry[] = [
      {
        label: linkWord(BLINK_LABEL) || "Blink on New Activity", path: BLINK_LABEL,
        checked: !$activity.disabled.has(channel), checkbox: true, run: () => flow.conversations.toggleActivityBlink(channel),
      },
      {
        label: linkWord(FILTERS_LABEL) || "Configure Word Filters and Highlights", path: FILTERS_LABEL,
        run: () => { wordFiltersOpen = true; },
      },
      ...(room && MOTD_CATEGORIES.has(room.split("_", 1)[0]) ? [{
        label: linkWord(motdLabel) || (gear ? "Reload MOTD" : "Reload Channel's MOTD"), path: motdLabel,
        pointer: channel === "corp" ? CHAT_POINTERS.corpMotd : channel === "fleet" ? CHAT_POINTERS.fleetMotd : undefined,
        run: () => {
          if (!text) return;
          if (channel === "corp") void switchChannel(channel);
          else flow.conversations.select(channel);
          displayedMotd = { room, pilotID, text };
        },
      }] : []),
    ];
    const x = pointer?.clientX ?? bounds.left, y = pointer?.clientY ?? bounds.bottom;
    const proxyControlled = (channel === "corp" || channel === "fleet" || channel === "alliance") &&
      Boolean(room?.startsWith(`${channel}_`));
    // _should_show_channel_settings_option: a private conversation's owner or operator has Settings too
    const privateRoom = Boolean(room && /^private_\d+_\d+$/.test(room));
    if (!room || (!proxyControlled && !privateRoom && !/^(?:player_\d+|system_\d+(?:_\d+)+)$/.test(room))) {
      channelMenu.open(x, y, entries);
      return;
    }

    const path = gear ? OPEN_CONFIGURATION_LABEL : CONFIGURATION_LABEL;
    const settings: ContextEntry = {
      label: linkWord(path) || (gear ? "Open Channel Setting Window" : "Configuration"),
      path,
      run: () => {
        const joined = channel === "corp" ? store.chat.get().corp.roomName === room :
          flow.conversations.state.get().rooms.some(({ state }) => state.roomName === room);
        if (pilotID === requestedPilot && joined) settingsRoom = room;
      },
    };
    const requestedPilot = pilotID;
    if (!proxyControlled && !privateRoom && flow.conversations.canOpenElevatedChannelSettings()) {
      channelMenu.open(x, y, [settings, ...entries]);
      return;
    }
    const update = channelMenu.open(x, y, entries);
    const eligible = proxyControlled || privateRoom ? flow.proxyChatSettingsAvailable(room) : flow.readChatChannelDirectory(null).then(rows => {
      const affiliation = rows.find(row => row.roomName === room)?.affiliation;
      return affiliation === "owner" || affiliation === "admin";
    });
    void eligible.then(available => {
      if (pilotID === requestedPilot && available) update([settings, ...entries]);
    }).catch(() => {});
  }

  function canModerate(member: ChatMember): boolean {
    // XmppChannelMenu: in any room, a moderator pilot moderates a member who is no moderator (not the system owner, 1)
    return !!active.roomName && member.characterID > 1 && member.characterID !== pilotID &&
      member.role !== "moderator" && active.roster.some(row => row.characterID === pilotID && row.role === "moderator");
  }
  const REPORT_SPAM_LABEL = "UI/Chat/ReportIskSpammer";

  function canReport(characterID: number): boolean {
    return !!active.roomName && pilotID !== null && characterID > 1 && characterID !== pilotID;
  }

  function openMemberMenu(event: MouseEvent | KeyboardEvent, characterID: number, name: string) {
    const room = active.roomName;
    if (!room || !canReport(characterID)) return;
    event.preventDefault();
    const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const pointer = event instanceof MouseEvent && (event.clientX || event.clientY) ? event : null;
    const entries: ContextEntry[] = [{
      label: linkWord(REPORT_SPAM_LABEL) || "Report ISK Spammer",
      path: REPORT_SPAM_LABEL,
      run: () => void run(() => flow.reportChatSpammer(room, characterID, name)),
    }];
    const member = active.roster.find(row => row.characterID === characterID);
    if (member && canModerate(member)) {
      const muted = member.role === "visitor";
      const muteLabel = muted ? "Unmute" : "Mute";
      entries.push({
        label: linkWord("UI/Chat/Channel") || "Channel",
        sub: [
          { label: linkWord(`UI/Chat/${muteLabel}`) || muteLabel, run: () => {
            if (muted) void run(() => flow.moderateChatMember(room, characterID, "unmute"));
            else moderation = { room, action: "mute", member };
          } },
          { label: linkWord("UI/Chat/Kick") || "Kick", run: () => { moderation = { room, action: "kick", member }; } },
        ],
      });
    }
    channelMenu.open(pointer?.clientX ?? bounds.left, pointer?.clientY ?? bounds.bottom, entries);
  }

  function displayWords(text: string): readonly { text: string; highlighted?: boolean }[] {
    const cleaned = bannedWords ? text.replace(bannedWords, "***") : text;
    if (!highlightedWords) return [{ text: cleaned }];
    const runs: { text: string; highlighted?: boolean }[] = [];
    let end = 0;
    for (const match of cleaned.matchAll(highlightedWords)) {
      if (match.index > end) runs.push({ text: cleaned.slice(end, match.index) });
      runs.push({ text: match[0], highlighted: true });
      end = match.index + match[0].length;
    }
    if (end < cleaned.length) runs.push({ text: cleaned.slice(end) });
    return runs;
  }

  /** How a link in a message is followed (ui/linkFollowers.ts: the client's link registry), or null where it is not. */
  function followerOf(url: string, text: string) {
    const shared = parseFleetMissionLink(url);
    if (shared && (shared.characterID === pilotID || openSeparateMission)) {
      return {
        kind: "showInfo",
        hint: linkWord(FLEET_MISSION_LINK_HINT) || "View Opportunity",
        follow: (event?: MouseEvent) => {
          if ($health.jobBoardMode !== "full" && openJournalMission) {
            openJournalMission(flow, shared.agentID, shared.characterID === pilotID ? undefined : shared.characterID);
          } else if (shared.characterID !== pilotID) openSeparateMission?.(flow, shared.agentID, shared.characterID);
          else if (event?.shiftKey && openSeparateMission) openSeparateMission(flow, shared.agentID);
          else openAgentMissionJob(shared.agentID);
        },
      };
    }
    return linkFollowerOf(url, flow, openSkillPlanLink, linkWord, text, openInventoryFilterLink);
  }

  /** chat/client/const.py MAX_MESSAGE_LENGTH: the most the chat's text holds, its tags counted (EditPlainText countWithTags). */
  const MAX_MESSAGE_LENGTH = 1024;

  /** A link or a fitting dragged over the send box is taken. */
  function linkDragOver(event: DragEvent): void {
    const types = event.dataTransfer?.types;
    if (types?.includes(LINK_DRAG_TYPE) || types?.includes(OVERVIEW_PROFILE_DRAG_TYPE) || types?.includes(ITEM_FILTER_DRAG_TYPE) ||
        types?.includes(FLEET_BROADCAST_SETTINGS_DRAG) || types?.includes(ASSET_ITEM_DRAG_MIME) || isFittingDrag(event)) event.preventDefault();
  }

  // eveEditPlainText adds links in scroll order, preserving the text on either side of the caret.
  async function insertItemLinks(links: readonly ItemLink[], separator?: string): Promise<void> {
    const original = draft;
    const channel = store.get().chat.activeChannel;
    const at = sendBox?.selectionStart ?? original.length;
    let inserted = "";
    for (const { url, text } of links) {
      const prefix = inserted ? separator ?? "" : at > 0 ? " " : "";
      const markup = await flow.droppedLinkMarkup({ kind: "link", url, text: labelEscaped(text) }, {
        length: original.length + inserted.length + prefix.length + (separator ? 0 : 1), selected: 0, max: MAX_MESSAGE_LENGTH,
      });
      if (markup === null) break;
      inserted += prefix + markup + (separator ? "" : " ");
    }
    if (!inserted || draft !== original || store.get().chat.activeChannel !== channel) return;
    draft = original.slice(0, at) + inserted + original.slice(at);
    await tick();
    sendBox?.setSelectionRange(at + inserted.length, at + inserted.length);
  }

  /**
   * A link or a fitting dropped on the send box (eveEditPlainText.OnDropData): its markup (<a href="url">text</a>,
   * evelink.Link; a fitting's its link, format_fitting_url) put in at the caret, as the room left lets it
   * (flow.droppedLinkMarkup). What was dropped is read before any await, as a drop's data can only be.
   */
  function linkDropped(event: DragEvent): void {
    const assetRows = decodeAssetItemDrag(event.dataTransfer?.getData(ASSET_ITEM_DRAG_MIME));
    if (assetRows.length > 0) {
      event.preventDefault();
      void insertItemLinks(assetRows.map(row => ({
        url: `showinfo:${row.typeID}//${row.itemID}${row.shipOwnerID === null ? "" : `//${row.shipOwnerID}`}`,
        text: row.name,
      }))).catch(() => {});
      return;
    }
    const profileRaw = event.dataTransfer?.getData(OVERVIEW_PROFILE_DRAG_TYPE);
    let profile: DroppedLink | null = null;
    const broadcast = fleetBroadcastDragOf(event.dataTransfer?.getData(FLEET_BROADCAST_SETTINGS_DRAG));
    if (broadcast) profile = { kind: "fleetBroadcastSettings", ...broadcast };
    else if (profileRaw) {
      try {
        const p = JSON.parse(profileRaw) as { text?: unknown; data?: unknown };
        if (typeof p.text === "string" && p.data && typeof p.data === "object") profile = { kind: "overviewProfile", text: p.text, data: p.data as Record<string, unknown> };
      } catch { /* not one */ }
    }
    const filterRaw = profile === null ? event.dataTransfer?.getData(ITEM_FILTER_DRAG_TYPE) : null;
    if (filterRaw) {
      try {
        const p = JSON.parse(filterRaw) as { text?: unknown; filter?: unknown };
        // the filter read back as a kept one is, so that only a well-formed filter is shared
        const filter = readInventoryFilters(writeInventoryFilters([p.filter as never]))[0];
        if (typeof p.text === "string" && filter) profile = { kind: "itemFilter", text: p.text, filter };
      } catch { /* not one */ }
    }
    const fitting = profile === null ? droppedFittingDrag(event) : null;
    const raw = fitting === null && profile === null ? event.dataTransfer?.getData(LINK_DRAG_TYPE) : null;
    if (profile === null && fitting === null && !raw) return;
    event.preventDefault();
    let dropped: DroppedLink;
    if (profile !== null) {
      dropped = profile;
    } else if (fitting?.kind === "source") {
      dropped = { kind: "fittingSource", source: fitting.source };
    } else if (fitting !== null) {
      dropped = { kind: "fitting", shipTypeID: fitting.fitting.shipTypeID, fitData: fitting.fitting.fitData, name: fitting.fitting.name };
    } else {
      let link: unknown;
      try {
        link = JSON.parse(raw ?? "");
      } catch {
        return;
      }
      if (Array.isArray(link)) {
        const pointers = helpPointerLinksFromDrop(link);
        const items = pointers.length ? [] : itemLinksFromDrop(link);
        const links = pointers.length ? pointers : items.length ? items : contractLinksFromDrop(link);
        if (links.length > 0) void insertItemLinks(links, pointers.length ? " » " : undefined).catch(() => {});
        return;
      }
      if (!link || typeof link !== "object" || !("url" in link) || !("text" in link) ||
          typeof link.url !== "string" || typeof link.text !== "string") return;
      const plain = parseHelpPointerUrl(link.url) || parseFleetMissionLink(link.url) || parseOpportunityLink(link.url) !== null;
      dropped = { kind: "link", url: link.url, text: plain ? labelEscaped(link.text) : link.text };
    }
    const at = sendBox?.selectionStart ?? draft.length;
    const selected = Math.abs((sendBox?.selectionEnd ?? at) - at);
    void flow.droppedLinkMarkup(dropped, { length: draft.length, selected, max: MAX_MESSAGE_LENGTH }).then((markup) => {
      if (markup === null) return;
      const place = Math.min(at, draft.length);
      draft = draft.slice(0, place) + markup + draft.slice(place);
    }).catch(() => {});
  }

  const CHANNELS: readonly { id: ChatChannel; label: string }[] = [
    { id: "local", label: "Local" },
    { id: "corp", label: "Corp" },
  ];

  function currentChannel(): ChatChannel {
    return store.get().chat.activeChannel;
  }

  async function run(action: () => Promise<void>): Promise<void> {
    if (busy) {
      return;
    }
    busy = true;
    error = "";
    try {
      await action();
    } catch (cause) {
      if (isSessionLost(cause)) {
        error = "The live session ended (idle timeout or another client took over).";
      } else {
        error =
          panelErrorWords(cause);
      }
    } finally {
      busy = false;
    }
  }

  async function refresh(): Promise<void> {
    await run(() => flow.conversations.state.get().active ? flow.conversations.refresh() : flow.loadChat(currentChannel()));
  }

  async function switchChannel(channel: ChatChannel): Promise<void> {
    if (channel === currentChannel() && flow.conversations.state.get().active === null) {
      return;
    }
    flow.setChatChannel(channel);
    await refresh();
  }

  async function send(): Promise<void> {
    const text = draft.trim();
    if (!text) {
      return;
    }
    const channel = currentChannel(), room = flow.conversations.state.get().active, key = draftFor;
    await run(async () => {
      if (room) await flow.conversations.send(room, text); else await flow.sendChatMessage(channel, text);
      if (draftFor === key) draft = ""; else drafts[key] = "";
    });
  }

  function onSubmit(event: SubmitEvent): void {
    event.preventDefault();
    void send();
  }

  onMount(() => {
    flow.requestWords([...Object.keys(LINK_WORDS), FLEET_MISSION_LINK_HINT, BLINK_LABEL, FILTERS_LABEL, MOTD_LABEL, GEAR_MOTD_LABEL, SETTINGS_LABEL, CONFIGURATION_LABEL, OPEN_CONFIGURATION_LABEL, CHANNELS_LABEL, REPORT_SPAM_LABEL,
      ...["Channel", "Mute", "Unmute", "Kick"].map(label => `UI/Chat/${label}`)]);
    void refresh();
    poller.start();
  });

  // Re-arm the poll cadence when the live channel connects or drops.
  $effect(() => {
    void $live.status;
    poller.sync();
  });

  onDestroy(() => {
    // Closing the tab stops polling.
    poller.stop();
    channelMenu.close();
  });

  // The active channel's decoded state (roster + backlog).
  const activeRoom = $derived($conversations.rooms.find(room => room.channel === $conversations.active) ?? null);
  const active = $derived(activeRoom?.state ?? $chat[$chat.activeChannel]);
  const settingsPointer = $derived(activeKey === "corp" ? CHAT_POINTERS.corpSettings :
    activeKey === "fleet" ? CHAT_POINTERS.fleetSettings : undefined);
  const visibleMotd = $derived(displayedMotd && displayedMotd.room === active.roomName &&
    displayedMotd.pilotID === pilotID ? displayedMotd.text : "");
  const localMode = $derived(!activeRoom && $chat.activeChannel === "local" ? active.roomName?.split("_")[0] : undefined);
  const delayedLocal = $derived(localMode === "wormhole" || localMode === "nullsec" || localMode === "triglavian");

  // A line's speaker is named from the table of owners, as the client's window names it (xmppchatsvc.py
  // _HandleMessageFromAdmin: window.Receive(charid), cfg.eveowners), not from the room's roster alone: the room's own
  // voice (its message of the day) speaks as owner 1, the EVE System, who is in no roster and came out "Character 1".
  // The roster's name stands while the owner's is asked for.
  $effect(() => {
    const ids = new Set(active.messages.map((message) => message.characterID).filter((id) => id > 0));
    if (localMode) for (const member of active.roster) ids.add(member.characterID);
    if (ids.size > 0) flow.requestNames([...ids].map((id) => ({ kind: "owner" as const, id })));
  });
  function speakerName(message: { readonly characterID: number; readonly characterName: string }): string {
    return resolvedName($names.resolved, "owner", message.characterID, message.characterName);
  }

  // The active channel's resolved name (Local → system, Corp → corporation), or
  // "" while it resolves — the header then shows just "Local" / "Corp", never the
  // raw room string.
  const channelName = $derived(
    $chat.activeChannel === "corp"
      ? resolvedName($names.resolved, "corporation", active.corporationID, "")
      : resolvedName($names.resolved, "system", active.solarSystemID, ""),
  );
</script>

<section class="panel">
  <header class="panel-head">
    <h2 class="panel-title">Chat</h2>
  </header>
  <nav class="tabs" style="flex-wrap: wrap">
    {#each CHANNELS as channel (channel.id)}
      <button
        type="button"
        class:active={$conversations.active === null && $chat.activeChannel === channel.id}
        data-ui-pointer={CHAT_POINTERS[channel.id]}
        data-unread={unread?.has(channel.id) || undefined}
        disabled={busy}
        oncontextmenu={(event) => openChannelMenu(event, channel.id)}
        onkeydown={(event) => { if (event.key === "ContextMenu" || event.shiftKey && event.key === "F10") openChannelMenu(event, channel.id); }}
        onclick={() => switchChannel(channel.id)}
      >
        {channel.label}
      </button>
    {/each}
    {#each $conversations.rooms as room (room.channel)}
      <button type="button" class:active={$conversations.active === room.channel} data-unread={unread?.has(room.channel) || undefined}
        data-ui-pointer={room.channel === "fleet" ? CHAT_POINTERS.fleet : undefined}
        disabled={busy} onclick={() => flow.conversations.select(room.channel)}
        oncontextmenu={(event) => openChannelMenu(event, room.channel)}
        onkeydown={(event) => { if (event.key === "ContextMenu" || event.shiftKey && event.key === "F10") openChannelMenu(event, room.channel); }}>{room.title}</button>
    {/each}
    {#if openChannels}
      <button type="button" class="minor" data-ui-pointer={CHAT_POINTERS.channels} onclick={openChannels}>
        {linkWord(CHANNELS_LABEL) || "Open Channels"}
      </button>
    {/if}
    <button type="button" class="minor" data-ui-pointer={settingsPointer} onclick={event => openChannelMenu(event, activeKey)}
      aria-label={linkWord(SETTINGS_LABEL) || "Channel Settings"} title={linkWord(SETTINGS_LABEL) || "Channel Settings"}>⚙</button>
    {#if activeRoom}<button type="button" class="minor" disabled={busy || $conversations.busy} aria-label="Close conversation" onclick={() => run(() => flow.conversations.close(activeRoom!.channel))}>×</button>{/if}
    <button type="button" disabled={busy} onclick={() => refresh()}>Refresh</button>
  </nav>
  {#if error}
    <p class="error">{error}</p>
  {/if}
  {#if $conversations.error}<p class="error">{$conversations.error}</p>{/if}
  {#if $chat.error}
    <p class="error">{$chat.error}</p>
  {/if}
</section>

<section data-chat-active={activeRoom?.channel ?? $chat.activeChannel}>
  <h2>
    {activeRoom?.title ?? ($chat.activeChannel === "corp" ? "Corp" : "Local")}
    {#if !activeRoom && channelName}<span class="note">· {channelName}</span>{/if}
  </h2>
  {#if !active.loaded}
    <p class="note">Loading…</p>
  {:else if localMode === "nolocal"}
    <p class="note">Local chat is unavailable in this system.</p>
  {:else if !activeRoom && $chat.activeChannel === "corp" && active.corporationID === null}
    <p class="note">This character is not in a corporation.</p>
  {:else}
    <div class="chat-grid">
      <div class="messages">
        <h3>Messages</h3>
        {#if visibleMotd}
          <p class="note" role="status" data-chat-motd>{plainText(visibleMotd)}</p>
        {/if}
        {#if active.messages.length === 0}
          <p class="empty">No recent messages.</p>
        {:else}
          <ul class="message-list">
            {#each active.messages as message, index (index)}
              <li>
                {#if canReport(message.characterID)}
                  <button type="button" class="author" aria-haspopup="menu"
                    onclick={event => openMemberMenu(event, message.characterID, speakerName(message))}
                    oncontextmenu={event => openMemberMenu(event, message.characterID, speakerName(message))}
                    onkeydown={event => { if (event.key === "ContextMenu" || event.shiftKey && event.key === "F10") openMemberMenu(event, message.characterID, speakerName(message)); }}>{speakerName(message)}</button>{:else}<span class="author">{speakerName(message)}</span>{/if}:
                <span class="body">{#each mailBodyLines(message.message) as line, place (place)}{#if place > 0}<br />{/if}{#each line as run, at (at)}{@const follower = run.link === null ? null : followerOf(run.link, run.text)}{#if follower !== null}<button type="button" class="evelink {follower.kind}" title={follower.hint} onclick={follower.follow} draggable="true" ondragstart={(event) => startLinkDrag(event, run.link ?? "", run.text)}>{@render filteredWords(run.text)}</button>{:else}<span class:chat-bold={run.bold} class:chat-italic={run.italic} class:chat-underline={run.underline || run.link !== null} title={run.link ?? undefined}>{@render filteredWords(run.text)}</span>{/if}{/each}{/each}</span>
              </li>
            {/each}
          </ul>
        {/if}
      </div>
      <div class="roster">
        <h3>{delayedLocal ? "Recent speakers" : `Members (${active.roster.length})`}</h3>
        {#if active.roster.length === 0}
          <p class="empty">No members visible.</p>
        {:else}
          <ul class="roster-list">
            {#each active.roster as member (member.characterID)}
              <li draggable="true" ondragstart={event => dragCharacter(event, member.characterID, member.name)}
                tabindex={canReport(member.characterID) ? 0 : undefined}
                oncontextmenu={(event) => openMemberMenu(event, member.characterID, resolvedName($names.resolved, "owner", member.characterID, member.name))}
                onkeydown={(event) => { if (event.key === "ContextMenu" || event.shiftKey && event.key === "F10") openMemberMenu(event, member.characterID, resolvedName($names.resolved, "owner", member.characterID, member.name)); }}
                ondblclick={() => void run(() => doubleClickOwner(flow, member.characterID))}>{localMode ? resolvedName($names.resolved, "owner", member.characterID, member.name) : member.name}</li>
            {/each}
          </ul>
        {/if}
      </div>
    </div>

    <form class="send-box" onsubmit={onSubmit}>
      <input
        type="text"
        bind:this={sendBox}
        bind:value={draft}
        ondragover={linkDragOver}
        ondrop={linkDropped}
        maxlength={MAX_MESSAGE_LENGTH}
        placeholder={`Message ${activeRoom?.title ?? ($chat.activeChannel === "corp" ? "Corp" : "Local")}…`}
        disabled={busy}
      />
      <button type="submit" disabled={busy || draft.trim().length === 0}>Send</button>
    </form>
  {/if}
</section>

{#snippet filteredWords(text: string)}
  {#each displayWords(text) as word}{#if word.highlighted}<strong class="chat-highlight">{word.text}</strong>{:else}{word.text}{/if}{/each}
{/snippet}
{#if wordFiltersOpen}<ChatWordFilters {store} {flow} close={() => { wordFiltersOpen = false; }} />{/if}
{#if moderation}<ChatModeration {store} {flow} {...moderation} close={() => { moderation = null; }} />{/if}
{#if settingsRoom}
  <ChatChannelSettings {store} {flow} room={settingsRoom} close={() => { settingsRoom = null; }}
    saved={() => { settingsRoom = null; }} ownershipLost={() => { settingsRoom = null; }} />
{/if}

<style>
  .chat-highlight { color: #64c75b; }
  .tabs button[data-unread="true"] { box-shadow: inset 0 -2px rgb(243, 144, 88); }
  .chat-bold { font-weight: 700; }
  .chat-italic { font-style: italic; }
  .chat-underline { text-decoration: underline; }
  .chat-grid {
    display: grid;
    grid-template-columns: 1fr minmax(140px, 220px);
    gap: 1rem;
    align-items: start;
  }
  .message-list,
  .roster-list {
    list-style: none;
    margin: 0;
    padding: 0;
    max-height: 20rem;
    overflow-y: auto;
  }
  .message-list li {
    padding: 0.15rem 0;
  }
  .message-list .author {
    font-weight: 600;
  }
  .message-list button.author {
    border: 0;
    padding: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .roster-list li {
    padding: 0.1rem 0;
  }
  .send-box {
    display: flex;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }
  .send-box input {
    flex: 1;
  }
  @media (max-width: 640px) {
    .chat-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
