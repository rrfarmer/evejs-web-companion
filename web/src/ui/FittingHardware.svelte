<script lang="ts" module>
  import type { HardwareGroup } from "./fittingHardware.ts";

  // Static data, read once for every window (marketutils' groups and evetypes are the client's own files).
  let modulesTree: Promise<readonly HardwareGroup[]> | null = null;
  let chargesTree: Promise<readonly HardwareGroup[]> | null = null;
  const special = new Set<number>();
</script>

<script lang="ts">
  // The fitting window's Modules and Charges lists (hullAndHardwareTypeBrowser with BROWSE_MODULES and BROWSE_CHARGES):
  // hardwareBrowser's market groups, each with the types its filters let through; a search's types instead, by their
  // root group (searchBrowser). MarketGroupEntry: a row 24 high, its arrow 8 in, its icon 24 in, its name 42 in, 16 more
  // a level; GenericMarketItem: 21 high, its name 8 in, its info icon at the right.
  import type { MarketTypeMatch } from "../app/api.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { chargeLooksCompatible, type ChargeFitment } from "../bridge/fitting.ts";
  import { FITTING_CHARGE_DRAG_MIME } from "./dragDrop.ts";
  import type { ModuleFilters } from "./fittingPanels.ts";
  import {
    FITTING_MODULE_DRAG_MIME, hardwareFacts, hardwareShown, isModuleCategory, MARKET_DRONES, MARKET_SHIP_EQUIPMENT, MARKET_SHIP_MODIFICATIONS,
    MARKET_SPECIAL_ASSETS, readHardwareFacts, readHardwareTree, sampleTypes, typeOrder, typesUnder, type HardwareResources, type HardwareShip,
  } from "./fittingHardware.ts";
  import { techLevelIcon } from "../play/techLevelIcon.ts";
  import { showInfo } from "./showInfo.ts";
  import { clientTexture } from "./skillGroupIcons.ts";

  let { flow, kind, filters, shipTypeID, resources, chargeModules = [], chargeModuleTypeID = null, collapses, busy, word, onFit, onMenu }: {
    flow: AppFlow;
    kind: "modules" | "charges";
    filters: ModuleFilters;
    /** The hull shown: the simulated one while simulating. */
    shipTypeID: number | null;
    /** What is left of its resources, in a simulation. */
    resources: HardwareResources | null;
    /** The charge filters' modules, and the one set (chargeButtons.ModuleChargeController). */
    chargeModules?: readonly { readonly typeID: number; readonly fitment: ChargeFitment | undefined }[];
    chargeModuleTypeID?: number | null;
    /** Counts the presses of the Collapse button. */
    collapses: number;
    busy: boolean;
    word: (label: string) => string;
    onFit: (typeID: number) => void;
    onMenu: (typeID: number, event: MouseEvent) => void;
  } = $props();

  const MARKET_CHARGES = 11;
  const CHARGE_SIZE = 128;
  /** IsModularShip. */
  const GROUP_STRATEGIC_CRUISER = 963;

  let tree = $state.raw<readonly HardwareGroup[] | null>(null);
  let failed = $state(false);
  let revision = $state(0);
  let open = $state<Record<string, boolean>>({});
  /** The skills the pilot has for the types asked (GetMissingSkills); null while none is answered. */
  let skilled = $state.raw<{ readonly asked: ReadonlySet<number>; readonly met: ReadonlySet<number> } | null>(null);
  let ship = $state.raw<HardwareShip | null>(null);

  const search = $derived(filters.text.trim().toLowerCase());

  const readFacts = (typeIDs: readonly number[]): Promise<void> => readHardwareFacts(typeIDs, flow.requestOptions(), () => { revision++; });

  $effect(() => {
    const charges = kind === "charges";
    const reads = { groups: (id: number) => flow.loadMarketGroups(id), types: (id: number) => flow.loadMarketGroupTypes(id) };
    const read = charges
      ? (chargesTree ??= Promise.all([MARKET_CHARGES, MARKET_SPECIAL_ASSETS].map((id) => readHardwareTree(id, reads))).then(([ammunition = [], assets = []]) => {
          for (const group of assets) special.add(group.id);
          return [...ammunition, ...assets];
        }))
      // _GetHardwareScrollList: the equipment's groups, the modifications', the drones under one, the special assets'.
      : (modulesTree ??= Promise.all([MARKET_SHIP_EQUIPMENT, MARKET_SHIP_MODIFICATIONS, MARKET_DRONES, MARKET_SPECIAL_ASSETS].map((id) => readHardwareTree(id, reads)))
        .then(([equipment = [], modifications = [], drones = [], assets = []]) => {
          for (const group of assets) special.add(group.id);
          return [
            ...equipment, ...modifications,
            { id: MARKET_DRONES, name: "", icon: "res:/ui/texture/icons/11_64_16.png", groups: drones, types: [] },
            ...assets,
          ];
        }));
    let current = true;
    void read.then(async (groups) => {
      if (!current) return;
      // (the special assets are of many kinds in one group: all of them are asked)
      await readFacts([...sampleTypes(groups), ...groups.filter((group) => special.has(group.id)).flatMap(typesUnder).map((type) => type.typeID)]);
      if (current) { tree = groups; failed = false; }
    }).catch(() => {
      if (charges) chargesTree = null; else modulesTree = null;
      if (current) failed = true;
    });
    return () => { current = false; };
  });
  $effect(() => {
    const typeID = shipTypeID;
    ship = null;
    if (typeID === null) return;
    let current = true;
    void readFacts([typeID]).then(() => {
      const facts = hardwareFacts.get(typeID);
      if (current && facts) ship = { typeID, facts, modular: facts.groupID === GROUP_STRATEGIC_CRUISER };
    }).catch(() => {});
    return () => { current = false; };
  });
  $effect(() => {
    void collapses;
    open = {};
  });

  function shown(type: MarketTypeMatch): boolean {
    const facts = hardwareFacts.get(type.typeID);
    if (!facts) return false;
    if (kind === "charges") {
      if (facts.categoryID !== 8) return false;
      if (chargeModuleTypeID === null) return true;
      const module = chargeModules.find((each) => each.typeID === chargeModuleTypeID);
      if (!module) return true;
      return chargeLooksCompatible(module.fitment, facts.groupID, facts.attributes.find(([id]) => id === CHARGE_SIZE)?.[1] ?? null) !== false;
    }
    if (facts.categoryID !== 18 && facts.categoryID !== 87 && facts.categoryID !== 32 && !isModuleCategory(facts.categoryID)) return false;
    const met = skilled?.asked.has(type.typeID) ? skilled.met.has(type.typeID) : null;
    return hardwareShown(facts, filters, ship, resources, met);
  }

  type Row =
    | { readonly kind: "group"; readonly key: string; readonly level: number; readonly name: string; readonly icon: string | null; readonly open: boolean }
    | { readonly kind: "type"; readonly key: string; readonly level: number; readonly type: MarketTypeMatch };

  const groupName = (group: HardwareGroup): string => group.id === MARKET_DRONES && group.name === "" ? word("UI/Drones/Drones") : group.name;
  /**
   * Types in their meta groups' folders: the plain ones first, then the folders at `folderLevel`. Browsing (level above
   * nought: GetSubfoldersForScrolllist) the plain ones go by their meta group, then by name; a search's by name alone.
   */
  function typeRows(types: readonly MarketTypeMatch[], level: number, folderLevel: number, key: string): Row[] {
    const order = (type: MarketTypeMatch): number => (level > 0 ? typeOrder(hardwareFacts.get(type.typeID)) : 0);
    const passed = types.filter(shown).sort((a, b) => order(a) - order(b) || (a.name < b.name ? -1 : 1));
    const folders = new Map<string, { metaGroupID: number; types: MarketTypeMatch[] }>();
    const rows: Row[] = [];
    for (const type of passed) {
      const folder = type.variantGroup;
      if (folder) {
        const held = folders.get(folder.name);
        if (held) held.types.push(type); else folders.set(folder.name, { metaGroupID: folder.metaGroupID, types: [type] });
      } else rows.push({ kind: "type", key: `${key}:t${type.typeID}`, level, type });
    }
    for (const [name, folder] of [...folders].sort((a, b) => a[1].metaGroupID - b[1].metaGroupID)) {
      const id = `${key}:m${name}`;
      rows.push({ kind: "group", key: id, level: folderLevel, name, icon: techLevelIcon(folder.metaGroupID)?.path ?? null, open: open[id] === true });
      if (open[id]) for (const type of folder.types) rows.push({ kind: "type", key: `${id}:t${type.typeID}`, level: folderLevel + 1, type });
    }
    return rows;
  }
  function groupRows(groups: readonly HardwareGroup[], level: number): Row[] {
    return groups.flatMap((group): Row[] => {
      if (!typesUnder(group).some(shown)) return [];
      const key = `g${group.id}`;
      const row: Row = { kind: "group", key, level, name: groupName(group), icon: group.icon, open: open[key] === true };
      return open[key] === true ? [row, ...groupRows(group.groups, level + 1), ...typeRows(group.types, level + 1, level + 1, key)] : [row];
    });
  }
  /** The groups open, whose types are all judged, and a search's. */
  const wanted = $derived.by((): number[] => {
    if (tree === null) return [];
    if (search) return tree.flatMap(typesUnder).filter((type) => type.name.toLowerCase().includes(search)).map((type) => type.typeID);
    const out: number[] = [];
    const visit = (groups: readonly HardwareGroup[]): void => {
      for (const group of groups) if (open[`g${group.id}`]) { out.push(...group.types.map((type) => type.typeID)); visit(group.groups); }
    };
    visit(tree);
    return out;
  });
  $effect(() => {
    const typeIDs = wanted;
    const timer = setTimeout(() => void readFacts(typeIDs).catch(() => {}), search ? 180 : 0);
    return () => clearTimeout(timer);
  });
  $effect(() => {
    if (!filters.skills || kind !== "modules" || tree === null) return;
    const typeIDs = [...new Set([...sampleTypes(tree), ...wanted])];
    let current = true;
    void flow.hullsWithSkills(typeIDs).then((met) => { if (current) skilled = { asked: new Set(typeIDs), met }; }).catch(() => {});
    return () => { current = false; };
  });
  const rows = $derived.by((): Row[] => {
    void revision;
    if (tree === null) return [];
    if (!search) return groupRows(tree, 0);
    // GetSearchResults: each root's types under its group where more than one root has any; alone, its types.
    const found = tree.map((group) => ({ group, types: typesUnder(group).filter((type) => type.name.toLowerCase().includes(search) && shown(type)) }))
      .filter((each) => each.types.length > 0);
    if (found.length === 1) return typeRows(found[0]!.types, 0, 0, "s");
    return found.flatMap(({ group, types }): Row[] => {
      const key = `s${group.id}`;
      const isOpen = open[key] !== false;
      const row: Row = { kind: "group", key, level: 0, name: groupName(group), icon: group.icon, open: isOpen };
      return isOpen ? [row, ...typeRows(types, 0, 1, key)] : [row];
    });
  });
  const reading = $derived(tree === null || (search !== "" && (void revision, wanted.some((typeID) => !hardwareFacts.has(typeID)))));

  function toggle(row: Row & { kind: "group" }): void {
    open = { ...open, [row.key]: !row.open };
  }
  function startDrag(event: DragEvent, type: MarketTypeMatch): void {
    event.dataTransfer?.setData(kind === "charges" ? FITTING_CHARGE_DRAG_MIME : FITTING_MODULE_DRAG_MIME, String(type.typeID));
    event.dataTransfer?.setData("text/plain", type.name);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "copy";
  }
</script>

<div class="hardware" role="tree" aria-busy={reading}>
  {#if failed}
    <p class="none" role="alert">The market's groups could not be read.</p>
  {:else if reading && rows.length === 0}
    <span class="wheel" role="status" aria-label="Loading"></span>
  {:else if rows.length === 0}
    <p class="none">{word(kind === "charges" ? "UI/Fitting/FittingWindow/NoChargesFound" : "UI/Fitting/FittingWindow/NoModulesFound")}</p>
  {:else}
    {#each rows as row (row.key)}
      {#if row.kind === "group"}
        <button type="button" class="group" class:top={row.level === 0} role="treeitem" aria-selected="false" aria-expanded={row.open} style:--in={`${row.level * 16}px`} onclick={() => toggle(row)}>
          <img class="arrow" src={clientTexture(`res:/UI/Texture/Icons/38_16_${row.open ? 229 : 228}.png`)} alt="" />
          {#if row.icon}<img class="icon" src={clientTexture(row.icon)} alt="" loading="lazy" onerror={(event) => ((event.currentTarget as HTMLImageElement).style.visibility = "hidden")} />{/if}
          <span>{row.name}</span>
        </button>
      {:else}
        <div class="type" role="treeitem" aria-selected="false" style:--in={`${row.level * 16}px`}>
          <button type="button" disabled={busy} draggable="true" title={row.type.name}
            ondragstart={(event) => startDrag(event, row.type)}
            ondblclick={() => onFit(row.type.typeID)} onkeydown={(event) => { if (event.key === "Enter") { event.preventDefault(); onFit(row.type.typeID); } }}
            oncontextmenu={(event) => onMenu(row.type.typeID, event)}>{row.type.name}</button>
          <button type="button" class="info" aria-label={`${word("UI/Commands/ShowInfo")}: ${row.type.name}`} title={word("UI/Commands/ShowInfo")}
            onclick={() => showInfo({ kind: "type", typeID: row.type.typeID })}><img src={clientTexture("res:/UI/Texture/Icons/38_16_208.png")} alt="" /></button>
        </div>
      {/if}
    {/each}
  {/if}
</div>

<style>
  .hardware { min-height: 24px; color: rgba(255, 255, 255, 0.75); font-size: 14px; }
  .none { margin: 8px; }
  button { all: unset; box-sizing: border-box; cursor: pointer; }
  button:focus-visible { outline: 1px solid var(--theme-focus, #58a7bf); outline-offset: -1px; }
  .group { position: relative; display: block; width: 100%; height: 24px; padding-left: calc(42px + var(--in)); line-height: 24px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .group.top { background: rgba(255, 255, 255, 0.05); }
  .group:hover, .type:hover { background: rgba(255, 255, 255, 0.1); }
  .arrow, .icon { position: absolute; top: 4px; width: 16px; height: 16px; }
  .arrow { left: calc(4px + var(--in)); opacity: 0.8; }
  .icon { left: calc(22px + var(--in)); }
  .type { display: flex; align-items: center; height: 21px; padding: 0 4px 0 calc(8px + var(--in)); }
  .type > button:first-child { flex: 1; min-width: 0; line-height: 21px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .type > button:disabled { opacity: 0.5; }
  .info { flex: none; width: 16px; height: 16px; opacity: 0.8; }
  .info:hover { opacity: 1; }
  .info img { display: block; width: 16px; height: 16px; }
  .wheel { display: block; width: 32px; height: 32px; margin: 32px auto; border: 2px solid rgba(255, 255, 255, 0.15); border-top-color: var(--theme-focus, #58a7bf); border-radius: 50%; animation: turn 1s linear infinite; }
  @keyframes turn { to { transform: rotate(360deg); } }
</style>
