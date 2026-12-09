<script lang="ts">
  import { onMount } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { isStation } from "../bridge/placeChanges.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import TypeIcon from "./TypeIcon.svelte";

  let { store, flow, items, done }: {
    store: ClientStore;
    flow: AppFlow;
    items: ReadonlyMap<number, number>;
    done: (redeemAtCurrentLocation: boolean | null) => void;
  } = $props();
  const words = $derived(store.words);
  const names = $derived(store.names);
  const station = $derived(store.station);
  const flight = $derived(store.flight);
  const labels = {
    title: "UI/SystemMenu/RedeemItems", item: "UI/InfoWindow/FittingItemLabelWithQuantity",
    current: "UI/Generic/CurrentLocation", home: "UI/Map/HomeStationLabel",
    redeemCurrent: "UI/RedeemWindow/RedeemToCurrentStation", redeemHome: "UI/RedeemWindow/RedeemToHomeStation",
    close: "UI/Common/Close",
  };
  const word = (key: keyof typeof labels, fallback: string, values: Record<string, unknown> = {}) =>
    plainText(formatTemplate($words.templates[labels[key]] ?? "", values as never, { nameOf: () => "" })) || fallback;
  const placeKind = (id: number) => isStation(id) ? "station" : "structure";
  const placeName = (id: number) => (isStation(id) ? resolvedName($names.resolved, "localizedStation", id, "") : "")
    || resolvedName($names.resolved, placeKind(id), id, "");
  const current = $derived($flight.status?.docked ? $flight.status.structureID ?? $flight.status.stationID : null);
  let home = $state<Awaited<ReturnType<AppFlow["redeemHomeLocation"]>>>(null);
  let structure = $state<{ id: number; typeID: number | null } | null>(null);
  const currentType = $derived(current === null ? null
    : current === $station.station?.stationID ? $station.station.stationTypeID
    : structure && structure.id === current ? structure.typeID : null);
  let loaded = $state(false);
  let dialog: HTMLDialogElement;
  const rows = $derived([...items].map(([typeID, quantity]) => ({
    typeID, quantity, name: resolvedName($names.resolved, "type", typeID, ""),
  })).sort((a, b) => a.name.localeCompare(b.name)));
  const places = $derived([
    ...(current === null ? [] : [{ id: current, typeID: currentType, here: true }]),
    ...(home === null || home.id === current ? [] : [{ ...home, here: false }]),
  ]);

  onMount(() => {
    dialog.showModal();
    flow.requestWords(Object.values(labels));
    flow.requestNames([...items.keys()].map(id => ({ kind: "type", id })));
    void flow.redeemHomeLocation().then(location => { home = location; }).finally(() => { loaded = true; });
  });
  $effect(() => {
    flow.requestNames(places.flatMap(({ id }) => isStation(id)
      ? [{ kind: "station", id }, { kind: "localizedStation", id }]
      : [{ kind: "structure", id }]));
  });
  $effect(() => {
    const id = current;
    if (id === null || isStation(id)) return;
    let active = true;
    void flow.structureInfo(id).then(info => {
      if (active) structure = { id, typeID: info?.typeID ?? null };
    }, () => {});
    return () => { active = false; };
  });
</script>

<dialog bind:this={dialog} class="opportunity-claim-location" aria-label={word("title", "Redeem Items")}
  oncancel={event => { event.preventDefault(); done(null); }}>
  <header><strong>{word("title", "Redeem Items")}</strong>
    <button type="button" aria-label={word("close", "Close")} onclick={() => done(null)}>×</button>
  </header>
  <div class="reward-items">
    {#each rows as row (row.typeID)}
      <div class="redeem-row" data-reward-type={row.typeID}>
        <span class="redeem-icon"><TypeIcon typeID={row.typeID} name={row.name} size="md" /></span>
        <span>{word("item", `${row.quantity} × ${row.name}`, { quantity: row.quantity, itemName: row.name })}</span>
      </div>
    {/each}
  </div>
  <div class="redeem-places" aria-busy={!loaded}>
    {#each places as place (place.id)}
      {@const name = placeName(place.id) || (place.here ? $station.station?.stationName : "") || ""}
      <div class="redeem-row" data-location-id={place.id}>
        <span class="redeem-icon"><TypeIcon typeID={place.typeID} {name} size="md" /></span>
        <div class="place-name"><small>{place.here ? word("current", "Current Location") : word("home", "Home Station")}</small><span>{name}</span></div>
        <button type="button" onclick={() => done(place.here)}>
          {place.here ? word("redeemCurrent", "Redeem to Current Station") : word("redeemHome", "Redeem to Home Station")}
        </button>
      </div>
    {/each}
  </div>
</dialog>

<style>
  dialog { box-sizing: border-box; width: min(500px, calc(100vw - 24px)); max-height: calc(100dvh - 24px);
    color: var(--color-text, #e4edf2); background: var(--color-bg, #131c26); border: 1px solid #4b5e6b; padding: 0; }
  dialog::backdrop { background: #0009; }
  header { display: flex; align-items: center; justify-content: space-between; padding: 6px 8px; border-bottom: 1px solid #ffffff29; }
  header button { min-width: 24px; }
  .reward-items, .redeem-places { padding: 8px; }
  .reward-items { max-height: 300px; overflow-y: auto; }
  .redeem-places { border-top: 1px solid #ffffff29; }
  .redeem-row { display: flex; min-height: 48px; align-items: center; gap: 8px; }
  .redeem-row + .redeem-row { margin-top: 4px; }
  .redeem-icon { flex: 0 0 48px; width: 48px; height: 48px; }
  .redeem-icon > :global(.type-icon) { width: 100%; height: 100%; }
  .place-name { flex: 1; min-width: 0; display: grid; gap: 2px; }
  .place-name small { opacity: 0.68; }
  .place-name span { overflow-wrap: anywhere; }
  .redeem-places button { flex: none; }
</style>
