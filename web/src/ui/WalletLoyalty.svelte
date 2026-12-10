<script lang="ts">
  import { onDestroy } from "svelte";
  import { SvelteMap } from "svelte/reactivity";
  import { plainText } from "../bridge/clientWords.ts";
  import type { BookmarkPlace } from "../bridge/locationsList.ts";
  import { CONCORD_LP_ISSUER } from "../bridge/concordLp.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import { resolveDestination } from "../app/api.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { celestialRouteEntries, isDeprecatedStationType, isWaypointPlace } from "../nav/waypoints.ts";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { WalletLPBalance } from "../store/types.ts";
  import { resolvedName, type NameKind, type NameRef } from "../store/names.ts";
  import { showInfo } from "./showInfo.ts";
  import { startLinkDrag } from "./linkFollowers.ts";
  import BookmarkWindow from "./BookmarkWindow.svelte";
  import HomeStationPanel from "./HomeStationPanel.svelte";
  import ConcordLpExchange from "./ConcordLpExchange.svelte";

  let { store, flow, balances, error, refresh, corporate = false }: {
    store: ClientStore;
    flow: AppFlow;
    balances: readonly WalletLPBalance[] | null;
    error: string;
    refresh: () => void;
    corporate?: boolean;
  } = $props();
  const words = $derived(store.words);
  const names = $derived(store.names);
  const station = $derived(store.station);
  const flight = $derived(store.flight);
  const location = $derived($flight.status?.structureID ?? $flight.status?.stationID ?? $flight.status?.solarSystemID ??
    $station.online?.structureID ?? $station.online?.stationID ?? $station.online?.solarSystemID);
  const labels = {
    corporation: ["UI/Journal/JournalWindow/Agents/HeaderIssuingCorporation", "Issuing Corporation"],
    points: ["UI/Journal/JournalWindow/Agents/LoyaltyPoints", "Loyalty Points"],
    closest: ["UI/Wallet/WalletWindow/ClosestLPStore", "Closest LP Store"],
    all: ["UI/Wallet/WalletWindow/AllFactions", "All Factions"],
    empty: ["UI/Journal/JournalWindow/Agents/NoLP", "No loyalty points"],
    none: ["UI/Common/None", "None"],
    info: ["UI/Commands/ShowInfo", "Show Info"],
    exchange: ["UI/Journal/JournalWindow/Agents/ConvertConcordLoyaltyPoints", "Convert CONCORD loyalty points to…"],
    actions: ["UI/Common/Actions", "Actions"],
    fob: ["UI/TheatersOfWar/InsurgencyPirateFob", "Pirate FOB"],
    unavailable: ["UI/Generic/Unavailable", "Unavailable"],
    destination: ["UI/Inflight/SetDestination", "Set Destination"],
    waypoint: ["UI/Inflight/AddWaypoint", "Add Waypoint"],
    removeWaypoint: ["UI/Inflight/RemoveWaypoint", "Remove Waypoint"],
    home: ["UI/Menusvc/SetHomeStation", "Set Home Station"],
    bookmark: ["UI/Inflight/BookmarkLocation", "Save Location"],
  } as const;
  const word = (key: keyof typeof labels) => plainText($words.templates[labels[key][0]] ?? "") || labels[key][1];
  const name = (kind: NameKind, id: number) => resolvedName($names.resolved, kind, id, "");
  const headers = $derived([word("corporation"), word("points"), word("closest")]);
  const sort = $derived(flow.scrollSortPreference("walletLoyaltyPointScroll2"));
  const sortPreference = $derived(sort.value);
  const sortColumn = $derived(Math.max(0, headers.indexOf($sortPreference.by ?? "")));
  const funded = $derived((balances ?? []).filter(row => Number(row.loyaltyPoints) > 0));
  type Locations = Awaited<ReturnType<AppFlow["walletLoyaltyLocations"]>>;
  let faction = $state(0);
  let locationRead = $state.raw<{ at: number; faction: number; balances: readonly WalletLPBalance[]; rows: Locations } | null>(null);
  let findingLocations = $state(false);
  const locations = $derived(!findingLocations && locationRead?.at === location && locationRead?.faction === faction &&
    locationRead?.balances === funded ? locationRead.rows : null);
  let placesError = $state("");
  let stationError = $state("");
  const factions = $derived([...new Set([...locationRead?.rows.values() ?? []].flatMap(row => row.factionID === null ? [] : [row.factionID]))]
    .sort((a, b) => name("faction", a).localeCompare(name("faction", b))));
  const filtered = $derived(faction === 0 ? funded : funded.filter(row => locationRead?.rows.get(row.issuerCorpID)?.factionID === faction));
  let sortInput = $state.raw<{ filtered: readonly WalletLPBalance[]; rows: readonly WalletLPBalance[] } | null>(null);
  const shown = $derived.by(() => {
    const rows = [...(sortInput?.filtered === filtered ? sortInput.rows : filtered)];
    if (sortColumn === 0) rows.sort((a, b) =>
      name("corporation", a.issuerCorpID).localeCompare(name("corporation", b.issuerCorpID)));
    if (sortColumn === 1) rows.sort((a, b) => Number(a.loyaltyPoints) - Number(b.loyaltyPoints));
    // LPEntry's store sort keys are all None. The scroll keeps the current order, then applies direction.
    return $sortPreference.reversed ? rows.reverse() : rows;
  });

  function changeSort(index: number) {
    sortInput = { filtered, rows: shown };
    sort.set(headers[index]!, index === sortColumn && !$sortPreference.reversed);
  }
  const npcStation = $derived($station.online?.stationID === location && !$flight.status?.structureID ? location : null);
  const concord = $derived(Number(funded.find(row => row.issuerCorpID === CONCORD_LP_ISSUER)?.loyaltyPoints ?? "0"));
  let rates = $state.raw<ReadonlyMap<number, number> | null>(null);
  let rateError = $state("");
  let menu = $state<number | null>(null);
  const contextMenu = new ContextMenu();
  let menuRevision = 0;
  let bookmark = $state.raw<BookmarkPlace | null>(null);
  let homeStationID = $state<number | null>(null);
  onDestroy(() => { menuRevision++; contextMenu.close(); });
  let exchange = $state<number | null>(null);
  const exchangeRate = $derived(exchange === null ? 0 : rates?.get(exchange) ?? 0);
  const exchangeTarget = $derived(Number(funded.find(row => row.issuerCorpID === exchange)?.loyaltyPoints ?? "0"));

  function showIssuer(corporationID: number) {
    showInfo({ kind: "corporation", corporationID });
  }

  function openIssuerMenu(event: MouseEvent | KeyboardEvent, issuerID: number, canExchange: boolean) {
    if (corporate) return;
    menuRevision++;
    event.preventDefault();
    menu = null;
    const entries: ContextEntry[] = [{ label: word("info"), info: true, run: () => showIssuer(issuerID) }];
    if (canExchange) entries.push({ label: word("exchange"), run: () => { exchange = issuerID; } });
    if (event instanceof MouseEvent) {
      contextMenu.open(event.clientX, event.clientY, entries);
    } else {
      const anchor = event.currentTarget as HTMLButtonElement;
      const bounds = anchor.getBoundingClientRect();
      contextMenu.open(bounds.left, bounds.bottom, entries, anchor);
    }
  }

  $effect(() => {
    if (corporate || npcStation == null || concord <= 0) return;
    let current = true;
    rateError = "";
    void flow.concordLpExchangeRates().then(table => { if (current) rates = table; })
      .catch(cause => { if (current) rateError = panelErrorWords(cause); });
    return () => { current = false; };
  });

  $effect(() => {
    if (npcStation == null || concord <= 0) {
      menu = null;
      exchange = null;
    }
  });

  type StationLink = { typeID: number; name: string | null };
  const stationLinks = new SvelteMap<number, StationLink>();
  const stationReads = new Map<number, Promise<StationLink>>();
  function stationLink(stationID: number): Promise<StationLink> {
    let read = stationReads.get(stationID);
    if (!read) {
      read = resolveDestination(stationID, flow.requestOptions()).then(place => {
        if (place.stationTypeID === null) throw new Error("The station's type could not be read.");
        const link = { typeID: place.stationTypeID, name: place.stationName };
        stationLinks.set(stationID, link);
        return link;
      }).catch(cause => {
        stationReads.delete(stationID);
        throw cause;
      });
      stationReads.set(stationID, read);
    }
    return read;
  }

  $effect(() => {
    for (const row of shown) {
      const place = locations?.get(row.issuerCorpID);
      if (place?.stationID != null && !place.fob) void stationLink(place.stationID).catch(() => {});
    }
  });

  function dragStore(event: DragEvent, stationID: number, typeID: number | undefined, text: string) {
    if (typeID !== undefined) startLinkDrag(event, `showinfo:${typeID}//${stationID}`, text);
  }

  const homeStationReads = new Map<number, Promise<boolean>>();
  function homeStationAvailable(stationID: number): Promise<boolean> {
    let read = homeStationReads.get(stationID);
    if (!read) {
      read = flow.marketOrderLocation(stationID, 0).then(place => {
        if (!place) homeStationReads.delete(stationID);
        return place?.kind === "station" && !place.triglavian;
      }).catch(() => {
        homeStationReads.delete(stationID);
        return false;
      });
      homeStationReads.set(stationID, read);
    }
    return read;
  }

  async function stationMenu(event: MouseEvent | KeyboardEvent, stationID: number, displayName: string) {
    event.preventDefault();
    event.stopPropagation();
    const from = locations;
    const anchor = event.currentTarget as HTMLButtonElement;
    const bounds = anchor.getBoundingClientRect();
    const pointer = event instanceof MouseEvent && (event.clientX !== 0 || event.clientY !== 0);
    const revision = ++menuRevision;
    contextMenu.close();
    menu = null;
    stationError = "";
    const [details, homeAvailable] = await Promise.allSettled([
      stationLink(stationID), homeStationAvailable(stationID),
    ]);
    if (revision !== menuRevision || !anchor.isConnected || from !== locations) return;
    if (details.status === "rejected") {
      stationError = panelErrorWords(details.reason);
      return;
    }
    const { typeID } = details.value;
    const waypoints = flow.waypoints.get();
    const here = $flight.status?.solarSystemID ?? $station.online?.solarSystemID ?? null;
    const route = celestialRouteEntries(stationID, isWaypointPlace(stationID), here, waypoints);
    const restricted = isDeprecatedStationType(typeID);
    const entries: ContextEntry[] = [];
    const action = (key: keyof typeof labels, run: () => void) => entries.push({ label: word(key), path: labels[key][0], run });
    if (route.setDestination) action("destination", () => flow.setDestination(stationID));
    if (route.addWaypoint) action("waypoint", () => flow.addWaypoint(stationID));
    if (route.removeWaypoint) action("removeWaypoint", () => flow.clearWaypoints(stationID));
    if (!restricted && homeAvailable.status === "fulfilled" && homeAvailable.value) {
      action("home", () => { bookmark = null; homeStationID = stationID; });
    }
    if (!restricted) action("bookmark", () => {
      homeStationID = null;
      flow.requestNames([{ kind: "type", id: typeID }]);
      bookmark = { itemID: stationID, name: () => displayName,
        typeName: () => name("type", typeID) || "Station", askIfKnown: true };
    });
    entries.push({ label: word("info"), path: labels.info[0], info: true,
      run: () => showInfo({ kind: "spaceObject", itemID: stationID, typeID }) });
    contextMenu.open(pointer ? event.clientX : bounds.left, pointer ? event.clientY : bounds.bottom, entries, anchor);
  }


  async function openStation(stationID: number) {
    const from = locations;
    stationError = "";
    try {
      const { typeID } = await stationLink(stationID);
      if (from === locations) showInfo({ kind: "spaceObject", itemID: stationID, typeID });
    } catch (cause) {
      if (from === locations) stationError = cause instanceof Error ? cause.message : String(cause);
    }
  }

  $effect(() => { flow.requestWords(Object.values(labels).map(([path]) => path)); });
  $effect(() => {
    if (faction !== 0 && locations !== null && !factions.includes(faction)) faction = 0;
  });
  $effect(() => {
    const balanceRows = funded;
    const issuers = balanceRows.map(row => row.issuerCorpID);
    const at = location;
    const selectedFaction = faction;
    menuRevision++;
    contextMenu.close();
    menu = null;
    placesError = "";
    stationError = "";
    if (issuers.length === 0 || at == null) {
      locationRead = null;
      findingLocations = false;
      return;
    }
    findingLocations = true;
    flow.requestNames(issuers.map(id => ({ kind: "corporation", id })));
    let current = true;
    void flow.walletLoyaltyLocations(issuers, selectedFaction).then(latest => {
      if (!current) return;
      locationRead = { at, faction: selectedFaction, balances: balanceRows, rows: latest };
      findingLocations = false;
      const refs: NameRef[] = [];
      for (const row of latest.values()) {
        if (row.factionID !== null) refs.push({ kind: "faction", id: row.factionID });
        if (row.stationID !== null) refs.push({ kind: row.fob ? "structure" : "station", id: row.stationID });
        if (row.fob) refs.push({ kind: "system", id: row.fob.systemID });
      }
      if (refs.length > 0) flow.requestNames(refs);
    }).catch(cause => {
      if (!current) return;
      locationRead = null;
      findingLocations = false;
      placesError = cause instanceof Error ? cause.message : String(cause);
    });
    return () => { current = false; };
  });
</script>

<section class="loyalty-overview" aria-label={word("points")}>
  {#if error}
    <p role="alert">{error}</p>
    <button type="button" onclick={refresh}>Refresh</button>
  {:else if !balances}
    <p role="status">Loading loyalty points…</p>
  {:else}
    <select aria-label="Faction" bind:value={faction}>
      <option value={0}>{word("all")}</option>
      {#each factions as id (id)}
        <option value={id}>{name("faction", id) || "Faction"}</option>
      {/each}
    </select>
    {#if placesError || stationError || rateError}<p role="alert">{placesError || stationError || rateError}</p>{/if}
    <table class="guests">
      <thead><tr>
        {#each headers as title, index (index)}
          <th scope="col" aria-sort={sortColumn === index ? ($sortPreference.reversed ? "descending" : "ascending") : undefined}>
            <button type="button" onclick={() => changeSort(index)}>
              {title}{#if sortColumn === index}<span aria-hidden="true">{$sortPreference.reversed ? "▾" : "▴"}</span>{/if}
            </button>
          </th>
        {/each}
      </tr></thead>
      <tbody>
        {#each shown as row (row.issuerCorpID)}
          {@const place = locations?.get(row.issuerCorpID)}
          {@const nearest = place?.stationID ?? null}
          {@const canExchange = !corporate && npcStation != null && concord > 0 && (rates?.get(row.issuerCorpID) ?? 0) > 0}
          <tr data-lp-issuer={row.issuerCorpID}
            oncontextmenu={(event) => openIssuerMenu(event, row.issuerCorpID, canExchange)}>
            <td>
              <div class="loyalty-row-actions" role="group" aria-label={name("corporation", row.issuerCorpID) || word("corporation")}
                onfocusout={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) menu = null; }}>
                <button type="button" class="evelink"
                  aria-haspopup={corporate ? undefined : "menu"}
                  onkeydown={(event) => {
                    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
                      openIssuerMenu(event, row.issuerCorpID, canExchange);
                    }
                  }}
                  onclick={() => showIssuer(row.issuerCorpID)}>{name("corporation", row.issuerCorpID) || "Corporation"}</button>
                {#if canExchange}
                  <button type="button" class="loyalty-actions" aria-label={word("actions")} aria-expanded={menu === row.issuerCorpID}
                    onkeydown={(event) => { if (event.key === "Escape") menu = null; }}
                    onclick={() => (menu = menu === row.issuerCorpID ? null : row.issuerCorpID)}>⋯</button>
                  {#if menu === row.issuerCorpID}
                    <button type="button" class="loyalty-exchange-action"
                      onkeydown={(event) => { if (event.key === "Escape") menu = null; }}
                      onclick={() => { exchange = row.issuerCorpID; menu = null; }}>{word("exchange")}</button>
                  {/if}
                {/if}
              </div>
            </td>
            <td>{Number(row.loyaltyPoints).toLocaleString("en-US")}</td>
            <td>
              {#if nearest !== null && place?.fob}
                {@const fob = place.fob}
                <button type="button" class="evelink" data-lp-fob={nearest}
                  onclick={() => showInfo({ kind: "spaceObject", itemID: nearest, typeID: fob.typeID })}>
                  {name("structure", nearest) || [name("system", fob.systemID), word("fob")].filter(Boolean).join(" · ")}
                </button>
              {:else if nearest !== null}
                {@const link = stationLinks.get(nearest)}
                {@const text = name("station", nearest) || link?.name || "Station"}
                <button type="button" class="evelink" aria-haspopup="menu" draggable={link !== undefined}
                  oncontextmenu={event => void stationMenu(event, nearest, text)}
                  onkeydown={event => {
                    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) void stationMenu(event, nearest, text);
                  }}
                  ondragstart={event => dragStore(event, nearest, link?.typeID, text)}
                  onclick={() => void openStation(nearest)}>
                  {text}
                </button>
              {:else if place?.unavailable}{word("unavailable")}
              {:else if locations !== null}{word("none")}{:else}—{/if}
            </td>
          </tr>
        {:else}
          <tr><td colspan="3">{word("empty")}</td></tr>
        {/each}
      </tbody>
    </table>
  {/if}
</section>
{#if bookmark}
  <BookmarkWindow {store} {flow} place={bookmark} onDone={() => (bookmark = null)} />
{/if}
{#if homeStationID !== null}
  <HomeStationPanel {store} {flow} targetStationID={homeStationID} onClose={() => (homeStationID = null)} />
{/if}
{#if exchange !== null && npcStation != null && exchangeRate > 0}
  <ConcordLpExchange {store} {flow} stationID={npcStation} issuerID={exchange} rate={exchangeRate}
    source={concord} target={exchangeTarget} close={() => (exchange = null)} exchanged={refresh} />
{/if}

<style>
  .loyalty-overview { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; padding-top: 10px; }
  table { width: 100%; }
  th button { display: flex; align-items: center; gap: 0.25rem; width: 100%; border: 0; padding: 0; background: none; color: inherit; font: inherit; text-align: left; }
  th[aria-sort] { background: rgb(255 255 255 / 8%); }
  .evelink { padding: 0; border: 0; background: transparent; color: var(--theme-focus, #91bfd7); text-align: left; }
  .loyalty-row-actions { display: flex; align-items: center; gap: 6px; position: relative; }
  .loyalty-actions { padding: 0 4px; min-height: 0; line-height: 1.1; }
  .loyalty-exchange-action { position: absolute; top: 100%; left: 0; z-index: 1; white-space: nowrap;
    background: var(--win-bg, #161b20); }
</style>
