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
  //
  // The look is the client's chat window (xmppchatclient/xmppchatwindow.py, xmppchatentry.py, xmppchatuserentry2.py, measured on
  // the live client): the channels' tabs as the window's header with Open Channels (+) and the More menu, the messages each
  // with its speaker's portrait, the members at the right behind a line, the text box under them (Enter sends). Its settings
  // are in chatSettings.ts.
  import { getContext, onDestroy, onMount, tick, untrack } from "svelte";
  import { FLEET_MISSION_LINK_HINT, parseFleetMissionLink } from "../bridge/fleetMissionLink.ts";
  import { parseOpportunityLink } from "../bridge/opportunityLink.ts";
  import { parseAchievementLink } from "../bridge/achievementLinks.ts";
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
  import type { ChatMember, ChatMessage } from "../store/types.ts";
  import ChatHiddenMessages from "./ChatHiddenMessages.svelte";
  import { CHAT_FONT_SIZES, chatChannelView, chatSettingsChanged, COLLAPSE_LINES, hiddenMessagePattern, hidesMessages,
    MESSAGE_MODE, MESSAGE_MODE_WORDS, setChatChannelView, type ChatChannelView } from "./chatSettings.ts";
  import { applyWindowFlags, windowActionEntries, WINDOW_ACTION_WORDS } from "./windowFlags.ts";
  import { portraitDefaultPath, portraitUrl } from "./ownerImages.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import { flagMarkup } from "../play/overview.ts";
  import { characterFlag, type OverviewRelationships } from "../play/overviewFilters.ts";
  import { authoritativeFleetMemberCharacterIDs } from "../bridge/fleetCenter.ts";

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
  const MOTD_CATEGORIES = new Set(["corp", "alliance", "fleet", "player", "system"]);
  const SETTINGS_LABEL = "UI/Chat/ChannelSettingsSection";
  const CONFIGURATION_LABEL = "UI/Chat/Configuration";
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
  let sendBox = $state<HTMLTextAreaElement | undefined>(undefined);

  // The channel's settings, read again when one changes.
  // svelte-ignore state_referenced_locally
  const account = store.session;
  const accountID = $derived($account.accountID ?? 0);
  const view = $derived.by(() => { void $chatSettingsChanged; return chatChannelView(accountID, activeKey); });
  const setView = (change: Partial<ChatChannelView>) => setChatChannelView(accountID, activeKey, change);
  let hiddenOpen = $state<{ category: string; room: string; channelName: string } | null>(null);
  /** ClearContent: each room's messages up to a time, taken off this window. */
  let cleared = $state<Record<string, number>>({});
  /** _ExpandEntry: the collapsed messages opened again, by their keys. */
  let expanded = $state<ReadonlySet<string>>(new Set());

  // svelte-ignore state_referenced_locally
  const words = store.words;
  function linkWord(label: string): string {
    const template = $words.templates[label];
    return plainText(formatTemplate(typeof template === "string" ? template : LINK_WORDS[label] ?? "", {}, { nameOf: () => "" }));
  }

  /** The client's word for a label, else the English one given. */
  const say = (path: string, own: string) => linkWord(path) || own;

  /**
   * The window's More menu (Window.GetMenuMoreOptions, then XmppChatWindow._AddChannelMenu), from its button, and from a
   * right-click on a channel's tab.
   */
  function openChannelMenu(event: MouseEvent | KeyboardEvent, channel: string) {
    event.preventDefault();
    if (channel !== activeKey) {
      if (channel === "local" || channel === "corp") void switchChannel(channel);
      else flow.conversations.select(channel);
    }
    const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const fromButton = event.type === "click";
    const pointer = !fromButton && event instanceof MouseEvent && (event.clientX || event.clientY) ? event : null;
    const state = channel === "local" || channel === "corp" ? store.chat.get()[channel] :
      flow.conversations.state.get().rooms.find(room => room.channel === channel)?.state;
    const room = state?.roomName;
    const title = channelTitle(channel);
    const category = room?.split("_", 1)[0] ?? channel;
    const fleet = store.fleet.get();
    const fleetMotd = channel === "fleet" && room === `fleet_${fleet.authoritativeFleetID}` && fleet.fleet
      ? fleet.fleet.motd.value ?? fleet.fleet.initState.value?.motd : undefined;
    const text = fleetMotd ?? state?.motd;
    const kept = chatChannelView(accountID, channel);
    const set = (change: Partial<ChatChannelView>) => () => setChatChannelView(accountID, channel, change);
    const icon = (name: string) => `res:/UI/Texture/eveicon/${name}_16px.png`;
    const windowed = !!root?.closest(".fly-windows");
    const head: (ContextEntry | null)[] = windowed ? [
      { label: title, caption: true }, null,
      ...windowActionEntries("chat", say, { lightByDefault: true }), null,
    ] : [];
    const channelEntries: (ContextEntry | null)[] = [
      {
        label: say("UI/Chat/MemberList", "Member List"), icon: icon("system_icons/people"), sub: [
          { label: say("UI/Chat/ShowMemberList", "Show Member List"), checked: kept.memberList, checkbox: true, run: set({ memberList: !kept.memberList }) },
          null,
          { label: say("UI/Chat/ShowCompactMemberList", "Show Compact Member List"), checked: kept.compactMembers, checkbox: true, run: set({ compactMembers: !kept.compactMembers }) },
        ],
      },
      {
        label: say("/Carbon/UI/Controls/EditRichText/FontSize", "Font Size"), icon: icon("system_icons/font_size"), sub: [
          { label: say("UI/Chat/UseFontSizeInAllChannels", "Use font size in all channels"), checked: kept.fontSizeForAll, checkbox: true, run: set({ fontSizeForAll: !kept.fontSizeForAll }) },
          null,
          ...CHAT_FONT_SIZES.map(size => ({ label: String(size), checked: size === kept.fontSize, run: set({ fontSize: size }) })),
        ],
      },
      {
        label: say("UI/Chat/MessagePortraits", "Message Portraits"), icon: icon("system_icons/person"),
        sub: MESSAGE_MODE_WORDS.map(({ mode, label, own }) => ({ label: say(label, own), checked: mode === kept.mode, run: set({ mode }) })),
      },
      ...(room && hidesMessages(category) ? [{
        label: say("UI/Chat/MessageFilterContextMenu", "Configure Hidden Messages"), icon: icon("system_icons/filter"),
        run: () => { hiddenOpen = { category, room, channelName: detailedName(channel) }; },
      }] : []),
      {
        label: say(BLINK_LABEL, "Blink on New Activity"), path: BLINK_LABEL,
        checked: !$activity.disabled.has(channel), checkbox: true, run: () => flow.conversations.toggleActivityBlink(channel),
      },
      ...(room && MOTD_CATEGORIES.has(category) ? [{
        label: say(MOTD_LABEL, "Reload Channel's MOTD"), path: MOTD_LABEL,
        pointer: channel === "corp" ? CHAT_POINTERS.corpMotd : channel === "fleet" ? CHAT_POINTERS.fleetMotd : undefined,
        run: () => { if (text) displayedMotd = { room, pilotID, text }; },
      }] : []),
      ...(room ? [{ label: say("UI/Chat/ClearAllContent", "Clear All Content"), run: () => {
        cleared = { ...cleared, [room]: Math.max(Date.now(), ...(state?.messages.map(message => message.createdAtMs) ?? [])) };
        if (displayedMotd?.room === room) displayedMotd = null;
      } }] : []),
    ];
    const collapseHint = say("UI/Chat/AutoCollapseMessagesHint", "") || undefined;
    const globalEntries: (ContextEntry | null)[] = [
      null,
      { label: say("UI/Chat/GlobalSettingsSection", "Global Chat Settings"), section: true },
      {
        label: say("UI/Chat/AutoCollapseMessages", "Auto Collapse Messages"), icon: icon("system_icons/collapse"), hint: collapseHint, sub: [
          { label: say("UI/Chat/AutoCollapseMessagesEnabled", "Enabled"), checked: kept.autoCollapse, checkbox: true, hint: collapseHint, run: set({ autoCollapse: !kept.autoCollapse }) },
          { label: say("UI/Chat/AutoCollapseMessagesLines", "Lines"), slider: { ...COLLAPSE_LINES, value: kept.collapseLines, set: collapseLines => set({ collapseLines })() } },
        ],
      },
      { label: say("UI/Chat/HighlightMyMessages", "Highlight My Messages"), checked: kept.highlightMine, checkbox: true, run: set({ highlightMine: !kept.highlightMine }) },
      { label: say("UI/Chat/ShowTimestamp", "Show Timestamp"), checked: kept.timestamps, checkbox: true, run: set({ timestamps: !kept.timestamps }) },
      { label: say(FILTERS_LABEL, "Configure Word Filters and Highlights"), path: FILTERS_LABEL, run: () => { wordFiltersOpen = true; } },
      // (the window stack's own close: here a conversation's, its tab having no button for it)
      ...(channel === "local" || channel === "corp" ? [] : [null, { label: say("/Carbon/UI/Common/Close", "Close"), icon: icon("system_icons/close"),
        run: () => void run(() => flow.conversations.close(channel)) }]),
    ];
    const entriesWith = (settings: readonly ContextEntry[]) =>
      [...head, { label: say(SETTINGS_LABEL, "Channel Settings"), section: true }, ...settings, ...channelEntries, ...globalEntries];
    const x = pointer?.clientX ?? bounds.left, y = pointer?.clientY ?? bounds.bottom;
    const proxyControlled = (channel === "corp" || channel === "fleet" || channel === "alliance") &&
      Boolean(room?.startsWith(`${channel}_`));
    // _should_show_channel_settings_option: a private conversation's owner or operator has Settings too
    const privateRoom = Boolean(room && /^private_\d+_\d+$/.test(room));
    if (!room || (!proxyControlled && !privateRoom && !/^(?:player_\d+|system_\d+(?:_\d+)+)$/.test(room))) {
      channelMenu.open(x, y, entriesWith([]));
      return;
    }

    const requestedPilot = pilotID;
    const settings: ContextEntry = {
      label: say(CONFIGURATION_LABEL, "Configuration"), path: CONFIGURATION_LABEL, icon: icon("system_icons/settings"),
      run: () => {
        const joined = channel === "corp" ? store.chat.get().corp.roomName === room :
          flow.conversations.state.get().rooms.some(({ state }) => state.roomName === room);
        if (pilotID === requestedPilot && joined) settingsRoom = room;
      },
    };
    if (!proxyControlled && !privateRoom && flow.conversations.canOpenElevatedChannelSettings()) {
      channelMenu.open(x, y, entriesWith([settings]));
      return;
    }
    const update = channelMenu.open(x, y, entriesWith([]));
    const eligible = proxyControlled || privateRoom ? flow.proxyChatSettingsAvailable(room) : flow.readChatChannelDirectory(null).then(rows => {
      const affiliation = rows.find(row => row.roomName === room)?.affiliation;
      return affiliation === "owner" || affiliation === "admin";
    });
    void eligible.then(available => {
      if (pilotID === requestedPilot && available) update(entriesWith([settings]));
    }).catch(() => {});
  }

  function channelTitle(channel: string): string {
    if (channel === "local") return say("UI/Chat/Local", "Local");
    if (channel === "corp") return say("UI/Common/Corp", "Corp");
    return $conversations.rooms.find(room => room.channel === channel)?.title ?? channel;
  }
  /** GetDetailedDisplayName (UI/Chat/FeatureChannelName): the channel with what it is the channel of. */
  function detailedName(channel: string): string {
    const name = channel === "corp" ? resolvedName($names.resolved, "corporation", $chat.corp.corporationID, "")
      : channel === "local" ? resolvedName($names.resolved, "system", $chat.local.solarSystemID, "") : "";
    if (!name) return channelTitle(channel);
    const template = $words.templates["UI/Chat/FeatureChannelName"];
    return plainText(formatTemplate(typeof template === "string" && template ? template : "{featureType} : {featureName}",
      { featureType: channelTitle(channel), featureName: name }, { nameOf: () => "" }));
  }

  function canModerate(member: ChatMember): boolean {
    // XmppChannelMenu: in any room, a moderator pilot moderates a member who is no moderator (not the system owner, 1)
    return !!active.roomName && member.characterID > 1 && member.characterID !== pilotID &&
      member.role !== "moderator" && active.roster.some(row => row.characterID === pilotID && row.role === "moderator");
  }
  /** The type a character's Show Info link names (showinfo:1373//<id>). */
  const CHARACTER_TYPE = 1373;
  const REPORT_SPAM_LABEL = "UI/Chat/ReportIskSpammer";

  function canReport(characterID: number): boolean {
    return !!active.roomName && pilotID !== null && characterID > 1 && characterID !== pilotID;
  }

  function openMemberMenu(event: MouseEvent | KeyboardEvent, characterID: number, name: string) {
    event.preventDefault();
    const room = active.roomName;
    const info = characterID > 1 ? followerOf(`showinfo:${CHARACTER_TYPE}//${characterID}`, name) : null;
    const report = !!room && canReport(characterID);
    if (!info && !report) return;
    const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const pointer = event instanceof MouseEvent && (event.clientX || event.clientY) ? event : null;
    const entries: (ContextEntry | null)[] = [
      ...(info ? [{ label: say("UI/Commands/ShowInfo", "Show Info"), info: true, run: () => info.follow() }, null] : []),
      ...(report ? [{
        label: say(REPORT_SPAM_LABEL, "Report ISK Spammer"),
        path: REPORT_SPAM_LABEL,
        run: () => void run(() => flow.reportChatSpammer(room, characterID, name)),
      }] : []),
    ];
    const member = active.roster.find(row => row.characterID === characterID);
    if (room && member && canModerate(member)) {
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
      const plain = parseHelpPointerUrl(link.url) || parseFleetMissionLink(link.url)
        || parseOpportunityLink(link.url) !== null || parseAchievementLink(link.url) !== null;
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

  /** The lines sent from here, newest last (self.inputs), which Ctrl+Up and Ctrl+Down bring back. */
  const sent: string[] = [];
  let sentAt: number | null = null;

  // _HandleInputOnReturn: the line's breaks taken out, the box emptied at once; /me is /emote
  async function send(): Promise<void> {
    const line = draft.replace(/[\r\n]+/g, " ").trim();
    if (!line) return;
    const channel = currentChannel(), room = flow.conversations.state.get().active, key = draftFor;
    if (sent.at(-1) !== line) sent.push(line);
    sentAt = null;
    draft = "";
    const text = line.startsWith("/me") ? line.replace("/me", "/emote") : line;
    error = "";
    stuck = true;
    try {
      if (room) await flow.conversations.send(room, text); else await flow.sendChatMessage(channel, text);
    } catch (cause) {
      error = isSessionLost(cause) ? "The live session ended (idle timeout or another client took over)." : panelErrorWords(cause);
      if (draftFor === key && !draft) draft = line; else drafts[key] ||= line;
    }
  }

  function inputKey(event: KeyboardEvent): void {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      void send();
    } else if (event.ctrlKey && (event.key === "ArrowUp" || event.key === "ArrowDown") && sent.length) {
      event.preventDefault();
      const next = (sentAt ?? sent.length) + (event.key === "ArrowUp" ? -1 : 1);
      sentAt = Math.max(0, Math.min(sent.length, next));
      draft = sent[sentAt] ?? "";
    }
  }

  onMount(() => {
    flow.requestWords([...Object.keys(LINK_WORDS), FLEET_MISSION_LINK_HINT, BLINK_LABEL, FILTERS_LABEL, MOTD_LABEL, SETTINGS_LABEL, CONFIGURATION_LABEL, CHANNELS_LABEL, REPORT_SPAM_LABEL,
      ...["Channel", "Mute", "Unmute", "Kick", "Local", "MemberList", "ShowMemberList", "ShowCompactMemberList", "UseFontSizeInAllChannels",
        "MessagePortraits", "MessageFilterContextMenu", "ClearAllContent", "GlobalSettingsSection", "AutoCollapseMessages", "AutoCollapseMessagesHint",
        "AutoCollapseMessagesEnabled", "AutoCollapseMessagesLines", "HighlightMyMessages", "ShowTimestamp", "FeatureChannelName", "CapsuleerCounterHint",
        "ChannelWindow/ChannelChangedToChannelName"].map(label => `UI/Chat/${label}`), ...MESSAGE_MODE_WORDS.map(({ label }) => label), ...WINDOW_ACTION_WORDS,
      "/Carbon/UI/Controls/EditRichText/FontSize", "/Carbon/UI/Common/Close", "UI/Common/Corp", "UI/Common/Copy", "UI/Common/CopyAll", "UI/Common/More", "UI/Commands/ShowInfo"]);
    flow.loadImageServer();
    if (root?.closest(".fly-windows")) applyWindowFlags("chat");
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

  const imageServer = $derived(flow.imageServer);
  let root = $state<HTMLElement | undefined>(undefined);

  /** A picture that cannot be had: the silhouette in its place (GetPortraitDefaultIcon), once. */
  function portraitFailed(event: Event): void {
    const image = event.currentTarget as HTMLImageElement, own = clientTexture(portraitDefaultPath(64));
    if (!image.src.endsWith(own)) image.src = own;
  }
  const portraitOf = (characterID: number, size: number) => portraitUrl($imageServer, characterID, size) ?? clientTexture(portraitDefaultPath(size));

  // The lines shown: none from before Clear All Content, none of another's with a hidden word (_Output's
  // should_hide_message), after the line the client heads a channel with (ChannelChangedToChannelName, by the EVE System).
  const EVE_SYSTEM = 1;
  interface Line { readonly key: string; readonly characterID: number; readonly name: string; readonly message: string; readonly at: number | null; readonly emote: boolean }
  const category = $derived(active.roomName?.split("_", 1)[0] ?? "");
  const lines = $derived.by((): readonly Line[] => {
    void $chatSettingsChanged;
    const room = active.roomName ?? "";
    const hidden = hiddenMessagePattern(accountID, category, room);
    const since = cleared[room] ?? null;
    const systemName = resolvedName($names.resolved, "owner", EVE_SYSTEM, "EVE System");
    const shown = active.messages.filter((message) => (since === null || message.createdAtMs > since) &&
      (message.characterID === pilotID || !hidden?.test(message.message)));
    const said = new Map<string, number>();
    const out: Line[] = shown.map((message: ChatMessage) => {
      const stem = `${room}:${message.characterID}:${message.createdAtMs}`, nth = said.get(stem) ?? 0;
      said.set(stem, nth + 1);
      const emote = message.message.startsWith("/emote");
      return { key: `${stem}:${nth}`, characterID: message.characterID, name: speakerName(message), at: message.createdAtMs,
        message: emote ? message.message.slice("/emote".length) : message.message, emote };
    });
    if (active.loaded && since === null && room) {
      const template = $words.templates["UI/Chat/ChannelWindow/ChannelChangedToChannelName"];
      out.unshift({ key: `${room}:opened`, characterID: EVE_SYSTEM, name: systemName, at: null, emote: false,
        message: plainText(formatTemplate(typeof template === "string" && template ? template : "Channel changed to {channelName}",
          { channelName: detailedName(activeKey) }, { nameOf: () => "" })) });
    }
    if (visibleMotd) out.push({ key: `${room}:motd`, characterID: EVE_SYSTEM, name: systemName, at: null, emote: false, message: visibleMotd });
    return out;
  });
  const clock = (at: number) => new Date(at).toISOString().slice(11, 19);

  /** The members by name (node.charIndex, the name in lower case). */
  const members = $derived(active.roster.map((member) => ({ ...member,
    name: localMode ? resolvedName($names.resolved, "owner", member.characterID, member.name) : member.name }))
    .sort((left, right) => left.name.toLowerCase().localeCompare(right.name.toLowerCase())));

  // SetRelationship: the state icon at each member's bottom right (GetStateFlagFromData), by the pilot's fleet, corporation,
  // alliance and contacts.
  // svelte-ignore state_referenced_locally
  const fleetState = store.fleet;
  // svelte-ignore state_referenced_locally
  const contactsChanged = flow.contactStandingsChanged;
  let contacts = $state.raw<OverviewRelationships["contacts"]>(null);
  $effect(() => {
    void $contactsChanged;
    const pilot = pilotID;
    if (pilot === null) return;
    void flow.contactStandings().then((read) => { if (pilot === pilotID) contacts = read; }).catch(() => {});
  });
  const relations = $derived.by((): OverviewRelationships | null => {
    const online = $station.online;
    if (!online) return null;
    const roster = $fleetState.availability === "ready" ? $fleetState.fleet : null;
    return { corporationID: online.corporationID, allianceID: online.allianceID ?? null, warFactionID: online.warFactionID ?? null,
      fleetMembers: new Set(roster ? authoritativeFleetMemberCharacterIDs({ availability: "ready", fleet: roster }) ?? [] : []),
      contacts, wars: [], now: 0n };
  });
  const memberFlag = (member: ChatMember): string =>
    (relations && member.characterID !== pilotID ? flagMarkup(characterFlag(member, relations)) : "");

  // _UpdateCaption: the count after the name of a channel with more than one member, not in the delayed ones
  const tabText = (channel: string, roster: readonly unknown[]) =>
    `${channelTitle(channel)}${roster.length > 1 && !(channel === "local" && delayedLocal) ? ` [${roster.length}]` : ""}`;

  // stickToBottom: the newest line kept in view while the list is at its end
  let output = $state<HTMLElement | undefined>(undefined);
  let stuck = true;
  let outputRoom = "";
  $effect(() => {
    void lines; void view;
    const room = active.roomName ?? "";
    if (room !== outputRoom) { outputRoom = room; stuck = true; }
    if (stuck) void tick().then(() => { if (output) output.scrollTop = output.scrollHeight; });
  });
  const scrolled = () => { if (output) stuck = output.scrollHeight - output.scrollTop - output.clientHeight < 8; };

  /** CopyText / CopyAll: "[time] who > text", each line's markup taken off. */
  const lineText = (line: Line) => `${view.timestamps && line.at !== null ? `[${clock(line.at)}] ` : ""}${line.name} > ${plainText(line.message)}`;
  const copy = (text: string) => void navigator.clipboard?.writeText(text).catch(() => {});
  function openOutputMenu(event: MouseEvent, line: Line | null): void {
    event.preventDefault();
    event.stopPropagation();
    channelMenu.open(event.clientX, event.clientY, [
      ...(line ? [{ label: say("UI/Common/Copy", "Copy"), run: () => copy(lineText(line)) }] : []),
      { label: say("UI/Common/CopyAll", "Copy All"), run: () => copy(lines.map(lineText).join("\r\n")) },
    ]);
  }

  // Auto Collapse Messages (GetDynamicHeight): another player's message of more lines than the setting is cut to two, its
  // expander at the right
  function collapsible(node: HTMLElement, lineCount: number | null) {
    let most = lineCount;
    const measure = () => {
      delete node.dataset.collapsed;
      const text = node.querySelector<HTMLElement>(".text");
      if (most !== null && text && text.scrollHeight > parseFloat(getComputedStyle(text).lineHeight) * (most + 0.5) + 8) node.dataset.collapsed = "true";
    };
    const observer = new ResizeObserver(measure);
    if (node.parentElement) observer.observe(node.parentElement);
    measure();
    return { update(next: number | null) { most = next; measure(); }, destroy() { observer.disconnect(); } };
  }
  const collapseAt = (line: Line) =>
    (view.autoCollapse && line.characterID !== pilotID && line.characterID > 1 && !expanded.has(line.key) ? view.collapseLines : null);

  /** A Divider: the member list's width (50 to 200) or the text box's height (30 to 96) dragged. */
  function dragDivider(event: PointerEvent, key: "memberListWidth" | "inputHeight"): void {
    if (event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget as HTMLElement, tall = key === "inputHeight";
    // A short flight window may cap the saved height. Start at the visible divider.
    const from = tall ? handle.parentElement?.offsetHeight ?? view[key] : view[key];
    const start = tall ? event.clientY : event.clientX;
    const [least, most] = tall ? [30, 96] : [50, 200];
    handle.setPointerCapture(event.pointerId);
    const move = (moved: PointerEvent) =>
      setView({ [key]: Math.max(least, Math.min(most, from + start - (tall ? moved.clientY : moved.clientX))) });
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", () => handle.removeEventListener("pointermove", move), { once: true });
  }
  const menuKey = (event: KeyboardEvent) => event.key === "ContextMenu" || (event.shiftKey && event.key === "F10");
</script>

<section class="chat" bind:this={root} data-chat-active={activeRoom?.channel ?? $chat.activeChannel}>
  <!-- WindowStackHeader: the channels' tabs, XmppChatChannels' button after them, the window controls at the right -->
  <header class="chat-head">
    <nav class="chat-tabs" aria-label="Chat channels">
      {#each CHANNELS as { id } (id)}
        <button type="button" class:active={$conversations.active === null && $chat.activeChannel === id}
          data-ui-pointer={CHAT_POINTERS[id]} data-unread={unread?.has(id) || undefined}
          oncontextmenu={(event) => openChannelMenu(event, id)} onkeydown={(event) => { if (menuKey(event)) openChannelMenu(event, id); }}
          onclick={() => switchChannel(id)}>{tabText(id, $chat[id].roster)}</button>
      {/each}
      {#each $conversations.rooms as room (room.channel)}
        <button type="button" class:active={$conversations.active === room.channel} data-unread={unread?.has(room.channel) || undefined}
          data-ui-pointer={room.channel === "fleet" ? CHAT_POINTERS.fleet : undefined}
          oncontextmenu={(event) => openChannelMenu(event, room.channel)} onkeydown={(event) => { if (menuKey(event)) openChannelMenu(event, room.channel); }}
          onclick={() => flow.conversations.select(room.channel)}>{tabText(room.channel, room.state.roster)}</button>
      {/each}
      {#if openChannels}
        <button type="button" class="chat-icon add" data-ui-pointer={CHAT_POINTERS.channels} onclick={openChannels}
          aria-label={say(CHANNELS_LABEL, "Open Channels")} title={say(CHANNELS_LABEL, "Open Channels")}></button>
      {/if}
    </nav>
    <button type="button" class="chat-icon more" data-ui-pointer={settingsPointer} onclick={(event) => openChannelMenu(event, activeKey)}
      aria-haspopup="menu" aria-label={say("UI/Common/More", "More")} title={say("UI/Common/More", "More")}></button>
  </header>

  <div class="chat-main" style:font-size="{view.fontSize}px">
    {#each [error, $conversations.error, $chat.error].filter(Boolean) as problem}<p class="chat-error" role="alert">{problem}</p>{/each}
    <div class="chat-row">
      <!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
      <ul class="message-list" role="log" bind:this={output} onscroll={scrolled} oncontextmenu={(event) => openOutputMenu(event, null)}>
        {#if !active.loaded}
          <li class="note">Loading...</li>
        {:else if localMode === "nolocal"}
          <li class="note">Local chat is unavailable in this system.</li>
        {:else if !activeRoom && $chat.activeChannel === "corp" && active.corporationID === null}
          <li class="note">This character is not in a corporation.</li>
        {:else}
          {#each lines as line (line.key)}
            <li class="entry" class:mine={view.highlightMine && line.characterID === pilotID} class:system={line.characterID === EVE_SYSTEM}
              class:plain={view.mode === MESSAGE_MODE.textOnly} data-chat-motd={line.key.endsWith(":motd") || undefined} use:collapsible={collapseAt(line)}
              oncontextmenu={(event) => openOutputMenu(event, line)}>
              {#if view.mode !== MESSAGE_MODE.textOnly}
                {@const size = view.mode === MESSAGE_MODE.largePortrait ? 64 : 32}
                <img class="portrait" width={size} height={size} alt="" loading="lazy" onerror={portraitFailed}
                  src={line.characterID === EVE_SYSTEM ? clientTexture("res:/UI/Texture/icons/6_64_7.png") : portraitOf(line.characterID, size)} />
              {/if}
              <div class="text">{#if view.timestamps && line.at !== null}<span class="time">[{clock(line.at)}]</span>{" "}{/if}{#if line.emote}*{" "}{/if}<button type="button" class="author"
                  onclick={() => followerOf(`showinfo:${CHARACTER_TYPE}//${line.characterID}`, line.name)?.follow()} disabled={line.characterID <= 1}
                  oncontextmenu={(event) => { if (line.characterID > 1) { event.stopPropagation(); openMemberMenu(event, line.characterID, line.name); } }}
                  onkeydown={(event) => { if (menuKey(event)) openMemberMenu(event, line.characterID, line.name); }}>{line.name}</button>{#if !line.emote}{" > "}{/if}{#each mailBodyLines(line.message) as part, place (place)}{#if place > 0}<br />{/if}{#each part as run, at (at)}{@const follower = run.link === null ? null : followerOf(run.link, run.text)}{#if follower !== null}<button type="button" class="evelink {follower.kind}" title={follower.hint} onclick={follower.follow} draggable="true" ondragstart={(event) => startLinkDrag(event, run.link ?? "", run.text)}>{@render filteredWords(run.text)}</button>{:else}<span class:chat-bold={run.bold} class:chat-italic={run.italic} class:chat-underline={run.underline || run.link !== null} title={run.link ?? undefined}>{@render filteredWords(run.text)}</span>{/if}{/each}{/each}</div>
              <button type="button" class="chat-icon expand" aria-label={say("/Carbon/UI/Controls/Window/Expand", "Expand")}
                onclick={() => { expanded = new Set([...expanded, line.key]); }}></button>
            </li>
          {/each}
        {/if}
      </ul>
      {#if view.memberList}
        <aside class="roster" style:width="{view.memberListWidth}px" aria-label={delayedLocal ? "Recent speakers" : "Members"}>
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <span class="chat-drag side" onpointerdown={(event) => dragDivider(event, "memberListWidth")}></span>
          {#if active.roster.length > 1 && !delayedLocal && category !== "private"}
            <p class="count" title={say("UI/Chat/CapsuleerCounterHint", "Members")}><i></i>{active.roster.length}</p>
          {/if}
          <ul class="roster-list" class:compact={view.compactMembers}>
            {#each members as member (member.characterID)}
              <!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
              <li draggable="true" ondragstart={event => dragCharacter(event, member.characterID, member.name)} tabindex="0"
                oncontextmenu={(event) => openMemberMenu(event, member.characterID, member.name)}
                onkeydown={(event) => { if (menuKey(event)) openMemberMenu(event, member.characterID, member.name); }}
                ondblclick={() => void run(() => doubleClickOwner(flow, member.characterID))}>
                {#if !view.compactMembers}<img width="32" height="32" alt="" loading="lazy" onerror={portraitFailed} src={portraitOf(member.characterID, 32)} />{/if}
                <span class="name">{member.name}</span>
                <span class="flag">{@html memberFlag(member)}</span>
              </li>
            {/each}
          </ul>
        </aside>
      {/if}
    </div>
    <div class="send-box" style:height="{view.inputHeight}px">
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <span class="chat-drag top" onpointerdown={(event) => dragDivider(event, "inputHeight")}></span>
      <textarea bind:this={sendBox} bind:value={draft} ondragover={linkDragOver} ondrop={linkDropped} onkeydown={inputKey}
        maxlength={MAX_MESSAGE_LENGTH} aria-label={`Message ${channelTitle(activeKey)}`} spellcheck="false"
        disabled={!active.loaded || localMode === "nolocal"}></textarea>
    </div>
  </div>
</section>

{#snippet filteredWords(text: string)}
  {#each displayWords(text) as word}{#if word.highlighted}<strong class="chat-highlight">{word.text}</strong>{:else}{word.text}{/if}{/each}
{/snippet}
{#if wordFiltersOpen}<ChatWordFilters {store} {flow} close={() => { wordFiltersOpen = false; }} />{/if}
{#if moderation}<ChatModeration {store} {flow} {...moderation} close={() => { moderation = null; }} />{/if}
{#if hiddenOpen}<ChatHiddenMessages {store} {flow} account={accountID} {...hiddenOpen} close={() => { hiddenOpen = null; }} />{/if}
{#if settingsRoom}
  <ChatChannelSettings {store} {flow} room={settingsRoom} close={() => { settingsRoom = null; }}
    saved={() => { settingsRoom = null; }} ownershipLost={() => { settingsRoom = null; }} />
{/if}

<style>
  .chat { display: flex; flex-direction: column; height: 100%; min-height: 12rem; margin: 0; padding: 0; background: none; border: 0; color: rgba(255, 255, 255, 0.75); }
  .chat::before { display: none; }
  .chat button { letter-spacing: 0; text-transform: none; }
  /* WindowStackHeader: 32 high, its TabGroup 8 in, the tabs 24 apart (EveLabelMedium), the line under them white 0.1, the
     chosen one's in the accent (white 0.69 while the window is not the active one) */
  .chat-head { position: relative; display: flex; align-items: stretch; flex: none; height: 32px; padding: 0 28px 0 8px; box-shadow: inset 0 -1px 0 rgba(255, 255, 255, 0.1); }
  .chat-tabs { display: flex; align-items: stretch; gap: 24px; flex: 1; min-width: 0; overflow: hidden; }
  .chat-tabs button:not(.chat-icon) { position: relative; flex: none; min-width: 0; min-height: 0; height: 32px; padding: 0; border: 0; background: none; box-shadow: none; font: inherit; font-size: var(--eve-body, 14px); white-space: nowrap; color: rgba(255, 255, 255, 0.5); cursor: pointer; }
  .chat-tabs button:not(.chat-icon):is(:hover, .active) { color: rgba(255, 255, 255, 0.9); background: none; }
  .chat-tabs button.active::after { content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 1px; background: rgba(255, 255, 255, 0.69); }
  :global(.win.focused) .chat-tabs button.active::after { background: var(--theme-focus, #58a7bf); box-shadow: 0 0 8px var(--theme-focus, #58a7bf); }
  /* Tab's activity indicator: a line under an unread channel's tab */
  .chat-tabs button[data-unread="true"]:not(.active)::after { content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 1px; background: rgb(243, 144, 88); box-shadow: 0 0 8px rgb(243, 144, 88); }
  .chat-icon { flex: none; align-self: center; width: 24px; min-width: 24px; height: 24px; min-height: 0; padding: 0; border: 0; background: center / 16px 16px no-repeat; opacity: 0.75; cursor: pointer; }
  .chat-icon:hover:not(:disabled) { background-color: transparent; opacity: 1; }
  .chat-icon.add { background-image: url(/client-res/ui/texture/eveicon/system_icons/add_16px.png); }
  .chat-icon.more { background-image: url(/client-res/ui/texture/eveicon/system_icons/more_vertical_16px.png); }
  .chat-main { display: flex; flex-direction: column; flex: 1; min-height: 0; }
  .chat-error { margin: 0; padding: 4px 8px; color: rgb(238, 102, 102); font-size: 13px; }
  .chat-row { display: flex; flex: 1; min-height: 0; }
  ul { list-style: none; margin: 0; }
  .message-list, .roster-list { overflow-x: hidden; overflow-y: auto; scrollbar-width: thin; scrollbar-color: rgba(255, 255, 255, 0.3) transparent; }
  /* the output's BasicDynamicScroll: 8 in, its entries 4 apart */
  .message-list { flex: 1; min-width: 0; box-sizing: border-box; padding: 8px; user-select: text; }
  .note { color: rgba(255, 255, 255, 0.5); }
  /* XmppChatEntry: the portrait at the left, the text 4 past it and 4 down; text only: from the edge, its further lines 8 in */
  .entry { position: relative; display: flex; align-items: flex-start; gap: 4px; color: rgba(255, 255, 255, 0.6); line-height: 1.3; }
  .entry + .entry { margin-top: 4px; }
  .entry.mine { background: rgba(88, 167, 191, 0.1); }
  .entry.system { color: rgba(238, 102, 102, 0.7); }
  .portrait { flex: none; background: #000; }
  .entry.system .portrait { background: none; }
  .text { flex: 1; min-width: 0; padding: 4px 4px 4px 0; overflow-wrap: anywhere; }
  .entry.plain .text { padding: 0 4px 0 8px; text-indent: -8px; }
  .author { display: inline; min-height: 0; padding: 0; border: 0; background: none; color: inherit; font: inherit; line-height: inherit; text-indent: 0; cursor: pointer; }
  .author:hover:not(:disabled) { background: none; color: #fff; }
  .author:disabled { color: inherit; opacity: 1; cursor: text; }
  .expand { display: none; width: 32px; height: 32px; background-image: url(/client-res/ui/texture/eveicon/system_icons/expand_16px.png); opacity: 0.5; align-self: flex-start; }
  .entry:global([data-collapsed]) .expand { display: block; }
  .entry:global([data-collapsed]) .text { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; padding-bottom: 0; }
  /* the member list: a line at its left, white 0.05 behind it, its entries 8 in, 32 high and 4 apart, the name at 40; compact:
     16 high and 1 apart, the state icon before the name at 16 */
  .roster { position: relative; flex: none; display: flex; flex-direction: column; box-sizing: border-box; min-width: 0; border-left: 1px solid rgba(255, 255, 255, 0.1); background: rgba(255, 255, 255, 0.05); font-size: 13px; }
  .count { display: flex; align-items: center; gap: 4px; flex: none; height: 16px; margin: 8px 8px 0; font: 11px/16px var(--font-small, inherit); }
  .count i { width: 16px; height: 16px; background: url(/client-res/ui/texture/eveicon/system_icons/person_16px.png) center / 16px 16px no-repeat; opacity: 0.75; }
  .roster-list { flex: 1; min-height: 0; padding: 0; margin: 8px 8px 0; }
  .roster-list li { position: relative; display: flex; align-items: center; gap: 8px; height: 32px; cursor: default; outline: 0; }
  .roster-list li + li { margin-top: 4px; }
  .roster-list li:is(:hover, :focus-visible) { background: rgba(255, 255, 255, 0.06); }
  .roster-list img { flex: none; background: #000; }
  .roster-list .name { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; }
  .roster-list li:has(:global(.state-flag)) .name { -webkit-mask-image: linear-gradient(to left, transparent 14px, #000 20px); mask-image: linear-gradient(to left, transparent 14px, #000 20px); }
  .flag { position: absolute; right: 2px; bottom: 2px; width: 12px; height: 12px; }
  .flag :global(.state-flag) { position: absolute; inset: 0; width: 12px; height: 12px; display: flex; align-items: center; justify-content: center; }
  .flag :global(.state-flag > span) { width: 8px; height: 8px; }
  .roster-list.compact li { height: 16px; padding-left: 16px; }
  .roster-list.compact li + li { margin-top: 1px; }
  .roster-list.compact li .name { -webkit-mask-image: none; mask-image: none; }
  .roster-list.compact .flag { left: 0; right: auto; top: 1px; }
  /* the input (EditPlainText): 64 high, 8 in, a line over it; no button: Enter sends */
  .send-box { position: relative; flex: none; box-sizing: border-box; border-top: 1px solid rgba(255, 255, 255, 0.1); }
  .send-box textarea { display: block; box-sizing: border-box; width: 100%; height: 100%; min-height: 0; margin: 0; padding: 8px; border: 0; outline: 0; resize: none; background: none; color: rgba(255, 255, 255, 0.9); font: inherit; line-height: 1.3; box-shadow: none; }
  .chat-drag { position: absolute; z-index: 1; touch-action: none; }
  .chat-drag:hover { background: color-mix(in srgb, var(--theme-focus, #58a7bf) 40%, transparent); }
  .chat-drag.side { left: -1px; top: 0; bottom: 0; width: 4px; cursor: ew-resize; }
  .chat-drag.top { left: 0; right: 0; top: -2px; height: 4px; cursor: ns-resize; }
  .chat-highlight { color: #64c75b; }
  .chat-bold { font-weight: 700; }
  .chat-italic { font-style: italic; }
  .chat-underline { text-decoration: underline; }
  /* the play page (/fly): the tabs in the window's own header (its drag bar), the content to the frame */
  :global(.fly-windows .win[data-win="chat"] > .win-body) { position: relative; margin-top: -32px; padding: 0; overflow: hidden; pointer-events: none; }
  :global(.fly-windows .win[data-win="chat"] > .win-bar) { padding-right: 4px; }
  :global(.fly-windows) :is(.chat-head button, .chat-main) { pointer-events: auto; }
  /* (its dialogs lie beside the chat in the same body) */
  :global(.fly-windows .win[data-win="chat"] > .win-body > :not(.chat)) { pointer-events: auto; }
  :global(.fly-windows .win.win-collapsed[data-win="chat"] > .win-body) { display: block; height: 32px; }
  :global(.fly-windows .win.win-collapsed[data-win="chat"]) .chat-main { display: none; }
  /* Local can share the left column with fleet windows. Preserve the tabs,
     a scrollable message row and the draft without changing the saved split. */
  :global(.fly-windows) .chat { min-height: 0; }
  :global(.fly-windows) .chat-error { min-height: 0; overflow-y: auto; }
  :global(.fly-windows) .send-box {
    max-height: max(30px, 100% - 46px);
    container: chat-input / size;
  }
  @container chat-input (height < 40px) {
    .send-box textarea { padding-block: 3px; }
  }
  /* the chat's own small windows (ChatWordFilters, ChatHiddenMessages), as a compact client window */
  :global(.chat-dialog) { box-sizing: border-box; width: min(380px, calc(100vw - 2rem)); margin: auto; padding: 0 16px 16px; background: rgba(10, 13, 15, 0.97); border: 1px solid rgba(255, 255, 255, 0.1); color: rgba(255, 255, 255, 0.75); font-size: 14px; }
  :global(.chat-dialog::backdrop) { background: transparent; }
  :global(.chat-dialog h2) { margin: 0; height: 40px; font-size: 14px; font-weight: 400; line-height: 40px; letter-spacing: 0; text-transform: none; color: rgba(255, 255, 255, 0.9); }
  :global(.chat-dialog form), :global(.chat-dialog label) { display: grid; gap: 8px; margin: 0; }
  :global(.chat-dialog label.check) { display: flex; align-items: center; width: max-content; max-width: 100%; }
  /* the client's check box: classes/checkbox/underlay.png, ticked checked.png over it in the accent */
  :global(.chat-dialog input[type="checkbox"]) { appearance: none; position: relative; flex: none; width: 16px; height: 16px; min-height: 0; margin: 0; padding: 0; border: 0; background: url(/client-res/ui/texture/classes/checkbox/underlay.png) center / 16px 16px no-repeat; box-shadow: none; }
  :global(.chat-dialog input[type="checkbox"]:checked::after) { content: ""; position: absolute; inset: 0; background: rgb(89, 166, 191); mask: url(/client-res/ui/texture/classes/checkbox/checked.png) center / 16px 16px no-repeat; }
  :global(.chat-dialog .head) { font-size: 18px; color: rgba(255, 255, 255, 0.9); }
  :global(.chat-dialog textarea) { min-height: 110px; resize: vertical; padding: 8px; background: rgba(0, 0, 0, 0.3); border: 1px solid rgba(255, 255, 255, 0.1); color: rgba(255, 255, 255, 0.9); font: inherit; }
  :global(.chat-dialog textarea:focus-visible) { outline: 0; border-color: rgba(255, 255, 255, 0.3); }
  :global(.chat-dialog textarea:disabled) { opacity: 0.4; }
  :global(.chat-dialog .actions) { display: flex; justify-content: center; gap: 8px; margin-top: 8px; }
</style>
