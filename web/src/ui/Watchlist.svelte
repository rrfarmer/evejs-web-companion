<script lang="ts">
  // fleetWatchList.WatchListPanel. Membership and display order are local to the
  // pilot's fleet. Only an on-grid ship supplies damage and targeting data.
  import { onDestroy, untrack } from "svelte";
  import { BROADCAST_ICONS, BROADCAST_NAME_LABELS, broadcastHistoryLabel, type FleetBroadcast } from "../bridge/fleetBroadcasts.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import { placeWatchMembers, readWatchlist, saveWatchlist, sortWatchMembers, watchColumns, type WatchColumns } from "../app/fleetWatchlist.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import { CHARACTER_DRAG_MIME, dragCharacter, droppedCharacter } from "./characterDrag.ts";
  import { showInfo } from "./showInfo.ts";
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import {
    autoOpenWatchlist, colorWatchlistSelection, saveWatchlistColors, setAutoOpenWatchlist,
    watchlistTwoColumns, setWatchlistTwoColumns, watchlistColorSettings, WATCHLIST_AUTO_OPEN, WATCHLIST_COLORS,
  } from "./watchlistSettings.ts";

  let { store, flow, framed = false }: { store: ClientStore; flow: AppFlow; framed?: boolean } = $props();
  // svelte-ignore state_referenced_locally
  const fleet = store.fleet;
  // svelte-ignore state_referenced_locally
  const names = store.names;
  // svelte-ignore state_referenced_locally
  const space = store.space;
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // svelte-ignore state_referenced_locally
  const station = store.station;
  const characterID = $derived($station.online?.characterID ?? null);
  let autoOpen = $state(true);
  $effect(() => { autoOpen = characterID === null || autoOpenWatchlist(characterID); });

  const WORDS = {
    caption: "UI/Fleet/WatchList",
    empty: "UI/Fleet/Watchlist/DropFleetMembers",
    autoOpen: WATCHLIST_AUTO_OPEN,
    enterColors: "UI/Fleet/Watchlist/EnterColorEditMode",
    exitColors: "UI/Fleet/Watchlist/ExitColorEditMode",
    clearColors: "UI/Fleet/Watchlist/ClearAllColors",
    selectColor: "UI/Mail/Select Color",
    clearColor: "UI/SystemMenu/ResetSettings/Clear",
    damageOn: "UI/Fleet/Watchlist/TurnOnDamageUpdates",
    damageOff: "UI/Fleet/Watchlist/TurnOffDamageUpdates",
    twoColumns: "UI/Fleet/Watchlist/Show2Columns",
    twoColumnsHint: "UI/Fleet/Watchlist/Show2ColumnsHint",
    clearWatch: "UI/Fleet/Watchlist/ClearWatchList",
    clearIcons: "UI/Fleet/Watchlist/ClearBroadcastIcons",
    remove: "UI/Fleet/RemovePilotFromWatchlist",
    info: "UI/Commands/ShowInfo",
    sortByName: "UI/Fleet/Watchlist/SortByName",
  } as const;

  function word(label: string, own: string): string {
    const template = $words.templates[label];
    return typeof template === "string" ? template : own;
  }

  const watched = $derived($fleet.watchlist ?? []);
  let editing = $state(false);
  let colors = $state<Readonly<Record<number, number>>>({});
  let selected = $state<readonly number[]>([]);
  let anchor: number | null = null;

  const menu = new ContextMenu();
  onDestroy(() => menu.close());
  const fleetID = $derived($fleet.authoritativeFleetID);
  const damage = $derived($fleet.watchDamage !== false);
  let twoColumns = $state(false);
  export function columnCount(): 1 | 2 { return twoColumns ? 2 : 1; }
  let layout = $state.raw<WatchColumns>({ left: [], right: [] });
  const columns = $derived(watchColumns(watched, layout, twoColumns));
  const sides = $derived<readonly (keyof WatchColumns)[]>(twoColumns ? ["left", "right"] : ["left"]);
  const order = $derived([...columns.left, ...columns.right]);
  let error = $state("");
  let busy = $state(false);
  let hovered = $state<keyof WatchColumns | null>(null);

  $effect(() => {
    layout = { left: [], right: [] };
    twoColumns = !!characterID && !!fleetID && watchlistTwoColumns(characterID);
    error = "";
  });

  function orderBy(next: WatchColumns) {
    layout = watchColumns(watched, next, twoColumns);
    if (characterID && fleetID) saveWatchlist(characterID, fleetID, watched, layout);
  }
  async function run(task: () => Promise<unknown>) {
    if (busy) return;
    busy = true;
    error = "";
    try { await task(); }
    catch (cause) { error = panelErrorWords(cause); }
    finally { busy = false; }
  }
  function openOptions(event: MouseEvent) {
    const button = event.currentTarget as HTMLElement;
    const rect = button.getBoundingClientRect();
    menu.open(rect.left, rect.bottom, watchlistMenu(), button);
  }
  export function watchlistMenu(): ContextEntry[] {
    if (!characterID || busy) return [];
    const pilot = characterID;
    return [
      { label: word(WORDS.autoOpen, "Auto-open Watchlist"), checked: autoOpen, checkbox: true, run: () => {
        autoOpen = !autoOpen;
        setAutoOpenWatchlist(pilot, autoOpen);
      } },
      { label: editing ? word(WORDS.exitColors, "Exit Color Edit Mode") : word(WORDS.enterColors, "Enter Color Edit Mode"), run: () => {
        editing = !editing;
        selected = [];
        anchor = null;
        keepColors();
      } },
      { label: damage ? word(WORDS.damageOff, "Turn Off Damage Updates") : word(WORDS.damageOn, "Turn On Damage Updates"),
        run: () => void run(() => flow.setWatchDamage(!damage)) },
      { label: word(WORDS.twoColumns, "Show two columns"), checked: twoColumns, checkbox: true,
        hint: word(WORDS.twoColumnsHint, "Drag fleet members between the two columns."), run: () => {
          const before = columns;
          twoColumns = !twoColumns;
          setWatchlistTwoColumns(pilot, twoColumns);
          orderBy(before);
        } },
      null,
      { label: word(WORDS.clearWatch, "Clear Watch List"), run: () => void run(() => flow.clearFleetWatchlist()) },
      { label: word(WORDS.clearIcons, "Clear Broadcast Icons"), run: () => store.apply({ type: "fleet/watch-icons-cleared" }) },
      { label: word(WORDS.clearColors, "Clear All Colors"), run: () => { colors = {}; keepColors(); } },
    ];
  }
  let selectionFleetID: number | null = null;
  $effect(() => {
    const pilot = characterID, id = fleetID, members = watched;
    if (!pilot || !id) return;
    const saved = readWatchlist(pilot, id);
    layout = watchColumns(members, saved?.columns ?? untrack(() => layout), twoColumns);
    const previous = untrack(() => selected);
    if (previous.some(member => !members.includes(member))) selected = previous.filter(member => members.includes(member));
    if (anchor !== null && !members.includes(anchor)) anchor = null;
  });

  $effect(() => {
    if (characterID === null) return;
    const settings = watchlistColorSettings(characterID);
    editing = settings.editing;
    colors = settings.colors;
  });
  $effect(() => {
    if ($fleet.authoritativeFleetID === selectionFleetID) return;
    selectionFleetID = $fleet.authoritativeFleetID;
    selected = [];
    anchor = null;
  });

  function keepColors() {
    if (characterID !== null) saveWatchlistColors(characterID, { editing, colors });
  }

  function select(character: number, event: MouseEvent) {
    const start = anchor === null ? -1 : order.indexOf(anchor);
    const end = order.indexOf(character);
    if (event.shiftKey && start >= 0) {
      selected = order.slice(Math.min(start, end), Math.max(start, end) + 1);
      return;
    }
    selected = [character];
    anchor = character;
  }

  function setColor(character: number, color: number | null, event: MouseEvent) {
    colors = colorWatchlistSelection(colors, selected.filter(id => watched.includes(id)), character, color);
    keepColors();
    if (!(event.currentTarget instanceof HTMLElement)) return;
    const picker = event.currentTarget.closest("details");
    picker?.removeAttribute("open");
    picker?.querySelector("summary")?.focus();
  }

  /** The member's ship as the pilot's ballpark has it, or none where it is not there (SlimItemFromCharID). */
  function shipOf(characterID: number) {
    const snapshot = $space.snapshot;
    if (snapshot === null || !snapshot.inSpace) return null;
    return snapshot.entities.find((entity) => entity.characterID === characterID && entity.categoryID === 6 && !entity.isSelf) ?? null;
  }

  $effect(() => {
    flow.requestWords(Object.values(WORDS));
  });
  $effect(() => {
    const refs: { kind: "character" | "type"; id: number }[] = watched.map((id) => ({ kind: "character" as const, id }));
    for (const id of watched) {
      const ship = shipOf(id);
      if (ship !== null && ship.typeID !== null) refs.push({ kind: "type", id: ship.typeID });
    }
    if (refs.length > 0) flow.requestNames(refs);
  });

  function clickPilot(event: MouseEvent, id: number) {
    if (editing || event.shiftKey) select(id, event);
    else { selected = []; anchor = null; }
    if (editing) return;
    const itemID = shipOf(id)?.itemID;
    if (itemID) dispatchEvent(new CustomEvent("companion:select-space-item", {
      detail: { itemID, watchlist: true, shiftKey: event.shiftKey },
    }));
  }
  function pilotMenu(event: MouseEvent | KeyboardEvent, id: number) {
    event.stopPropagation();
    event.preventDefault();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const pointer = event instanceof MouseEvent && (event.clientX || event.clientY);
    const x = pointer ? event.clientX : rect.left, y = pointer ? event.clientY : rect.bottom;
    const active = selected.filter(character => watched.includes(character));
    if (active.length > 1 && active.includes(id)) {
      menu.open(x, y, [{
        label: word(WORDS.sortByName, "Sort by Name"),
        run: () => orderBy(sortWatchMembers(columns, active, character => resolvedName($names.resolved, "character", character, ""))),
      }]);
      return;
    }
    selected = [];
    anchor = null;
    const itemID = shipOf(id)?.itemID;
    const actions: ContextEntry[] = [
      { label: word(WORDS.remove, "Remove Pilot from Watchlist"), path: WORDS.remove, run: () => void run(() => flow.removeFromFleetWatchlist(id)) },
    ];
    if (twoColumns) {
      const side = columns.right.includes(id) ? "left" : "right";
      actions.unshift({ label: side === "left" ? "Move to left column" : "Move to right column",
        run: () => orderBy(placeWatchMembers(columns, [id], side)) });
    }
    if (itemID) {
      dispatchEvent(new CustomEvent("companion:open-space-menu", { detail: { itemID, x, y, tail: actions } }));
    } else {
      menu.open(x, y, [{ label: word(WORDS.info, "Show Info"), info: true, run: () => showInfo({ kind: "character", characterID: id }) }, ...actions]);
    }
  }

  function dragOver(event: DragEvent, side: keyof WatchColumns) {
    if (!event.dataTransfer?.types.includes(CHARACTER_DRAG_MIME)) return;
    event.preventDefault();
    event.stopPropagation();
    hovered = side;
  }
  function drop(event: DragEvent, side: keyof WatchColumns, index = -1) {
    const id = droppedCharacter(event);
    hovered = null;
    if (!id) return;
    event.preventDefault();
    event.stopPropagation();
    if (busy || id === characterID) return;
    const pilot = characterID, group = fleetID;
    const ids = selected.includes(id) ? order.filter(member => selected.includes(member)) : [id];
    void run(async () => {
      if (!watched.includes(id)) {
        const result = await flow.addToFleetWatchlist([id]);
        if (result === "too-many") throw new Error("The Watch List is full.");
        if (result !== "added") return;
      }
      if (characterID === pilot && group === fleetID) orderBy(placeWatchMembers(columns, ids, side, index));
    });
  }
  function broadcastHint(message: FleetBroadcast): string {
    const label = broadcastHistoryLabel(message);
    const template = word(label.label, word(BROADCAST_NAME_LABELS[message.name], message.name));
    const caption = plainText(formatTemplate(template, label.args, { nameOf: (kind, id) => resolvedName($names.resolved, kind, id, "") }));
    return `${caption} · ${new Date(message.receivedAtMs).toISOString().slice(11, 19)}`;
  }
  $effect(() => {
    const labels = Object.values($fleet.watchBroadcasts ?? {}).flatMap(b => [BROADCAST_NAME_LABELS[b.name], broadcastHistoryLabel(b).label]);
    if (labels.length) flow.requestWords(labels);
  });

  const percent = (ratio: number | null): string => (ratio === null ? "" : `${Math.round(Math.max(0, Math.min(1, ratio)) * 100)}%`);
</script>

<section class="watchlist" class:framed aria-label="{word(WORDS.caption, 'Watch List')} [{watched.length}]">
  {#if !framed}
    <header>
      <h3>{word(WORDS.caption, "Watch List")} [{watched.length}]</h3>
      {#if characterID !== null}
        <button type="button" disabled={busy} class="options" aria-label="More options" title="More options" onclick={openOptions}>⋯</button>
      {/if}
    </header>
  {/if}
  {#if error}<div class="error" role="status">{error}</div>{/if}
  <div class="watch-columns" class:two={twoColumns}>
    {#each sides as side (side)}
      <ul data-watch-column={side} class:over={hovered === side}
        ondragover={e => dragOver(e, side)} ondragleave={() => hovered = null} ondrop={e => drop(e, side)}>
        {#each columns[side] as characterID, index (characterID)}
          {@const ship = shipOf(characterID)}
          {@const name = resolvedName($names.resolved, "character", characterID, "Unknown pilot")}
          {@const color = WATCHLIST_COLORS[colors[characterID] ?? -1]}
          {@const message = $fleet.watchBroadcasts?.[characterID]}
          <li data-character-id={characterID} class:selected={selected.includes(characterID)}
            style:background-color={color ? `rgb(${color[1]} / 25%)` : undefined}
            ondragover={e => dragOver(e, side)} ondrop={e => drop(e, side, index)}>
            <button type="button" class="pilot" class:off-grid={!ship} title={name}
              aria-pressed={editing ? selected.includes(characterID) : undefined}
              draggable="true" ondragstart={event => dragCharacter(event, characterID, name)}
              ondragend={() => hovered = null} oncontextmenu={e => pilotMenu(e, characterID)}
              onkeydown={e => { if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) pilotMenu(e, characterID); }}
              ondblclick={event => select(characterID, event)} onclick={event => clickPilot(event, characterID)}>
              {#if message}
                <img class="broadcast" src={clientTexture(`res:/UI/Texture/${BROADCAST_ICONS[message.name]}`)}
                  alt={message.name} title={broadcastHint(message)} draggable="false" />
              {/if}
              <span class="name">{name}</span>
              {#if ship}
                <span class="ship">{ship.typeID === null ? "" : resolvedName($names.resolved, "type", ship.typeID, "")}</span>
                {#if damage && [ship.shieldRatio, ship.armorRatio, ship.hullRatio].some(ratio => ratio !== null)}
                  <span class="gauges" title="shield {percent(ship.shieldRatio)}, armour {percent(ship.armorRatio)}, hull {percent(ship.hullRatio)}">
                    {#each [ship.shieldRatio, ship.armorRatio, ship.hullRatio] as ratio, part (part)}
                      <span class="gauge" data-part={["shield", "armor", "hull"][part]}>
                        <span class="fill" style:width={percent(ratio) || "0%"}></span>
                      </span>
                    {/each}
                  </span>
                {/if}
              {/if}
            </button>
            {#if editing}
              <details class="color-picker">
                <summary aria-label={`${word(WORDS.selectColor, "Select Color")} · ${name}`}>
                  <span class="swatch" style:background={color ? `rgb(${color[1]})` : "transparent"}></span>▾
                </summary>
                <div class="color-panel">
                  {#each WATCHLIST_COLORS as [label, rgb], index (label)}
                    <button type="button" class="swatch" title={label} aria-label={label} aria-pressed={colors[characterID] === index}
                      style:background={`rgb(${rgb})`} onclick={(event) => setColor(characterID, index, event)}></button>
                  {/each}
                  <button type="button" class="swatch" title={word(WORDS.clearColor, "Clear")} aria-label={word(WORDS.clearColor, "Clear")}
                    onclick={(event) => setColor(characterID, null, event)}>×</button>
                </div>
              </details>
            {/if}
          </li>
        {:else}
          <li class="empty">{word(WORDS.empty, "Drop fleet members here.")}</li>
        {/each}
      </ul>
    {/each}
  </div>
</section>

<style>
  .watchlist { display: flex; flex-direction: column; gap: 4px; min-height: 100%; }
  header { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
  h3 { margin: 0; font-size: .85rem; letter-spacing: .035em; text-transform: uppercase; }
  details { position: relative; }
  summary { list-style: none; cursor: pointer; padding: 0 .25rem; }
  .options { min-width: 24px; text-align: center; }
  .color-panel { position: absolute; right: 0; z-index: 1; padding: 8px; background: var(--panel, #161a20); border: 1px solid var(--line, #444); }
  .watch-columns { flex: 1; display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; }
  .watch-columns.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .empty { justify-content: center; text-align: center; opacity: .75; padding: 5px; }
  .framed .empty { padding: 2px; line-height: 16px; }
  .framed .watch-columns ul:has(> .empty) { padding-bottom: 0; }
  .error { color: #ff998c; }
  ul { container: watch-column / inline-size; list-style: none; margin: 0; padding: 0 0 12px; min-height: 32px; }
  ul.over { background: rgb(123 198 222 / 14%); outline: 1px solid #77c4e0; outline-offset: -1px; }
  li { display: flex; align-items: center; min-height: 24px; gap: 2px; }
  li.selected { outline: 1px solid rgb(255 255 255 / 40%); outline-offset: -1px; }
  button.pilot { width: 100%; min-width: 0; display: flex; align-items: center; gap: 5px; padding: 3px;
    background: transparent; border: 0; text-align: left; }
  button.pilot:hover, button.pilot:focus-visible { background: rgb(255 255 255 / 11%); }
  .name, .ship { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .name { flex: 1 1 auto; }
  .off-grid .name { opacity: .8; }
  .broadcast { flex: 0 0 16px; width: 16px; height: 16px; }
  .color-picker summary { display: flex; align-items: center; gap: 0.2rem; }
  .color-panel { display: grid; grid-template-columns: repeat(5, 16px); gap: 4px; }
  .swatch { width: 16px; height: 16px; display: inline-grid; place-items: center; padding: 0; border: 1px solid rgb(255 255 255 / 25%); line-height: 1; }
  .swatch[aria-pressed="true"] { outline: 1px solid white; }
  .ship { opacity: 0.75; font-size: 0.85rem; }
  .gauges { display: flex; flex-direction: column; gap: 2px; width: clamp(28px, 25%, 78px); flex: 0 0 auto; }
  .gauge { display: block; height: 4px; background: rgba(255, 255, 255, 0.12); }
  .fill { display: block; height: 100%; background: #6fa8dc; }
  .gauge[data-part="armor"] .fill { background: #c9c9c9; }
  .gauge[data-part="hull"] .fill { background: #d9a441; }
  @container watch-column (max-width: 225px) {
    button.pilot { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 0 3px; padding: 2px; line-height: 1.08; }
    .broadcast { grid-area: 1 / 1 / 3 / 2; }
    .name { grid-area: 1 / 2; }
    .ship { grid-area: 2 / 2; font-size: .8rem; }
    .gauges { grid-area: 1 / 3 / 3 / 4; width: clamp(28px, 25cqi, 48px); }
  }
</style>
