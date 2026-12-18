<script lang="ts">
  // The market's Groups page (marketbase.LoadMarketListOrSearch's right side, MarketGroupEntry): every type of one market
  // group as a card, with what it asks of the pilot, its description or a ship's bonuses, the best price in the chosen
  // range and the actions on it.
  import type { MarketTypeMatch, TypeMetaFacts } from "../app/api.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import { COMPARE_CATEGORIES } from "../bridge/dogmaAttributeGroups.ts";
  import { formatIsk, type MarketGroupScope } from "../bridge/market.ts";
  import type { JsonValue } from "../bridge/wire.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { openBuyWindow } from "./buyWindow.ts";
  import { buyMarketType } from "./marketDetails.ts";
  import MarketRequirements from "./MarketRequirements.svelte";
  import MarketTypeIcon from "./MarketTypeIcon.svelte";
  import ShipTraits from "./ShipTraits.svelte";
  import { showInfo } from "./showInfo.ts";
  import { compareType } from "./typeCompare.ts";

  type Asks = Awaited<ReturnType<AppFlow["marketGroupAsks"]>>;
  let { store, flow, word, groupID, shown, asks, scope, onlyAvailable, onSelect, onIndustry, onBuyPlex }: {
    store: ClientStore; flow: AppFlow;
    word: (label: string, args?: Readonly<Record<string, JsonValue>>) => string;
    /** The group shown; null before any is chosen. */
    groupID: number | null;
    /** The types the filters leave in; null while they are not known. */
    shown: ReadonlySet<number> | null;
    asks: Asks | null;
    scope: MarketGroupScope;
    onlyAvailable: boolean;
    onSelect: (typeID: number) => void;
    onIndustry?: (typeID: number, categoryID: number) => void;
    onBuyPlex?: () => void;
  } = $props();

  const PLEX = 44992;
  const PLACE = { station: "UI/Common/LocationTypes/Station", system: "UI/Common/LocationTypes/System", region: "UI/Common/LocationTypes/Region" } as const;
  // svelte-ignore state_referenced_locally
  const words = store.words, traits = flow.shipTraits, routeSettings = flow.routeSettings;

  let items = $state.raw<readonly MarketTypeMatch[] | null>(null);
  let facts = $state.raw<ReadonlyMap<number, TypeMetaFacts | null> | null>(null);
  let failed = $state("");
  $effect(() => {
    const group = groupID;
    let current = true;
    items = null;
    facts = null;
    failed = "";
    if (group === null) return;
    void (async () => {
      try {
        const { types } = await flow.loadMarketGroupTypes(group);
        if (!current) return;
        items = types;
        const ids = types.map((item) => item.typeID);
        const read = await flow.typeFacts(ids);
        if (!current || !read) return;
        facts = read;
        flow.requestWords([...read.values()].flatMap((fact) => (fact?.descriptionID ? [`#${fact.descriptionID}`] : [])));
        for (let at = 0; at < ids.length; at += 50) void flow.requestShipTraits(ids.slice(at, at + 50)).catch(() => {});
      } catch (cause) {
        if (current) failed = cause instanceof Error ? cause.message : String(cause);
      }
    })();
    return () => { current = false; };
  });
  const cards = $derived((items ?? []).filter((item) => !shown || shown.has(item.typeID))
    .sort((a, b) => (a.variantGroup?.metaGroupID ?? 0) - (b.variantGroup?.metaGroupID ?? 0) || a.name.localeCompare(b.name)));

  let distances = $state.raw<ReadonlyMap<number, number>>(new Map());
  $effect(() => {
    void $routeSettings;
    const places = new Set(cards.flatMap((item) => asks?.asks.get(item.typeID)?.stationID ?? []));
    if (!places.size) return;
    let current = true;
    void flow.marketGroupDistances([...places]).then((read) => { if (current) distances = read; }).catch(() => {});
    return () => { current = false; };
  });
  function available(quantity: number, stationID: number | null): string {
    const jumps = stationID === null ? undefined : distances.get(stationID);
    if (jumps === undefined) return word("UI/Market/Marketbase/UnitsAvailableGlobal", { quantity });
    const label = jumps === -1 ? "InThisStation" : jumps === 0 ? "InThisSystem" : "JumpsAway";
    return word("UI/Market/Marketbase/UnitsAvailable", { quantity, numberOfJumps: word(`UI/Market/Marketbase/${label}`, { jumps }) });
  }
</script>

<div class="groups-page" aria-busy={groupID !== null && items === null && !failed}>
  {#if failed}
    <p class="none" role="alert">{failed}</p>
  {:else if groupID === null}
    <p class="none">{word("UI/Market/Marketbase/SelectGroupToBrowse")}</p>
  {:else if items && !cards.length}
    <p class="none">{word("UI/Market/Marketbase/NoItemsAvailable")}</p>
    {#if onlyAvailable}<p>{word("UI/Market/Marketbase/DisableShowOnlyAvailable")}</p>{/if}
  {/if}
  {#each cards as item (item.typeID)}
    {@const fact = facts?.get(item.typeID) ?? null}
    {@const category = fact?.categoryID ?? null}
    {@const ask = asks?.asks.get(item.typeID)}
    {@const bonuses = $traits.traits.get(item.typeID)}
    {@const description = fact?.descriptionID ? $words.templates[`#${fact.descriptionID}`] : null}
    <article>
      <header>
        <MarketTypeIcon {flow} typeID={item.typeID} name={item.name} size="lg" />
        <div>
          <h3>{item.name}<button type="button" class="info" title={word("UI/Commands/ShowInfo")} aria-label={word("UI/Commands/ShowInfo")} onclick={() => showInfo({ kind: "type", typeID: item.typeID })}></button></h3>
          {#if item.typeID === PLEX && onBuyPlex}<button type="button" class="client-btn compact primary" onclick={onBuyPlex}>{word("UI/VirtualGoodsStore/Buttons/BuyPlex")}</button>{/if}
          {#if fact}<MarketRequirements {store} {flow} typeID={item.typeID} categoryID={category} {word} />{/if}
        </div>
      </header>
      {#if bonuses}<ShipTraits {store} {flow} traits={bonuses} unitNameIDs={$traits.unitNameIDs} />{:else if description}<p class="description">{plainText(description)}</p>{/if}
      {#if asks}
        <p class="ask">{word("UI/Market/Marketbase/BestPriceIn", { place: word(PLACE[asks.scope ?? scope]) })}<br />
          <strong>{ask ? formatIsk(ask.price) : word("UI/Market/Marketbase/NoneAvailable")}</strong>
          {#if ask}<br />{available(ask.quantity, ask.stationID)}{/if}</p>
      {/if}
      <footer class="client-buttons">
        <button type="button" class="client-btn compact ghost" onclick={() => onSelect(item.typeID)}>{word("UI/Market/Marketbase/CommandViewDetails")}</button>
        {#if category !== null && COMPARE_CATEGORIES.includes(category)}<button type="button" class="client-btn compact ghost" onclick={() => compareType(item.typeID)}>{word("UI/Compare/CompareButton")}</button>{/if}
        {#if ask}<button type="button" class="client-btn compact primary" onclick={() => buyMarketType(item.typeID)}>{word("UI/Market/MarketQuote/CommandBuy")}</button>
        {:else if asks}<button type="button" class="client-btn compact primary" onclick={() => openBuyWindow(item.typeID, { placeOrder: true })}>{word("UI/Market/Marketbase/CommandPlaceBuyOrder")}</button>{/if}
        {#if onIndustry && (category === 9 || category === 34)}<button type="button" class="client-btn compact ghost" onclick={() => onIndustry?.(item.typeID, category)}>{word("UI/Industry/ViewInIndustry")}</button>{/if}
      </footer>
    </article>
  {/each}
</div>

<style>
  .groups-page { flex: 1; min-height: 0; overflow: hidden auto; padding-right: 8px; scrollbar-width: thin; scrollbar-color: rgba(255, 255, 255, 0.3) transparent; }
  .none { margin: 16px 0 8px; font: 20px / 24px "EVE Sans Neue Condensed", var(--font); color: rgba(255, 255, 255, 0.5); }
  article { padding: 16px 0; border-bottom: 1px solid rgba(255, 255, 255, 0.1); font-size: 14px; line-height: 18px; color: rgba(255, 255, 255, 0.75); }
  header { display: flex; gap: 8px; }
  header :global(.type-icon), header :global(.type-icon img) { flex: none; width: 64px; height: 64px; }
  h3 { display: flex; align-items: center; gap: 8px; margin: 0 0 8px; font: 20px / 24px "EVE Sans Neue Condensed", var(--font); letter-spacing: 0; text-transform: none; color: rgba(255, 255, 255, 0.9); }
  .info, .info:hover { flex: none; width: 16px; height: 16px; min-width: 0; min-height: 0; padding: 0; border: 0; background: url(/client-res/ui/texture/icons/38_16_208.png) center / 16px no-repeat; box-shadow: none; opacity: 0.75; cursor: pointer; }
  .info:hover { opacity: 1; }
  .description { margin: 8px 0; white-space: pre-line; }
  .ask { margin: 16px 0; }
  .ask strong { font-size: 16px; line-height: 24px; color: rgba(255, 255, 255, 0.9); }
  footer { display: flex; flex-wrap: wrap; gap: 8px; }
</style>
