<script lang="ts">
  import type { AppFlow } from "../app/flow.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import { firstPartySkinName, loadCharacterSkinCatalog, loadSkinLicenseTypes, marketLicensesForMaterial, type CharacterSkin } from "../bridge/firstPartySkins.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import { startLinkDrag } from "./linkFollowers.ts";
  import { showMarketDetails } from "./marketDetails.ts";
  import { showInfo } from "./showInfo.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import TypeIcon from "./TypeIcon.svelte";

  let { store, flow, materialID }: { store: ClientStore; flow: AppFlow; materialID: number } = $props();
  const words = $derived(store.words), names = $derived(store.names);
  const station = $derived(store.station);
  const section = "UI/Skins/AppliesToTheseShips";
  const description = "UI/InfoWindow/TabNames/Description";
  const attributes = "UI/InfoWindow/TabNames/Attributes";
  const info = "UI/Commands/ShowInfo";
  const market = "UI/Inventory/ItemActions/ViewTypesMarketDetails";
  let skins = $state.raw<readonly CharacterSkin[] | null>(null);
  let failed = $state(false);
  let hullIDs = $state.raw<readonly number[]>([]);
  let licenses = $state.raw<ReadonlyMap<number, number>>(new Map());
  const tabKey = $derived("evejs-skin-material-info:" + ($station.online?.characterID ?? "offline"));
  let tab = $state<"description" | "attributes">("description");
  const word = (path: string, fallback: string) => plainText($words.templates[path] || fallback);
  const name = (typeID: number) => resolvedName($names.resolved, "type", typeID, "");
  const rows = $derived(hullIDs.map(typeID => ({
    typeID, name: name(typeID), license: licenses.get(typeID) ?? null,
  })).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : a.typeID - b.typeID));
  const materialName = $derived(skins?.[0] ? plainText(firstPartySkinName(skins[0], $words.templates, $words.language)) : "");

  $effect(() => {
    const id = materialID;
    let current = true;
    skins = null;
    hullIDs = [];
    licenses = new Map();
    failed = false;
    flow.requestWords([section, info, market, description, attributes, "UI/Skins/Material"]);
    void loadCharacterSkinCatalog().then(catalog => {
      if (!current) return;
      const matches = catalog.filter(skin => skin.materialID === id);
      skins = matches;
      failed = matches.length === 0;
      hullIDs = [...new Set(matches.flatMap(row => row.types))];
      if (hullIDs.length) flow.requestNames(hullIDs.map(typeID => ({ kind: "type", id: typeID })));
      const nameID = matches[0]?.nameID;
      if (nameID) flow.requestWords([`#${nameID}`]);
    }).catch(() => { if (current) failed = true; });
    void loadSkinLicenseTypes().then(rows => { if (current) licenses = marketLicensesForMaterial(rows, id); }).catch(() => {});
    return () => { current = false; };
  });

  $effect(() => {
    try { tab = localStorage.getItem(tabKey) === "attributes" ? "attributes" : "description"; }
    catch { tab = "description"; }
  });

  function selectTab(next: typeof tab): void {
    tab = next;
    try { localStorage.setItem(tabKey, next); } catch { /* The open tab remains selected. */ }
  }
</script>

<section class="skin-material" data-skin-material-info={materialID}>
  {#if failed}
    <p role="status">This SKIN material is unavailable.</p>
  {:else if skins === null}
    <p role="status">Loading SKIN material…</p>
  {:else}
    <header>
      <img src={clientTexture(`res:/UI/Texture/classes/skins/icons/${materialID}.png`)} alt="" width="64" height="64" />
      <h2>{materialName}</h2>
    </header>
    <nav aria-label={word("UI/Skins/Material", "Material")}>
      <button type="button" aria-pressed={tab === "description"} onclick={() => selectTab("description")}>{word(description, "Description")}</button>
      <button type="button" aria-pressed={tab === "attributes"} onclick={() => selectTab("attributes")}>{word(attributes, "Attributes")}</button>
    </nav>
    {#if tab === "description"}
      <p>{materialName}</p>
    {:else}
      <h3>{word(section, "Applies to these ships")}</h3>
      <ul>
        {#each rows as row (row.typeID)}
          <li data-skin-material-hull={row.typeID}>
            <button type="button" class="material-hull" title={word(info, "Show Info")} draggable="true"
              ondragstart={event => startLinkDrag(event, `showinfo:${row.typeID}`, row.name)}
              onclick={() => showInfo({ kind: "type", typeID: row.typeID })}>
              <TypeIcon typeID={row.typeID} name={row.name} size="sm" />{row.name}
            </button>
            {#if row.license !== null}
              {@const license = row.license}
              <button type="button" data-skin-market-license={license} title={word(market, "View Market Details")}
                aria-label={word(market, "View Market Details")} onclick={() => showMarketDetails(license)}>ISK</button>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</section>

<style>
  .skin-material { padding: 8px; }
  header { display: flex; align-items: center; gap: 12px; margin-bottom: 10px; }
  h2, h3 { margin: 0; }
  nav { display: flex; gap: 4px; margin-bottom: 8px; }
  ul { list-style: none; padding: 0; margin: 6px 0 0; }
  li { display: flex; align-items: center; gap: 8px; min-height: 28px; border-bottom: 1px solid #ffffff12; }
  .material-hull { display: flex; align-items: center; flex: 1; gap: 6px; text-align: start; background: transparent; }
</style>
