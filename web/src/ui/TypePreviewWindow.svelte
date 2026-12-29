<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import { getRaceNameIDs, loadApparelPreview, type ApparelPreview } from "../app/api.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { parseShowInfoUrl } from "../bridge/showInfoLink.ts";
  import { modularPreviewHull, modularPreviewModel } from "../bridge/modularPreview.ts";
  import type { ShipSkinrDesign } from "../bridge/shipSkinr.ts";
  import { isTurretPreviewGroup, resolveTypePreview, type PreviewSkin } from "../bridge/typePreview.ts";
  import { LINK_DRAG_TYPE } from "../bridge/skillPlanLink.ts";
  import { ContextMenu } from "../play/contextMenu.ts";
  import { clientTexture } from "../play/window.ts";
  import { DISTANCE_WORD_LABELS, distanceSay } from "../space/distanceWords.ts";
  import { fmtDist } from "../space/overview.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import type { shipSkinrPreviewPaint } from "../three/shipSkinrModel.ts";
  import DesktopWindow from "./DesktopWindow.svelte";
  import ApparelTypePreview from "./ApparelTypePreview.svelte";
  import { ASSET_ITEM_DRAG_MIME, decodeAssetItemDrag, decodeDrag, decodeMarketItemDrag, DRAG_MIME, MARKET_ITEM_DRAG_MIME } from "./dragDrop.ts";
  import ShipInfoPreview from "./ShipInfoPreview.svelte";
  import { showInfo } from "./showInfo.ts";
  import TypePreviewSkins from "./TypePreviewSkins.svelte";
  import { TYPE_ITEM_MENU_WORDS, typeItemMenuEntries } from "./typeItemMenu.ts";
  import type { WindowRect } from "./windowResize.ts";

  let { store, flow, typeID, skin, opening, rect, z, title, minimized, desktopWidth, desktopHeight, focused,
    onFocus, onClose, onMove, onResize, onToggleMinimize, onGeometryCommit, onPreviewType, onApparelPreview, openParagonHub }: {
    store: ClientStore; flow: AppFlow; typeID: number; skin: PreviewSkin | null; opening: number; rect: WindowRect; z: number;
    title: string; minimized: boolean; desktopWidth: number; desktopHeight: number; focused: boolean;
    onFocus: () => void; onClose: () => void; onToggleMinimize?: () => void; onGeometryCommit: () => void;
    onMove: (x: number, y: number) => void; onResize: (rect: WindowRect) => void;
    onPreviewType: (typeID: number, skin?: PreviewSkin) => void;
    onApparelPreview: () => void;
    openParagonHub?: (typeID: number) => void;
  } = $props();
  const names = $derived(store.names);
  const words = $derived(store.words);
  const station = $derived(store.station);
  const panelKey = $derived("companion-preview-skins:" + ($station.online?.characterID ?? "offline"));
  let panelsExpanded = $state(true);
  let ship = $state(false);
  let turret = $state(false);
  let apparel = $state.raw<{ typeID: number; garment: ApparelPreview | null; descriptionID: number | null } | null>(null);
  const apparelPreview = $derived(apparel?.typeID === typeID);
  $effect(() => {
    void opening;
    if (apparelPreview) untrack(() => onApparelPreview());
  });
  const minWidth = $derived(Math.min(desktopWidth, apparelPreview ? 320 : 660));
  const minHeight = $derived(Math.min(desktopHeight, apparelPreview ? 470 : 320));
  const maxWidth = $derived(apparelPreview ? Math.min(desktopWidth, 800) : Infinity);
  const maxHeight = $derived(apparelPreview ? Math.min(desktopHeight, 950) : Infinity);
  const fittedRect = $derived({
    ...rect,
    w: Math.max(minWidth, Math.min(rect.w, maxWidth)),
    h: Math.max(minHeight, Math.min(rect.h, maxHeight)),
  });
  const garment = $derived(apparel?.typeID === typeID ? apparel.garment : null);
  const description = $derived(garment && apparel?.descriptionID
    ? plainText($words.templates[`#${apparel.descriptionID}`] ?? "") : "");
  let materialChoice = $state<number | null | undefined>(undefined);
  const material = $derived(materialChoice === undefined ? skin?.materialSetID ?? null : materialChoice);
  const pilot = $derived($station.online?.characterID);
  let sequenced = $state.raw<{ hex: string; design: ShipSkinrDesign; pilot: number | undefined } | null>(null);
  const selectedDesign = $derived(sequenced?.design.shipTypeID === typeID && sequenced.pilot === pilot ? sequenced : null);
  const modularHull = $derived(modularPreviewHull(typeID));
  const subsystemGroups = ["Defensive Subsystem", "Offensive Subsystem", "Propulsion Subsystem", "Core Subsystem"];
  const showInfoLabel = "UI/Commands/ShowInfo";
  const showInfoIcon = clientTexture("res:/ui/texture/icons/38_16_208.png");
  const subsystemGroupName = (firstTypeID: number, index: number) =>
    resolvedName($names.resolved, "typeGroup", firstTypeID, "") || subsystemGroups[index];
  const subsystemName = (id: number) => resolvedName($names.resolved, "type", id, "") || String(id);
  let subsystems = $state<{ typeID: number; selected: number[] } | null>(null);
  const selectedSubsystems = $derived(subsystems?.typeID === typeID
    ? subsystems.selected : modularHull?.groups.map(options => options[0]!.typeID) ?? []);
  const modular = $derived(modularHull && !selectedDesign
    ? modularPreviewModel(modularHull, selectedSubsystems) : undefined);
  $effect(() => {
    if (!modularHull) return;
    flow.requestNames(modularHull.groups.flatMap(options => options.map(option => ({ kind: "type", id: option.typeID }))));
    flow.requestNames(modularHull.groups.map(options => ({ kind: "typeGroup", id: options[0]!.typeID })));
    flow.requestWords([showInfoLabel]);
  });
  let paint = $state.raw<Awaited<ReturnType<typeof shipSkinrPreviewPaint>> | null>(null);
  const withRace = "UI/Preview/ShipSubLabel";
  const withoutRace = "UI/Preview/ShipSubLabelNoRace";
  let model = $state<{ typeID: number; diameter: number | null } | null>(null);
  let race = $state<{ typeID: number; nameID: number | null } | null>(null);
  const menu = new ContextMenu();
  $effect(() => {
    if (fittedRect.w !== rect.w || fittedRect.h !== rect.h) onResize(fittedRect);
  });
  let menuRequest = 0;
  let pendingDrop: AbortController | null = null;
  const dragTypes = [DRAG_MIME, ASSET_ITEM_DRAG_MIME, MARKET_ITEM_DRAG_MIME, LINK_DRAG_TYPE];
  function closeMenu(): void {
    menuRequest++;
    menu.close();
  }
  function openSubsystemInfo(anchor: HTMLButtonElement, options: readonly { typeID: number }[]): void {
    closeMenu();
    const bounds = anchor.getBoundingClientRect();
    menu.open(bounds.left, bounds.bottom, options.map(({ typeID }) => ({
      label: subsystemName(typeID),
      info: true,
      run: event => showInfo({ kind: "type", typeID }, { shift: event?.shiftKey }),
    })), anchor);
  }
  $effect(() => {
    void typeID;
    void selectedDesign;
    closeMenu();
  });
  onDestroy(closeMenu);
  const name = $derived(resolvedName($names.resolved, "type", typeID, ""));
  const menuTypeID = $derived(skin?.licenseTypeID ?? typeID);
  const groupName = $derived(resolvedName($names.resolved, "typeGroup", typeID, ""));
  const raceName = $derived(race?.typeID === typeID && race.nameID ? $words.templates[`#${race.nameID}`] : null);
  const subtitle = $derived.by(() => {
    if (apparel?.typeID === typeID) return "";
    if (model?.typeID !== typeID || model.diameter === null || !groupName || race?.typeID !== typeID) return "";
    const includeRace = raceName && !turret;
    const key = includeRace ? withRace : withoutRace;
    const fallback = includeRace ? "{raceName} - {groupName} ({length} Long Axis)" : "{groupName} ({length} Long Axis)";
    const length = fmtDist(Math.round(model.diameter), 2, distanceSay($words.templates));
    return plainText(formatTemplate($words.templates[key] || fallback, { raceName, groupName, length }, { nameOf: () => "" }));
  });
  $effect(() => {
    const id = typeID;
    const request = new AbortController();
    const { signal } = request;
    ship = skin !== null;
    turret = false;
    materialChoice = undefined;
    sequenced = null;
    flow.requestNames([{ kind: "type", id }, { kind: "typeGroup", id }]);
    if (skin) flow.requestNames([{ kind: "type", id: skin.licenseTypeID }]);
    flow.requestWords([withRace, withoutRace, ...DISTANCE_WORD_LABELS, ...TYPE_ITEM_MENU_WORDS]);
    void (async () => {
      const facts = await flow.typeFacts([id]).catch(() => null);
      if (signal.aborted) return;
      ship = ship || facts?.get(id)?.categoryID === 6;
      turret = isTurretPreviewGroup(facts?.get(id)?.groupID ?? null);
      if (facts?.get(id)?.categoryID === 30) {
        const descriptionID = facts.get(id)?.descriptionID ?? null;
        if (descriptionID) flow.requestWords([`#${descriptionID}`]);
        if (apparel?.typeID === id) return;
        const currentGarment = await loadApparelPreview(id, { ...flow.requestOptions(), signal }).catch(() => null);
        if (signal.aborted) return;
        apparel = { typeID: id, garment: currentGarment, descriptionID };
        return;
      }
      const raceID = facts?.get(id)?.raceID;
      const raceNames = raceID ? await getRaceNameIDs({ signal }).catch(() => null) : null;
      if (signal.aborted) return;
      const nameID = raceID ? raceNames?.[raceID] ?? null : null;
      if (nameID) flow.requestWords([`#${nameID}`]);
      race = { typeID: id, nameID };
    })();
    return () => {
      request.abort();
      pendingDrop?.abort();
      closeMenu();
    };
  });
  $effect(() => {
    const selection = selectedDesign;
    paint = null;
    if (!selection) return;
    let current = true;
    const { shipTypeID, layout } = selection.design;
    const options = flow.requestOptions();
    void import("../three/shipSkinrModel.ts")
      .then(({ shipSkinrPreviewPaint }) => shipSkinrPreviewPaint(shipTypeID, layout, options))
      .then(result => { if (current) paint = result; })
      .catch(() => {
        if (!current) return;
        sequenced = null;
        flow.sayDialog("PreviewNoModel", null, "Cannot show model for this type");
      });
    return () => { current = false; };
  });
  $effect(() => {
    try { panelsExpanded = localStorage.getItem(panelKey) !== "0"; }
    catch { panelsExpanded = true; }
  });
  $effect(() => {
    if (!minimized) return;
    pendingDrop?.abort();
    closeMenu();
  });

  async function openTitleMenu(anchor: HTMLButtonElement, x: number, y: number): Promise<void> {
    closeMenu();
    const serial = menuRequest;
    const id = menuTypeID;
    const facts = (await flow.typeFacts([id]).catch(() => null))?.get(id) ?? null;
    if (serial !== menuRequest || menuTypeID !== id || minimized || !anchor.isConnected) return;
    const itemName = resolvedName($names.resolved, "type", id, "");
    const entries = typeItemMenuEntries(id, itemName, facts, (path, fallback) => plainText($words.templates[path] || fallback));
    menu.open(x, y, entries, anchor);
  }

  function openMenuBelow(anchor: HTMLButtonElement): void {
    const bounds = anchor.getBoundingClientRect();
    void openTitleMenu(anchor, bounds.left, bounds.bottom);
  }

  function acceptDrag(event: DragEvent): DataTransfer | null {
    const data = event.dataTransfer;
    if (!data?.types.some(type => dragTypes.includes(type))) return null;
    event.preventDefault();
    event.stopPropagation();
    data.dropEffect = "copy";
    return data;
  }

  function toggleSkins(): void {
    panelsExpanded = !panelsExpanded;
    try { localStorage.setItem(panelKey, panelsExpanded ? "1" : "0"); }
    catch { /* The current window can still toggle the drawer. */ }
  }

  function droppedType(data: DataTransfer): number | null {
    const inventory = decodeDrag(data.getData(DRAG_MIME));
    if (inventory) return inventory.typeID;
    const [asset] = decodeAssetItemDrag(data.getData(ASSET_ITEM_DRAG_MIME));
    if (asset) return asset.typeID;
    const market = decodeMarketItemDrag(data.getData(MARKET_ITEM_DRAG_MIME)).keys().next().value;
    if (market !== undefined) return market;
    try {
      const link = JSON.parse(data.getData(LINK_DRAG_TYPE)) as { readonly url?: unknown } | null;
      if (typeof link?.url === "string" && /^showinfo:[1-9]\d*$/i.test(link.url)) {
        return parseShowInfoUrl(link.url)?.typeID ?? null;
      }
    } catch { /* A foreign or malformed payload is not an item node. */ }
    return null;
  }

  async function previewDrop(event: DragEvent): Promise<void> {
    const data = acceptDrag(event);
    const next = data ? droppedType(data) : null;
    if (next === null || !Number.isSafeInteger(next) || next <= 0) return;
    pendingDrop?.abort();
    const request = pendingDrop = new AbortController();
    const current = typeID;
    closeMenu();
    try {
      const facts = (await flow.typeFacts([next]).catch(() => null))?.get(next);
      const target = await resolveTypePreview(next, facts, { ...flow.requestOptions(), signal: request.signal }).catch(() => null);
      if (request.signal.aborted || minimized || typeID !== current) return;
      if (target) {
        if (target.typeID === current && target.garment && target.garment.asset === garment?.asset) {
          onPreviewType(target.typeID, target.skin);
          return;
        }
        materialChoice = undefined;
        sequenced = null;
        subsystems = null;
        apparel = target.garment ? { typeID: target.typeID, garment: target.garment, descriptionID: facts?.descriptionID ?? null } : null;
        onPreviewType(target.typeID, target.skin);
      }
      else flow.sayDialog("PreviewNoModel", null, "Cannot show model for this type");
    } finally {
      if (pendingDrop === request) pendingDrop = null;
    }
  }
</script>

<DesktopWindow win={{ id: "previewWnd", ...fittedRect, z, minimized }} {title} {minWidth} {minHeight} {maxWidth} {maxHeight} {focused}
  {onFocus} {onClose} {onMove} {onToggleMinimize} {onGeometryCommit} onResizeRect={onResize}>
  <div class="type-preview" data-preview-type={typeID} data-preview-license={skin?.licenseTypeID}
    data-preview-material={material} data-preview-design={paint ? selectedDesign?.hex : undefined} data-preview-dna={modular?.dna}>
    {#if ship && panelsExpanded}
      <TypePreviewSkins {store} {flow} {typeID} shipName={name} selected={material} selectedDesign={selectedDesign?.hex} {openParagonHub}
        pick={choice => { sequenced = null; materialChoice = choice; }}
        pickDesign={choice => { materialChoice = null; sequenced = choice ? { ...choice, pilot } : null; }} />
    {/if}
    <div class="type-preview-content">
      {#if name}
        <h2><button type="button" class="type-preview-title" aria-haspopup="menu"
          onclick={event => openMenuBelow(event.currentTarget)}
          oncontextmenu={event => {
            event.preventDefault();
            void openTitleMenu(event.currentTarget, event.clientX, event.clientY);
          }}
          onkeydown={event => {
            if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
            event.preventDefault();
            openMenuBelow(event.currentTarget);
          }}>{name}</button></h2>
      {/if}
      {#if subtitle}<p class="type-preview-subtitle">{subtitle}</p>{/if}
      {#if modularHull && modular}
        <div class="preview-subsystems" role="group" aria-label="Pick Subsystems">
          {#each modularHull.groups as options, groupIndex (options[0]!.typeID)}
            {@const label = subsystemGroupName(options[0]!.typeID, groupIndex)}
            {@const infoLabel = plainText($words.templates[showInfoLabel] || "Show Info") + " · " + label}
            <div class="preview-subsystem-group">
              <label>
                <span>{label}</span>
                <select value={selectedSubsystems[groupIndex]} onchange={event => {
                  const choice = Number(event.currentTarget.value);
                  subsystems = { typeID, selected: selectedSubsystems.map((id, index) => index === groupIndex ? choice : id) };
                }}>
                  {#each options as option (option.typeID)}
                    <option value={option.typeID}>{subsystemName(option.typeID)}</option>
                  {/each}
                </select>
              </label>
              <button type="button" class="subsystem-info" aria-haspopup="menu" aria-label={infoLabel} title={infoLabel}
                onclick={event => openSubsystemInfo(event.currentTarget, options)}>
                <img src={showInfoIcon} width="16" height="16" alt="" />
              </button>
            </div>
          {/each}
        </div>
      {/if}
      <div class="type-preview-stage" role="group" ondragover={acceptDrag} ondrop={event => void previewDrop(event)}>
        {#if ship}<button type="button" class="preview-skins-toggle" aria-label="SKINs" aria-expanded={panelsExpanded}
          onclick={toggleSkins}>{panelsExpanded ? "‹" : "›"}</button>{/if}
        {#if garment}
          <ApparelTypePreview {typeID} {garment} suspended={minimized} />
        {:else if apparel?.typeID === typeID}
          <p role="status">This apparel preview could not be displayed.</p>
        {:else}
          <ShipInfoPreview {typeID} factionID={paint?.factionID ?? null} coatings={paint?.coatings} patterns={paint?.patterns}
            blendMode={paint?.blendMode} darkhullChannel={paint?.darkhullChannel}
            skinMaterialSetID={material} active={!minimized} expanded spaceEntity {turret} retainModelView {modular}
            onModelDiameter={(id, diameter) => model = { typeID: id, diameter }} />
        {/if}
      </div>
      {#if description}<p class="apparel-description">{description}</p>{/if}
    </div>
  </div>
</DesktopWindow>

<style>
  .type-preview { display: flex; height: 100%; }
  .type-preview-content { display: flex; flex-direction: column; flex: 1; min-width: 0; padding-inline-start: 4px; }
  .type-preview h2 { margin: 0; font-size: 17px; font-weight: 500; }
  .type-preview-title { background: none; border: 0; padding: 0; color: inherit; font: inherit; text-align: start; cursor: pointer; }
  .type-preview-subtitle { margin: 0; color: #cdd2d7; font-size: 12px; }
  .preview-subsystems { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 8px; margin: 6px 4px 0; }
  .preview-subsystem-group { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: end; gap: 3px; }
  .preview-subsystems label { display: grid; gap: 2px; color: #cdd2d7; font-size: 12px; }
  .preview-subsystems select { min-width: 0; width: 100%; padding: 3px; color: inherit; background: #131b27; border: 1px solid #34455d; }
  .subsystem-info { display: grid; place-items: center; min-height: 23px; width: 23px; padding: 0; }
  .type-preview-stage { position: relative; flex: 1; min-height: 0; margin-top: 6px; }
  .apparel-description { max-height: 28%; overflow: auto; white-space: pre-line; margin: 8px 4px 4px; }
  .preview-skins-toggle { position: absolute; z-index: 1; top: 50%; inset-inline-start: 0; transform: translateY(-50%); width: 20px; height: 80px; padding: 0; }
</style>
