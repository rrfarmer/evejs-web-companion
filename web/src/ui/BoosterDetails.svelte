<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { ActiveBooster } from "../bridge/boosters.ts";
  import type { BoosterDescription } from "../bridge/boosterEffects.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { shortWrittenInterval } from "../bridge/timeInterval.ts";
  import { ATTRIBUTE_VALUE_LABELS, formatAttributeValue, type AttributeWords } from "../bridge/typeComparison.ts";
  import { resolvedName } from "../store/names.ts";
  import { ContextMenu } from "../play/contextMenu.ts";
  import { showInfo } from "./showInfo.ts";
  import { showMarketDetails } from "./marketDetails.ts";
  import TypeIcon from "./TypeIcon.svelte";

  let { store, flow, timed, emptyClone = false }: {
    store: ClientStore;
    flow: AppFlow;
    timed?: readonly (ActiveBooster & { remainingMs: number })[];
    emptyClone?: boolean;
  } = $props();
  const { names, words, flight } = $derived(store);
  const active = $derived(flow.activeBoosters);
  const revision = $derived(flow.characterAttributesChanged);
  const labels = {
    title: "UI/Crimewatch/Timers/ActiveBoosters", sheet: "UI/CharacterSheet/CharacterSheetWindow/Augmentations/Boosters",
    amount: "UI/Crimewatch/Timers/BoosterPenaltyWithValue", full: "UI/Skills/NonDiminishingInjectionsRemainingForBooster",
    info: "UI/Commands/ShowInfo", market: "UI/Inventory/ItemActions/ViewTypesMarketDetails",
    empty: "UI/CharacterSheet/CharacterSheetWindow/Augmentations/NoImplantOrBoosterInEffect",
    slot: "UI/Control/Entries/ImplantLabel",
  };
  const menu = new ContextMenu();
  onDestroy(() => menu.close());
  let now = $state(Date.now());
  let failed = $state(false);
  let facts = $state.raw<Awaited<ReturnType<AppFlow["comparisonTypes"]>>>(null);
  let details = $state.raw<ReadonlyMap<number, BoosterDescription>>(new Map());
  onMount(() => {
    flow.requestWords([...Object.values(labels), ...ATTRIBUTE_VALUE_LABELS]);
    if (timed) return;
    void flow.loadActiveBoosters().catch(() => { failed = true; });
    const timer = setInterval(() => { now = Date.now(); }, 1000);
    return () => clearInterval(timer);
  });
  // Static descriptions depend on the active records, never on the ticking clock.
  $effect(() => {
    const rows = $active;
    void $revision;
    details = new Map();
    if (!rows?.length) return;
    let closed = false;
    untrack(() => {
      void flow.comparisonTypes(rows.map(row => row.typeID)).then(read => { if (!closed) facts = read; }).catch(() => {});
      void flow.describeBoosters(rows).then(read => { if (!closed) details = read; }).catch(() => {});
    });
    return () => { closed = true; };
  });
  const wallNow = $derived(now + ($flight.crimewatch?.clockOffsetMs ?? 0));
  const rows = $derived(timed ?? ($active ?? []).filter(row => row.expiryMs === null || row.expiryMs > wallNow)
    .sort((a, b) => a.slot - b.slot));
  function text(path: string, fallback: string, args: Record<string, string | number> = {}) {
    return plainText(formatTemplate($words.templates[path] || fallback, args,
      { nameOf: (kind, id) => resolvedName($names.resolved, kind, id, "") })).trim();
  }
  const message = (id?: number | null) => id ? plainText($words.templates["#" + id] ?? "") : "";
  const units: AttributeWords = {
    label: (path, args) => text(path, path === "UI/InfoWindow/ValueAndUnit" ? "{value} {unit}" : "", args),
    message,
    unitName: id => message(facts?.unitNameIDs.get(id)),
    typeName: id => resolvedName($names.resolved, "type", id, ""),
    groupName: id => resolvedName($names.resolved, "group", id, ""),
    attribute: id => facts?.attributes.get(id) ?? null,
    shortInterval: ticks => shortWrittenInterval(ticks, $words.templates, "year", "millisecond"),
  };
  function effectLines(id: number) {
    const info = details.get(id);
    if (!info) return [];
    const rendered = new Map<string, boolean>();
    for (const line of info.lines) {
      if (!timed && !line.penalty) continue;
      const effect = message(info.effectNames[line.effectID]);
      const attr = line.attributeID && facts?.attributes.get(line.attributeID);
      const name = (attr && message(attr.displayNameID)) || effect;
      let label = (timed ? name : effect) || name;
      if (timed && line.attributeID && attr && line.amount != null && name) {
        const value = formatAttributeValue(line.attributeID, attr, line.amount, units);
        if (value) label = text(labels.amount, "{penaltyName} {value}", { penaltyName: name, value: value.replace(/ (\S+)$/, "\u00a0$1") });
      }
      if (label) rendered.set(label, line.penalty);
    }
    if (info.injections !== null)
      rendered.set(text(labels.full, "Full-strength injections remaining {timesRemaining}", { timesRemaining: info.injections }), false);
    return [...rendered];
  }
  function clock(ms: number) {
    const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600);
    return [...(h ? [h] : []), Math.floor(s / 60) % 60, s % 60].map(n => String(n).padStart(2, "0")).join(":");
  }
  const show = (row: ActiveBooster) => showInfo({ kind: "type", typeID: row.typeID, itemID: row.itemID });
  function context(event: MouseEvent, row: ActiveBooster) {
    event.preventDefault();
    event.stopPropagation();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    menu.open(event.clientX || rect.left, event.clientY || rect.bottom, [
      { label: text(labels.info, "Show Info"), info: true, run: () => show(row) },
      { label: text(labels.market, "View Market Details"), path: labels.market, run: () => showMarketDetails(row.typeID) },
    ]);
  }
</script>

{#if rows.length}
  <div class="booster-details" class:timed={!!timed} role="region" aria-label="Active boosters">
    <h3>{timed ? text(labels.title, "Active boosters") : text(labels.sheet, "Boosters ({boosterCount})", { boosterCount: rows.length })}</h3>
    <div class="records">
      {#each rows as row (row.typeID)}
        {@const name = resolvedName($names.resolved, "type", row.typeID, "Booster")}
        <button type="button" data-booster={row.typeID} onclick={() => show(row)} oncontextmenu={event => context(event, row)}>
          {#if "remainingMs" in row}<span class="clock">{clock(Number(row.remainingMs))}</span>{/if}
          <TypeIcon typeID={row.typeID} {name} size="sm" />
          <span class="lines">
            <strong>{name}</strong>
            {#if !timed}<small>{text(labels.slot, "Slot {slotNum}", { slotNum: row.slot, implantName: "" })}</small>{/if}
            {#each effectLines(row.typeID) as [label, penalty]}<small class:penalty>{label}</small>{/each}
          </span>
        </button>
      {/each}
    </div>
  </div>
{:else if failed && $active === null}
  <p role="status">Could not read active boosters.</p>
{:else if emptyClone}
  <p role="status">{$active === null ? "Reading active boosters…" : text(labels.empty, "No implants or boosters in effect.")}</p>
{/if}

<style>
  .booster-details { width: 100%; min-width: 0; }
  .timed { font: 12px/16px 'EVE Sans Neue', 'Segoe UI', sans-serif; color: #eee; }
  h3 { margin: 12px 0 6px; font: inherit; font-weight: 600; }
  .timed h3 { margin: 0; padding: 8px 10px; color: #eee; border-bottom: 1px solid #ffffff30; }
  .timed .records { max-height: min(50vh, 320px); overflow-y: auto; }
  button { display: flex; align-items: flex-start; gap: 8px; width: 100%; box-sizing: border-box; padding: 6px 8px;
    background: transparent; border: 0; color: inherit; text-align: left; font: inherit; cursor: pointer; }
  button:hover, button:focus-visible { background: #ffffff1a; }
  .clock { flex: none; min-width: 48px; font-size: 16px; line-height: 22px; color: #ffffffcf; font-variant-numeric: tabular-nums; }
  .lines { min-width: 0; overflow-wrap: anywhere; }
  strong, small { display: block; font-size: inherit; line-height: 16px; }
  small { opacity: 0.82; }
  small.penalty { color: #ffb4a2; }
</style>
