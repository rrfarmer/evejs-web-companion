<script lang="ts">
  import { getContext, onMount, untrack } from "svelte";
  import { bridgeAsk, type TypeMetaFacts } from "../app/api.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { unixMsToFiletime } from "../bridge/activity.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { activePvpEvents, eventDate, eventInteger, pvpEventOf, type PvPEvent } from "../bridge/pvpFilamentEvents.ts";
  import { isListValue, readDictEntry } from "../bridge/wire.ts";
  import { loadSkinLicenseTypes } from "../bridge/firstPartySkins.ts";
  import { ContextMenu } from "../play/contextMenu.ts";
  import { clientTexture } from "../play/window.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { LiveNotification } from "../store/types.ts";
  import { resolvedName } from "../store/names.ts";
  import LabelText from "./LabelText.svelte";
  import { portraitDefaultPath, portraitUrl } from "./ownerImages.ts";
  import { showMarketDetails } from "./marketDetails.ts";
  import { showInfo } from "./showInfo.ts";
  import TypeIcon from "./TypeIcon.svelte";
  import { dragCharacter } from "./characterDrag.ts";
  import { startLinkDrag } from "./linkFollowers.ts";
  import { typeItemMenuEntries, TYPE_ITEM_MENU_WORDS } from "./typeItemMenu.ts";

  let { store, flow }: { store: ClientStore; flow: AppFlow } = $props();
  const words = $derived(store.words);
  const names = $derived(store.names);
  const live = $derived(store.live);
  const station = $derived(store.station);
  const imageServer = $derived(flow.imageServer);
  const openOwnerMenu = getContext<((event: MouseEvent | KeyboardEvent, id: number) => void) | undefined>("characterOwnerMenu");

  function ownerMenuKey(event: KeyboardEvent, id: number) {
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) openOwnerMenu?.(event, id);
  }
  const prefix = "UI/PVPFilament/EventWindow/";
  const eventDateLabel = "/Carbon/UI/Common/DateTime/DateLongNone";
  const icon = clientTexture("res:/UI/Texture/WindowIcons/provingGrounds.png");
  const helpIcon = clientTexture("res:/UI/Texture/Shared/DarkStyle/buttonIconQuestion.png");
  const leaderboardArt = clientTexture("res:/UI/Texture/classes/ProvingGrounds/leaderboard_card_border.png");
  const hintID = $props.id();

  function portraitFallback(image: HTMLImageElement, size: number) {
    const fallback = clientTexture(portraitDefaultPath(size));
    if (image.getAttribute("src") !== fallback) image.src = fallback;
  }
  const shipSkinCategory = 91;
  let shownHint = $state<string | null>(null);
  const fields = ["rank", "wins", "losses", "draws"] as const;
  const labels = ["Rank", "Wins", "Losses", "Draws"];
  let event = $state.raw<PvPEvent | null>(null);
  let next = $state.raw<Date | null>(null);
  let active = $state(false);
  let loading = $state(false);
  let error = $state("");
  let readStarted = $state(0);
  const itemMenu = new ContextMenu();
  const quantityPrefixes = ["Thousand", "Million", "Billion", "Trillion"].map(unit => "UI/Util/UnitPrefix" + unit + "Short");
  let itemFacts = $state.raw<ReadonlyMap<number, TypeMetaFacts | null>>(new Map());
  let rewardPictures = $state.raw<ReadonlyMap<number, string>>(new Map());
  const rewardColumns = $derived(event ? Math.ceil(event.rewards.length / Math.max(1, Math.ceil(event.rewards.length / 5))) : 0);

  const typeName = (id: number) => resolvedName($names.resolved, "type", id, "Filament");
  const pilotName = (id: number) => resolvedName($names.resolved, "character", id, "Pilot");
  const markup = (key: string) => formatTemplate($words.templates[key] ?? "", {}, { nameOf: (_, id) => typeName(id) });
  const word = (key: string, fallback: string) => plainText(markup(prefix + key)) || fallback;
  const eventTitle = $derived(event ? plainText(markup(`#${event.nameID}`)) || typeName(event.filamentTypeID) : "");

  function shortQuantity(amount: number): string {
    const rounded = Number(amount.toPrecision(3));
    const unit = Math.min(quantityPrefixes.length, Math.floor(Math.log10(rounded) / 3));
    const quantity = (rounded / 1000 ** unit).toLocaleString($words.language || undefined, { maximumFractionDigits: 2 });
    return quantity + (unit === 0 ? "" : plainText(markup(quantityPrefixes[unit - 1]!)) || ["K", "M", "B", "T"][unit - 1]);
  }

  function itemTitle(typeID: number): string {
    const descriptionID = itemFacts.get(typeID)?.descriptionID;
    const description = descriptionID ? plainText(markup("#" + descriptionID)) : "";
    return description ? typeName(typeID) + "\n" + description : typeName(typeID);
  }

  function openItemMenu(event: MouseEvent | KeyboardEvent, typeID: number) {
    event.preventDefault();
    const anchor = event.currentTarget as HTMLElement;
    const rect = anchor.getBoundingClientRect();
    const facts = itemFacts.get(typeID) ?? null;
    itemMenu.open(event instanceof MouseEvent ? event.clientX : rect.left,
      event instanceof MouseEvent ? event.clientY : rect.bottom,
      typeItemMenuEntries(typeID, typeName(typeID), facts,
        (path, fallback) => plainText($words.templates[path] || fallback),
        { includeAssets: facts?.categoryID !== shipSkinCategory }), anchor);
  }

  function itemMenuKey(event: KeyboardEvent, typeID: number) {
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) openItemMenu(event, typeID);
  }

  $effect(() => {
    if (!active || !event) return;
    let current = true;
    const typeIDs = new Set([event.filamentTypeID, ...event.rewards.map(reward => reward.typeID)]);
    void flow.typeFacts([...typeIDs]).then(async facts => {
      if (!current || !facts) return;
      itemFacts = facts;
      flow.requestWords([...facts.values()].flatMap(fact => fact?.descriptionID ? ["#" + fact.descriptionID] : []));
      const skins = [...facts].filter(([, fact]) => fact?.categoryID === shipSkinCategory).map(([typeID]) => typeID);
      if (!skins.length) return;
      const catalog = await loadSkinLicenseTypes().catch(() => null);
      if (!current) return;
      rewardPictures = new Map(skins.map(id => [id,
        clientTexture("res:/UI/Texture/classes/skins/icons/" + (catalog?.get(id)?.materialID ?? "default") + ".png")]));
    }).catch(() => {});
    return () => { current = false; };
  });

  function activeEventDate(date: Date): string {
    const template = $words.templates[eventDateLabel] ?? '{[formattedtime]datetime, format="%Y.%m.%d"}';
    return plainText(formatTemplate(template, {
      datetime: { type: "long", value: unixMsToFiletime(date.getTime()).toString() },
    }, { nameOf: () => "" }));
  }

  type Standing = { characterID: number; rank: number; wins: number };
  type Statistics = Record<(typeof fields)[number], number>;
  type Results = { statistics: Statistics | null; displayed: Statistics | null; leaderboard: Standing[] | null };
  const emptyResults: Results = { statistics: null, displayed: null, leaderboard: null };
  let results = $state.raw<Results>(emptyResults);
  let consumed = new WeakSet<LiveNotification>();
  let leaderboardPending = false;
  const leaderboardLimit = 100;

  function refreshLeaderboard(current: PvPEvent): void {
    leaderboardPending = true;
    const started = readStarted;
    void bridgeAsk(flow.requestOptions())("pvpFilamentMgr", "GetLeaderboard", [current.matchTypeID, current.scheduleID])
      .catch(cause => {
        if (event !== current || readStarted !== started) return;
        leaderboardPending = false;
        error = cause instanceof Error ? cause.message : "The leaderboard could not be read.";
      });
  }
  $effect(() => {
    const current = event;
    if (!current || !readStarted) return;
    const characterID = $station.online?.characterID;
    const previous = untrack(() => results);
    let { statistics, displayed, leaderboard } = previous;
    let refresh = false;
    for (const notice of $live.notifications) {
      if (notice.receivedAtMs < readStarted || consumed.has(notice) ||
          (notice.method !== "OnPVPFilamentsCharacterStatistics" && notice.method !== "OnPVPFilamentsLeaderboard")) continue;
      const payload = notice.args[0];
      if (eventInteger(readDictEntry(payload, "matchTypeID")) !== current.matchTypeID ||
          eventInteger(readDictEntry(payload, "scheduleID")) !== current.scheduleID) continue;
      consumed.add(notice);
      if (notice.method === "OnPVPFilamentsCharacterStatistics") {
        const data = readDictEntry(payload, "statistics");
        if (data == null) continue;
        const priorRank = statistics?.rank ?? Infinity;
        statistics = {
          rank: eventInteger(readDictEntry(data, "rank")),
          wins: eventInteger(readDictEntry(data, "wins")),
          losses: eventInteger(readDictEntry(data, "losses")),
          draws: eventInteger(readDictEntry(data, "draws")),
        };
        // Keep the last rendered cards when CharacterStatistics receives an unranked snapshot.
        if (statistics.rank > 0) {
          displayed = statistics;
          if (!leaderboardPending && priorRank !== statistics.rank &&
              Math.min(priorRank, statistics.rank) <= leaderboardLimit) refresh = true;
        }
        continue;
      }
      const entries = readDictEntry(payload, "entries");
      if (!isListValue(entries)) continue;
      leaderboardPending = false;
      refresh = false;
      leaderboard = [];
      for (const row of entries.items) {
        const pilot = eventInteger(readDictEntry(row, "character_id"));
        const place = eventInteger(readDictEntry(row, "rank"));
        if (!pilot || !place) continue;
        if (statistics && pilot === characterID) {
          statistics = { ...statistics, rank: place };
          displayed = statistics;
        }
        if (place <= leaderboardLimit) leaderboard.push({ characterID: pilot, rank: place, wins: eventInteger(readDictEntry(row, "wins")) });
      }
    }
    // Keep the result on screen after its notifications leave the bounded event history.
    if (statistics !== previous.statistics || displayed !== previous.displayed || leaderboard !== previous.leaderboard) {
      results = { statistics, displayed, leaderboard };
    }
    if (refresh) untrack(() => refreshLeaderboard(current));
  });
  const leaderboard = $derived(results.leaderboard);

  function winsLabel(wins: number): string {
    const template = $words.templates[prefix + "NumWins"];
    return plainText(formatTemplate(template ?? "", { wins }, { nameOf: () => "" })) ||
      wins.toLocaleString() + " " + word("Wins", "Wins");
  }

  $effect(() => {
    if (leaderboard?.length) flow.requestNames(leaderboard.map(row => ({ kind: "character", id: row.characterID })));
  });

  async function load() {
    if (loading) return;
    loading = true;
    readStarted = 0;
    leaderboardPending = false;
    error = "";
    shownHint = null;
    try {
      const ask = bridgeAsk(flow.requestOptions());
      const activeEvent = activePvpEvents(await ask("pvpFilamentMgr", "GetActiveEvents", []))[0];
      const chosen = activeEvent ?? pvpEventOf(await ask("pvpFilamentMgr", "GetMostRecentEvent", []));
      active = activeEvent !== undefined;
      event = chosen;
      next = chosen && !active ? eventDate(await ask("pvpFilamentMgr", "GetNextEventDate", [])) : null;
      if (!chosen) return;
      flow.requestNames([chosen.filamentTypeID, ...chosen.rewards.map(item => item.typeID)].map(id => ({ kind: "type", id })));
      flow.requestWords([chosen.nameID, chosen.descriptionID, chosen.rulesID, chosen.restrictionsID, chosen.rewardsHintID]
        .filter(Boolean).map(id => `#${id}`));
      const args = [chosen.matchTypeID, chosen.scheduleID];
      consumed = new WeakSet();
      results = emptyResults;
      leaderboardPending = true;
      readStarted = Date.now();
      await ask("pvpFilamentMgr", "GetCharacterStatistics", args);
      await ask("pvpFilamentMgr", "GetLeaderboard", args);
    } catch (cause) {
      leaderboardPending = false;
      error = cause instanceof Error ? cause.message : "The event could not be read.";
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    flow.requestWords([eventDateLabel, ...quantityPrefixes, ...TYPE_ITEM_MENU_WORDS, ...["InactiveWindow", "InactiveWindowWithDate", "FinalResults", "YourStatistics", "Leaderboard",
      "Rank", "Wins", "Losses", "Draws", "NumWins", "Filament", "OpenMarket", "Rules", "ShipRestrictions", "Rewards"].map(key => prefix + key)]);
    void load();
    return () => itemMenu.close();
  });
</script>

<section class="pvp-events" aria-label="The Proving Grounds">
  {#if error}
    <p role="alert">{error}</p>
    <button type="button" onclick={load}>Retry</button>
  {/if}
  {#if event}
    <div class="event-layout" data-event={active ? "active" : "past"} data-schedule={event.scheduleID}>
      <article class="event-main" class:past={!active}>
        {#if active}
          <header class="event-header">
            <img src={icon} width="64" height="64" alt="" />
            <div>
              <h3 id={hintID + "-event-title"}>{eventTitle}</h3>
              {#if event.start && event.end}<p>{activeEventDate(event.start)} - {activeEventDate(event.end)}</p>{/if}
            </div>
          </header>
          <!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard access to the independent description scrollport) -->
          <div class="event-description overflow-y-auto" role="region" aria-labelledby={hintID + "-event-title"} tabindex="0">
            <LabelText markup={markup(`#${event.descriptionID}`)} />
          </div>
          <section class="event-rewards">
            <h4>{word("Rewards", "Rewards")}</h4>
            <div class="reward-tiles" style:max-width={Math.max(0, rewardColumns * 82 - 30) + "px"}>
              {#each event.rewards as item (item.typeID)}
                <button type="button" class="reward-tile" data-reward-type={item.typeID} draggable="true"
                  title={itemTitle(item.typeID)}
                  aria-label={typeName(item.typeID) + (item.amount > 1 ? ", " + item.amount.toLocaleString() : "")}
                  onclick={() => showInfo({ kind: "type", typeID: item.typeID })}
                  ondragstart={event => startLinkDrag(event, "showinfo:" + item.typeID, typeName(item.typeID))}
                  oncontextmenu={event => openItemMenu(event, item.typeID)}
                  onkeydown={event => itemMenuKey(event, item.typeID)}>
                  <span class="reward-picture">
                    <TypeIcon typeID={item.typeID} name={typeName(item.typeID)} imageUrl={rewardPictures.get(item.typeID)} />
                    {#if item.amount > 1}<span class="reward-quantity">{shortQuantity(item.amount)}</span>{/if}
                  </span>
                </button>
              {/each}
            </div>
            {#if event.rewardsHintID}
              <div class="rewards-hint">{@render help("Rewards", word("Rewards", "Rewards"), event.rewardsHintID, false)}</div>
            {/if}
          </section>
          {@render filament(event)}
        {:else}
          <img src={icon} width="64" height="64" alt="" />
          <h2>{word("FinalResults", "Final Results")}</h2>
          <h3>{eventTitle}</h3>
          {#if next}
            {@const day = next.toISOString().slice(0, 10)}
            <div class="next-event">
              <span>{word("InactiveWindowWithDate", "Next event")}</span>
              <time datetime={day}>{day}</time>
            </div>
          {:else}
            <p>{word("InactiveWindow", "No event is currently active.")}</p>
          {/if}
        {/if}
      </article>
      <aside>
        <h3>{word("YourStatistics", "Your Statistics")}</h3>
        {#if $station.online}
          {@const pilot = $station.online}
          <div class="personal-results">
            <button type="button" class="personal-portrait" aria-label={pilot.characterName}
              onclick={() => showInfo({ kind: "character", characterID: pilot.characterID })}
              oncontextmenu={event => openOwnerMenu?.(event, pilot.characterID)}
              onkeydown={event => ownerMenuKey(event, pilot.characterID)}>
              {@render portrait(pilot.characterID, 72, pilot.characterName)}
            </button>
            <div class="personal-details">
              <div class="personal-name">{pilot.characterName}</div>
              <dl>
                {#each fields as key, index (key)}
                  <div class={key}><dt>{word(labels[index]!, labels[index]!)}</dt><dd>{results.displayed?.[key].toLocaleString() ?? "-"}</dd></div>
                {/each}
              </dl>
            </div>
          </div>
        {/if}
        <h3 id={hintID + "-leaderboard"}>{word("Leaderboard", "Leaderboard")}</h3>
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard access to the independent standings scrollport) -->
        <div class="leaderboard-scroll overflow-y-auto" role="region" aria-labelledby={hintID + "-leaderboard"} tabindex="0">
          {#if leaderboard?.length}
            <ol>
              {#each leaderboard as row (row.characterID)}
                <li>
                  <button type="button" class="standing" class:podium={row.rank <= 3}
                    style:background-image={'url("' + leaderboardArt + '")'}
                    onclick={() => showInfo({ kind: "character", characterID: row.characterID })}
                    oncontextmenu={event => openOwnerMenu?.(event, row.characterID)}
                    onkeydown={event => ownerMenuKey(event, row.characterID)}>
                    {@render portrait(row.characterID, 32, pilotName(row.characterID))}
                    <span class="standing-name">{pilotName(row.characterID)}</span>
                    <span class="standing-rank">{row.rank}</span>
                    <span class="standing-wins">{winsLabel(row.wins)}</span>
                  </button>
                </li>
              {/each}
            </ol>
          {:else if leaderboard === null && !error}
            <p role="status">Loading leaderboard…</p>
          {:else if leaderboard !== null}
            <p>No leaderboard entries.</p>
          {/if}
        </div>
      </aside>
    </div>
  {:else if loading}
    <p role="status">Loading events…</p>
  {:else if !error}
    <div class="inactive"><img src={icon} width="64" height="64" alt="" /><h2>{word("InactiveWindow", "No event is currently active.")}</h2></div>
  {/if}
</section>

{#snippet filament(event: PvPEvent)}
  {@const typeID = event.filamentTypeID}
  {@const name = typeName(typeID)}
  <section class="event-filament">
    <h4>{word("Filament", "Filament")}</h4>
    <div class="filament-card">
      <button type="button" class="filament-picture" title={itemTitle(typeID)} aria-label={name} draggable="true"
        onclick={() => showInfo({ kind: "type", typeID })}
        ondragstart={event => startLinkDrag(event, "showinfo:" + typeID, name)}
        oncontextmenu={event => openItemMenu(event, typeID)}
        onkeydown={event => itemMenuKey(event, typeID)}>
        <TypeIcon {typeID} {name} size="lg" />
      </button>
      <div class="filament-item">
        <div class="filament-name" title={name}>{name}</div>
        <button type="button" onclick={() => showMarketDetails(typeID)}>{word("OpenMarket", "Open Market")}</button>
      </div>
      <div class="filament-hints">
        {#if event.rulesID}{@render help("Rules", word("Rules", "Rules"), event.rulesID)}{/if}
        {#if event.restrictionsID}{@render help("ShipRestrictions", word("ShipRestrictions", "Ship Restrictions"), event.restrictionsID)}{/if}
      </div>
    </div>
  </section>
{/snippet}

{#snippet portrait(characterID: number, size: number, name: string)}
  <img class="pilot-portrait" width={size} height={size} alt="" title={name} draggable="true" loading={size === 32 ? "lazy" : "eager"}
    ondragstart={event => dragCharacter(event, characterID, name)}
    src={portraitUrl($imageServer, characterID, size) ?? clientTexture(portraitDefaultPath(size))}
    onerror={event => portraitFallback(event.currentTarget, size)} />
{/snippet}

{#snippet help(key: string, title: string, messageID: number, showLabel = true)}
  <div class="event-hint" onpointerenter={() => shownHint = key}
    onpointerleave={() => { if (shownHint === key) shownHint = null; }}>
    {#if showLabel}<span>{title}</span>{/if}
    <button type="button" class="hint-button" aria-label={title}
      aria-describedby={shownHint === key ? hintID + "-" + key : undefined}
      onfocus={() => shownHint = key} onblur={() => { if (shownHint === key) shownHint = null; }}
      onclick={() => shownHint = key} onkeydown={event => {
        if (event.key === "Escape" && shownHint === key) {
          event.stopPropagation();
          shownHint = null;
        }
      }}>
      <img src={helpIcon} width="16" height="16" alt="" />
    </button>
    {#if shownHint === key}
      <div class="hint-popover" role="tooltip" id={hintID + "-" + key}>
        <LabelText markup={markup("#" + messageID)} />
      </div>
    {/if}
  </div>
{/snippet}

<style>
  .pvp-events { display: flex; flex-direction: column; height: 100%; box-sizing: border-box; container-type: inline-size; }
  .inactive { flex: 1; display: grid; place-content: center; justify-items: center; gap: 16px; }
  .event-layout { flex: 1; display: grid; grid-template-columns: minmax(0, 1fr) 376px;
    grid-template-rows: minmax(420px, 1fr); gap: 14px; min-height: 0; overflow: auto; }
  .event-main, aside { display: flex; flex-direction: column; min-width: 0; border: 1px solid var(--line, #39444b); padding: 8px; }
  .event-main.past { display: grid; align-content: center; justify-items: center; text-align: center; }
  .next-event { display: grid; justify-items: center; margin-top: 14px; font-size: 16px; }
  .event-header { display: flex; gap: 12px; align-items: center; }
  .event-header p { margin: 4px 0 0; }
  .event-description { flex: 1 1 0; min-height: 0; margin-top: 8px; overscroll-behavior: contain; }
  .leaderboard-scroll { flex: 1 1 0; min-height: 0; overscroll-behavior: contain; }
  .event-layout h2, .event-layout h3, h4 { margin: 6px 0; }
  .event-rewards, .event-filament { flex: none; margin-top: 14px; border-top: 1px solid var(--line, #39444b); padding-top: 8px; }
  .event-filament { margin-top: 8px; padding-top: 4px; }
  .event-filament h4 { margin: 0 0 4px; }
  .filament-card { display: grid; grid-template-columns: 64px minmax(0, 1fr) auto; gap: 12px; align-items: start;
    min-height: 80px; padding: 8px; background: rgb(0 0 0 / 0.6); box-sizing: border-box; }
  .filament-picture { display: block; width: 64px; height: 64px; padding: 0; border: 0; background: transparent; cursor: pointer; }
  .filament-picture > :global(.type-icon) { width: 100%; height: 100%; }
  .filament-item { display: grid; justify-items: start; min-width: 0; gap: 6px; padding-top: 3px; }
  .filament-name { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .reward-tiles { display: grid; grid-template-columns: repeat(auto-fit, 52px); justify-content: center;
    gap: 24px 30px; margin-inline: auto; }
  .reward-tile { display: grid; place-items: center; width: 52px; height: 52px; min-height: 0;
    padding: 0; background: rgb(255 255 255 / 0.05); cursor: pointer; }
  .reward-picture { display: block; width: 40px; height: 40px; position: relative; }
  .reward-picture > :global(.type-icon) { width: 100%; height: 100%; }
  .reward-quantity { position: absolute; right: 0; bottom: 0; font-size: 11px; font-weight: bold;
    padding-inline: 3px; background: rgb(0 0 0 / 0.6); }
  .event-rewards { position: relative; padding-right: 33px; }
  .rewards-hint { position: absolute; right: 0; top: 4px; }
  .filament-hints { display: grid; justify-items: end; align-content: space-between; min-height: 64px; }
  .event-hint { position: relative; display: flex; align-items: center; gap: 8px; }
  .hint-button { display: grid; place-items: center; width: 27px; height: 27px; min-height: 0; padding: 0; cursor: help; }
  .hint-popover { position: absolute; right: 0; bottom: 100%; z-index: 6; width: min(350px, 65vw);
    max-height: 220px; overflow: auto; padding: 8px; border: 1px solid #53636f; background: #14191f; color: #ebeff2; }
  .personal-results { display: flex; align-items: flex-start; gap: 12px; margin-bottom: 12px; }
  .personal-portrait { flex: none; width: 72px; height: 72px; padding: 0; border: 0; background: transparent; cursor: pointer; }
  .pilot-portrait { display: block; object-fit: cover; }
  .personal-details { min-width: 0; }
  .personal-name { margin-bottom: 8px; font-size: 14px; }
  dl { display: flex; gap: 8px; flex-wrap: wrap; margin: 0; }
  dl div { width: 62px; height: 48px; text-align: center; background: rgb(255 255 255 / 0.05); }
  dt, dd { display: grid; place-items: center; margin: 0; }
  dt { height: 16px; background: rgb(255 255 255 / 0.25); }
  dd { height: 32px; }
  .wins dt { background: rgb(13% 59% 33% / 0.25); }
  .losses dt { background: rgb(87% 10% 14% / 0.25); }
  .draws dt { background: rgb(100% 70% 0% / 0.25); }
  ol { display: grid; gap: 6px; list-style: none; padding: 0; margin: 0; }
  .standing { --row-frame: rgb(255 255 255 / 0.07); display: grid; grid-template-columns: 32px minmax(0, 1fr) auto minmax(52px, auto);
    gap: 8px; align-items: center; width: 100%; height: 48px; min-height: 0; box-sizing: border-box;
    padding: 8px; border: 0; border-radius: 4px; box-shadow: inset 0 0 0 1px var(--row-frame);
    background-color: transparent; background-size: 100% 100%; cursor: pointer; text-align: left; }
  .standing.podium { --row-frame: rgb(83% 69% 22% / 0.2); }
  .standing:hover { background-color: rgb(255 255 255 / 0.1); }
  .standing-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .standing-rank, .standing-wins { text-align: center; }
  @container (max-width: 760px) {
    .event-layout { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto auto; }
    .event-main, aside { min-height: 420px; }
  }
</style>
