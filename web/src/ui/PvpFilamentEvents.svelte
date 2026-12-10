<script lang="ts">
  import { getContext, onMount, untrack } from "svelte";
  import { bridgeAsk, type TypeMetaFacts } from "../app/api.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { emptyProvingGroundsResults, provingGroundsStandings, type ProvingGroundsStatistics } from "../app/pvpFilamentStandings.ts";
  import { unixMsToFiletime } from "../bridge/activity.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { activePvpEvents, eventDate, pvpEventOf, type PvPEvent } from "../bridge/pvpFilamentEvents.ts";
  import { loadSkinLicenseTypes } from "../bridge/firstPartySkins.ts";
  import { ContextMenu } from "../play/contextMenu.ts";
  import { clientTexture } from "../play/window.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import LabelText from "./LabelText.svelte";
  import { portraitDefaultPath, portraitUrl } from "./ownerImages.ts";
  import { showMarketDetails } from "./marketDetails.ts";
  import { showInfo } from "./showInfo.ts";
  import TypeIcon from "./TypeIcon.svelte";
  import { dragCharacter } from "./characterDrag.ts";
  import { startLinkDrag } from "./linkFollowers.ts";
  import { playUiEvent } from "../play/uiAudio.ts";
  import { typeItemMenuEntries, TYPE_ITEM_MENU_WORDS } from "./typeItemMenu.ts";

  let { store, flow }: { store: ClientStore; flow: AppFlow } = $props();
  const words = $derived(store.words);
  const names = $derived(store.names);
  const station = $derived(store.station);
  const imageServer = $derived(flow.imageServer);
  const openOwnerMenu = getContext<((event: MouseEvent | KeyboardEvent, id: number) => void) | undefined>("characterOwnerMenu");
  const selectedFilament = getContext<(() => number | null) | undefined>("provingGroundsFilament");

  function ownerMenuKey(event: KeyboardEvent, id: number) {
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) openOwnerMenu?.(event, id);
  }
  function openStanding(event: MouseEvent, characterID: number): void {
    void playUiEvent("ui_button_soft4_play");
    showInfo({ kind: "character", characterID }, { shift: event.shiftKey });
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

  let results = $state.raw(emptyProvingGroundsResults);
  let displayed = $state.raw<ProvingGroundsStatistics | null>(null);
  let unsubscribeStandings: (() => void) | undefined;
  let closed = false;
  let loadRequest = 0;
  const leaderboard = $derived(results.leaderboard);

  function winsLabel(wins: number): string {
    const template = $words.templates[prefix + "NumWins"];
    return plainText(formatTemplate(template ?? "", { wins }, { nameOf: () => "" })) ||
      wins.toLocaleString() + " " + word("Wins", "Wins");
  }

  $effect(() => {
    if (leaderboard?.length) flow.requestNames(leaderboard.map(row => ({ kind: "character", id: row.characterID })));
  });

  async function load(filamentTypeID: number | null) {
    const request = ++loadRequest;
    const current = () => !closed && request === loadRequest;
    loading = true;
    error = "";
    shownHint = null;
    try {
      const ask = bridgeAsk(flow.requestOptions());
      const events = activePvpEvents(await ask("pvpFilamentMgr", "GetActiveEvents", []), filamentTypeID !== null);
      const activeEvent = filamentTypeID === null ? events[0] : events.find(entry => entry.filamentTypeID === filamentTypeID);
      const chosen = activeEvent ?? (filamentTypeID === null ? pvpEventOf(await ask("pvpFilamentMgr", "GetMostRecentEvent", [])) : null);
      const nextDate = chosen && !activeEvent ? eventDate(await ask("pvpFilamentMgr", "GetNextEventDate", [])) : null;
      if (!current()) return;
      active = activeEvent !== undefined;
      if (event?.matchTypeID !== chosen?.matchTypeID || event?.scheduleID !== chosen?.scheduleID) {
        unsubscribeStandings?.();
        unsubscribeStandings = undefined;
        results = emptyProvingGroundsResults;
        displayed = null;
      }
      event = chosen;
      next = nextDate;
      if (!chosen) return;
      flow.requestNames([chosen.filamentTypeID, ...chosen.rewards.map(item => item.typeID)].map(id => ({ kind: "type", id })));
      flow.requestWords([chosen.nameID, chosen.descriptionID, chosen.rulesID, chosen.restrictionsID, chosen.rewardsHintID]
        .filter(Boolean).map(id => `#${id}`));
      if (closed) return;
      unsubscribeStandings?.();
      unsubscribeStandings = provingGroundsStandings(flow, store, chosen).subscribe(value => {
        results = value;
        if (value.statistics && value.statistics.rank > 0) displayed = value.statistics;
      });
    } catch (cause) {
      if (current()) error = cause instanceof Error ? cause.message : "The event could not be read.";
    } finally {
      if (current()) loading = false;
    }
  }

  onMount(() => {
    flow.requestWords([eventDateLabel, ...quantityPrefixes, ...TYPE_ITEM_MENU_WORDS, ...["InactiveWindow", "InactiveWindowWithDate", "FinalResults", "YourStatistics", "Leaderboard",
      "Rank", "Wins", "Losses", "Draws", "NumWins", "Filament", "OpenMarket", "Rules", "ShipRestrictions", "Rewards"].map(key => prefix + key)]);
    return () => {
      closed = true;
      unsubscribeStandings?.();
      itemMenu.close();
    };
  });
  $effect(() => {
    const filamentTypeID = selectedFilament?.() ?? null;
    untrack(() => {
      if (filamentTypeID !== null && event?.filamentTypeID === filamentTypeID) return;
      if (event) {
        unsubscribeStandings?.();
        unsubscribeStandings = undefined;
        event = null;
        results = emptyProvingGroundsResults;
        displayed = null;
        itemMenu.close();
      }
      void load(filamentTypeID);
    });
  });
</script>

<section class="pvp-events" aria-label="The Proving Grounds">
  {#if error || results.error}
    <p role="alert">{error || results.error}</p>
    <button type="button" onclick={() => void load(selectedFilament?.() ?? null)}>Retry</button>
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
                  <div class={key}><dt>{word(labels[index]!, labels[index]!)}</dt><dd>{displayed?.[key].toLocaleString() ?? "-"}</dd></div>
                {/each}
              </dl>
            </div>
          </div>
        {/if}
        <h3 id={hintID + "-leaderboard"}>{word("Leaderboard", "Leaderboard")}</h3>

        <div class="leaderboard-frame">
          <!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard access to the independent standings scrollport) -->
          <div class="leaderboard-scroll overflow-y-auto" role="region" aria-labelledby={hintID + "-leaderboard"}
            aria-busy={results.leaderboardLoading} tabindex="0">
            {#if leaderboard?.length}
              <ol>
                {#each leaderboard as row (row.characterID)}
                  <li>
                    <button type="button" class="standing" class:podium={row.rank <= 3} data-own-sound
                      style:background-image={'url("' + leaderboardArt + '")'}
                      onmouseenter={() => void playUiEvent("ui_button_soft4_play")}
                      onclick={event => openStanding(event, row.characterID)}
                      oncontextmenu={event => openOwnerMenu?.(event, row.characterID)}
                      onkeydown={event => ownerMenuKey(event, row.characterID)}>
                      {@render portrait(row.characterID, 32, pilotName(row.characterID), true)}
                      <span class="standing-name">{pilotName(row.characterID)}</span>
                      <span class="standing-rank">{row.rank}</span>
                      <span class="standing-wins">{winsLabel(row.wins)}</span>
                    </button>
                  </li>
                {/each}
              </ol>
            {/if}
          </div>
          {#if results.leaderboardLoading}
            <span class="leaderboard-loading" role="status"><span class="sr-only">Loading leaderboard…</span></span>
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

{#snippet portrait(characterID: number, size: number, name: string, leaderboard = false)}
  <img class="pilot-portrait" width={size} height={size} alt="" title={name} draggable="true" loading={size === 32 ? "lazy" : "eager"}
    onmouseenter={leaderboard ? () => void playUiEvent("ui_button_soft1_play") : undefined}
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
  .leaderboard-frame { position: relative; display: flex; flex-direction: column; flex: 1 1 0; min-height: 0; }
  .leaderboard-scroll { flex: 1 1 0; min-height: 0; overscroll-behavior: contain; }
  .leaderboard-loading { position: absolute; inset: 0; display: grid; place-items: center; pointer-events: none; }
  .leaderboard-loading::before { content: ""; display: block; width: 30px; height: 30px; border: 2px solid var(--line, #39444b);
    border-top-color: var(--theme-focus, #58a7bf); border-radius: 50%; animation: leaderboard-spin 850ms linear infinite; }
  @keyframes leaderboard-spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .leaderboard-loading::before { animation: none; } }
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
    background-color: transparent; background-size: 100% 100%; cursor: pointer; text-align: left;
    transition: background-color 300ms ease; }
  .standing.podium { --row-frame: rgb(83% 69% 22% / 0.2); }
  .standing:hover { background-color: rgb(255 255 255 / 0.1); transition-duration: 100ms; }
  @media (prefers-reduced-motion: reduce) { .standing, .standing:hover { transition: none; } }
  .standing-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .standing-rank, .standing-wins { text-align: center; }
  @container (max-width: 760px) {
    .event-layout { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto auto; }
    .event-main, aside { min-height: 420px; }
  }
</style>
