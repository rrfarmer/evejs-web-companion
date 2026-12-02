<script lang="ts">
  // The search results window searchUtil.GetResultsInNewWindow opens (searchWndName 'addressBookSearch'), from the route
  // info panel's search box (infoPanelRoute.SearchForLocation: solar systems, constellations, regions, stations and
  // structures with inlined data): its own search line on top (the text asked for, searched again on Return or the
  // button), then the results (LocationSearchResults.svelte). Asked again while open, it searches the new text.
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { onDestroy } from "svelte";
  import { plainText } from "../bridge/clientWords.ts";
  import LocationSearchResults from "./LocationSearchResults.svelte";
  import { createLocationSearch, locationSearchRequests, serveLocationSearchRequest, type SearchWindow } from "./locationSearchRequests.ts";
  let { store, flow, onShowSystem, onShowMapBrowser, onClose, window: which = "route" }: { store: ClientStore; flow: AppFlow; onShowSystem?: (systemID: number) => void; onShowMapBrowser?: (systemID: number) => void;
    /** The window's Close button (ShowList's DefineButtons(uiconst.CLOSE) for a window that is not modal). */
    onClose?: () => void;
    /** The search this window serves (each its own window, as the client's addressBookSearch and mySearch). */
    window?: SearchWindow } = $props();
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // svelte-ignore state_referenced_locally
  const station = store.station;
  const M = "UI/Map/MapPallet/";
  $effect(() => { flow.requestWords([M + "lblSearchForLocation", M + "btnSearchForLocation", "UI/Common/Buttons/Close"]); });
  const word = (label: string, own: string) => { const t = $words.templates[label]; return typeof t === "string" ? plainText(t) : own; };
  let text = $state("");
  /** The kinds the window's search asks for: the request's (the Search info panel's, all_result_types), else the route menu's five. */
  let kinds = $state<readonly number[] | undefined>(undefined);
  const runSearch = (query: string) => search.run(query, kinds ? { kinds } : undefined);
  const search = createLocationSearch((query, options) => flow.searchLocations(query, options));
  const searchState = search.state;
  const pilot = $derived($station.online?.characterID ?? null);
  $effect(() => {
    void pilot;
    text = "";
    search.reset();
  });
  onDestroy(search.reset);
  $effect(() => {
    const r = $locationSearchRequests;
    if (!r || (r.window ?? "route") !== which) return;
    serveLocationSearchRequest(r.n);
    text = r.text;
    kinds = r.kinds;
    void runSearch(r.text);
  });
</script>

<div class="ls">
  <div class="ls-top">
    <input type="search" maxlength="64" placeholder={word(M + "lblSearchForLocation", "Search for location")} bind:value={text}
      onkeydown={(e) => { if (e.key === "Enter") void runSearch(text); }} />
    <button type="button" disabled={!text.trim()} onclick={() => void runSearch(text)}>{word(M + "btnSearchForLocation", "Search")}</button>
  </div>
  {#if $searchState.busy}<p class="note" role="status">…</p>{/if}
  {#if $searchState.error}<p class="error" role="alert">{$searchState.error}</p>{/if}
  {#if $searchState.result}<LocationSearchResults {store} {flow} found={$searchState.result.found} searchedFor={$searchState.result.query} grouped {onShowSystem} {onShowMapBrowser} />{/if}
  {#if onClose}<div class="ls-buttons"><button type="button" onclick={() => onClose?.()}>{word("UI/Common/Buttons/Close", "Close")}</button></div>{/if}
</div>

<style>
  .ls { padding: 8px; overflow: auto; height: 100%; box-sizing: border-box; }
  .ls-top { display: flex; gap: 4px; }
  .ls-top input { width: 220px; }
  .ls-buttons { display: flex; justify-content: center; padding-top: 6px; }
</style>
