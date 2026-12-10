<script lang="ts">
  import { onDestroy } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { firstPartySkinName, licensesByHullForMaterial, loadFirstPartySkinCatalog, loadSkinLicenseTypes, SKIN_MATERIAL_TYPE_ID, type FirstPartySkin } from "../bridge/firstPartySkins.ts";
  import type { ShipSkinrDesign } from "../bridge/shipSkinr.ts";
  import type { ShipDefaultSkin } from "../bridge/shipSkinrCollection.ts";
  import { SKINR_HULL_RULES } from "../bridge/shipSkinrHullRules.ts";
  import { ContextMenu } from "../play/contextMenu.ts";
  import { clientTexture } from "../play/window.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import DefaultSkinButton from "./DefaultSkinButton.svelte";
  import { showMarketDetails } from "./marketDetails.ts";
  import ShipParagonHub from "./ShipParagonHub.svelte";
  import { showInfo } from "./showInfo.ts";

  type SequencedSkin = { hex: string; design: ShipSkinrDesign };
  let { store, flow, typeID, shipName, selected, selectedDesign, pick, pickDesign, openParagonHub }: {
    store: ClientStore; flow: AppFlow; typeID: number; shipName: string; selected: number | null;
    selectedDesign?: string; pickDesign: (skin: SequencedSkin | null) => void;
    pick: (materialSetID: number | null) => void; openParagonHub?: (typeID: number) => void;
  } = $props();
  const words = $derived(store.words);
  const station = $derived(store.station);
  const names = $derived(store.names);
  const pilot = $derived($station.online?.characterID);
  const defaultChanged = $derived(flow.shipDefaultSkinChanged);
  const licensesChanged = $derived(flow.shipSkinrLicensesChanged);
  const defaultSkin = $derived.by(() => {
    void $defaultChanged;
    return pilot ? flow.shipDefaultSkin(typeID) : null;
  });
  let firstSkin = $state<{ hull: number; pilot: number | undefined; skin: ShipDefaultSkin } | null>(null);
  $effect(() => {
    const hull = typeID;
    const chosen = defaultSkin;
    // The native panel reloads on Set Default. Removing the star keeps the loaded row order.
    if (chosen !== null) firstSkin = { hull, pilot, skin: chosen };
    else if (firstSkin?.hull !== hull || firstSkin.pilot !== pilot) firstSkin = null;
  });
  const licensedLabel = "UI/ShipCosmetics/LicensedSkins";
  const unlicensedLabel = "UI/ShipCosmetics/UnlicensedSkins";
  const emptyLabel = "UI/Skins/NoSkins";
  const showInfoLabel = "UI/Commands/ShowInfo";
  const marketLabel = "UI/Inventory/ItemActions/ViewTypesMarketDetails";
  const activeLabel = "Achievements/UI/active";
  const permanentLabel = "UI/Skins/SkinDurationPermanent";
  const madeByLabel = "UI/Personalization/ShipSkins/SKINR/MadeBy";
  const menu = new ContextMenu();
  onDestroy(() => menu.close());
  let catalog = $state.raw<readonly FirstPartySkin[] | null>(null);
  let owned = $state.raw<ReadonlySet<number>>(new Set());
  let sequenced = $state.raw<readonly SequencedSkin[]>([]);
  let failed = $state(false);
  let list = $state<HTMLElement | null>(null);
  const word = (path: string, fallback: string) => plainText(formatTemplate(
    $words.templates[path] ?? fallback, { shipTypeName: shipName }, { nameOf: () => "" },
  ));
  const nameOf = (row: FirstPartySkin) => plainText(firstPartySkinName(row, $words.templates, $words.language));
  const creatorName = (id: number | undefined) => id ? resolvedName($names.resolved, "character", id, "") : "";
  const entries = $derived.by(() => {
    const materials = new Map<number, FirstPartySkin>();
    for (const skin of catalog ?? []) {
      if (owned.has(skin.skinID) || (skin.visible && !materials.has(skin.materialID))) materials.set(skin.materialID, skin);
    }
    const first = firstSkin?.hull === typeID && firstSkin.pilot === pilot ? firstSkin.skin : null;
    const rows = [
      ...[...materials.values()].map(skin => ({ id: skin.skinID, name: nameOf(skin), licensed: owned.has(skin.skinID), skin })),
      ...sequenced.map(design => ({ id: design.hex, name: design.design.name, licensed: true, design })),
    ];
    return rows.sort((a, b) => Number(b.id === first) - Number(a.id === first) || a.name.localeCompare(b.name));
  });

  $effect(() => {
    const hull = typeID;
    if (!pilot) return;
    let current = true;
    catalog = null;
    owned = new Set();
    failed = false;
    flow.requestWords([licensedLabel, unlicensedLabel, emptyLabel, showInfoLabel, marketLabel, activeLabel, permanentLabel, madeByLabel]);
    void Promise.all([loadFirstPartySkinCatalog(hull), flow.loadFirstPartySkinLicenses(hull)])
      .then(([rows, licenses]) => {
        if (!current) return;
        owned = licenses;
        catalog = rows;
        flow.requestWords([...new Set(rows.flatMap(row => row.nameID ? [`#${row.nameID}`] : []))]);
      }).catch(() => { if (current) failed = true; });
    return () => { current = false; menu.close(); };
  });

  $effect(() => {
    const hull = typeID;
    const characterID = pilot;
    void $licensesChanged;
    sequenced = [];
    if (!characterID || SKINR_HULL_RULES.excluded.includes(hull)) return;
    let current = true;
    void flow.loadShipSkinrCollectionSkins().then(rows => {
      if (!current) return;
      sequenced = rows.flatMap(({ activated, design, hex }) =>
        activated && design?.shipTypeID === hull ? [{ hex, design }] : []);
      flow.requestNames(sequenced.flatMap(({ design }) =>
        design.creatorID ? [{ kind: "character" as const, id: design.creatorID }] : []));
    }).catch(() => {});
    return () => { current = false; };
  });

  $effect(() => {
    if (selected === null || !list || !catalog) return;
    list.querySelector(`[data-preview-skin-material="${selected}"]`)?.scrollIntoView({ block: "nearest" });
  });

  function openMenu(event: MouseEvent | KeyboardEvent, materialID: number): void {
    event.preventDefault();
    event.stopPropagation();
    const button = event.currentTarget as HTMLButtonElement;
    const bounds = button.getBoundingClientRect();
    const hullID = typeID;
    menu.open(event instanceof MouseEvent ? event.clientX : bounds.left,
      event instanceof MouseEvent ? event.clientY : bounds.bottom, [
        { path: showInfoLabel, label: word(showInfoLabel, "Show Info"), info: true,
          run: e => showInfo({ kind: "type", typeID: SKIN_MATERIAL_TYPE_ID, itemID: materialID }, { shift: e?.shiftKey }) },
        null,
        { path: marketLabel, label: word(marketLabel, "View Market Details"), run: () => {
          void loadSkinLicenseTypes().then(licenses => {
            const license = licensesByHullForMaterial(licenses, materialID).get(hullID)?.[0];
            if (license !== undefined) showMarketDetails(license);
          }).catch(() => {});
        } },
      ], button);
  }
</script>

<aside class="preview-skins" bind:this={list} aria-label="SKINs" data-preview-skins>
  {#if openParagonHub}<ShipParagonHub {store} {flow} {typeID} open={openParagonHub} />{/if}
  {#if failed}
    <p role="status">The ship’s SKIN catalog is unavailable.</p>
  {:else if catalog === null && !sequenced.length}
    <p role="status">Loading SKINs…</p>
  {/if}
  {#if catalog !== null || sequenced.length}
    {#each [true, false] as licensed}
      {@const rows = entries.filter(row => row.licensed === licensed)}
      <section data-preview-skin-group={licensed ? "licensed" : "unlicensed"}>
        <h3>{word(licensed ? licensedLabel : unlicensedLabel, licensed ? "Licensed {shipTypeName} SKINs" : "Unlicensed {shipTypeName} SKINs")}</h3>
        {#if !rows.length}<p>{word(emptyLabel, "No SKINs")}</p>{/if}
        {#each rows as row (row.id)}
          <div class="preview-skin-row">
            {#if "skin" in row}
              {@const skin = row.skin}
              <button type="button" data-preview-skin={skin.skinID} data-preview-skin-material={skin.materialSetID}
                aria-pressed={selected !== null && selected === skin.materialSetID} disabled={skin.materialSetID === null}
                oncontextmenu={event => openMenu(event, skin.materialID)}
                onkeydown={event => {
                  if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) openMenu(event, skin.materialID);
                }}
                onclick={() => pick(selected === skin.materialSetID ? null : skin.materialSetID)}>{row.name}</button>
            {:else}
              {@const design = row.design}
              {@const creator = creatorName(design.design.creatorID)}
              <button type="button" class="preview-design-row" data-preview-skin={design.hex} aria-pressed={selectedDesign === design.hex}
                onclick={() => pickDesign(selectedDesign === design.hex ? null : design)}>
                <img src={clientTexture("res:/UI/Texture/WindowIcons/paint_tool.png")} width="24" height="24" alt="" />
                <span>{row.name}
                  <small>{word(activeLabel, "Active")}: {word(permanentLabel, "Permanent")}</small>
                  {#if creator}<small>{word(madeByLabel, "Made by")}: {creator}</small>{/if}
                </span>
              </button>
            {/if}
            {#if licensed}
              <DefaultSkinButton {flow} {store} {typeID} skin={row.id} isDefault={defaultSkin === row.id} />
            {/if}
          </div>
        {/each}
      </section>
    {/each}
  {/if}
</aside>

<style>
  .preview-skins { width: min(416px, calc(100% - 180px)); flex: none; overflow: auto; padding: 8px; box-sizing: border-box; background: #ffffff0d; }
  h3, p { margin: 10px 8px; }
  p { color: #cdd2d7; }
  .preview-skin-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px; margin-block-end: 4px; }
  button { min-height: 32px; text-align: start; }
  button[aria-pressed="true"] { background: #335560; border-color: #74a7b2; }
  .preview-design-row { display: flex; align-items: center; gap: 8px; padding: 5px 8px; }
  small { display: block; margin-block-start: 3px; color: #cdd2d7; }
</style>
