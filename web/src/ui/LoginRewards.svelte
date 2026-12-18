<script lang="ts">
  // The retail client's login rewards window (eve/client/script/ui/shared/loginRewards: loginRewardsWnd.DailyLoginRewardsWnd,
  // a RewardsContainer of 1075 x 656 and no resizing), its header a tab for each campaign the server has on
  // (RewardsContainer.ApplyAttributes, 97 to 170):
  //
  //   the daily campaign (loginCampaignService.py; rookieRewardPanel.py and evergreenRewardPanel.py, oneTrackRewardPanel):
  //   its days in a row of cards, and the day's gift large at the right with Claim, or Close where it has been claimed.
  //
  //   a seasonal campaign (seasonalLoginCampaignService.py; seasonRewardPanel.py, twoTrackRewardPanel): each day's alpha
  //   gift above its omega one, in the states the client gives them (bridge/seasonalCampaigns.ts), and both large at the right.
  //
  // The seasonal tab is chosen first where it may be claimed, then the one last chosen, then one with a gift to claim
  // (164 to 170). A pure reader of the store; the reads and the claims live in app/flow.ts (loadLoginRewards,
  // claimLoginReward, claimSeasonalReward), which asks again by itself at the server's notice.
  //
  // The campaigns are the ACCOUNT's: one claim a day for every pilot of it. The gifts go to the account's redeem queue.
  import { onMount } from "svelte";
  import { isSessionLost } from "../app/flow.ts";
  import TypeIcon from "./TypeIcon.svelte";
  import TooltipPanel from "./TooltipPanel.svelte";
  import { resolvedName } from "../store/names.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { fmtAmt } from "../bridge/pyNumbers.ts";
  import { interfaceTexture } from "../bridge/loginRewards.ts";
  import { loadSkinLicenseTypes } from "../bridge/firstPartySkins.ts";
  import { seasonalClaimable, seasonalView, type SeasonalDay, type SeasonalReward } from "../bridge/seasonalCampaigns.ts";
  import { browsed, dailyTrack, firstVisible, opensRewardsOnLogin, savedRewardsTab, saveRewardsTab, SEASON_TRACK, setOpensRewardsOnLogin,
    tierColor, timeLeft } from "./loginRewardsTrack.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import { showInfo } from "./showInfo.ts";
  import { showMarketDetails } from "./marketDetails.ts";
  import { ContextMenu } from "../play/contextMenu.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow } from "../app/flow.ts";

  let { store, flow, onClose, onOpenRedeem, onUpgrade }: {
    store: ClientStore;
    flow: AppFlow;
    /** RewardBottomCont.CloseWnd: the window's own close. */
    onClose?: () => void;
    /** localsvc:method=ShowRedeemUI, the link in "Items sent to your Redeem Items window". */
    onOpenRedeem?: () => void;
    /** loginCampaignService.open_vgs_to_buy_omega_time_from_DLI: the store's Omega time. */
    onUpgrade?: () => void;
  } = $props();

  // svelte-ignore state_referenced_locally
  const rewards = store.loginRewards;
  // svelte-ignore state_referenced_locally
  const names = store.names;
  // svelte-ignore state_referenced_locally
  const station = store.station;
  // svelte-ignore state_referenced_locally
  const words = store.words;

  /** rewardUiConst.DEFAULT_BANNER. */
  const DEFAULT_BANNER = "res:/UI/Texture/classes/LoginCampaign/backgrounds/default.png";
  const L = "UI/LoginRewards/";
  /** The window's words in English, shown until (or where) the client's own cannot be had. */
  const OWN: Readonly<Record<string, string>> = {
    CampaignProgress: "{startTags}{numRewardsCollected}/{numRewardsTotal}{endTags} Gifts Claimed", DefaultViewText: "Default View",
    DefaultViewHintText: "Return to the default view", TodaysGift: "Today's Gift", NextGift: "Next Gift", NextGiftWithTimer: "Next Gift: {endTime}",
    CampaignCompletedHeader: "Campaign Completed!", CampaignCompleted: "All Gifts Claimed!", Congratulations: "Congratulations!",
    ClaimButtonText: ">> Claim &lt;&lt;", CloseText: "Close", CloseWindowButtonText: "Close the window\nNext gifts will become available in {time}",
    ClaimExplanationText: "Items sent to your {linkStart}Redeem Items{linkEnd} window", DayText: "Day {day}", HasBeenClaimed: "Has been claimed",
    ItemHelpIcon: "Claim a new gift every day you log in. Collect your gift from the Redeem Items window.", NumType: "{qty}x {typeName}",
    Tier1: "Tier 1 Gift", Tier2: "Tier 2 Gift", Tier3: "Tier 3 Gift", Tier4: "Tier 4 Gift", Tier5: "Tier 5 Gift",
    ShowOnLogIn: "Show Daily Gifts on log in", EverGreenOmegaUpSell: "Upgrade your Alpha account to claim better rewards",
    eventOmegaUpSell: "Upgrade to Omega to receive both tracks, including retroactive Omega rewards", CollectText: "Collect your limited-time gifts",
    RewardHeaderDefault: "Daily Gifts", CloneAlpha: "Alpha", CloneOmega: "Omega", CampaignEndsHeader: "Campaign Ends: {endTime}",
    CampaignEnding: "Campaign is ending", DaysRemaining: "{days} days left of campaign", CampaignEndsIn: "'{campaignName}' ends in {endTime}",
    DaysRemainingWithFormatting: "{formattingStart}{numDays}{formattingEnd} days remaining",
    HoursRemainingWithFormatting: "{formattingStart}{numHours}{formattingEnd} hours remaining",
    "Tooltips/TooltipButtonTooltipHeader": "Daily Login Campaigns",
    "Tooltips/AlphaTooltip": "Alpha",
    "Tooltips/TooltipButtonTooltipBody": "Alpha Clones receive only the top row of rewards while Omega Clones receive both rows.",
  };
  const UPGRADE = "UI/CloneState/UpgradeToOmega", SHOW_INFO = "UI/Commands/ShowInfo", MARKET = "UI/Inventory/ItemActions/ViewTypesMarketDetails";
  /** Stands where a message's tags open and close (startTags, linkStart, formattingStart), for the part between them. */
  const MARK = "\u0001";
  type Arguments = Readonly<Record<string, string | number>>;

  /** A message of the window with its arguments; those already written (a time, a name, MARK) are put in as they are. */
  function word(label: string, args: Arguments = {}): string {
    const path = /^(UI\/|#)/.test(label) ? label : `${L}${label}`;
    let text = $words.templates[path] || OWN[label] || "";
    for (const [name, value] of Object.entries(args)) {
      if (typeof value === "string") text = text.replace(new RegExp(`\\{(?:\\[[a-z]+\\])?${name}\\b[^}]*\\}`, "gi"), () => value);
    }
    text = text.replace(/\{optionalLinebreak\}/gi, "").replace(/<br\s*\/?>/gi, "\n");
    return plainText(formatTemplate(text, args, { nameOf: (kind, id) => resolvedName($names.resolved, kind, id, "") }));
  }
  /** A message cut at its tags: before them, between them, after them. */
  const parts = (label: string, tags: readonly [string, string], args: Arguments = {}) =>
    word(label, { ...args, [tags[0]]: MARK, [tags[1]]: MARK }).split(MARK);

  let busy = $state(false);
  let error = $state("");
  let nowMs = $state(Date.now());
  /** The tab clicked; null until one is. */
  let chosen = $state<"daily" | "seasonal" | null>(null);
  /** The first day on show once browsed to; null while the window keeps to the current day. */
  let browsedTo = $state<number | null>(null);
  let showOnLogin = $state(opensRewardsOnLogin());
  interface Gift { readonly typeID: number; readonly quantity: number; readonly tier: number }
  let tip = $state.raw<{ readonly anchor: Element; readonly gift: Gift } | null>(null);
  let help = $state.raw<Element | null>(null);
  /** The room the window gives: its 1075 x 656 are shown smaller where it is less. */
  let room = $state(0);

  const campaign = $derived($rewards.campaign);
  const daily = $derived(campaign !== null ? dailyTrack(campaign, nowMs) : null);
  const seasonal = $derived($rewards.seasonal);
  // The clone grade where the transport carries it; where it does not, what goes by it is as for an omega clone
  // (bridge/cloneGrade.ts).
  const isOmega = $derived($station.cloneGrade !== 0);
  const view = $derived(seasonal !== null && seasonal.definition !== null
    ? seasonalView(seasonal.definition, seasonal.active, seasonal.history, isOmega, nowMs)
    : null);
  const seasonalCanClaim = $derived(view !== null ? view.canClaim : seasonal !== null && seasonalClaimable(seasonal.active, seasonal.history, nowMs));
  const tabs = $derived([...(campaign !== null ? ["daily" as const] : []), ...(seasonal !== null ? ["seasonal" as const] : [])]);
  const tab = $derived.by(() => {
    if (chosen !== null && tabs.includes(chosen)) return chosen;
    if (seasonalCanClaim) return "seasonal";
    if (daily?.canClaim) return "daily";
    const saved = savedRewardsTab();
    return tabs.find((one) => one === saved) ?? tabs[0] ?? null;
  });

  const tabWidth = $derived(Math.floor(1051 / Math.max(1, tabs.length)));
  const banner = (path: string | undefined) => clientTexture(interfaceTexture(path) ?? DEFAULT_BANNER);
  const pictures = $derived({
    daily: banner(tabs.length > 1 ? campaign?.backgroundNarrow : campaign?.backgroundWide),
    seasonal: banner(seasonal?.definition?.background),
  });
  const titles = $derived({
    daily: (campaign?.titleMessageID ? word(`#${campaign.titleMessageID}`) : "") || word("RewardHeaderDefault"),
    seasonal: seasonal?.definition?.name || word("RewardHeaderDefault"),
  });
  const subtitles = $derived({
    daily: (campaign?.subtitleMessageID ? word(`#${campaign.subtitleMessageID}`) : "") || word("CollectText"),
    seasonal: word("CollectText"),
  });
  /** loginRewardsWnd 147 to 154: the days left, or on the last one the hours. */
  const remaining = $derived.by(() => {
    if (view === null) return null;
    return view.daysLeft > 1 ? parts("DaysRemainingWithFormatting", ["formattingStart", "formattingEnd"], { numDays: view.daysLeft })
      : parts("HoursRemainingWithFormatting", ["formattingStart", "formattingEnd"], { numHours: Math.max(0, Math.floor((view.endsAt - nowMs) / 3_600_000)) });
  });

  // TwoTrackRewardPanel.LoadGrid: the current day, the one last claimed where only omega gifts of days past may be claimed.
  const current = $derived(view === null ? 0 : view.retroClaimable && !view.newDayClaimable ? Math.max(0, view.claimedCount - 1) : view.claimedCount);
  const layout = $derived(tab === "seasonal" || daily === null ? SEASON_TRACK : daily.layout);
  const count = $derived((tab === "seasonal" ? view?.days.length : daily?.entries.length) ?? 0);
  const home = $derived(tab === "seasonal" ? firstVisible(current, count, SEASON_TRACK) : daily?.first ?? 0);
  const first = $derived(browsedTo ?? home);
  /** SHOW_BROWSE_CONTROLS and SHOW_REWARD_COUNTER: not for a daily campaign other than the rookies'. */
  const counted = $derived(count > 0 && (tab === "seasonal" || campaign?.rookie === true));
  const progress = $derived(parts("CampaignProgress", ["startTags", "endTags"], {
    numRewardsCollected: (tab === "seasonal" ? view?.claimedCount : campaign?.claimedCount) ?? 0,
    numRewardsTotal: (tab === "seasonal" ? view?.days.length : campaign?.days.length) ?? 0,
  }));
  const ended = $derived(tab === "daily" ? daily?.completed === true : view !== null && view.status !== "ongoing");
  const claimable = $derived(tab === "daily" ? daily?.canClaim === true : seasonalCanClaim);
  /** rewardPreviewCont.TodaysItemTop and TwoTrackTodaysItemTop.UpdateTextAndHelpIcon. */
  const heading = $derived.by(() => {
    if (tab === "daily") return daily?.completed ? word("CampaignCompletedHeader") : claimable || !campaign?.rookie ? word("TodaysGift") : word("NextGift");
    if (view?.status === "completed") return word("CampaignCompletedHeader");
    if (view?.status === "ending") return word("CampaignEndsHeader", { endTime: timeLeft(view.endsAt - nowMs) });
    return claimable || view === null ? word("TodaysGift") : word("NextGiftWithTimer", { endTime: timeLeft(view.nextClaimAt - nowMs) });
  });
  /** What a seasonal claim gives besides the day's gifts: the client says only that it is there to claim. */
  const claimHint = $derived(view === null || tab !== "seasonal" || view.retroCount === 0 ? undefined
    : `Claim ${view.newDayClaimable ? "today's gifts and " : ""}${view.retroCount} earlier Omega reward${view.retroCount === 1 ? "" : "s"}`);

  async function run(action: () => Promise<unknown>): Promise<void> {
    busy = true;
    error = "";
    try {
      await action();
    } catch (cause) {
      if (isSessionLost(cause)) return;
      error = panelErrorWords(cause);
    } finally {
      busy = false;
      nowMs = Date.now();
    }
  }

  onMount(() => {
    flow.requestWords([...Object.keys(OWN).map((label) => `${L}${label}`), UPGRADE, SHOW_INFO, MARKET]);
    void run(() => flow.loadLoginRewards());
    // RewardPreviewCont's countdown, and the moment the next gift may be claimed.
    const handle = setInterval(() => { nowMs = Date.now(); }, 500);
    return () => clearInterval(handle);
  });
  $effect(() => {
    const messages = [campaign?.titleMessageID, campaign?.subtitleMessageID].flatMap((id) => (id ? [`#${id}`] : []));
    if (messages.length > 0) flow.requestWords(messages);
  });

  /** The SKIN licences by type: their picture is the SKIN material's (skins/icons), not one of the type's own. */
  let skins = $state.raw<ReadonlyMap<number, { readonly materialID?: number }>>(new Map());
  $effect(() => {
    if (campaign === null && view === null) return;
    void loadSkinLicenseTypes().then((found) => { skins = found; }).catch(() => {});
  });
  const typeName = (typeID: number): string => resolvedName($names.resolved, "type", typeID, "an unnamed item");
  /** The client's labels never break a line after a hyphen: a word joiner stands there. */
  const unhyphened = (text: string): string => text.replaceAll("-", "-\u2060");
  const giftName = (gift: Gift): string => gift.quantity > 1 ? word("NumType", { qty: fmtAmt(gift.quantity), typeName: typeName(gift.typeID) }) : typeName(gift.typeID);
  const giftOf = (reward: SeasonalReward): Gift => ({ typeID: reward[1], quantity: reward[2], tier: reward[3] });
  const stateOf = (day: SeasonalDay, omega: boolean) => (omega ? day.omegaState : day.alphaState);
  /** OmegaRewardEntry.SetOmegaState: the lock on an alpha clone's omega gifts, the days the campaign has no room for aside. */
  const locked = (day: SeasonalDay, index: number, omega: boolean) =>
    omega && !isOmega && day.omegaState !== "claimed" && (index <= current || day.omegaState !== "missed");

  function choose(next: "daily" | "seasonal"): void {
    chosen = next;
    browsedTo = null;
    saveRewardsTab(next);
  }
  function browse(step: number): void {
    browsedTo = browsed(first, step, count, layout);
  }
  function claim(): void {
    void run(async () => {
      if (tab === "seasonal") await flow.claimSeasonalReward();
      else await flow.claimLoginReward();
      browsedTo = null; // OnDailyRewardClaimed: GoToToday
    });
  }

  // RewardEntry.GetMenuFunc: the type's menu with its market details.
  const menu = new ContextMenu();
  function openMenu(event: MouseEvent, typeID: number): void {
    event.preventDefault();
    tip = null;
    menu.open(event.clientX, event.clientY, [
      { label: word(SHOW_INFO) || "Show Info", run: () => showInfo({ kind: "type", typeID }) },
      { label: word(MARKET) || "View Market Details", run: () => showMarketDetails(typeID) },
    ]);
  }
</script>

<!-- rewardEntry.RewardEntry: the card (rewardItem.RewardItem) and the gift's name below it -->
{#snippet entry(gift: Gift, claimed: boolean, selected: boolean, omega: boolean, barred: boolean, missed: boolean)}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="entry" class:claimed class:selected class:missed class:faded={claimed || barred} class:gold={omega && isOmega && !claimed}
    style:--tier={tierColor(gift.tier)} style:--card-height="{layout.cardHeight}px" style:--icon="{layout.iconSize}px" style:width="{layout.cardWidth}px"
    onmouseenter={(event) => { tip = { anchor: event.currentTarget, gift }; }} onmouseleave={() => { tip = null; }}
    oncontextmenu={(event) => openMenu(event, gift.typeID)}>
    {#if gift.tier !== 1 || selected}<i class="glow" class:plain={gift.tier === 1}></i>{/if}
    <div class="card">
      <div class="icon">
        {@render picture(gift.typeID, "md")}
        {#if gift.quantity > 1}<span class="quantity">{fmtAmt(gift.quantity)}</span>{/if}
      </div>
      {#if claimed}<i class="check" role="img" aria-label={word("HasBeenClaimed")}></i>{/if}
    </div>
    <div class="label"><span>{unhyphened(typeName(gift.typeID))}</span></div>
    {#if barred}<i class="lock" role="img" aria-label={word(UPGRADE) || "Upgrade to Omega"}></i>{/if}
  </div>
{/snippet}

<!-- rewardCrosshair.RewardCrosshair -->
{#snippet picture(typeID: number, size: "md" | "lg")}
  {@const skin = skins.get(typeID)}
  {#if skin}<img class="skin" src={clientTexture(`res:/UI/Texture/classes/skins/icons/${skin.materialID ?? "default"}.png`)} alt={typeName(typeID)} draggable="false" />
  {:else}<TypeIcon {typeID} name={typeName(typeID)} {size} />{/if}
{/snippet}
{#snippet crosshair()}<i class="line left"></i><i class="line right"></i><i class="line top"></i><i class="line bottom"></i>{/snippet}

<!-- congratsCont.ContgratsCont -->
{#snippet congratulations(header: string, text: string)}
  <div class="congrats"><i class="glow-wide"></i><i class="glow-thin"></i><i class="done"></i><strong>{header}</strong><span>{text}</span><i class="today-bracket"></i></div>
{/snippet}

<section class="login-rewards" bind:clientWidth={room}>
  <div class="stage" style:zoom={room > 0 && room < 1075 ? room / 1075 : undefined}>
    {#if tab === null}
      <p class="empty">{error || $rewards.error || ($rewards.loaded ? "This account has no login rewards on." : "Reading your daily login rewards...")}</p>
    {:else}
      <!-- AdjustBackgroundImage: a daily picture from the left, a seasonal one centred on its own tab -->
      <div class="background">
        <img class:centred={tab === "seasonal"} style:--shift="{tabs.length > 1 ? tabWidth / 2 : 0}px" src={pictures[tab]} alt="" />
      </div>

      <!-- rewardToggleButtonGroupButton.RewardToggleButtonGroupButtonHeader -->
      <div class="header" role="tablist">
        {#each tabs as one (one)}
          <button type="button" role="tab" class="banner" class:on={one === tab} class:unseen={one !== tab && (one === "daily" ? daily?.canClaim : seasonalCanClaim)}
            aria-selected={one === tab} style:width="{tabWidth}px" onclick={() => choose(one)}>
            {#if one !== tab}<img class="picture" class:centred={one === "seasonal"} src={pictures[one]} alt="" />{/if}
            <i class="frame"></i><i class="bar"></i>
            {#if one === "seasonal" && remaining}<span class="remaining">{remaining[0]}<em>{remaining[1]}</em>{remaining[2]}</span>{/if}
            <span class="titles"><span class="title">{titles[one]}</span><span class="subtitle">{subtitles[one]}</span></span>
          </button>
        {/each}
      </div>

      <div class="content" class:seasonal={tab === "seasonal"}>
        <div class="top-row">
          {#if counted}
            {#if count > layout.visible}
              <!-- browseControls.BrowseControls -->
              <span class="browse">
                <button type="button" class="arrow back" aria-label="Back" onclick={() => browse(-1)}></button>
                <button type="button" class="reset" title={word("DefaultViewHintText")} onclick={() => { browsedTo = null; }}>{word("DefaultViewText")}</button>
                <button type="button" class="arrow forward" aria-label="Forward" onclick={() => browse(1)}></button>
              </span>
            {/if}
            <span class="progress">{progress[0]}<b>{progress[1]}</b>{progress[2]}</span>
          {/if}
          <span class="heading">{heading}</span>
          {#if !ended}
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <i class="more" role="img" aria-label={word("ItemHelpIcon")} onmouseenter={(event) => { help = event.currentTarget; }} onmouseleave={() => { help = null; }}></i>
          {/if}
        </div>

        {#if tab === "daily" && daily && campaign}
          <!-- oneTrackRewardPanel.OneTrackRewardPanel: the days (RewardEntryWithDay, RewardEntryWithTodayAndNextText), the gift at the right -->
          <div class="track" style:width="{layout.visible * layout.cellWidth}px">
            <ol style:transform="translateX({-first * layout.cellWidth}px)">
              {#each daily.entries as day (day.index)}
                {@const selected = day.index === daily.selected}
                <li style:width="{layout.cellWidth}px" aria-current={selected || undefined}>
                  <span class="day" style:width="{layout.cardWidth}px" class:selected class:past={day.claimed}>
                    {campaign.rookie ? word("DayText", { day: day.reward.day }) : selected ? word(claimable ? "TodaysGift" : "NextGift") : ""}</span>
                  {@render entry(day.reward, day.claimed, selected, false, false, false)}
                </li>
              {/each}
            </ol>
          </div>
          <div class="side" class:wide={!campaign.rookie}>
            {#if daily.completed}
              {@render congratulations(word("CampaignCompleted"), word("Congratulations"))}
            {:else if daily.shown}
              {@const gift = daily.shown.reward}
              {#if !claimable && campaign.nextClaimAt !== null}
                {@const left = timeLeft(campaign.nextClaimAt - nowMs)}
                <span class="countdown">{campaign.rookie ? left : word("NextGiftWithTimer", { endTime: left })}</span>
              {/if}
              <!-- svelte-ignore a11y_no_static_element_interactions -->
              <div class="preview" onmouseenter={(event) => { tip = { anchor: event.currentTarget, gift }; }} onmouseleave={() => { tip = null; }}
                oncontextmenu={(event) => openMenu(event, gift.typeID)}>
                {@render crosshair()}
                <div class="icon">{@render picture(gift.typeID, "lg")}</div>
                <i class="today-bracket"></i>
              </div>
              <span class="gift-name">{giftName(gift)}</span>
              {#if !claimable && campaign.claimedCount > 0}
                {@const sent = parts("ClaimExplanationText", ["linkStart", "linkEnd"])}
                <span class="sent">{sent[0]}<button type="button" class="link" disabled={!onOpenRedeem} onclick={onOpenRedeem}>{sent[1]}</button>{sent[2]}</span>
              {/if}
            {/if}
          </div>
        {:else if tab === "seasonal" && view}
          <!-- twoTrackRewardPanel.TwoTrackRewardPanel: the days, the alpha track above the omega one -->
          <span class="clone" role="img" aria-label={word("CloneAlpha")} title={word("Tooltips/AlphaTooltip")}><i></i></span>
          <span class="clone omega" role="img" aria-label={word("CloneOmega")} title={word("CloneOmega")}><i></i></span>
          <div class="tracks">
            <ol style:transform="translateX({-first * layout.cellWidth}px)">
              {#each view.days as day, index (day.day)}
                {@const selected = view.status === "ongoing" && index === current}
                <li style:width="{layout.cellWidth}px" aria-current={selected || undefined}>
                  <span class="day" class:selected class:past={day.alphaState === "claimed"}>{word("DayText", { day: day.day })}</span>
                  {#each [false, true] as omega (omega)}
                    {@const reward = omega ? day.omega : day.alpha}
                    <div class="cell" class:omega>
                      {#if reward}{@render entry(giftOf(reward), stateOf(day, omega) === "claimed", selected, omega, locked(day, index, omega), stateOf(day, omega) === "missed")}{/if}
                    </div>
                  {/each}
                </li>
              {/each}
            </ol>
          </div>
          {#if view.status !== "ongoing"}
            <div class="congrats-screen">
              {@render congratulations(word(view.status === "completed" ? "CampaignCompleted" : "CampaignEnding"), view.status === "completed" ? ""
                : view.daysLeft > 1 ? word("DaysRemaining", { days: view.daysLeft }) : word("CampaignEndsIn", { campaignName: titles.seasonal, endTime: timeLeft(view.endsAt - nowMs) }))}
            </div>
          {:else}
            <!-- rewardPreviewItemEntry.TwoTrackPreviewItemEntryAlpha and TwoTrackPreviewItemEntryOmega -->
            {#each [false, true] as omega (omega)}
              {@const day = view.days[current]}
              {@const reward = omega ? day?.omega : day?.alpha}
              {#if day && reward}
                {@const given = stateOf(day, omega) === "claimed"}
                <!-- svelte-ignore a11y_no_static_element_interactions -->
                <div class="preview compact" class:omega class:given onmouseenter={(event) => { tip = { anchor: event.currentTarget, gift: giftOf(reward) }; }} onmouseleave={() => { tip = null; }}
                  oncontextmenu={(event) => openMenu(event, reward[1])}>
                  {@render crosshair()}
                  <i class="clone-sign"></i><span class="clone-name">{word(omega ? "CloneOmega" : "CloneAlpha")}</span>
                  <div class="icon">{@render picture(reward[1], "lg")}</div>
                  <span class="clone-gift">{unhyphened(typeName(reward[1]))}</span>
                  <i class="today-bracket"></i>
                  {#if given}<i class="given-check"></i>{/if}
                  {#if omega && !isOmega}<i class="hatch"></i><i class="omega-lock"></i>{/if}
                </div>
              {/if}
            {/each}
          {/if}
        {:else if seasonal}
          <!-- A campaign this install's copy of the client's data has not: its gifts cannot be shown, but they can be claimed. -->
          <p class="unknown">This companion's copy of the client's data does not describe the gifts of this campaign. Claimed {seasonal.history.length} so far.</p>
        {/if}

        <!-- bottomCont.OneTrackRewardBottomCont, TwoTrackRewardBottomCont -->
        {#if !isOmega && (tab === "seasonal" || !campaign?.rookie)}
          <span class="upgrade">
            <button type="button" disabled={!onUpgrade} onclick={onUpgrade}><i></i><span>{word(UPGRADE) || "Upgrade to Omega"}</span></button>
            <span>{word(tab === "seasonal" ? "eventOmegaUpSell" : "EverGreenOmegaUpSell")}</span>
          </span>
        {/if}
        <span class="claim" class:rookie={tab === "daily" && campaign?.rookie}>
          {#if claimable}
            <button type="button" class="client-btn primary" disabled={busy} title={claimHint} onclick={claim}>{word("ClaimButtonText")}</button>
          {:else if onClose}
            <button type="button" class="client-btn" onclick={onClose}
              title={tab === "daily" && campaign?.nextClaimAt && !ended ? word("CloseWindowButtonText", { time: timeLeft(campaign.nextClaimAt - nowMs) }) : undefined}>{word("CloseText")}</button>
          {/if}
        </span>
      </div>
      {#if error || $rewards.error}<p class="error" role="alert">{error || $rewards.error}</p>{/if}
    {/if}
    <label class="on-login"><input type="checkbox" checked={showOnLogin}
      onchange={(event) => { showOnLogin = event.currentTarget.checked; setOpensRewardsOnLogin(showOnLogin); }} /><i></i>{word("ShowOnLogIn")}</label>
  </div>
</section>

{#if tip}
  {@const gift = tip.gift}
  {#key tip.anchor}
    <!-- rewardTooltip.LoadTooltipPanelForReward -->
    <TooltipPanel anchor={tip.anchor}>
      <b>{giftName(gift)}</b>{#if gift.tier >= 1 && gift.tier <= 5}<br /><b style:color={tierColor(gift.tier)}>{word(`Tier${gift.tier}`)}</b>{/if}
    </TooltipPanel>
  {/key}
{/if}
{#if help}
  <TooltipPanel anchor={help}>
    {#if tab === "seasonal"}<b>{word("Tooltips/TooltipButtonTooltipHeader")}</b><br />{word("Tooltips/TooltipButtonTooltipBody")}
    {:else}<span class="lines">{word("ItemHelpIcon")}</span>{/if}
  </TooltipPanel>
{/if}

<style>
  /* Every place below is RewardsContainer's own, in its 1075 x 656 (read off the running client). */
  .login-rewards { --blue: rgb(54, 158, 189); --green: rgb(58, 188, 21); --gold: rgb(250, 203, 20); --orange: rgb(252, 194, 7);
    width: 100%; height: 100%; min-height: 0; margin: 0; padding: 0; border: 0; background: none; overflow: hidden auto; color: rgba(255, 255, 255, 0.75); font-size: 13px; line-height: 17px; letter-spacing: 0.2px; }
  .stage { position: relative; width: 1075px; height: 656px; margin: 0 auto; overflow: hidden; }
  .stage button { box-sizing: border-box; min-width: 0; min-height: 0; margin: 0; letter-spacing: inherit; text-transform: none; }
  .stage button:not(.client-btn) { padding: 0; border: 0; border-radius: 0; background: none; box-shadow: none; color: inherit; font: inherit; cursor: pointer; }
  ol { list-style: none; margin: 0; padding: 0; display: flex; transition: transform 0.1s; }
  li { flex: none; margin: 0; padding: 0; }
  i { font-style: normal; }
  .empty { margin: 0; padding-top: 300px; text-align: center; }
  .error { position: absolute; left: 260px; right: 12px; bottom: 9px; margin: 0; color: rgb(255, 0, 15); text-align: right; }

  /* bgCont */
  .background { position: absolute; left: 12px; top: 2px; width: 1051px; height: 616px; overflow: hidden; }
  .background img { position: absolute; left: 0; top: 0; max-width: none; }
  .background img.centred { left: calc(50% + var(--shift)); transform: translateX(-50%); }

  .header { position: absolute; left: 12px; top: 2px; display: flex; }
  .stage .header .banner { position: relative; display: block; flex: none; height: 185px; overflow: hidden; color: #fff; }
  .stage .banner.on { cursor: default; }
  .banner .picture { position: absolute; left: 0; top: 0; max-width: none; }
  .banner .picture.centred { left: 50%; transform: translateX(-50%); }
  .banner .frame { position: absolute; inset: 0; border: 4px solid transparent; border-image: url(/client-res/ui/texture/classes/logincampaign/imagetab_unselectedstroke.png) 4 / 4px; }
  .banner.on .frame { border-image-source: url(/client-res/ui/texture/classes/logincampaign/imagetab_selectedstroke.png); }
  /* selectedBar: windowselection_bar.png 120 x 6, its ends 7; green on a tab with a gift not looked at yet */
  .banner .bar { display: none; position: absolute; left: 50%; top: 1px; width: 120px; height: 6px; margin-left: -60px; background: #fff;
    -webkit-mask-box-image: url(/client-res/ui/texture/classes/logincampaign/windowselection_bar.png) 0 7 fill / 0 7px; }
  .banner.on .bar, .banner.unseen .bar { display: block; }
  .banner.unseen .bar { background: var(--green); }
  .remaining { position: absolute; left: 0; right: 0; top: 20px; font-size: 15px; line-height: 19px; font-weight: 700; color: rgba(255, 255, 255, 0.75); }
  .remaining em { font-style: normal; color: var(--blue); }
  .titles { position: absolute; left: 0; right: 0; top: 71px; display: flex; flex-direction: column; align-items: center; }
  /* CaptionLabel 34 in capitals, over its own shadow 1, 1 */
  .title { font-size: 34px; line-height: 42px; font-weight: 700; letter-spacing: -0.25px; text-transform: uppercase; text-shadow: 1px 1px 0 #000; opacity: 0.75; }
  .banner.on .title, .banner:hover .title { opacity: 1; }
  .subtitle { position: relative; margin-top: 6px; font-size: 15px; line-height: 19px; letter-spacing: -0.1px; color: rgba(255, 255, 255, 0.75); isolation: isolate; }
  .subtitle::before { content: ""; position: absolute; z-index: -1; inset: -6px -40px; background: rgba(0, 0, 0, 0.5);
    -webkit-mask: url(/client-res/ui/texture/classes/logincampaign/header_textgradient.png) center / 100% 100%; mask: url(/client-res/ui/texture/classes/logincampaign/header_textgradient.png) center / 100% 100%; }

  /* centerCont, and its contTop 24 high */
  .content { position: absolute; left: 12px; top: 205px; width: 1051px; height: 416px; background: rgba(0, 0, 0, 0.75); }
  .content.seasonal { height: 411px; background: rgba(0, 0, 0, 0.6); }
  .top-row { position: absolute; inset: 0 0 auto; height: 24px; background: rgba(0, 0, 0, 0.6); }
  .browse { position: absolute; z-index: 1; left: 3px; top: 0; display: flex; }
  .stage .browse .arrow { width: 32px; height: 24px; background: url(/client-res/ui/texture/classes/neocom/arrowdown.png) center / 11px 11px no-repeat; opacity: 0.75; }
  .arrow.back { transform: rotate(90deg); }
  .arrow.forward { transform: rotate(-90deg); }
  .stage .browse .arrow:hover { opacity: 1; }
  .stage .browse .reset { padding: 1px 5px 0; height: 24px; font-weight: 700; line-height: 24px; white-space: nowrap; color: rgba(255, 255, 255, 0.75); }
  .stage .browse .reset:hover { color: #fff; }
  .progress { position: absolute; left: 0; right: 0; top: 5px; text-align: center; color: #fff; }
  .progress b { color: var(--blue); }
  .heading { position: absolute; right: 4px; top: 4px; width: 290px; text-align: center; font-size: 15px; line-height: 19px; font-weight: 700; color: #fff; }
  .more { position: absolute; right: 8px; top: 4px; width: 16px; height: 16px; background: url(/client-res/ui/texture/shared/moreicon.png) center / 16px no-repeat; }
  .lines { white-space: pre-line; }

  /* the one track: each card 92 down, its day over it */
  .track { position: absolute; left: 12px; top: 57px; height: 260px; overflow: hidden; }
  .day { display: block; height: 35px; text-align: center; color: #fff; white-space: nowrap; }
  .day.past { color: rgba(255, 255, 255, 0.5); }
  .day.selected { color: var(--blue); }

  /* rewardEntry.RewardEntry, rewardItem.RewardItem */
  .entry { position: relative; height: calc(var(--card-height) + 96px); }
  .card { position: absolute; left: 0; top: 0; width: 100%; height: var(--card-height); isolation: isolate; }
  .card::before { content: ""; position: absolute; inset: 0; z-index: -1; background: rgba(255, 255, 255, 0.1);
    -webkit-mask-box-image: url(/client-res/ui/texture/classes/logincampaign/smallrewardbracket_bg.png) 16 fill / 16px; }
  .entry.selected .card::before { background: rgba(255, 255, 255, 0.15); }
  .entry.claimed .card::before { background: rgba(128, 128, 128, 0.15); }
  .entry.gold .card::before { background: rgba(250, 203, 20, 0.45); }
  .entry.selected .card::after { content: ""; position: absolute; inset: 0; background: var(--tier);
    -webkit-mask-box-image: url(/client-res/ui/texture/classes/logincampaign/smallrewardbracket_stroke.png) 16 fill / 16px; }
  /* ItemTierCont: dli_glow.png in the tier's colour, from a quarter down the card */
  .glow { position: absolute; left: 0; top: calc(var(--card-height) / 4); width: 100%; height: 180px; background: var(--tier);
    -webkit-mask: url(/client-res/ui/texture/classes/logincampaign/dli_glow.png) center / 100% 100% no-repeat; mask: url(/client-res/ui/texture/classes/logincampaign/dli_glow.png) center / 100% 100% no-repeat; }
  /* LoadRewardInfo colours it above tier 1 only */
  .glow.plain { background: #fff; }
  .entry.faded .glow { opacity: 0.2; }
  .icon { position: absolute; left: 50%; top: 50%; width: var(--icon, 64px); height: var(--icon, 64px); transform: translate(-50%, -50%); }
  .icon :global(.type-icon) { width: 100%; height: 100%; border: 0; background: none; }
  .skin { display: block; width: 100%; height: 100%; }
  .entry.missed .icon { opacity: 0.5; filter: grayscale(1); }
  .entry.faded .icon { opacity: 0.25; }
  .quantity { position: absolute; right: 0; bottom: 0; padding: 1px 4px 0; background: rgba(0, 0, 0, 0.9); color: #fff; font-size: 11px; line-height: 14px; font-weight: 700; }
  /* claimedCheckNew.png is green itself: GREEN_CHECKMARK over it gives this */
  .check { position: absolute; left: 50%; top: 50%; width: 64px; height: 64px; margin: -32px; background: rgb(32, 142, 9);
    -webkit-mask: url(/client-res/ui/texture/classes/logincampaign/claimedchecknew.png) center / 64px no-repeat; mask: url(/client-res/ui/texture/classes/logincampaign/claimedchecknew.png) center / 64px no-repeat; }
  /* LabelScrollingCont: three lines, the last fading over 10, drawn up under the mouse; EveLabelSmall's letters stand further apart */
  .label, .clone-gift, .quantity, .upgrade button span { letter-spacing: 0.8px; }
  .label { position: absolute; left: 2px; right: 2px; top: calc(var(--card-height) + 5px); height: 45px; overflow: hidden; text-align: center; font-size: 11px; line-height: 14px; color: #fff; pointer-events: none;
    -webkit-mask-image: linear-gradient(#000 35px, transparent); mask-image: linear-gradient(#000 35px, transparent); }
  .label span { display: block; overflow-wrap: anywhere; transition: transform 1s linear; }
  .entry:hover .label { -webkit-mask-image: none; mask-image: none; }
  .entry:hover .label span { transform: translateY(min(0px, calc(45px - 100%))); }
  .lock { position: absolute; right: 0; top: 1px; width: 14px; height: 18px; background: var(--gold); opacity: 0.75;
    -webkit-mask: url(/client-res/ui/texture/classes/logincampaign/chapter_locked.png) center / 14px 18px no-repeat; mask: url(/client-res/ui/texture/classes/logincampaign/chapter_locked.png) center / 14px 18px no-repeat; }

  /* OneTrackRewardPreviewCont; rewardPreviewItemEntry.PreviewItemEntry */
  .side { position: absolute; left: 776px; top: 92px; width: 271px; }
  .side.wide { left: 759px; width: 288px; }
  .countdown { position: absolute; left: 0; right: 0; top: -62px; text-align: center; }
  .preview { position: relative; height: 144px; overflow: hidden; background: rgb(26, 26, 26); }
  .line { position: absolute; left: 50%; top: 50%; opacity: 0.2; background: #fff; }
  .line.left, .line.right { width: 99px; height: 5px; margin-top: -2px;
    -webkit-mask: url(/client-res/ui/texture/classes/logincampaign/todaysrewardcontainerstroke.png) center / 99px 5px no-repeat; mask: url(/client-res/ui/texture/classes/logincampaign/todaysrewardcontainerstroke.png) center / 99px 5px no-repeat; }
  .line.left { margin-left: -151px; transform: rotate(180deg); }
  .line.right { margin-left: 52px; }
  .line.top, .line.bottom { width: 6px; height: 1px; margin-left: -3px; }
  .line.top { margin-top: -53px; }
  .line.bottom { margin-top: 52px; }
  /* todaysRewardBracket.png, a StretchSpriteHorizontal with ends of 80 */
  .today-bracket { position: absolute; left: 0; right: 0; bottom: 0; height: 12px; background: #fff; opacity: 0.1; pointer-events: none;
    -webkit-mask-box-image: url(/client-res/ui/texture/classes/logincampaign/todaysrewardbracket.png) 0 80 fill / 0 80px; }
  .gift-name { position: absolute; left: 19px; right: 19px; top: 151px; text-align: center; font-weight: 700; color: #fff; }
  .sent { position: absolute; left: 0; right: 0; top: 183px; text-align: center; }
  .stage .sent .link { color: rgb(212, 136, 31); font-weight: 700; }
  .stage .sent .link:hover:enabled { color: rgb(255, 178, 77); }
  .stage .sent .link:disabled { cursor: default; }

  /* the two tracks, 98 a day, their clone columns at the left */
  .clone { position: absolute; left: 0; top: 52px; width: 27px; height: 92px; background: rgba(255, 255, 255, 0.1); }
  .clone.omega { top: 208px; background: rgba(252, 194, 7, 0.45); }
  .clone i { position: absolute; left: 7px; top: 38px; width: 16px; height: 16px; background: #fff;
    -webkit-mask: url(/client-res/ui/texture/classes/logincampaign/alpha_icon.png) center / 16px no-repeat; mask: url(/client-res/ui/texture/classes/logincampaign/alpha_icon.png) center / 16px no-repeat; }
  .clone.omega i { background: var(--orange); -webkit-mask-image: url(/client-res/ui/texture/classes/logincampaign/omega_icon.png); mask-image: url(/client-res/ui/texture/classes/logincampaign/omega_icon.png); }
  .tracks { position: absolute; left: 32px; top: 26px; width: 686px; height: 336px; overflow: hidden; }
  .tracks .day { width: 94px; height: 27px; padding-top: 1px; box-sizing: border-box; }
  .cell { position: relative; width: 94px; height: 150px; overflow: hidden; }
  .cell.omega { margin-top: 6px; }
  .preview.compact { position: absolute; overflow: visible; left: 745px; top: 24px; width: 302px; height: 145px; }
  .preview.compact.omega { top: 185px; }
  .compact .today-bracket { opacity: 0.4; }
  .compact.omega .line, .compact.omega .today-bracket { background: var(--gold); }
  .clone-sign { position: absolute; left: 61px; top: 33px; width: 30px; height: 30px; background: #fff;
    -webkit-mask: url(/client-res/ui/texture/classes/logincampaign/alpha_icon.png) center / 30px no-repeat; mask: url(/client-res/ui/texture/classes/logincampaign/alpha_icon.png) center / 30px no-repeat; }
  .omega .clone-sign { background: var(--gold); -webkit-mask-image: url(/client-res/ui/texture/classes/logincampaign/omega_icon.png); mask-image: url(/client-res/ui/texture/classes/logincampaign/omega_icon.png); }
  .clone-name { position: absolute; right: 211px; top: 82px; color: rgba(255, 255, 255, 0.8); }
  .clone-gift { position: absolute; left: 211px; top: 82px; width: 91px; max-height: 63px; overflow: hidden; overflow-wrap: anywhere; font-size: 11px; line-height: 14px; color: rgba(255, 255, 255, 0.8); }
  .omega .clone-name, .omega .clone-gift { color: rgba(250, 203, 20, 0.8); }
  .given .icon { opacity: 0.5; }
  .given-check { position: absolute; left: 50%; top: 50%; width: 64px; height: 64px; margin: -32px; background: var(--green);
    -webkit-mask: url(/client-res/ui/texture/classes/logincampaign/claimedcheck.png) center / 64px no-repeat; mask: url(/client-res/ui/texture/classes/logincampaign/claimedcheck.png) center / 64px no-repeat; }
  .hatch { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.55); }
  .hatch::after { content: ""; position: absolute; inset: 0; background: rgba(250, 203, 20, 0.2);
    -webkit-mask: url(/client-res/ui/texture/classes/logincampaign/itemcontainer_negation.png) center bottom no-repeat; mask: url(/client-res/ui/texture/classes/logincampaign/itemcontainer_negation.png) center bottom no-repeat; }
  .omega-lock { position: absolute; left: 50%; bottom: -8px; width: 24px; height: 24px; margin-left: -12px; background: var(--gold);
    -webkit-mask: url(/client-res/ui/texture/classes/logincampaign/rewardtrack_omegalocked.png) center / 24px no-repeat; mask: url(/client-res/ui/texture/classes/logincampaign/rewardtrack_omegalocked.png) center / 24px no-repeat; }
  .unknown { position: absolute; left: 40px; top: 150px; width: 650px; margin: 0; text-align: center; }

  .congrats-screen { position: absolute; left: 745px; top: 116px; width: 302px; }
  .congrats { position: relative; box-sizing: border-box; height: 150px; display: flex; flex-direction: column; align-items: center; padding: 40px 10px 0; background: rgb(26, 26, 26); text-align: center; }
  .congrats strong { font-size: 15px; line-height: 19px; color: rgba(255, 255, 255, 0.75); }
  .congrats span { margin-top: 10px; }
  .glow-wide { position: absolute; left: 0; right: 0; top: -6px; height: 25px; background: var(--green);
    -webkit-mask: url(/client-res/ui/texture/classes/logincampaign/campaigncomplete_gradientglow_2.png) center / 100% 100%; mask: url(/client-res/ui/texture/classes/logincampaign/campaigncomplete_gradientglow_2.png) center / 100% 100%; }
  .glow-thin { position: absolute; left: 0; right: 0; top: 0; height: 13px; background: var(--green);
    -webkit-mask: url(/client-res/ui/texture/classes/logincampaign/campaigncomplete_gradientglow_1.png) center / 100% 100%; mask: url(/client-res/ui/texture/classes/logincampaign/campaigncomplete_gradientglow_1.png) center / 100% 100%; }
  .done { position: absolute; left: 50%; top: -26px; width: 64px; height: 64px; margin-left: -32px; background: rgb(32, 142, 9);
    -webkit-mask: url(/client-res/ui/texture/classes/logincampaign/claimedchecknew.png) center / 64px no-repeat; mask: url(/client-res/ui/texture/classes/logincampaign/claimedchecknew.png) center / 64px no-repeat; }

  /* bottomCont.UpgradeBtnCont: the sign 33 x 29, the button 24 high from 31 in, the text 220 in */
  .upgrade { position: absolute; left: 30px; top: 365px; display: flex; align-items: center; height: 30px; color: #fff; }
  .seasonal .upgrade { top: 370px; }
  .stage .upgrade button { display: flex; align-items: center; width: 179px; height: 30px; margin-right: 11px; }
  .stage .upgrade button:disabled { cursor: default; }
  .upgrade i { flex: none; width: 33px; height: 29px; background: url(/client-res/ui/texture/classes/logincampaign/upsellbanner_icon.png) center / 33px 29px no-repeat; }
  .upgrade button span { position: relative; flex: 1; height: 24px; margin-left: -2px; line-height: 24px; text-align: center; font-size: 11px; font-weight: 700; color: var(--orange); isolation: isolate; }
  .upgrade button span::before { content: ""; position: absolute; inset: 0; z-index: -1; transform: rotate(180deg); border-style: solid; border-width: 0 8px;
    border-image: url(/client-res/ui/texture/classes/logincampaign/upsellbanner_button.png) 0 8 fill / 0 8px; }
  .upgrade button:hover:enabled i { filter: brightness(1.5); }
  .upgrade button:hover:enabled span::before { border: 0; background: rgba(252, 194, 7, 0.25); -webkit-mask-box-image: url(/client-res/ui/texture/classes/logincampaign/upsellbanner_buttonrollover.png) 0 8 fill / 0 8px; }
  .claim { position: absolute; left: 755px; top: 364px; width: 300px; display: flex; justify-content: center; }
  .seasonal .claim { left: 753px; top: 359px; }
  .claim.rookie { left: 763px; }
  .stage .claim .client-btn { min-width: 0; font-size: 13px; white-space: nowrap; }

  /* bottomCont: the Checkbox 16 x 16, 20 in, its mark in the accent */
  .on-login { position: absolute; left: 20px; bottom: 9px; display: flex; align-items: center; gap: 8px; margin: 0; color: inherit; font-size: 13px; cursor: pointer; }
  .on-login:hover { color: #fff; }
  .on-login input { position: absolute; width: 16px; height: 16px; min-height: 0; margin: 0; opacity: 0; cursor: pointer; }
  .on-login i { width: 16px; height: 16px; background: url(/client-res/ui/texture/classes/checkbox/underlay.png) center / 16px no-repeat; }
  .on-login i::after { content: ""; display: block; width: 16px; height: 16px; }
  .on-login input:checked + i::after { background: var(--theme-focus, #58a7bf);
    -webkit-mask: url(/client-res/ui/texture/classes/checkbox/checked.png) center / 16px no-repeat; mask: url(/client-res/ui/texture/classes/checkbox/checked.png) center / 16px no-repeat; }
  .on-login input:focus-visible + i { outline: 1px solid var(--theme-focus, #58a7bf); }
</style>
