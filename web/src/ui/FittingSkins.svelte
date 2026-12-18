<script lang="ts">
  // The Personalization tab's SKINs (skins/skinPanel.py SkinPanel with FittingSkinPanelController): the Paragon Hub, the
  // pilot's SKINs for the hull, then the hull's others with their Buy button. A click on an own SKIN puts it on the ship
  // (a second click takes it off); a click on another shows it on the ship in the window only.
  import { onDestroy } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { firstPartySkinName, licensesByHullForMaterial, loadFirstPartySkinCatalog, loadSkinLicenseTypes, SKIN_MATERIAL_TYPE_ID, type FirstPartySkin } from "../bridge/firstPartySkins.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import type { ShipSkinrDesign } from "../bridge/shipSkinr.ts";
  import { SKINR_HULL_RULES } from "../bridge/shipSkinrHullRules.ts";
  import { ContextMenu } from "../play/contextMenu.ts";
  import { clientTexture } from "../play/window.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import DefaultSkinButton from "./DefaultSkinButton.svelte";
  import { showMarketDetails } from "./marketDetails.ts";
  import ShipParagonHub from "./ShipParagonHub.svelte";
  import { showInfo } from "./showInfo.ts";

  let { store, flow, shipID, typeID, shipName, previewed, onPreview, openParagonHub }: {
    store: ClientStore; flow: AppFlow; shipID: number; typeID: number; shipName: string;
    /** The SKIN shown on the window's ship without being on the ship itself. */
    previewed: FirstPartySkin | null; onPreview: (skin: FirstPartySkin | null) => void;
    openParagonHub?: (typeID: number) => void;
  } = $props();
  type Row = { id: number | string; name: string; licensed: boolean; skin: FirstPartySkin | null; design: ShipSkinrDesign | null };
  const words = $derived(store.words);
  const names = $derived(store.names);
  const station = $derived(store.station);
  const pilot = $derived($station.online?.characterID);
  const applied = $derived(flow.shipSkinrApplied);
  const defaultChanged = $derived(flow.shipDefaultSkinChanged);
  const licensesChanged = $derived(flow.shipSkinrLicensesChanged);
  const defaultSkin = $derived.by(() => { void $defaultChanged; return pilot ? flow.shipDefaultSkin(typeID) : null; });
  const LICENSED = "UI/ShipCosmetics/LicensedSkins";
  const UNLICENSED = "UI/ShipCosmetics/UnlicensedSkins";
  const NONE = "UI/Skins/NoSkins";
  const BUY = "UI/Skins/BuyWithIsk";
  const ACTIVE = "Achievements/UI/active";
  const PERMANENT = "UI/Skins/SkinDurationPermanent";
  const MADE_BY = "UI/Personalization/ShipSkins/SKINR/MadeBy";
  const SHOW_INFO = "UI/Commands/ShowInfo";
  const MARKET = "UI/Inventory/ItemActions/ViewTypesMarketDetails";
  const word = (path: string, fallback: string) =>
    plainText(formatTemplate($words.templates[path] ?? fallback, { shipTypeName: shipName }, { nameOf: () => "" }));

  let catalog = $state.raw<readonly FirstPartySkin[] | null>(null);
  let owned = $state.raw<ReadonlySet<number>>(new Set<number>());
  let sequenced = $state.raw<readonly { hex: string; design: ShipSkinrDesign }[]>([]);
  let failure = $state("");
  let writing = $state(false);
  const menu = new ContextMenu();
  onDestroy(() => menu.close());

  $effect(() => {
    const hull = typeID;
    if (!pilot) return;
    let current = true;
    catalog = null;
    owned = new Set();
    failure = "";
    flow.requestWords([LICENSED, UNLICENSED, NONE, BUY, ACTIVE, PERMANENT, MADE_BY, SHOW_INFO, MARKET]);
    Promise.all([loadFirstPartySkinCatalog(hull), flow.loadFirstPartySkinLicenses(hull)]).then(([rows, licenses]) => {
      if (!current) return;
      owned = licenses;
      catalog = rows;
      flow.requestWords([...new Set(rows.flatMap((row) => (row.nameID ? [`#${row.nameID}`] : [])))]);
    }).catch((error) => { if (current) failure = panelErrorWords(error); });
    return () => { current = false; menu.close(); };
  });
  $effect(() => {
    const hull = typeID;
    void $licensesChanged;
    sequenced = [];
    if (!pilot || SKINR_HULL_RULES.excluded.includes(hull)) return;
    let current = true;
    void flow.loadShipSkinrCollectionSkins().then((rows) => {
      if (!current) return;
      sequenced = rows.flatMap(({ activated, design, hex }) => (activated && design?.shipTypeID === hull ? [{ hex, design }] : []));
      flow.requestNames(sequenced.flatMap(({ design }) => (design.creatorID ? [{ kind: "character" as const, id: design.creatorID }] : [])));
    }).catch(() => {});
    return () => { current = false; };
  });

  /** SkinPanel.Load: one row for each material (an own licence before the others), the default one first, then by name. */
  const rows = $derived.by<Row[]>(() => {
    const materials = new Map<number, FirstPartySkin>();
    for (const skin of catalog ?? []) {
      if (owned.has(skin.skinID) || (skin.visible && !materials.has(skin.materialID))) materials.set(skin.materialID, skin);
    }
    const all: Row[] = [
      ...[...materials.values()].map((skin) => ({
        id: skin.skinID, name: plainText(firstPartySkinName(skin, $words.templates, $words.language)), licensed: owned.has(skin.skinID), skin, design: null,
      })),
      ...sequenced.map(({ hex, design }) => ({ id: hex, name: design.name, licensed: true, skin: null, design })),
    ];
    return all.sort((a, b) => Number(b.id === defaultSkin) - Number(a.id === defaultSkin) || a.name.localeCompare(b.name));
  });
  const appliedID = $derived($applied?.shipID === shipID && $applied.characterID === pilot
    ? $applied.firstPartySkinID ?? $applied.skin?.hex ?? null : null);

  /** FittingSkinPanelController.PickSkin */
  async function pick(row: Row): Promise<void> {
    if (writing) return;
    if (!row.licensed) {
      onPreview(row.skin && previewed?.skinID === row.skin.skinID ? null : row.skin);
      return;
    }
    writing = true;
    failure = "";
    try {
      onPreview(null);
      if (row.skin) await flow.applyFirstPartySkin(shipID, row.id === appliedID ? null : row.skin.skinID);
      else await flow.applyShipSkinrLicense(String(row.id), shipID, row.id === appliedID);
    } catch (error) {
      failure = panelErrorWords(error);
    } finally {
      writing = false;
    }
  }

  function market(skin: FirstPartySkin): void {
    const hull = typeID;
    void loadSkinLicenseTypes().then((licenses) => {
      const license = licensesByHullForMaterial(licenses, skin.materialID).get(hull)?.[0];
      if (license !== undefined) showMarketDetails(license);
    }).catch(() => {});
  }

  function openMenu(event: MouseEvent, row: Row): void {
    const skin = row.skin;
    if (!skin) return;
    event.preventDefault();
    event.stopPropagation();
    menu.open(event.clientX, event.clientY, [
      { path: SHOW_INFO, label: word(SHOW_INFO, "Show Info"), info: true,
        run: (e) => showInfo({ kind: "type", typeID: SKIN_MATERIAL_TYPE_ID, itemID: skin.materialID }, { shift: e?.shiftKey }) },
      null,
      { path: MARKET, label: word(MARKET, "View Market Details"), run: () => market(skin) },
    ], event.currentTarget as HTMLElement);
  }
</script>

{#if openParagonHub}<ShipParagonHub {store} {flow} {typeID} open={openParagonHub} />{/if}
{#if failure}<p class="skin-failure" role="alert">{failure}</p>{/if}
{#if catalog !== null || sequenced.length}
  {#each [true, false] as licensed (licensed)}
    {@const group = rows.filter((row) => row.licensed === licensed)}
    <section>
      <h3>{licensed ? word(LICENSED, "Your SKINs for the {shipTypeName}") : word(UNLICENSED, "Other available SKINs for the {shipTypeName}")}</h3>
      {#if !group.length}<p class="none">{word(NONE, "No SKINs")}</p>{/if}
      {#each group as row (row.id)}
        {@const on = row.id === appliedID}
        {@const shown = row.skin !== null && previewed?.skinID === row.skin.skinID}
        {@const creator = row.design?.creatorID ? resolvedName($names.resolved, "character", row.design.creatorID, "") : ""}
        <div class="skin-entry" class:picked={on || shown}>
          <button type="button" class="pick" aria-pressed={on || shown} aria-label={row.name} data-first-party-skin={row.skin?.skinID} disabled={writing}
            oncontextmenu={(event) => openMenu(event, row)} onclick={() => void pick(row)}></button>
          <span class="skin-icon" aria-hidden="true">
            <img class="back" src={clientTexture("res:/UI/Texture/classes/skins/skin_background.png")} alt="" />
            {#if row.skin}<img src={clientTexture("res:/UI/Texture/classes/skins/icon-shadow.png")} alt="" />{/if}
            <img src={clientTexture(row.skin ? `res:/UI/Texture/classes/skins/icons/${row.skin.materialID}.png` : "res:/UI/Texture/WindowIcons/paint_tool.png")} alt="" loading="lazy" />
          </span>
          <span class="skin-text">
            <span class="title">{row.name}</span>
            {#if row.design}
              <small>{word(ACTIVE, "Active")}: <span>{word(PERMANENT, "Permanent")}</span></small>
              {#if creator}<small>{word(MADE_BY, "Made by")}: <span>{creator}</span></small>{/if}
            {:else if row.skin && !licensed}
              {@const skin = row.skin}
              <button type="button" class="client-btn buy" onclick={() => market(skin)}><img src={clientTexture("res:/UI/Texture/classes/skins/isk_12.png")} alt="" width="12" height="12" />{word(BUY, "Buy")}</button>
            {/if}
          </span>
          {#if on}<img class="state applied" src={clientTexture("res:/UI/Texture/classes/SkillPlan/completedIcon.png")} alt="" />
          {:else if shown}<img class="state shown" src={clientTexture("res:/UI/Texture/classes/skins/previewed.png")} alt="" />{/if}
          {#if licensed}<span class="star" class:is-default={row.id === defaultSkin} class:beside={on || shown}><DefaultSkinButton {flow} {store} {typeID} skin={row.id} isDefault={row.id === defaultSkin} /></span>{/if}
        </div>
      {/each}
    </section>
  {/each}
{/if}

<style>
  /* skinPanel.py SkinGroupEntry, SkinEntrySlot (ENTRY_DEFAULT_HEIGHT 106, 8 apart) and BaseSkinEntry */
  section { display: block; padding: 0; border: 0; background: none; }
  section::before, section::after { content: none; }
  h3 { margin: 10px 0 0; font-family: inherit; font-size: 13px; line-height: 17px; font-weight: 700; color: rgba(255, 255, 255, 0.75); text-transform: none; letter-spacing: 0; }
  .none { margin: 12px 0 20px 25px; font-size: 16px; line-height: 20px; color: rgba(255, 255, 255, 0.5); }
  .skin-failure { margin: 8px 0; font-size: 13px; color: #d08088; }
  .skin-entry { position: relative; display: flex; align-items: center; height: 106px; margin-top: 8px; background: rgba(0, 0, 0, 0.25); }
  .skin-entry:hover { background: linear-gradient(rgba(88, 167, 191, 0.12), rgba(88, 167, 191, 0.12)), rgba(0, 0, 0, 0.25); }
  .skin-entry.picked { background: linear-gradient(rgba(88, 167, 191, 0.15), rgba(88, 167, 191, 0.15)), rgba(0, 0, 0, 0.25); box-shadow: 0 0 0 1px #8dc169; }
  .skin-entry .pick { position: absolute; inset: 0; width: 100%; height: 100%; min-height: 0; padding: 0; border: 0; background: none; box-shadow: none; cursor: default; }
  .skin-icon { position: relative; flex: none; width: 46px; height: 46px; margin: 0 49px; pointer-events: none; }
  .skin-icon img { position: absolute; inset: 0; width: 100%; height: 100%; max-width: none; }
  .skin-icon .back { inset: -17px; width: 80px; height: 80px; opacity: 0.05; filter: sepia(1) saturate(3); }
  .skin-text { position: relative; flex: 1; min-width: 0; padding-right: 10px; pointer-events: none; }
  .title { display: block; font-size: 13px; line-height: 17px; color: rgba(255, 255, 255, 0.9); }
  small { display: block; margin-top: 3px; font-size: 12px; line-height: 15px; color: rgba(255, 255, 255, 0.75); }
  small span { color: rgba(255, 255, 255, 0.5); }
  .skin-text .buy { display: inline-flex; align-items: center; gap: 6px; height: 24px; min-height: 0; min-width: 0; width: max-content; margin-top: 8px; padding: 0 8px; pointer-events: auto; color: #cdf1fb; background: rgba(62, 133, 153, 0.45); border-color: #58a7bf; }
  .state { position: absolute; pointer-events: none; }
  .applied { top: 0; right: 0; width: 34px; height: 34px; }
  .shown { top: 9px; right: 9px; width: 18px; height: 16px; }
  .star { position: absolute; top: 9px; right: 9px; opacity: 0; }
  .star.beside { right: 33px; }
  .star.is-default, .skin-entry:hover .star, .star:focus-within { opacity: 1; }
  .star :global(button) { width: 16px; height: 16px; min-height: 0; padding: 0; border: 0; background: none; box-shadow: none; }
</style>
