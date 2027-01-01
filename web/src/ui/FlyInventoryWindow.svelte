<script lang="ts" module>
  import { inventoryWindowDrag, visibleSelection } from "./inventoryWindowDrag.ts";
  const windowDrag = inventoryWindowDrag();
</script>

<script lang="ts">
  import { inventoryUnitVolume, inventoryVolume, type VolumeStack } from "../bridge/inventoryShip.ts";
  import { iskAndRound, roundIsk } from "../bridge/miningScanResults.ts";
  import { fittedColumnWidth, scrollListHomeEnd } from "./scrollColumnFit.ts";
  import { hideLabelShortcutTooltip, hideTooltipWithin, showItemTooltip, tooltipDue } from "../play/labelShortcutTooltip.ts";
  import { shortcutOf } from "../play/shortcutKeys.ts";
  /** uix ESTIMATED_PRICE column: FmtISK(stacksize * GetAveragePrice) - whole where the sum is whole, else two places
   *  (read through gridcheck: 2,468 ISK; 2,468.50 ISK). */
  /** uix GetItemData volume: ValueAndUnit of FmtAmt(volume, two places where it has a fraction, else none) and the unit's
   *  display name, "m3" (read through gridcheck: 603.70 m3, 12.34 m3, 50 m3, 12,345.60 m3). */
  const volCell = (v: number): string => `${v.toLocaleString("en-US", Math.abs(v - Math.trunc(v)) > 1e-6 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 0 })} m3`;
  /** uix._get_item_size: the chargeSize by its sizeclass unit (read through gridcheck: 1 Small, 2 Medium, 3 Large, 4 X-Large). */
  const sizeCell = (c: TypeColumnFacts | undefined): string => (c?.chargeSize ? (["", "Small", "Medium", "Large", "X-Large"][c.chargeSize] ?? String(c.chargeSize)) : "");
  /** uix._get_item_slot: an implant's or booster's slot number, else GetPowerSlotSizeSymbol (UI/Inventory/SlotRigs, SlotHigh, SlotMedium, SlotLow). */
  const slotCell = (c: TypeColumnFacts | undefined): string => {
    if (!c) return "";
    if (c.implantness !== null) return String(c.implantness);
    if (c.boosterness !== null) return String(c.boosterness);
    const SLOT: Record<string, readonly [string, string]> = { rig: ["UI/Inventory/SlotRigs", "Rigs"], high: ["UI/Inventory/SlotHigh", "High"], mid: ["UI/Inventory/SlotMedium", "Medium"], low: ["UI/Inventory/SlotLow", "Low"] };
    const w = c.slot ? SLOT[c.slot] : undefined;
    return w ? word(w[0], w[1]) : "";
  };
  const fmtIskCell = (v: number): string => `${v.toLocaleString("en-US", Number.isInteger(v) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ISK`;
  // The active ship's inventory window in space, laid out as the 3698585 client's ActiveShipCargo (invWindow.Inventory,
  // 600 x 450): the tree at the left (TREE_DEFAULT_WIDTH 160) with the ship as "<name> (<type>)" - its cargo - and its
  // other bays under it, My filters at its foot; at the right the top row (Stack All, the view mode and sort buttons, the
  // capacity gauge, the quick filter), the items (InvItem in icons view: a 64 px icon, its quantity at the bottom right
  // on black, the name under it in two lines at most; "Nothing Found" where none), and the foot's "<n> Items" and
  // "<isk> ISK Est. price" (UpdateNumberOfItems, UpdateIskPriceLabel).
  import { invAlwaysSeparate, invFullTree, invKeepFilter, inventoryControls, inventoryTree, primaryControls } from "./inventoryWindowSettings.ts";
  import { dragWindowEdge } from "./windowResize.ts";
  import { onMount, untrack } from "svelte";
  import { unseenCargo, markCargoSeen, markItemSeen, inventoryWindowsOpen } from "../play/inventoryBadging.ts";
  import { techLevelIcon } from "../play/techLevelIcon.ts";
  import TypeIcon from "./TypeIcon.svelte";
  // item.py InvItem: a blueprint's icon framed by its copy state (BP_ORIGINAL / BP_COPY / BP_REACTION); a hold row's
  // raw quantity -2 is the singleton singletonBlueprintCopy 2.
  import BlueprintIcon from "./BlueprintIcon.svelte";
  import { blueprintIconStyle } from "./blueprintIconStyle.ts";
  import { fmtAmtShort } from "../bridge/pyNumbers.ts";
  import { COMPARE_CATEGORIES } from "../bridge/dogmaAttributeGroups.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import { shipHoldTarget } from "./shipHold.ts";
  import { deliveryAccess } from "../play/dockedInventory.ts";
  import { get as getStore } from "svelte/store";
  import { BAY_LOCATION_LABEL, sharedBayName, tempKey, tempInvLocations, treeShownContainer, removeTempInvLocation } from "./invTemp.ts";
  import { fmtDist, surfaceDistanceMeters } from "../space/overview.ts";
  import { bracketIcon } from "../play/brackets.ts";
  import { resolvedName, nameKey, type NameRef } from "../store/names.ts";
  import { CORP_PROJECTS_DIVISION, divisionLabel } from "../bridge/inventoryShip.ts";
  import { SHIP_HOLDS, CARGO_HOLD } from "../bridge/shipHolds.ts";
  import { deploymentSource, deployableSelection } from "../bridge/deployItems.ts";
  import { spaceComponents, spaceComponentsNow, type SpaceComponents } from "../space/deployables.ts";
  import { arrayRangeTypes, gridInventory, type ArrayRanges } from "../play/containerInteraction.ts";
  import { additionalSpaceBays, treeRank } from "../play/activeHolds.ts";
  // TreeViewEntry.OnMouseEnter: PlaySound(uiconst.SOUND_ENTRY_HOVER), ui_button_soft2_play
  import { playUiEvent } from "../play/uiAudio.ts";
  import { DEFAULT_INVENTORY_FILTERS, FILTER_FIELD, INVENTORY_FILTERS_SETTING, matchInventoryFilter, readInventoryFilters, roundInventoryFilterPrice, writeInventoryFilters, type InventoryFilter, type InventoryFilterFacts } from "../bridge/inventoryFilters.ts";
  import { loadInventoryFilterFacts, TYPE_FILTER_FIELDS } from "../app/inventoryFilterFacts.ts";
  import { getTypeMeta } from "../app/api.ts";
  // SE_BaseClassCore.OnMouseEnter: PlaySound(sound_hover = uiconst.SOUND_ENTRY_HOVER, ui_button_soft2_play) as an entry lights; an
  // InvItem not while the left button is down
  const hoverSound = (e: MouseEvent) => { if (!(e.buttons & 1)) void playUiEvent("ui_button_soft2_play"); };
  // TreeViewEntry.OnExpanded / OnCollapsed: SOUND_EXPAND / SOUND_COLLAPSE as the ship's children show or hide
  const toggleTree = () => { treeOpen = !treeOpen; void playUiEvent(treeOpen ? "ui_expand_play" : "ui_collapse_play"); };
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow, TypeColumnFacts } from "../app/flow.ts";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import PvpFilamentActivation from "./PvpFilamentActivation.svelte";
  import { isOwnedPvpFilament, PVP_FILAMENT_ACTIVATE_LABEL } from "../bridge/pvpFilamentEvents.ts";
  import { showInfo } from "./showInfo.ts";
  import { showMarketDetails, buyMarketType } from "./marketDetails.ts";
  import { findInContracts, showContract } from "./contractsSearch.ts";
  import { COURIER_PACKAGE_WORDS, courierPackageActions, useCourierPackage } from "./courierPackage.ts";
  import { findInPersonalAssets } from "./assetsSearch.ts";
  import { typeCompareTarget } from "./typeCompare.ts";
  import { insuranceTarget } from "./insuranceTarget.ts";
  import { IMPLANT_CATEGORY, PLUG_IN_LABEL } from "../bridge/implants.ts";
  import { BOOSTER_GROUP, CONSUME_BOOSTER_LABEL } from "../bridge/boosters.ts";
  import { offersResculpt, RESCULPT_CERTIFICATE_LABEL } from "../bridge/resculpt.ts";
  import { industryBlueprintTarget } from "./industryBlueprintTarget.ts";
  import { askContractItems, contractStockFlag } from "./contractCopy.ts";
  import { managesContracts } from "../bridge/contractOffice.ts";
  import { canRepackageAssetType } from "../bridge/assetRepackage.ts";
  import { isRepairableItem, stationOffersRepair } from "../bridge/repairShop.ts";
  import { structureHasCapability } from "../nav/dockableLocation.ts";
  import { changeQuickbar } from "./marketQuickbar.ts";
  import { addType } from "../bridge/marketQuickbar.ts";
  import { compressItemsInSpace } from "./compressInSpace.ts";
  import { DRAG_MIME, encodeDrag, MARKET_ITEM_DRAG_MIME } from "./dragDrop.ts";
  import { rackUnload } from "../play/rackUnload.ts";
  import FighterBayTubes from "./FighterBayTubes.svelte";
  import { allowGaugeDrop, dropGauge } from "./fighterGaugeDrag.ts";
  import type { InventoryPlace, ShipBay } from "../store/types.ts";

  /**
   * containerMode: the secondary inventory window a thing in space opens (Inventory.OpenOrShow on its invID: a can, a
   * wreck, a deployable's cargo bay) - the opened container alone (store.inventory.container), no tree; items drag
   * between it and the active ship's window (the drag is shared by both windows).
   */
  // ActiveShipCargo has a tree. Individual bay and grid container windows show just their own contents.
  // docked: the Neocom's Inventory in a station (InventoryPrimary: the tree's active ship with its cargo, the Item hangar and
  // the Ship hangar - TreeDataStationItems / TreeDataStationShips - from the station inventory read, store.inventory)
  let { store, flow, controls, containerMode = false, bayMode = null, docked = false }: {
    store: ClientStore; flow: AppFlow; controls?: typeof primaryControls; containerMode?: boolean; bayMode?: string | null; docked?: boolean;
  } = $props();
  const tree = $derived(inventoryTree(bayMode, containerMode, $invFullTree));
  const showLocationRoots = $derived(!!tree?.full);
  // svelte-ignore state_referenced_locally
  const inventoryState = store.inventory;
  // svelte-ignore state_referenced_locally
  const mining = store.mining;
  // svelte-ignore state_referenced_locally
  const drones = store.drones;
  // svelte-ignore state_referenced_locally
  const space = store.space;
  // svelte-ignore state_referenced_locally
  const stationState = store.station;
  // svelte-ignore state_referenced_locally
  const safetyDeliveries = flow.safetyDeliveries;
  // svelte-ignore state_referenced_locally
  const flightState = store.flight;
  // the corporation's deliveries where the pilot is docked, read where the roles show them (HasCorpDeliveryRoles,
  // HasCorpProjectManagerRoles - session.corprole)
  let corpDeliveries = $state.raw<{ here: number; corp: readonly import("../store/types.ts").InventoryItemRow[] | null; capsuleer: readonly import("../store/types.ts").InventoryItemRow[] | null } | null>(null);
  // Individual panels publish unrelated updates through the same inventory store.
  // Only a fresh hangar, location or role change can change these delivery reads.
  const deliveryLocation = $derived(docked ? ($inventoryState.structureID ?? $inventoryState.stationID) : null);
  const deliveryRoles = $derived($stationState.online?.corpRole);
  const hangarRows = $derived($inventoryState.hangar.rows);
  $effect(() => {
    const here = deliveryLocation;
    const access = deliveryAccess(deliveryRoles);
    const wantCorp = access.corpDeliveries && (showLocationRoots || bayMode === "corpDeliveries");
    const wantCapsuleer = access.capsuleerDeliveries && (showLocationRoots || bayMode === "capsuleerDeliveries");
    if (here == null || (!wantCorp && !wantCapsuleer)) { corpDeliveries = null; return; }
    void hangarRows;
    let active = true;
    void Promise.all([
      wantCorp ? flow.corpDeliveryRows("corp").catch(() => null) : Promise.resolve(null),
      wantCapsuleer ? flow.corpDeliveryRows("capsuleer").catch(() => null) : Promise.resolve(null),
    ]).then(([corp, capsuleer]) => { if (active) corpDeliveries = { here, corp, capsuleer }; });
    return () => { active = false; };
  });
  // svelte-ignore state_referenced_locally
  const names = store.names;
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // svelte-ignore state_referenced_locally
  const fitting = store.fitting;

  const MENU = { market: "UI/Inventory/ItemActions/ViewTypesMarketDetails", buy: "UI/Inventory/ItemActions/BuyThisType", buyAll: "UI/Market/MarketQuote/BuyAll", compare: "UI/Compare/CompareButton",
    launchSelf: "UI/Inventory/ItemActions/LaunchForSelf",
    assembleShip: "UI/Inventory/ItemActions/AssembleShip",
    boardStored: "UI/Inflight/POS/BoardShipFromBay", boardArray: "UI/Inflight/BoardShip",
    launchStored: "UI/Inventory/ItemActions/LaunchShipFromBay", launchArray: "UI/Inventory/ItemActions/LaunchShip",
    jettison: "UI/Inventory/ItemActions/Jettison", launch: "UI/Drones/LaunchDrone", info: "UI/Commands/ShowInfo", contracts: "UI/Inventory/ItemActions/FindInContracts",
    assets: "UI/Inventory/ItemActions/FindPersonalAssets", quickbar: "UI/Inventory/ItemActions/AddTypeToMarketQuickbar", compress: "UI/Commands/Compress",
    consumeBooster: CONSUME_BOOSTER_LABEL, plugIn: PLUG_IN_LABEL, resculpt: RESCULPT_CERTIFICATE_LABEL, compressNone: "UI/Compression/FailureToCompressAny",
    moveToDroneBay: "UI/Drones/MoveToDroneBay", loadCharges: "UI/Inventory/ItemActions/LoadCharges" } as const;
  // godma hasShipMaintenanceBay (attribute 907) of the ship types on the grid, read once each
  const maintenanceBayTypes = new Map<number, boolean>();
  $effect(() => {
    const unknown = [...new Set(($space.snapshot?.entities ?? []).filter((x) => x.categoryID === 6 && x.typeID != null && !maintenanceBayTypes.has(x.typeID)).map((x) => x.typeID!))];
    if (unknown.length === 0) return;
    for (const t of unknown) maintenanceBayTypes.set(t, false);
    void flow.typeAttributes(unknown, [907]).then((a) => { for (const t of unknown) maintenanceBayTypes.set(t, (a[t]?.[907] ?? 0) > 0); });
  });
  function maintenanceNearby(): boolean {
    const snap = $space.snapshot;
    const own = snap?.entities.find((x) => x.isSelf);
    if (!snap || !own) return false;
    return snap.entities.some((x) => (x.groupID === 363 || (x.categoryID === 6 && x.typeID != null && maintenanceBayTypes.get(x.typeID) === true))
      && surfaceDistanceMeters(own.position, own.radius, x.position, x.radius) < 5000);
  }
  /** itemcompression.is_compressible_type: the client's compressibleTypes (compressibleTypes.json, tools/client-extract/compressibleTypes.py). */
  let compressible = $state<ReadonlySet<number>>(new Set());
  onMount(() => {
    void fetch("/client-assets/compressibleTypes.json").then((r) => (r.ok ? r.json() : null))
      .then((j: { pairs?: [number, number][] } | null) => { if (j?.pairs) compressible = new Set(j.pairs.map((p) => p[0])); }).catch(() => {});
  });
  /** uix.GetInvItemDefaultHeaders, the details and list views' columns. */
  const HEADERS = ["UI/Common/Name", "UI/Common/Quantity", "UI/Inventory/ItemGroup", "UI/Inventory/ItemCategory", "UI/Inventory/ItemSize", "UI/Inventory/ItemSlot",
    "UI/Inventory/ItemVolume", "UI/Inventory/ItemMetaLevel", "UI/Inventory/ItemTechLevel", "UI/Contracts/ContractsWindow/EstPrice"] as const;
  const HEADER_OWN = ["Name", "Quantity", "Group", "Category", "Size", "Slot", "Volume", "Meta Level", "Tech Level", "Est. Price"];
  /** invWindow.SORT_OPTIONS: each criterion's ascending and descending words. */
  const SORT_OPTIONS = [["UI/Common/Name", "UI/Inventory/NameReversed", "name", "Name", "Name (reversed)"], ["UI/Inventory/ItemQuantity", "UI/Inventory/QuantityReversed", "qty", "Quantity", "Quantity (reversed)"],
    ["UI/Common/Type", "UI/Inventory/TypeReversed", "type", "Type", "Type (reversed)"], ["UI/Inventory/EstPrice", "UI/Inventory/EstPriceReversed", "estPrice", "Est. Price", "Est. Price (reversed)"]] as const;
  /** invCont.GetViewModeName / GetViewModeIcon. */
  const VIEW_MODES = [["icons", "UI/Inventory/Icons", "Icons", "grid_view"], ["details", "UI/Inventory/Details", "Details", "details_view"], ["list", "UI/Inventory/List", "List", "list_view"]] as const;
  const WORDS = [...Object.values(MENU), ...Object.values(COURIER_PACKAGE_WORDS), ...HEADERS, ...SORT_OPTIONS.flatMap((o) => [o[0], o[1]]), ...VIEW_MODES.map((v) => v[1]), "UI/Inventory/ViewModeWithCurrent", "UI/Inventory/ShortcutBrackets", "UI/Inventory/SlotRigs", "UI/Inventory/SlotHigh", "UI/Inventory/SlotMedium", "UI/Inventory/SlotLow", "UI/Inventory/QuantityAndName", "UI/Inventory/ItemStackEstimatedPrice", "UI/Inventory/ItemEstimatedPrice", "UI/Inventory/ItemStackVolume", "UI/Util/VolumeWithUnit", "UI/Inventory/NumItems2", "UI/Inventory/NumItemsAndSelected2", "UI/Inventory/NumFiltered", "UI/Inventory/EstIskPrice2", "UI/Inventory/StackAll", "UI/Inventory/LootAll", "UI/Common/SelectAll", "UI/Inventory/NothingFoundFiltered", "UI/Common/NothingFound", "UI/Inventory/DisableAccessToFleetMembers", "UI/Inventory/EnableAccessToFleetMembers", "UI/Inventory/DisableAccessToCorpMembers", "UI/Inventory/EnableAccessToCorpMembers", "UI/Fitting/FittingWindow/SimulateShipFitting", "UI/Inventory/InvertSelection", "UI/Common/SortBy", "UI/Inventory/ViewMode", "UI/Inventory/Clear",
    "UI/Inventory/Filters/MyFilters", "UI/Inventory/CreateFilter", "UI/Commands/Remove", "UI/Inventory/Filters/Edit", ...DEFAULT_INVENTORY_FILTERS.map(([key]) => key), "UI/Common/NothingFound", "UI/Inventory/OpenInNewWindow", "UI/Inventory/ItemHangar", "UI/Inventory/ShipHangar", "UI/Inflight/BoardShip", "UI/Inventory/ItemActions/StripFitting", "UI/Fitting/FittingWindow/SimulateShipFitting", "UI/Industry/UseBlueprint", "UI/Industry/UseFormula", "UI/Inventory/ItemActions/FitToActiveShip", "UI/Inventory/ItemActions/TrashIt", "UI/Commands/OpenDroneBay", "UI/Commands/OpenFighterBay", "UI/Commands/OpenShipMaintenanceBay", "UI/Commands/OpenFleetHangar", "UI/Commands/OpenFuelBay", "UI/Commands/OpenGeneralMiningHold", "UI/Commands/OpenGasHold", "UI/Commands/OpenMineralHold", "UI/Commands/OpenSalvageHold", "UI/Commands/OpenShipHold", "UI/Commands/OpenSmallShipHold", "UI/Commands/OpenMediumShipHold", "UI/Commands/OpenLargeShipHold", "UI/Commands/OpenIndustrialShipHold", "UI/Commands/OpenAmmoHold", "UI/Commands/OpenCommandCenterHold", "UI/PI/Common/OpenPlanetaryCommoditiesHold", "UI/Commands/OpenQuafeBay", "UI/Commands/OpenCorpseBay", "UI/Commands/OpenBoosterBay", "UI/Commands/OpenSubsystemBay", "UI/Commands/OpenMobileDepotHold", "UI/Commands/OpenInfrastructureHold", "UI/Commands/OpenExpeditionHold", "UI/Inventory/ItemActions/Reprocess", "UI/Inventory/ItemActions/SellThisItem", "UI/Inventory/ItemActions/MultiSell", "UI/Inventory/ItemActions/CreateContract", "UI/Inventory/ItemActions/Repackage", "UI/Inventory/ItemActions/GetRepairQuote", "UI/Insurance/InsuranceWindow/Commands/Insure", "UI/Inventory/ItemActions/ViewContents", "UI/Commands/OpenCargoHold", "UI/Commands/ChangeName", "UI/Inventory/NoAdditionalBays", "UI/Inventory/CorporationHangars", "UI/PlexVault/PlexVault", "UI/Inventory/DeliveriesHangar", "UI/Inventory/CorpDeliveries", "UI/Corporations/DeliverItem/CapsuleerDeliveries", "UI/Inventory/AssetSafety/AssetSafetyDeliveries", "UI/Common/Buttons/Close", "/Carbon/UI/Common/Hide", "/Carbon/UI/Common/Show", ...SHIP_HOLDS.map((h) => h.label), CARGO_HOLD.label];
  flow.requestWords(WORDS);
  flow.requestWords([BAY_LOCATION_LABEL, "UI/Inventory/GoalDeliveriesHangar", PVP_FILAMENT_ACTIVATE_LABEL]);
  const word = (label: string, own: string, args: Record<string, string | number> = {}) => {
    const t = $words.templates[label];
    return typeof t === "string" && t !== "" ? plainText(formatTemplate(t, args, { nameOf: () => "" })).trim() : own;
  };

  /** ShipBay controllers' icons (invControllers iconName), by the bays' keys. */
  const BAY_ICON: Record<string, string> = {
    drone: "res:/UI/Texture/WindowIcons/dronebay.png", fighter: "res:/UI/Texture/WindowIcons/dronebay.png", fuel: "res:/UI/Texture/WindowIcons/fuelbay.png",
    ore: "res:/UI/Texture/WindowIcons/orehold.png", asteroid: "res:/UI/Texture/WindowIcons/orehold.png", ice: "res:/UI/Texture/WindowIcons/icehold.png",
    gas: "res:/UI/Texture/WindowIcons/gashold.png",
    // (read natively on a Naglfar's tree entries, 14641: the Ship Maintenance Bay settings.png, the Fleet Hangar fleet.png)
    shipMaintenance: "res:/ui/Texture/WindowIcons/settings.png", fleet: "res:/ui/Texture/WindowIcons/fleet.png",
  };

  onMount(() => {
    if (docked) { void flow.loadInventory().catch(() => {}); return; }
    void flow.loadMiningHolds().catch(() => {});
    if (!$drones.loaded) void flow.loadDrones().catch(() => {});
  });
  const dockedOfficeLocation = $derived(docked ? ($flightState.status?.structureID ?? $flightState.status?.stationID ??
    $stationState.online?.structureID ?? $stationState.online?.stationID ?? null) : null);
  $effect(() => {
    if (dockedOfficeLocation !== null && (showLocationRoots || bayMode === "corpHangar")) void flow.loadCorpHangar().catch(() => {});
  });

  // docked, the active ship is the hangar's row of the inventory's activeShipID (its own name where it has one)
  const dockedShip = $derived.by(() => {
    if (!docked) return null;
    const id = $inventoryState.activeShipID;
    const row = id ? $inventoryState.hangar.rows.find((r) => r.itemID === id) : null;
    if (!id || !row) return null;
    const own = $names.resolved[nameKey("evelocation", id)];
    return { itemID: id, typeID: row.typeID, name: typeof own === "string" && own !== "" ? own : null };
  });
  const ship = $derived(docked ? dockedShip : ($space.snapshot?.ship ?? null));
  // docked, the active ship's own bays (treeData.TreeDataShip.GetChildren): all asked for once, then those the hull has again
  // with each read of the station's inventory, which every move and every change of the ship's items brings
  let activeBays = $state.raw<{ readonly shipID: number; readonly bays: readonly ShipBay[] } | null>(null);
  let activeBaysRead = 0;
  let activeBaysPending = $state(false);
  const spaceHull = $derived(!docked && !containerMode ? ship?.itemID ?? null : null);
  const dockedHull = $derived(docked && !containerMode ? dockedShip?.itemID ?? null : null);
  const cargoRows = $derived($inventoryState.cargo.rows);
  const miningHolds = $derived($mining.holds);
  // A new scene snapshot does not imply a new inventory. Observe the hull,
  // supported bay keys and inventory updates independently of movement.
  const spaceBays = $derived(spaceHull === null ? "" : additionalSpaceBays(
    $fitting.activeShipID === spaceHull ? $fitting.shipAttributes : null, bayMode).join(","));
  $effect(() => {
    const id = spaceHull, keys = spaceBays;
    if (!id || !keys) return;
    void miningHolds;
    let current = true;
    activeBaysPending = true;
    void flow.readShipBays(id, keys.split(",")).then(bays => {
      if (current) activeBays = { shipID: id, bays };
    }).catch(() => {
      if (current) activeBays = null;
    }).finally(() => { if (current) activeBaysPending = false; });
    return () => { current = false; activeBaysPending = false; };
  });
  $effect(() => {
    const shipID = dockedHull;
    if (!shipID) return;
    void cargoRows;
    const held = untrack(() => activeBays?.shipID === shipID ? activeBays.bays : null);
    const keys = held?.filter((bay) => bay.present !== false && bay.key !== "cargo").map((bay) => bay.key) ?? [];
    if (held && !keys.length) return; // a hull with no bay but its cargo
    const read = ++activeBaysRead;
    activeBaysPending = true;
    void flow.readShipBays(shipID, keys).then((bays) => { if (read === activeBaysRead) activeBays = { shipID, bays }; })
      .catch(() => { if (read === activeBaysRead) activeBays = null; })
      .finally(() => { if (read === activeBaysRead) activeBaysPending = false; });
    return () => { activeBaysRead++; activeBaysPending = false; };
  });
  /** A place in the flown ship is judged by the ship opened (store.inventory.openShip), which a hangar ship may be. */
  async function activeShipOpened(...keys: readonly string[]): Promise<void> {
    if (docked && ship && keys.some((key) => placeOf(key).kind === "shipBay")) await flow.openShipBays(ship.itemID);
  }
  // Both inventories observe the active ship's confirmed settings.
  // svelte-ignore state_referenced_locally
  const sharing = flow.shipSharing.state;
  const sharingHull = $derived.by(() => {
    const id = ship?.itemID, status = $flightState.status;
    if (!tree || !id || (status && status.shipID !== id) || !bays.some(b => b.key === "fleet" || b.key === "shipMaintenance")) return null;
    return id;
  });
  const sharingLocation = $derived(docked ? deliveryLocation : $flightState.status?.solarSystemID);
  const shipCfg = $derived(sharingHull && $sharing?.shipID === sharingHull ? $sharing.config : null);
  $effect(() => {
    const id = sharingHull;
    if (!id || !sharingLocation) return;
    void flow.shipSharing.load(id).catch(cause => {
      if (id === sharingHull) moveError = cause instanceof Error ? cause.message : String(cause);
    });
  });
  const ACCESS_KEYS = { fleet: ["FleetHangar_AllowFleetAccess", "FleetHangar_AllowCorpAccess"], shipMaintenance: ["SMB_AllowFleetAccess", "SMB_AllowCorpAccess"] } as const;
  async function toggleAccess(bay: "fleet" | "shipMaintenance", which: 0 | 1): Promise<void> {
    const key = ACCESS_KEYS[bay][which];
    const id = sharingHull, enabled = shipCfg?.[key];
    if (!id || enabled == null || $sharing?.busy) return;
    moveError = "";
    try {
      if (await flow.shipSharing.set(id, key, !enabled)) {
        void playUiEvent(enabled ? "msg_DiodeDeselect_play" : "msg_DiodeClick_play");
      }
    } catch (cause) {
      if (id === sharingHull) moveError = cause instanceof Error ? cause.message : String(cause);
    }
  }
  const typeName = (typeID: number | null) => resolvedName($names.resolved, "type", typeID, "");
  /** The ship's bays the hull has: its cargo (the ship node itself), then the others, the drone bay where it has one. */
  interface Bay { key: string; label: string; items: { itemID: number; typeID: number; quantity: number; singleton: boolean; categoryID: number | null; groupID?: number | null; blueprintCopy?: boolean; volume?: number | null; ownerID?: number }[] | null; hasCapacity?: boolean; capacity: number | null; used: number | null }
  type BayItem = NonNullable<Bay["items"]>[number];
  const JETTISONABLE_FLAGS: ReadonlySet<number> = new Set([5, 134, 136, 143, 149, 182, 135, 181, 185, 188]);
  const droneBayCapacity = $derived(($fitting.shipAttributes?.[283] as number | undefined) ?? null);
  const bays = $derived.by((): Bay[] => {
    const out: Bay[] = [];
    if (containerMode) {
      const c = $inventoryState.container;
      if (c) out.push({ key: "container", label: "", items: c.rows.map((i) => ({ itemID: i.itemID, typeID: i.typeID, quantity: i.quantity < 0 ? 1 : i.quantity, singleton: i.singleton, volume: i.volume, categoryID: i.categoryID, groupID: i.groupID, blueprintCopy: i.blueprintCopy === true })),
        hasCapacity: c.hasCapacity, capacity: c.capacity?.capacity ?? null, used: c.capacity?.used ?? null });
      return out;
    }
    if (docked) {
      // invCtrl.ShipCargo of the active ship, StationItems (the hangar's items) and StationShips (its ships but the active one)
      const map = (rows: readonly BayItem[]) =>
        rows.map((i) => ({ ...i, quantity: i.quantity < 0 ? 1 : i.quantity, blueprintCopy: i.blueprintCopy === true, volume: i.volume ?? null }));
      const inv = $inventoryState;
      const hangar = inv.hangar.rows;
      if (ship) out.push({ key: "cargo", label: "", items: map(inv.cargo.rows), capacity: inv.cargo.capacity?.capacity ?? null, used: inv.cargo.capacity?.used ?? null });
      const own = ship && activeBays?.shipID === ship.itemID ? activeBays.bays.filter((sb) => sb.present === true && sb.key !== "cargo") : [];
      for (const sb of [...own].sort((a, b) => treeRank(a.key) - treeRank(b.key))) {
        const def = SHIP_HOLDS.find((h) => h.bayKey === sb.key);
        out.push({ key: sb.key, label: def ? word(def.label, sb.label) : sb.label, items: sb.items ? map(sb.items) : null, capacity: sb.capacity?.capacity ?? null, used: sb.capacity?.used ?? null });
      }
      out.push({ key: "itemHangar", label: word("UI/Inventory/ItemHangar", "Item hangar"), items: map(hangar.filter((r) => r.categoryID !== 6)), capacity: null, used: null });
      out.push({ key: "shipHangar", label: word("UI/Inventory/ShipHangar", "Ship hangar"), items: map(hangar.filter((r) => r.categoryID === 6 && r.itemID !== inv.activeShipID)), capacity: null, used: null });
      // inventorysvc.GetInvLocationTreeData in a structure: after the item hangar a TreeDataItemHangar of
      // STRUCTURE_DELIVERIES_HANGAR (StructureDeliveriesHangar: DeliveriesHangar, personalDeliveries.png) - IsItemHere: the
      // pilot's own (ownerID == session.charid)
      // inventorysvc: TreeDataAssetSafety after the item hangar where the hangar holds a wrap at flagAssetSafety (the page's
      // safety read, AssetSafetyDeliveries.IsItemHere); hasCapacity False. A wrap shown (AssetSafetyContainer, a
      // StationContainer) is the opened container
      const here = inv.structureID ?? inv.stationID;
      const safe = $safetyDeliveries;
      if (safe && !safe.error && safe.wraps.length && safe.locationID === here && safe.characterID === $stationState.online?.characterID) {
        out.push({ key: "safety", label: word("UI/Inventory/AssetSafety/AssetSafetyDeliveries", "Asset Safety Deliveries"), items: map(safe.wraps.map((w) => w.row)), capacity: null, used: null });
        const oc = inv.container;
        if (oc && safe.wraps.some((w) => w.row.itemID === oc.itemID)) {
          if (oc.safety) {
            for (const division of oc.safety.divisions) {
              if (division.name === null) continue;
              out.push({ key: `wrap:${oc.itemID}:${division.divisionID}`, label: division.name, items: map(division.rows), capacity: null, used: null });
            }
          } else {
            out.push({ key: `wrap:${oc.itemID}`, label: "", items: map(oc.rows), capacity: oc.capacity?.capacity ?? null, used: oc.capacity?.used ?? null });
          }
        }
      }
      if (inv.structureID && inv.deliveries) out.push({ key: "deliveries", label: word("UI/Inventory/DeliveriesHangar", "Deliveries"), items: map(inv.deliveries.rows.filter((r) => r.ownerID === undefined || r.ownerID === $stationState.online?.characterID)), capacity: null, used: null });
      // TreeDataStationCorp (an office here: GetCorpOfficeAtLocation): a StationCorpHangar per division, named by GetDivisionNames
      // TreeDataShip of a hangar ship (invCtrl.ShipCargo(itemID)): the ship read by openShipBays (store.inventory.openShip) -
      // its cargo as hship:<id>, its other bays as hship:<id>:<bay>
      const os = inv.openShip;
      if (os && os.itemID !== inv.activeShipID && os.loaded) for (const sb of os.bays) {
        if (sb.present !== true) continue;
        const def = SHIP_HOLDS.find((h) => h.bayKey === sb.key);
        out.push({ key: sb.key === "cargo" ? `hship:${os.itemID}` : `hship:${os.itemID}:${sb.key}`, label: def ? word(def.label, sb.label) : sb.label, items: sb.items ? map(sb.items) : null, capacity: sb.capacity?.capacity ?? null, used: sb.capacity?.used ?? null });
      }
      if (inv.corp.available && inv.corp.dockedLocationID === dockedOfficeLocation) {
        for (const d of inv.corp.divisions) out.push({
          key: `corp:${d.division}`,
          label: d.division === CORP_PROJECTS_DIVISION ? word("UI/Inventory/GoalDeliveriesHangar", "Projects") : divisionLabel(d.division, d.name),
          items: map(d.rows), capacity: null, used: null,
        });
      }
      // inventorysvc: after the corporation's hangars a TreeDataInv of StationCorpDeliveries where HasCorpDeliveryRoles
      // (Accountant, Junior Accountant or Trader) and of CorporationItemDeliveries (CapsuleerDeliveries) where
      // HasCorpProjectManagerRoles (Director or Project Manager); IsItemHere: the corporation's, here
      const cd = corpDeliveries;
      if (cd && cd.here === here) {
        if (cd.corp) out.push({ key: "corpDeliveries", label: word("UI/Inventory/CorpDeliveries", "Corp Deliveries"), items: map(cd.corp.filter((r) => r.locationID === undefined || r.locationID === here)), capacity: null, used: null });
        if (cd.capsuleer) out.push({ key: "capsuleerDeliveries", label: word("UI/Corporations/DeliverItem/CapsuleerDeliveries", "Capsuleer Deliveries"), items: map(cd.capsuleer.filter((r) => r.locationID === undefined || r.locationID === here)), capacity: null, used: null });
      }
      return out;
    }
    // a temporary location selected in the tree: the opened container's items (store.inventory.container)
    const tc = $inventoryState.container;
    if (current.startsWith("temp:") && tc && tempKey(tc.itemID, tc.sharedBay) === current)
      out.push({ key: current, label: "", items: tc.rows.map((i) => ({ itemID: i.itemID, typeID: i.typeID, quantity: i.quantity < 0 ? 1 : i.quantity, singleton: i.singleton, volume: i.volume, categoryID: i.categoryID, groupID: i.groupID, blueprintCopy: i.blueprintCopy === true })),
        hasCapacity: tc.hasCapacity, capacity: tc.capacity?.capacity ?? null, used: tc.capacity?.used ?? null });
    for (const h of $mining.holds) {
      if (!h.present) continue;
      const def = h.key === "cargo" ? CARGO_HOLD : SHIP_HOLDS.find((d) => d.bayKey === h.key);
      out.push({ key: h.key, label: def ? word(def.label, h.label) : h.label,
        items: h.items?.map((i) => ({ itemID: i.itemID, typeID: i.typeID, quantity: i.quantity < 0 ? 1 : i.quantity, singleton: i.quantity < 0, categoryID: i.categoryID, groupID: i.groupID, blueprintCopy: i.blueprintCopy === true })) ?? null,
        capacity: h.capacity?.capacity ?? null, used: h.capacity?.used ?? null });
    }
    if ((droneBayCapacity ?? 0) > 0 || ($drones.bay?.length ?? 0) > 0) {
      const items = ($drones.bay ?? []).map((d) => ({ itemID: d.itemID, typeID: d.typeID, quantity: d.quantity < 0 ? 1 : d.quantity, singleton: d.quantity < 0, categoryID: 18 }));
      const used = inventoryVolume(items, volumes);
      out.push({ key: "drone", label: word("UI/Ship/DroneBay", "Drone Bay"), items, capacity: droneBayCapacity, used });
    }
    if (spaceHull && spaceBays && activeBays?.shipID === spaceHull) {
      const keys = new Set(spaceBays.split(","));
      for (const sb of activeBays.bays) {
        if (!keys.has(sb.key) || sb.present !== true) continue;
        const def = SHIP_HOLDS.find(h => h.bayKey === sb.key);
        out.push({ key: sb.key, label: def ? word(def.label, sb.label) : sb.label,
          items: sb.items?.map(i => ({ ...i, quantity: i.quantity < 0 ? 1 : i.quantity })) ?? null,
          capacity: sb.capacity?.capacity ?? null, used: sb.capacity?.used ?? null });
      }
    }
    return out.sort((a, b) => treeRank(a.key) - treeRank(b.key));
  });
  /** The active ship node's children: its bays (not the station roots, not a temporary location). */
  const shipBays = $derived(bays.filter((b) => b.key !== "cargo" && b.key !== "itemHangar" && b.key !== "shipHangar" && b.key !== "deliveries" && b.key !== "safety" && !b.key.startsWith("wrap:") && !b.key.startsWith("corp:") && b.key !== "corpDeliveries" && b.key !== "capsuleerDeliveries" && !b.key.startsWith("hship:") && !b.key.startsWith("temp:")));
  let shipsOpen = $state(true);
  // docked, until the station inventory's first read (store.inventory.loaded) the tree and the container are loading
  const dockedLoading = $derived(docked && !$inventoryState.loaded);
  let wheelDue = $state(false);
  $effect(() => {
    if (!dockedLoading) { wheelDue = false; return; }
    const t = setTimeout(() => { wheelDue = true; }, 500);
    return () => clearTimeout(t);
  });
  // TreeDataAssetSafety: not force collapsed; its children the wraps (TreeDataInv ASSET_SAFETY_CONTAINER, named by GetWrapNames),
  // SortData by the label lowercased
  let safetyOpen = $state(true);
  let expandedCorpWrap = $state<number | null>(null);
  const safetyWraps = $derived(($safetyDeliveries?.wraps ?? []).map((w) => ({
    id: w.row.itemID, typeID: w.row.typeID, name: w.name, key: w.name.toLowerCase(),
    corporate: w.row.ownerID === $safetyDeliveries?.corporationID,
  })).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)));
  function pickWrap(id: number): void {
    void playUiEvent("msg_ListEntryClick_play");
    expandedCorpWrap = null;
    current = `wrap:${id}`;
    if ($inventoryState.container?.itemID !== id) void flow.openContainer(id).catch(() => {});
  }
  function toggleCorpWrap(id: number): void {
    expandedCorpWrap = expandedCorpWrap === id ? null : id;
    void playUiEvent(expandedCorpWrap === id ? "ui_expand_play" : "ui_collapse_play");
    if (expandedCorpWrap === id && $inventoryState.container?.itemID !== id) {
      void flow.openContainer(id).catch(() => {});
    }
  }
  function pickSafetyDivision(id: number, division: number): void {
    void playUiEvent("msg_ListEntryClick_play");
    flow.selectSafetyDivision(division);
    current = `wrap:${id}:${division}`;
  }
  /** The hangar ship whose entry is expanded (its bays read by openShipBays: one ship at a time, store.inventory.openShip). */
  let hangarShipOpen = $state<number | null>(null);
  // in TreeDataShip.GetChildren's order
  const hangarShipBays = (id: number) => bays.filter((b) => b.key.startsWith(`hship:${id}:`)).sort((a, b) => treeRank(a.key.split(":")[2] ?? "") - treeRank(b.key.split(":")[2] ?? ""));
  /** A hangar ship's entry chosen: its cargo shown (ShowInvContainer on its ShipCargo), its bays read first. */
  function pickHangarShip(id: number): void {
    void playUiEvent("msg_ListEntryClick_play");
    current = `hship:${id}`;
    if ($inventoryState.openShip?.itemID !== id) void flow.openShipBays(id).catch(() => {});
  }
  /** A hangar ship's bay opened from its menu (OpenShipBay): the ship's entry expanded, the bay shown, its bays read first. */
  function openHangarShipBay(id: number, bayKey: string): void {
    hangarShipOpen = id;
    current = `hship:${id}:${bayKey}`;
    if ($inventoryState.openShip?.itemID !== id) void flow.openShipBays(id).catch(() => {});
  }
  // openFunctions.GetOpenShipBaysMenu's holds after the cargo, in its order: [holdName, label, the label's English]
  const OPEN_BAY_ENTRIES: readonly (readonly [string, string, string])[] = [["ShipDroneBay","UI/Commands/OpenDroneBay","Open Drone Bay"],["ShipFighterBay","UI/Commands/OpenFighterBay","Open Fighter Bay"],["ShipMaintenanceBay","UI/Commands/OpenShipMaintenanceBay","Open Ship Maintenance Bay"],["ShipFleetHangar","UI/Commands/OpenFleetHangar","Open Fleet Hangar"],["ShipFuelBay","UI/Commands/OpenFuelBay","Open Fuel Bay"],["ShipGeneralMiningHold","UI/Commands/OpenGeneralMiningHold","Open Mining Hold"],["ShipGasHold","UI/Commands/OpenGasHold","Open Gas Hold"],["ShipMineralHold","UI/Commands/OpenMineralHold","Open Mineral Hold"],["ShipSalvageHold","UI/Commands/OpenSalvageHold","Open Salvage Hold"],["ShipShipHold","UI/Commands/OpenShipHold","Open Ship Hold"],["ShipSmallShipHold","UI/Commands/OpenSmallShipHold","Open Small Ship Hold"],["ShipMediumShipHold","UI/Commands/OpenMediumShipHold","Open Medium Ship Hold"],["ShipLargeShipHold","UI/Commands/OpenLargeShipHold","Open Large Ship Hold"],["ShipIndustrialShipHold","UI/Commands/OpenIndustrialShipHold","Open Industrial Ship Hold"],["ShipAmmoHold","UI/Commands/OpenAmmoHold","Open Ammo Hold"],["ShipCommandCenterHold","UI/Commands/OpenCommandCenterHold","Open Command Center Hold"],["ShipPlanetaryCommoditiesHold","UI/PI/Common/OpenPlanetaryCommoditiesHold","Open Planetary Commodities Hold"],["ShipQuafeHold","UI/Commands/OpenQuafeBay","Open Quafe Bay"],["ShipCorpseHold","UI/Commands/OpenCorpseBay","Open Corpse Bay"],["ShipBoosterHold","UI/Commands/OpenBoosterBay","Open Booster Bay"],["ShipSubsystemHold","UI/Commands/OpenSubsystemBay","Open Subsystem Bay"],["ShipMobileDepotHold","UI/Commands/OpenMobileDepotHold","Open Mobile Depot Hold"],["ShipColonyResourcesHold","UI/Commands/OpenInfrastructureHold","Open Infrastructure Hold"],["ShipExpeditionHold","UI/Commands/OpenExpeditionHold","Open Expedition Hold"]];
  function toggleHangarShip(id: number): void {
    hangarShipOpen = hangarShipOpen === id ? null : id;
    void playUiEvent(hangarShipOpen === id ? "ui_expand_play" : "ui_collapse_play");
    if (hangarShipOpen === id && $inventoryState.openShip?.itemID !== id) void flow.openShipBays(id).catch(() => {});
  }
  // (an unkeyed each: a keyed one kept the Ship hangar bay it was first drawn with - no ships while the cold inventory read
  // came in, h9469)
  const stationRoots = $derived(["shipHangar", "itemHangar", "deliveries", "safety"].map((k) => bays.find((x) => x.key === k)).filter((x): x is Bay => !!x));
  /** TreeDataShipHangar.GetChildren: the singleton ships (not the active one), SortData - by the label lowercased. */
  const hangarShips = (items: Bay["items"]) => (items ?? []).filter((x) => x.singleton).map((x) => ({ ...x, key: hangarShipLabel(x.itemID, x.typeID).toLowerCase() }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  // TreeDataStationCorp forceCollapsed: the entry starts collapsed
  let corpOpen = $state(false);
  const corpBays = $derived(bays.filter((b) => b.key.startsWith("corp:")));
  /** TreeDataPlexVault: the vault shown (PlayApp's inventoryVaultRequested). */
  const openVault = () => { void playUiEvent("msg_ListEntryClick_play"); dispatchEvent(new CustomEvent("companion:open-plex-vault")); };
  /** TreeDataShip.GetLabel: ShipNameAndType - the ship's own name (else its type's) and its type. */
  const hangarShipLabel = (itemID: number, typeID: number) => { if (!typeName(typeID)) return ""; const own = $names.resolved[nameKey("evelocation", itemID)]; return `${typeof own === "string" && own !== "" ? own : typeName(typeID)} (${typeName(typeID)})`; };
  let volumes = $state<Record<string, number>>({});
  /** TreeDataInv.GetHint: UI/Inventory/ShortcutBrackets of the node's command's shortcut, nothing where it has none. */
  const shortcutHint = (cmd: string): string => { const k = shortcutOf(cmd); return k ? word("UI/Inventory/ShortcutBrackets", `[${k}]`, { shortcut: k }) : ""; };
  /** FmtISKAndRound(v, showFractionsAlways): rounded as RoundISK, with two places always or only where it has a fraction. */
  const iskRound = (v: number, always: boolean): string => {
    const r = Math.round(roundIsk(v) * 100) / 100; // (12,677,700 rounds to 12700000.000000002)
    return `${always ? r.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : Math.round(r).toLocaleString("en-US")} ISK`;
  };
  /** eveformat.volume: two places where a tenth has a fraction, one where the whole has, else none; no grouping. */
  const volText = (v: number): string => {
    const places = Math.abs((10 * v) % 1) > 1e-9 ? 2 : Math.abs(v % 1) > 1e-9 ? 1 : 0;
    const n = v.toLocaleString("en-US", { useGrouping: false, minimumFractionDigits: places, maximumFractionDigits: places });
    return word("UI/Util/VolumeWithUnit", `${n} m³`, { volume: n });
  };
  /**
   * InvItem.LoadTooltipPanel -> InventoryItemTooltip (tooltip/item.py): the name, "<quantity> x <name>" for a stack
   * (UI/Inventory/QuantityAndName); the estimated price (ItemStackEstimatedPrice "Est. <sum> (<unit> per unit)" -
   * the unit with places under 100 ISK - or ItemEstimatedPrice); the volume (volume_from_item include_per_unit:
   * ItemStackVolume "<sum> (<unit> per unit)"). Read through gridcheck: "1,234 x Tritanium", "Est. 2,470 ISK (2.00 ISK
   * per unit)", "12.34 m³ (0.01 m³ per unit)".
   */
  /** The item the pointer is on (its tooltip wanted), until it leaves. */
  let itemTipAt: HTMLElement | null = null;
  function itemTipOff(): void { itemTipAt = null; hideLabelShortcutTooltip(); }
  // Removing a row or closing the inventory from the keyboard skips mouseleave.
  function itemTipOwner(node: HTMLElement, quantity: number) {
    const dismiss = () => {
      if (itemTipAt !== node) return;
      itemTipAt = null;
      hideTooltipWithin(node);
    };
    return {
      update(next: number) { if (next !== quantity) dismiss(); quantity = next; },
      destroy: dismiss,
    };
  }
  // When a drop empties a stack Chromium can enter the row that slides
  // under the old drag origin. Wait for the pointer to actually move here.
  function itemTip(i: BayItem, e: MouseEvent): void {
    const anchor = e.currentTarget as HTMLElement;
    if (e.buttons || itemTipAt === anchor) return;
    itemTipAt = anchor;
    const name = typeName(i.typeID);
    const q = i.quantity;
    const head = q > 1 ? word("UI/Inventory/QuantityAndName", `${q.toLocaleString("en-US")} x ${name}`, { quantity: q, name }) : name;
    const lines: string[] = [];
    const price = prices?.get(i.typeID) ?? null;
    if (price !== null && price !== undefined) {
      const sum = iskRound(price * q, false);
      lines.push(q > 1
        ? word("UI/Inventory/ItemStackEstimatedPrice", `Est. ${sum} (${iskRound(price, price < 100)} per unit)`, { estPrice: sum, estPricePerUnit: iskRound(price, price < 100) })
        : word("UI/Inventory/ItemEstimatedPrice", `Est. ${sum}`, { estPrice: sum }));
    }
    // eveformat.volume_from_item(include_per_unit=True), always the last line: a type whose volume is not known yet is
    // asked for and the tooltip shown once it is (the pointer still on the item)
    const withVolume = (unit: number) => [...lines, q > 1 ? word("UI/Inventory/ItemStackVolume", `${volText(unit * q)} (${volText(unit)} per unit)`, { itemVolume: volText(unit * q), typeVolume: volText(unit) }) : volText(unit)];
    tooltipDue(anchor, () => {
      if (itemTipAt !== anchor) return;
      const unit = inventoryUnitVolume(i, volumes);
      if (unit !== null) { showItemTooltip(anchor, head, withVolume(unit)); return; }
      void flow.typeVolumes([i.typeID], true).then((v) => {
        volumes = { ...volumes, ...v };
        const got = inventoryUnitVolume(i, volumes);
        if (anchor.isConnected && itemTipAt === anchor) showItemTooltip(anchor, head, got === null ? lines : withVolume(got));
      }).catch(() => { if (anchor.isConnected && itemTipAt === anchor) showItemTooltip(anchor, head, lines); });
    });
  }
  $effect(() => {
    const ids = [...new Set(($drones.bay ?? []).map((d) => d.typeID))].filter((t) => volumes[String(t)] === undefined);
    if (ids.length) void flow.typeVolumes(ids, true).then((v) => { volumes = { ...volumes, ...v }; }).catch(() => {});
  });
  $effect(() => {
    const refs: NameRef[] = [];
    if (ship?.typeID) refs.push({ kind: "type", id: ship.typeID });
    // docked, the ships' own names (TreeDataShip.GetLabel: cfg.evelocations) - the active one and the hangar's
    if (docked) { if (ship?.itemID) refs.push({ kind: "evelocation", id: ship.itemID }); for (const b of bays) if (b.key === "shipHangar") for (const i of b.items ?? []) if (i.singleton) refs.push({ kind: "evelocation", id: i.itemID }); }
    for (const t of locations) if (t.typeID) refs.push({ kind: "type", id: t.typeID });
    for (const b of bays) for (const i of b.items ?? []) { refs.push({ kind: "type", id: i.typeID }); refs.push({ kind: "typeGroup", id: i.typeID }); refs.push({ kind: "typeCategory", id: i.typeID }); }
    if (refs.length) flow.requestNames(refs);
  });

  /** The bay shown (the tree's selected node): the one a hold button asked for, else the cargo. */
  // svelte-ignore state_referenced_locally
  let current = $state(containerMode ? "container" : bayMode ?? "cargo");
  $effect(() => {
    if (bayMode !== "corpHangar" || corpBays.some(b => b.key === current)) return;
    current = corpBays[0]?.key ?? "corpHangar";
  });
  // invWindow.history (HistoryBuffer(HISTORY_LENGTH 50)): each container shown is appended - what lay ahead of the place
  // dropped, the same one twice not - and OnBack / OnForward (CmdBack / CmdForward, Mouse 4 / Mouse 5, to the active
  // window) show the one before / after, branchHistory off; one no longer in the tree is stepped over (GoForward again)
  let invRoot: HTMLElement | undefined = $state();
  const history: string[] = [];
  let historyAt = -1;
  let stepping = false;
  // ActiveShipCargo.ProcessActiveShipChanged follows the new ship, including when
  // boarding in a hangar with a separate bay selected on the old hull.
  const treeHull = $derived(tree?.window === "activeShip" ? ship?.itemID ?? null : null);
  $effect(() => {
    if (!treeHull) return;
    current = "cargo";
    treeOpen = true;
    history.length = 0;
    historyAt = -1;
    stepping = false;
  });
  $effect(() => {
    if (tree?.window === "activeShip" && !tree.full && docked && current !== "cargo"
        && !shipBays.some(b => b.key === current)) current = "cargo";
  });
  $effect(() => {
    const now = current;
    if (stepping) { stepping = false; return; }
    if (historyAt >= 0) history.splice(historyAt + 1);
    if (history[history.length - 1] !== now) history.push(now);
    if (history.length > 50) history.shift();
    historyAt = history.length - 1;
  });
  $effect(() => {
    const step = (by: number) => () => {
      if (!invRoot?.closest(".win.focused")) return;
      let to = historyAt + by;
      while (history[to] && (history[to]!.startsWith("temp:")
        ? !locations.some(t => t.inRange && t.key === history[to])
        : tree?.window === "activeShip" && !tree.full && history[to] !== "cargo" && !shipBays.some(b => b.key === history[to]))) to += by;
      if (to < 0 || to >= history.length) return;
      historyAt = to;
      stepping = history[to] !== current;
      const key = history[to]!;
      if (key.startsWith("temp:")) showLocation(key, false);
      else current = key;
    };
    const back = step(-1), forward = step(1);
    addEventListener("companion:cmd-back", back);
    addEventListener("companion:cmd-forward", forward);
    return () => { removeEventListener("companion:cmd-back", back); removeEventListener("companion:cmd-forward", forward); };
  });
  function takeRequest(): void {
    const asked = shipHoldTarget.take();
    if (asked) current = asked.key;
  }
  const requests = shipHoldTarget.requests;
  $effect(() => {
    if (containerMode || bayMode) return;
    void $requests;
    untrack(takeRequest);
  });
  // A secondary window must never silently display or act on the active
  // ship's cargo while the requested hangar is unavailable or loading.
  const bay = $derived(bays.find((b) => b.key === current) ??
    (current.startsWith("temp:") ? { key: current, label: "", items: null, capacity: null, used: null } : null) ??
    (bayMode && bayMode !== "cargo" ? null : bays.find((b) => b.key === "cargo") ?? null));
  // TreeDataInv.GetLabelWithDistance. A bay belongs to the grid tree for as
  // long as the pilot can see it, even before its inventory has been listed.
  let components = $state.raw<SpaceComponents | null>(null);
  onMount(() => {
    if (!docked && tree) void spaceComponents().then(data => { components = data; });
  });
  const tempIDs = $derived($tempInvLocations.map(entry => entry.itemID));
  const rangeTypes = $derived(!tree || docked ? "" : arrayRangeTypes($space.snapshot?.entities ?? [], tempIDs));
  let arrayRanges = $state.raw<ArrayRanges>({});
  $effect(() => {
    const ids = rangeTypes;
    arrayRanges = {};
    if (!ids) return;
    let current = true;
    void flow.typeAttributes(ids.split(",").map(Number), [680, 715]).then(ranges => {
      if (current) arrayRanges = ranges;
    }).catch(() => {});
    return () => { current = false; };
  });
  const locations = $derived(!tree || docked ? [] :
    gridInventory($space.snapshot?.entities ?? [], components ?? spaceComponentsNow(), $stationState.online?.characterID ?? null, tempIDs, arrayRanges)
      .filter(entry => tree?.full || entry.removable)
      .flatMap(({ entity: e, surface, inRange, removable }) => {
        const id = e.itemID;
        const name = e.name || typeName(e.typeID ?? 0) || "";
        const entries = removable ? $tempInvLocations.filter(t => t.itemID === id) : [{ itemID: id, key: tempKey(id), sharedBay: undefined }];
        return entries.map(({ key, sharedBay }) => {
          const fleet = sharedBay?.kind === "fleet";
          const icon = fleet ? clientTexture("res:/ui/Texture/WindowIcons/fleet.png")
            : sharedBay ? clientTexture("res:/ui/Texture/WindowIcons/settings.png")
            : !removable ? clientTexture("res:/UI/Texture/WindowIcons/itemHangar.png")
            : e.kind === "container" ? clientTexture("res:/UI/Texture/Shared/Brackets/containerCargo_20x20.png")
            : bracketIcon({ typeID: e.typeID, groupID: e.groupID, categoryID: e.categoryID }) ?? clientTexture("res:/UI/Texture/WindowIcons/cargo.png");
          const label = sharedBay && sharedBayName(sharedBay, typeName(e.typeID ?? 0) || name, $words.templates);
          return { id, key, typeID: e.typeID ?? 0, sharedBay, label, name: label?.title ?? name,
            dist: surface === null ? "" : fmtDist(surface, 1), icon, inRange, removable };
        });
      }));
  function showLocation(key: string, separate: boolean): void {
    const entry = locations.find(t => t.key === key);
    if (!tree || !entry?.inRange) return;
    moveError = "";
    const target = separate ? "secondary" : tree.window;
    const shown = entry.sharedBay ? flow.openSharedBay(entry.sharedBay, target) : flow.showInventoryContainer(entry.id, target);
    void shown.catch(cause => { moveError = cause instanceof Error ? cause.message : String(cause); });
  }
  /** TreeViewEntry.GetMenu adds Open in new window in range. Only temporary locations offer Close. */
  function locationMenu(t: { id: number; key: string; inRange: boolean; removable: boolean }, e: MouseEvent): void {
    e.preventDefault();
    e.stopPropagation();
    const tail: ({ label: string; run: () => void } | null)[] = [];
    if (t.inRange) tail.push({ label: word("UI/Inventory/OpenInNewWindow", "Open in new window (SHIFT+Click)"), run: () => showLocation(t.key, true) });
    if (t.removable) tail.push(null, { label: word("UI/Common/Buttons/Close", "Close"), run: () => removeTemp(t.key) });
    dispatchEvent(new CustomEvent("companion:open-space-menu", { detail: { itemID: t.id, x: e.clientX, y: e.clientY, tail } }));
  }
  /**
   * TreeDataInv.GetMenu on the ship's own entries (read through gridcheck on the client's): the cargo hold's controller
   * (ShipCargo.GetMenu) gives the active ship's space menu in space (GetMenuFromItemIDTypeID); a bay's (BaseShipBay,
   * BaseInvContainer.GetMenu) the ship's item menu (InvItemMenu) - Show Info, the market and assets entries, Compare.
   */
  function cargoNodeMenu(e: MouseEvent): void {
    e.preventDefault();
    e.stopPropagation();
    if (!ship) return;
    const entry = { label: word("UI/Inventory/OpenInNewWindow", "Open in new window (SHIFT+Click)"),
      run: () => openBayInNewWindow("cargo", word("UI/Neocom/ActiveShipCargoBtn", "Active ship")) };
    if (docked) { menu.open(e.clientX, e.clientY, [entry]); return; }
    dispatchEvent(new CustomEvent("companion:open-space-menu", { detail: { itemID: ship.itemID, x: e.clientX, y: e.clientY,
      tail: [], beforeLogoff: [entry] } }));
  }
  function bayNodeMenu(e: MouseEvent, key: string, label: string): void {
    e.preventDefault();
    e.stopPropagation();
    if (!ship || ship.typeID === null) return;
    const typeID = ship.typeID, itemID = ship.itemID;
    menu.open(e.clientX, e.clientY, [
      // OfferSimulateShipFitting (the pilot's own ship): UI/Fitting/FittingWindow/SimulateShipFitting, GhostFitShip
      { label: word("UI/Fitting/FittingWindow/SimulateShipFitting", "Simulate Fit"), run: () => void flow.simulateShip().then(() => { dispatchEvent(new CustomEvent("companion:open-fitting")); }).catch(() => {}) },
      null,
      // (SHOWINFOGROUP's badge, info.png on circleBG: drawn by the client here too - g336b, its menu backgrounds read)
      { label: word(MENU.info, "Show Info"), info: true, run: () => showInfo({ kind: "type", typeID, itemID: itemID ?? undefined }) },
      null,
      { label: word(MENU.market, "View Market Details"), path: MENU.market, run: () => showMarketDetails(typeID) },
      { label: word(MENU.buy, "Buy This Type"), run: () => buyMarketType(typeID) },
      { label: word(MENU.contracts, "Find in Contracts"), run: () => findInContracts(typeID) },
      { label: word(MENU.assets, "Find Personal Assets"), run: () => findInPersonalAssets(typeName(typeID)) },
      { label: word(MENU.quickbar, "Add to Market Quickbar"), run: () => { changeQuickbar((q) => addType(q, typeID)); } },
      null,
      { label: word(MENU.compare, "Compare"), run: () => typeCompareTarget.ask([{ typeID, itemID }]) },
      // TreeDataInv.GetMenu: Open in new window (SHIFT+Click) after the controller's entries, in Compare's group (no
      // line between: read through gridcheck on the live client's Drone Bay / Fuel Bay / Mining Hold entries)
      { label: word("UI/Inventory/OpenInNewWindow", "Open in new window (SHIFT+Click)"), run: () => openBayInNewWindow(key, label) },
    ]);
  }
  /** TreeDataInv.OpenNewWindow on a ship bay: an inventory window of its own, captioned with the bay's name (PlayApp's). */
  // invWindow.OnTreeViewClick / OnTreeViewMouseEnter / OnTreeViewMouseExit: an entry of an object in space (the ship, a
  // container) selected in space on a click, its mouse-over state on while the mouse is over the entry
  function spaceSelect(itemID: number | null): void { if (itemID === null) return; dispatchEvent(new CustomEvent("companion:select-space-item", { detail: { itemID } })); }
  function spaceHover(itemID: number | null, on: boolean): void { if (itemID === null) return; dispatchEvent(new CustomEvent("companion:hover-space-item", { detail: { itemID, on } })); }

  function openBayInNewWindow(key: string, label: string): void {
    if (bayMode === key) { current = key; return; }
    dispatchEvent(new CustomEvent("companion:open-bay-window", { detail: { key, title: label } }));
  }
  function removeTemp(key: string): void {
    removeTempInvLocation(key);
    if (current === key) current = "cargo";
  }
  // Each tree owns its selection, but the store holds one opened grid inventory.
  // A read handed off to another window is closed only by its new owner.
  function releaseTree(): void {
    const shown = getStore(treeShownContainer);
    if (!shown || shown.window !== tree?.window) return;
    treeShownContainer.set(null);
    const open = getStore(inventoryState).container;
    if (open && tempKey(open.itemID, open.sharedBay) === shown.key) void flow.openContainer(null).catch(() => {});
  }
  $effect(() => {
    if (tree?.window === "activeShip" && $treeShownContainer?.window === "activeShip")
      current = $treeShownContainer.key;
  });
  $effect(() => {
    if (!tree || docked) return;
    if (!current.startsWith("temp:")) { untrack(releaseTree); return; }
    if ($treeShownContainer?.window !== tree.window || $treeShownContainer.key !== current ||
        !locations.some(t => t.key === current)) current = "cargo";
  });
  onMount(() => () => {
    if (!docked && current.startsWith("temp:")) releaseTree();
  });
  let treeOpen = $state(true);

  // the quick filter, the sidebar and compact mode shared with the window's header (InventoryWindowActions)
  const { filter: filterSig, sidebar: sidebarSig, compact: compactSig, viewMode: viewModeSig } = untrack(() =>
    controls ?? (containerMode ? inventoryControls("spaceContainer") : primaryControls));
  const hasTree = $derived(!!tree && $sidebarSig);
  const preferencesKey = untrack(() => bayMode ? `bay:${bayMode}` : containerMode ? "spaceContainer" : "activeShipCargo");
  const filter = $derived($filterSig);
  // Container.SetInvCont: another container shown clears the quick filter unless keep_inv_quick_filter_setting
  let shownBay: string | null = null;
  $effect(() => {
    const now = current;
    untrack(() => { if (shownBay !== null && now !== shownBay && !invKeepFilter.get()) filterSig.set(""); shownBay = now; });
  });
  const KEPT = "companion.ui.inventory." + preferencesKey;
  const kept = (() => { try { return JSON.parse(localStorage.getItem(KEPT) ?? "{}") as { viewMode?: string; sortBy?: string; sortDir?: number; column?: number | null; reversed?: boolean }; } catch { return {}; } })();
  /** The scroll's own sort (scroll.ChangeSortBy: the column clicked again turns about, another starts ascending; scrollsortby_). */
  let column = $state<number | null>(typeof kept.column === "number" ? kept.column : null);
  let reversed = $state<boolean>(kept.reversed === true);
  function sortByColumn(k: number): void {
    reversed = column === k ? !reversed : false;
    column = k;
  }
  /** containerViewMode_<name> and the icons' sort (sortIconsBy, sortIconsDir), kept as the client keeps them. */
  let viewMode = $state<"icons" | "details" | "list">((["icons", "details", "list"].includes(kept.viewMode ?? "") ? kept.viewMode : "icons") as "icons" | "details" | "list");
  let sortBy = $state<string>(kept.sortBy ?? "name");
  let sortDir = $state<number>(kept.sortDir ?? 0);
  const vm = $derived(VIEW_MODES.find((v) => v[0] === viewMode)!);
  // the compact menu's View Mode radios: the window's mode told to them, and theirs taken
  $effect(() => { viewModeSig.set(viewMode); });
  $effect(() => { const picked = $viewModeSig; if (picked && picked !== untrack(() => viewMode)) viewMode = picked; });
  $effect(() => { try { localStorage.setItem(KEPT, JSON.stringify({ viewMode, sortBy, sortDir, column, reversed })); } catch { /* lasts the page */ } });
  const groupName = (typeID: number) => resolvedName($names.resolved, "typeGroup", typeID, "");
  const categoryName = (typeID: number) => resolvedName($names.resolved, "typeCategory", typeID, "");
  const shown = $derived.by(() => {
    const list = (bay?.items ?? []).filter((i) => (!filter.trim() || typeName(i.typeID).toLowerCase().includes(filter.trim().toLowerCase())) && passesFilters(i));
    const key = (i: (typeof list)[number]): string | number => sortBy === "qty" ? i.quantity : sortBy === "type" ? `${groupName(i.typeID)}\u0000${typeName(i.typeID)}`
      : sortBy === "estPrice" ? (prices?.get(i.typeID) ?? 0) * i.quantity : typeName(i.typeID).toLowerCase();
    const cmp = (x: string | number, y: string | number) => typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
    if (viewMode !== "icons" && column !== null) {
      // the columns' own values, in GetInvItemDefaultHeaders' order
      const col = (i: (typeof list)[number]): string | number => {
        const fa = facts[i.typeID];
        switch (column) {
          case 1: return i.quantity;
          case 2: return groupName(i.typeID).toLowerCase();
          case 3: return categoryName(i.typeID).toLowerCase();
          case 6: return (inventoryUnitVolume(i, volumes) ?? 0) * i.quantity;
          case 7: return fa?.meta ?? -1;
          case 8: return fa?.tech ?? -1;
          case 9: return (prices?.get(i.typeID) ?? 0) * i.quantity;
          default: return typeName(i.typeID).toLowerCase();
        }
      };
      const byColumn = [...list].sort((a, b) => cmp(col(a), col(b)) || cmp(typeName(a.typeID), typeName(b.typeID)));
      return reversed ? byColumn.reverse() : byColumn;
    }
    const sorted = [...list].sort((a, b) => cmp(key(a), key(b)));
    return sortDir ? sorted.reverse() : sorted;
  });
  // the details columns' facts: volume (evetypes) and meta and tech levels (typeFacts)
  let facts = $state<Record<number, { meta: number | null; tech: number | null; loaded?: boolean; col?: TypeColumnFacts }>>({});
  $effect(() => {
    if (viewMode === "icons") return;
    const missing = [...new Set((bay?.items ?? []).map((i) => i.typeID))].filter((t) => !facts[t]);
    if (!missing.length) return;
    for (const t of missing) facts[t] = { meta: null, tech: null };
    void Promise.all([flow.typeVolumes(missing, true).catch(() => ({} as Record<string, number>)), flow.typeFacts(missing).catch(() => null),
      flow.typeColumnFacts(missing).catch(() => ({} as Readonly<Record<number, TypeColumnFacts>>))]).then(([v, m, c]) => {
      volumes = { ...volumes, ...v };
      const next = { ...facts };
      for (const t of missing) next[t] = { meta: m?.get(t)?.metaLevel ?? null, tech: m?.get(t)?.techLevel ?? null, loaded: !!m?.has(t), col: c[t] };
      facts = next;
    });
  });
  // InvItem.LoadTechLevelIcon: each type's meta group, in every view (uix.GetTechLevelIcon at the entry's top left)
  let metaGroups = $state<Record<number, number | null>>({});
  $effect(() => {
    const missing = [...new Set((bay?.items ?? []).map((i) => i.typeID))].filter((t) => !(t in untrack(() => metaGroups)));
    if (!missing.length) return;
    untrack(() => { for (const t of missing) metaGroups[t] = null; });
    void flow.typeFacts(missing).then((m) => { const next = { ...metaGroups }; for (const t of missing) next[t] = m?.get(t)?.metaGroupID ?? null; metaGroups = next; }).catch(() => {});
  });
  const filtered = $derived((bay?.items?.length ?? 0) - shown.length);

  // typeHelpers.GetAveragePrice: the cfg's average prices
  let prices = $state<ReadonlyMap<number, number | null> | null>(null);
  onMount(() => { void flow.cfgAveragePrices().then((p) => (prices = p)).catch(() => {}); });
  // InvFilters (invFilters.py): the pilot's item filters (itemFilter.GetFilters: the character's setting, the client's
  // GetDefaultFilters where none is kept, by name), each a FilterEntry checkbox; the checked ones narrow the items one
  // after another (Container.FilterItems: FilterSvc.FilterItems for each active filter)
  let savedFilters = $state<readonly InventoryFilter[] | null>(null);
  onMount(() => { void flow.readCharacterSetting(INVENTORY_FILTERS_SETTING).then((t) => { savedFilters = t === null ? null : readInventoryFilters(t); }).catch(() => {}); });
  const itemFilters = $derived([...(savedFilters ?? DEFAULT_INVENTORY_FILTERS.map(([key, own, match, conditions]) => [word(key, own), match, conditions] as InventoryFilter))]
    .sort((a, b) => a[0].toLowerCase().localeCompare(b[0].toLowerCase())));
  let checkedFilters = $state<readonly string[]>([]);
  // ExpandFilters / CollapseFilters, kept per window (invFiltersExpanded_<windowID>), collapsed where nothing is kept
  // svelte-ignore state_referenced_locally
  const FILTERS_OPEN_KEY = `companion.ui.invFiltersExpanded.${bayMode ?? (containerMode ? "container" : "ActiveShipCargo")}`;
  let filtersOpen = $state((() => { try { return localStorage.getItem(FILTERS_OPEN_KEY) === "1"; } catch { return false; } })());
  // DragResizeCont (invFilters: TOBOTTOM, dragArea 8 above it): expanded, the area's height kept per window
  // (invFiltersHeight_<windowID>, 150 where none is kept), between minSize 100 and maxSize half the tree's height; the
  // drag area moves its top edge
  // svelte-ignore state_referenced_locally
  const FILTERS_HEIGHT_KEY = FILTERS_OPEN_KEY.replace("invFiltersExpanded", "invFiltersHeight");
  let filtersHeight = $state((() => { try { const v = Number(localStorage.getItem(FILTERS_HEIGHT_KEY)); return v > 0 ? v : 150; } catch { return 150; } })());
  // DragResizeCont stores the width including its eight-pixel handle. A
  // temporarily narrower window must not replace the width the pilot picked.
  const treeKey = untrack(() => "companion.ui.invTreeViewWidth." + (bayMode === "cargo" ? "ActiveShipCargo" : docked ? "InventoryStation" : "InventorySpace"));
  const searchKey = "companion.ui.searchDividerCont";
  const loadWidth = (key: string, initial: number) => {
    try {
      const v = Number(localStorage.getItem(key));
      if (Number.isFinite(v) && v > 0) return v;
    } catch { /* this visit */ }
    return initial;
  };
  let treeSize = $state(loadWidth(treeKey, 160));
  let searchSize = $state(loadWidth(searchKey, 150));
  let inventoryWidth = $state(0), filterPaneWidth = $state(0);
  // Reserve the actions and minimum quick filter width when the whole window shrinks.
  const treeMax = $derived(Math.max(45, (inventoryWidth || 560) - ($compactSig ? 110 : 218)));
  const searchMax = $derived(Math.max(128, Math.floor((filterPaneWidth || 320) * 0.9)));
  const treeWidth = $derived(Math.max(45, Math.min(treeMax, treeSize)));
  const searchWidth = $derived(Math.max(128, Math.min(searchMax, searchSize)));
  function changeDivider(tree: boolean, next: number, save: boolean) {
    const size = Math.round(tree ? Math.max(45, Math.min(treeMax, next)) : Math.max(128, Math.min(searchMax, next)));
    if (tree) treeSize = size; else searchSize = size;
    if (save) try { localStorage.setItem(tree ? treeKey : searchKey, String(size)); } catch { /* this visit */ }
  }
  function dragDivider(e: PointerEvent, tree: boolean) {
    if (e.button !== 0 || !e.isPrimary) return;
    const initial = tree ? treeWidth : searchWidth;
    dragWindowEdge(e, dx => changeDivider(tree, initial + (tree ? dx : -dx), false),
      () => changeDivider(tree, tree ? treeWidth : searchWidth, true));
  }
  function stepDivider(e: KeyboardEvent, tree: boolean) {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.stopPropagation();
    e.preventDefault();
    const delta = e.key === "ArrowRight" ? 8 : -8;
    changeDivider(tree, tree ? treeWidth + delta : searchWidth - delta, true);
  }
  let treeEl: HTMLElement | undefined = $state();
  const clampFilters = (h: number) => Math.max(100, Math.min(Math.max(100, (treeEl?.clientHeight ?? 400) * 0.5), h));
  function startFiltersDrag(e: PointerEvent): void {
    if (!filtersOpen) return;
    e.preventDefault();
    e.stopPropagation();
    const y0 = e.clientY, h0 = clampFilters(filtersHeight);
    const move = (ev: PointerEvent) => { filtersHeight = clampFilters(h0 + (y0 - ev.clientY)); };
    const up = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      try { localStorage.setItem(FILTERS_HEIGHT_KEY, String(Math.round(filtersHeight))); } catch { /* this visit */ }
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  }
  function toggleFiltersOpen(): void { filtersOpen = !filtersOpen; try { localStorage.setItem(FILTERS_OPEN_KEY, filtersOpen ? "1" : "0"); } catch { /* this visit */ } }
  function setFilterChecked(name: string, on: boolean): void { checkedFilters = on ? [...checkedFilters.filter((n) => n !== name), name] : checkedFilters.filter((n) => n !== name); }
  // FilterSvc.SetTempFilter: the open FilterCreationWindow's filter, applied to the items too (ApplyTempFilter) until it closes;
  // OnInvFiltersChanged: the filters read again after a save
  let tempFilter = $state<InventoryFilter | null>(null);
  const activeFilters = $derived([...itemFilters.filter((f) => checkedFilters.includes(f[0])), ...(tempFilter ? [tempFilter] : [])]);
  // FilterEntry.GetMenu: Edit (the filter in FilterCreationWindow - PlayApp opens it on companion:open-filter-window) and Remove (FilterSvc.RemoveFilter: the
  // RemoveFilterPrompt question, then every filter but it kept - PersistFilters)
  function filterMenu(e: MouseEvent, name: string): void {
    e.preventDefault();
    e.stopPropagation();
    const f = itemFilters.find((x) => x[0] === name) ?? null;
    menu.open(e.clientX, e.clientY, [
      { label: word("UI/Inventory/Filters/Edit", "Edit"), run: () => { dispatchEvent(new CustomEvent("companion:open-filter-window", { detail: { filter: f } })); } },
      { label: word("UI/Commands/Remove", "Remove"), run: () => void removeFilter(name) },
    ]);
  }
  $effect(() => {
    const temp = (e: Event) => { tempFilter = (e as CustomEvent<{ filter: InventoryFilter | null }>).detail?.filter ?? null; };
    const changed = () => { void flow.readCharacterSetting(INVENTORY_FILTERS_SETTING).then((t) => { savedFilters = t === null ? null : readInventoryFilters(t); }).catch(() => {}); };
    addEventListener("companion:inventory-temp-filter", temp);
    addEventListener("companion:inventory-filters-changed", changed);
    return () => { removeEventListener("companion:inventory-temp-filter", temp); removeEventListener("companion:inventory-filters-changed", changed); };
  });
  async function removeFilter(name: string): Promise<void> {
    if (!(await flow.askClientDialogWith("RemoveFilterPrompt", {}, "Are you sure you want to remove this filter?"))) return;
    const next = itemFilters.filter((f) => f[0].toLowerCase() !== name.toLowerCase());
    await flow.saveCharacterSetting(INVENTORY_FILTERS_SETTING, writeInventoryFilters(next));
    savedFilters = next;
    checkedFilters = checkedFilters.filter((n) => n !== name);
  }
  // what the active filters ask of the items' types: the group and category (the type's record) and FilterSvc.GetValue's
  // dogma and meta facts (TYPE_FILTER_FIELDS); the price is the average price the window shows
  let filterMeta = $state<ReadonlyMap<number, { groupID: number | null; categoryID: number | null }>>(new Map());
  let filterTypeFacts = $state<ReadonlyMap<number, InventoryFilterFacts>>(new Map());
  $effect(() => {
    if (!activeFilters.length) return;
    const ids = [...new Set((bay?.items ?? []).map((i) => i.typeID))].filter((t) => !untrack(() => filterMeta).has(t));
    if (!ids.length) return;
    void getTypeMeta(ids, flow.requestOptions()).then((m) => {
      const next = new Map(filterMeta);
      for (const t of ids) { const x = m.types.get(t); next.set(t, { groupID: x?.groupID ?? null, categoryID: x?.categoryID ?? null }); }
      filterMeta = next;
    }).catch(() => {});
  });
  const typeFilterFields = $derived([...new Set(activeFilters.flatMap(([, , c]) => c.map(([f]) => f)))].filter((f) => TYPE_FILTER_FIELDS.has(f)).sort((a, b) => a - b).join(","));
  $effect(() => {
    const fields = typeFilterFields;
    const ids = [...new Set((bay?.items ?? []).map((i) => i.typeID))];
    if (!fields || !ids.length) return;
    let live = true;
    void loadInventoryFilterFacts(ids, new Set(fields.split(",").map(Number)), flow.requestOptions()).then((f) => { if (live) filterTypeFacts = f; }).catch(() => {});
    return () => { live = false; };
  });
  function passesFilters(i: { itemID: number; typeID: number; quantity: number; singleton: boolean; categoryID: number | null }): boolean {
    if (!activeFilters.length) return true;
    const meta = filterMeta.get(i.typeID);
    const row = { itemID: i.itemID, typeID: i.typeID, quantity: i.quantity, singleton: i.singleton,
      categoryID: i.categoryID ?? meta?.categoryID ?? null, groupID: meta?.groupID ?? null } as unknown as Parameters<typeof matchInventoryFilter>[0];
    const price = prices?.get(i.typeID);
    const facts: InventoryFilterFacts = { ...filterTypeFacts.get(i.typeID), [FILTER_FIELD.price]: price == null ? null : roundInventoryFilterPrice(price) };
    const name = typeName(i.typeID);
    return activeFilters.every((f) => matchInventoryFilter(row, name, f, facts) !== false);
  }
  // invWindow._UpdateSelectedItems: with a selection, the price label the selected items' (UpdateIskPriceLabel(items)) and the
  // gauge's secondary fill and "(<volume>) " their volume (SetSecondaryVolume); else every item's price
  const selectedItems = $derived(visibleSelection(shown, selected));
  const isk = $derived((selectedItems.length ? selectedItems : shown).reduce((n, i) => n + (prices?.get(i.typeID) ?? 0) * i.quantity, 0));
  $effect(() => {
    const ids = [...new Set(selectedItems.map((i) => i.typeID))].filter((t) => volumes[String(t)] === undefined);
    if (ids.length) void flow.typeVolumes(ids, true).then((v) => { volumes = { ...volumes, ...v }; }).catch(() => {});
  });
  const secondaryVolume = $derived(inventoryVolume(selectedItems, volumes));
  const secondaryFill = $derived(bay && bay.capacity ? Math.min(1, secondaryVolume / bay.capacity) : 0);

  /** InvContCapacityGauge: "<used>/<capacity> m³" over its fill. */
  const fmt1 = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  // UI/Inventory/ContainerQuantityAndCapacity formats by the value's Python type (read through gridcheck): an int with no
  // decimals, a float with one - an empty container's used volume is the int 0 (no items summed), so it reads 0/625.0 m3
  const fill = $derived(bay && bay.capacity ? Math.min(1, (bay.used ?? 0) / bay.capacity) : 0);
  // (empty until the type's name is known - never "()")
  const shipLabel = $derived(ship && typeName(ship.typeID) ? `${ship.name ?? typeName(ship.typeID)} (${typeName(ship.typeID)})` : "");

  /** The items selected (the scroll's selection: a click alone, Ctrl toggling, Shift the run from the last clicked). */
  let selected = $state<number[]>([]);
  let lastClicked: number | null = null;
  $effect(() => { void current; selected = []; lastClicked = null; });
  $effect(() => {
    if (selectedItems.length !== selected.length) selected = selectedItems.map(i => i.itemID);
    if (lastClicked !== null && !shown.some(i => i.itemID === lastClicked)) lastClicked = null;
  });
  // Inventory.IsOpenByWindowClass (no new item badged while one is open); OnInventoryContainerShown(current, previous) /
  // OnInventoryClosed: the cargo marked seen once the window shows another place after it, or closes on it
  onMount(() => { inventoryWindowsOpen.update((n) => n + 1); return () => { inventoryWindowsOpen.update((n) => n - 1); if (untrack(() => current) === "cargo" && !containerMode) markCargoSeen(); }; });
  let shownBefore = untrack(() => current);
  $effect(() => { const now = current; untrack(() => { if (shownBefore === "cargo" && now !== "cargo" && !containerMode) markCargoSeen(); shownBefore = now; }); });
  // InvItem.Select -> MarkAsSeen: an unseen item selected loses its tag
  $effect(() => { const sel = selected; if (current === "cargo") untrack(() => { for (const id of sel) markItemSeen(id); }); });
  // invCont.SelectAll (commandSvc.OnCtrlA to the focused container: scroll.SelectAll - every item shown) and Home / End
  // (Scroll.OnHome / OnEnd) on the items once one is clicked
  function clickItem(id: number, e: MouseEvent): void {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).closest<HTMLElement>(".items")?.focus({ preventScroll: true });
    const order = shown.map((i) => i.itemID);
    if (e.ctrlKey && !e.shiftKey) selected = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
    else if (e.shiftKey && lastClicked !== null && order.includes(lastClicked)) {
      const [a, b] = [order.indexOf(lastClicked), order.indexOf(id)].sort((x, y) => x - y);
      selected = e.ctrlKey ? [...new Set([...selected, ...order.slice(a!, b! + 1)])] : order.slice(a!, b! + 1);
    } else selected = [id];
    if (!e.shiftKey) lastClicked = id;
  }
  /**
   * Scroll.OnUp / OnDown (BrowseNodes, ActivateIdx) in the details and list views, whose scroll nodes are the items:
   * nothing selected - the last / first; else past the selection (its last going down, its first going up; with Shift
   * the end away from the last clicked, the range from there), past either end nothing; brought into view. Not in the
   * icon view, where the scroll's nodes are rows of icons (container.py RefreshView, Row with internalNodes).
   */
  function browseItems(up: boolean, shift: boolean, list: HTMLElement): void {
    if (viewMode === "icons") return;
    const order = shown.map((i) => i.itemID);
    if (!order.length) return;
    const sel = order.map((id, i) => (selected.includes(id) ? i : -1)).filter((i) => i >= 0);
    const lastAt = lastClicked === null ? -1 : order.indexOf(lastClicked);
    let idx: number;
    if (!sel.length) idx = up ? order.length - 1 : 0;
    else if (shift && lastAt >= 0) idx = (sel[0]! < lastAt ? sel[0]! : sel[sel.length - 1]!) + (up ? -1 : 1);
    else idx = (sel.length > 1 ? sel[up ? 0 : sel.length - 1]! : sel[0]!) + (up ? -1 : 1);
    if (idx < 0 || idx >= order.length) return;
    if (shift && sel.length && lastAt >= 0) selected = order.slice(Math.min(lastAt, idx), Math.max(lastAt, idx) + 1);
    else { selected = [order[idx]!]; lastClicked = order[idx]!; }
    const id = order[idx]!;
    void id; requestAnimationFrame(() => list.querySelectorAll<HTMLElement>("[draggable='true']")[idx]?.scrollIntoView({ block: "nearest" }));
  }
  /** A bay's place for the moves (invCtrl: the cargo, or the ship bay by its flag). */
  /** IsLootable: a can or a wreck in space (a deployable's cargo bay has no Loot All). */
  /**
   * invCtrl.ItemFloatingCargo / ItemWreck LootAll: every item into the active ship's cargo hold (ShipCargo().AddItems -
   * the cargo hold, no specialised hold), then the ui_notify_mission_rewards_play sound; a stack with too little room
   * is the move's own refusal (invControllers._AddItem).
   */
  function lootAllIntoCargo(): void {
    const c = $inventoryState.container;
    if (!c || !c.rows.length) return;
    const ids = c.rows.map((r) => r.itemID);
    void act(async () => {
      await flow.transferItems(ids, placeOf("container"), placeOf("cargo"), null);
      void playUiEvent("ui_notify_mission_rewards_play");
    });
  }
  const lootable = $derived.by(() => { const id = $inventoryState.container?.itemID; const e = id ? $space.snapshot?.entities.find((x) => x.itemID === id) : null; return e?.kind === "wreck" || e?.kind === "container"; });
  function placeOf(key: string): InventoryPlace {
    if (key.startsWith("hship:")) {
      const [, id, bay] = key.split(":");
      return { kind: "hangarShip", shipID: Number(id), ...(bay ? { bay } : {}) };
    }
    if (key.startsWith("wrap:")) return { kind: "container", itemID: Number(key.split(":")[1]) };
    if (key === "deliveries") return { kind: "deliveries" };
    if (key.startsWith("corp:")) return { kind: "corp", division: Number(key.slice(5)) };
    if (key === "itemHangar" || key === "shipHangar") return { kind: "hangar" };
    if (key === "cargo") return { kind: "cargo" };
    if (key === "container" || key.startsWith("temp:")) {
      const entry = key === "container" ? store.inventory.get().container : locations.find(t => t.key === key);
      return { kind: "container", itemID: key === "container" ? store.inventory.get().container?.itemID ?? 0 : Number(key.split(":")[1]),
        ...(entry?.sharedBay ? { sharedBay: entry.sharedBay } : {}) };
    }
    return { kind: "shipBay", bay: key };
  }
  /**
   * The drag (InvItem.GetDragData: the selected items where the dragged one is among them) and its drop on a bay in the
   * tree (TreeViewEntryInventory.OnDropData: the items moved into that bay's inventory, invCtrl.AddItems).
   */
  // (the drag is the module's: see the module script)
  let dropKey = $state<string | null>(null);
  let moveError = $state("");
  function dragStart(id: number, e: DragEvent): void {
    if (!e.dataTransfer) return;
    itemTipOff();
    const item = shown.find(i => i.itemID === id);
    if (!item) { e.preventDefault(); return; }
    const rows = selected.includes(id) ? selectedItems : [item];
    const { ids, source, stacks } = windowDrag.start(e.dataTransfer, current, placeOf(current), rows);
    const types = [...new Set(stacks.map(x => x.typeID))].filter(t => volumes[String(t)] === undefined);
    if (types.length) void flow.typeVolumes(types, true).then(v => { volumes = { ...volumes, ...v }; }).catch(() => {});
    e.dataTransfer.setData("text/plain", ids.join(","));
    e.dataTransfer.setData(MARKET_ITEM_DRAG_MIME, JSON.stringify(stacks.map(({ typeID }) => ({ typeID }))));
    void activeShipOpened(current).catch(() => {});
    e.dataTransfer.setData(DRAG_MIME, encodeDrag({ kind: "inventoryItem", itemID: id, typeID: item.typeID, itemIDs: ids, from: source }));
  }
  function rackDestination(key: string) {
    if (docked || !ship) return null;
    if (key === "container" || key.startsWith("temp:")) {
      const place = placeOf(key);
      if (place.kind !== "container" || !place.itemID || place.sharedBay) return null;
      if (key !== "container" && !locations.some(t => t.inRange && t.key === key)) return null;
      return place;
    }
    return key === "cargo" || shipBays.some(b => b.key === key) ? placeOf(key) : null;
  }
  // BaseInvContainer.AddFightersFromTube returns a ready squadron to the fighter bay
  // regardless of which inventory accepted the drop.
  function acceptsDrops(key: string) {
    return key !== "safety" && !key.startsWith("wrap:") && key !== "corpDeliveries" && key !== "capsuleerDeliveries";
  }
  const dragOver = (key: string) => (e: DragEvent) => {
    if (acceptsDrops(key) && allowGaugeDrop(e, flow.fighters, "bay")) { dropKey = key; return; }
    const drag = windowDrag.preview(e.dataTransfer);
    const rack = rackUnload.preview(e.dataTransfer, ship?.itemID);
    if ((drag && drag.from !== key) || (rack && rackDestination(key))) { e.preventDefault(); dropKey = key; }
  };
  /**
   * The shown container takes a drop as the client's invCont does (OnDropData), and while items from elsewhere are over
   * it, invWindow.OnInvContDragEnter puts their volume on the gauge (InvContCapacityGauge.SetAdditionalVolume: a fill
   * after the used share in THEME_FOCUS 0.6, WARNING_ORANGE where they would not fit, and the label's quantity with
   * them); OnInvContDragExit takes it off.
   */
  let addStacks = $state.raw<VolumeStack[] | null>(null);
  onMount(() => windowDrag.listen(window, () => {
    dropKey = null;
    addStacks = null;
    if (itemTipAt) itemTipOff();
  }));
  const areaKey = $derived(containerMode ? "container" : current);
  function areaDragOver(e: DragEvent): void {
    if (acceptsDrops(areaKey) && allowGaugeDrop(e, flow.fighters, "bay")) return;
    const dragging = windowDrag.preview(e.dataTransfer);
    const rack = rackUnload.preview(e.dataTransfer, ship?.itemID);
    const incoming = dragging && dragging.from !== areaKey ? dragging : rack && rackDestination(areaKey) ? rack : null;
    if (!incoming) return;
    e.preventDefault();
    if (addStacks !== incoming.stacks) {
      addStacks = incoming.stacks;
      const types = [...new Set(addStacks.map((x) => x.typeID))].filter((t) => volumes[String(t)] === undefined);
      if (types.length) void flow.typeVolumes(types, true).then((v) => { volumes = { ...volumes, ...v }; }).catch(() => {});
    }
  }
  function areaDragLeave(e: DragEvent): void {
    if (!(e.currentTarget as Node).contains(e.relatedTarget as Node | null)) addStacks = null;
  }
  const additionalVolume = $derived(inventoryVolume(addStacks ?? [], volumes));
  /**
   * InvContCapacityGauge's fills move by uicore.animations.MorphScalar on their width, over 0.5 x |change| ^ 0.3 seconds
   * (RefreshCapacity, SetAdditionalVolume, SetSecondaryVolume); the dragged fill (TOLEFT_PROP after the gauge in the same
   * parent) starts where the gauge ends, moving with it.
   */
  function morphFill(node: HTMLElement, at: { width: number; left?: number }) {
    let width = at.width, left = at.left ?? 0;
    node.style.width = `${width * 100}%`;
    if (at.left !== undefined) node.style.left = `${left * 100}%`;
    return {
      update(next: { width: number; left?: number }) {
        const dw = 0.5 * Math.abs(next.width - width) ** 0.3, dl = 0.5 * Math.abs((next.left ?? 0) - left) ** 0.3;
        // (ANIM_SMOOTH: a Hermite curve with zero tangents, smoothstep - cubic-bezier(1/3, 0, 2/3, 1) exactly)
        node.style.transition = `width ${dw}s cubic-bezier(0.3333, 0, 0.6667, 1), left ${dl}s cubic-bezier(0.3333, 0, 0.6667, 1)`;
        node.style.width = `${next.width * 100}%`;
        if (next.left !== undefined) node.style.left = `${next.left * 100}%`;
        width = next.width;
        left = next.left ?? 0;
      },
    };
  }
  const addFill = $derived(bay && bay.capacity ? Math.min(additionalVolume / bay.capacity, 1 - fill) : 0);
  const addOver = $derived(!!(bay && bay.capacity && additionalVolume + (bay.used ?? 0) > bay.capacity));
  /**
   * menusvc.InvItemMenu for the items selected, in space, as the 3698585 client builds it (read through gridcheck for
   * ore in the mining hold and a drone in the bay): View Market Details, Buy This Type, Compare (modules, drones,
   * ships), Launch Drone from the drone bay or else Jettison, Show Info, Find in Contracts, Find Personal Assets, Add
   * to Market Quickbar. With several types the type's own entries fall away (MergeMenus keeps what all share).
   */
  const menu = new ContextMenu();
  $effect(() => () => menu.close());
  let filament = $state<{ itemID: number; typeID: number } | null>(null);
  function canUsePvpFilament(item: BayItem, from: string): boolean {
    const personalBay = from === "itemHangar" || from === "deliveries" || from === "cargo" ||
      SHIP_HOLDS.some(hold => hold.bayKey === from);
    return docked && personalBay && isOwnedPvpFilament(item.groupID, item.ownerID, $stationState.online?.characterID);
  }
  function activateItem(itemID: number, from: string): void {
    const item = current === from ? shown.find(row => row.itemID === itemID) : null;
    if (item && offersResculpt(item, $stationState.online?.characterID, docked, from)) {
      void act(() => flow.activateResculptCertificate(item.itemID));
      return;
    }
    if (item && canUsePvpFilament(item, from)) filament = { itemID, typeID: item.typeID };
  }
  function filamentActionLabel(typeID: number): string {
    return plainText(formatTemplate($words.templates[PVP_FILAMENT_ACTIVATE_LABEL] || "", { item: typeID },
      { nameOf: () => typeName(typeID) })).trim() || `Activate ${typeName(typeID)}`;
  }
  $effect(() => {
    if (!docked || !$stationState.online) filament = null;
  });
  async function itemMenu(id: number, e: MouseEvent): Promise<void> {
    e.preventDefault();
    e.stopPropagation();
    itemTipOff();
    if (!selected.includes(id)) { selected = [id]; lastClicked = id; }
    const items = selectedItems;
    if (!items.length) return;
    const ids = items.map((i) => i.itemID);
    const types = [...new Set(items.map((i) => i.typeID))];
    const one = types.length === 1 ? items[0]! : null;
    const fromBay = current;
    // each entry's menuUtil group's place in menuHierarchy (ACTIONSGROUP 1, SHOWINFOGROUP 2, TRADEGROUP 10, none 14,
    // DESTRUCTIVEGROUP 17): _SortMenuEntries orders by it, stable, and a line goes between groups
    const ranked: [number, ContextEntry, number][] = [];
    const entries = { push: (e: ContextEntry, rank: number, order = 0) => ranked.push([rank, e, order]) };
    // menusvc._InvItemMenu per item, MergeMenus over a selection (read through gridcheck on two bay drones): with more than one
    // item (isMultiSelection) no Show Info, Find in Contracts / Personal Assets or Quickbar, Buy All for Buy This Type
    // (BuyMultipleTypes: one of each type), and the merged list entries' MenuEntryData.GetText " (<quantity>)" - the
    // items' count for Buy All and Compare, their stack sizes summed (_GetEntryQuantity) for Launch Drone and Jettison
    const multi = items.length > 1;
    const first = items[0]!;
    const count = (label: string, n: number) => (multi ? `${label} (${n})` : label);
    const units = items.reduce((n, i) => n + i.quantity, 0);
    const personal = fromBay === "itemHangar" || fromBay === "cargo";
    if (personal && items.every(item => item.groupID === BOOSTER_GROUP)) {
      const consume = await flow.boosterAction(items, fromBay).catch(() => null);
      if (current !== fromBay || selected.length !== ids.length || !ids.every(itemID => selected.includes(itemID))) return;
      if (consume) entries.push({
        label: count(word(MENU.consumeBooster, "Consume"), items.length), path: MENU.consumeBooster,
        run: () => void act(consume),
      }, 1);
    } else if (personal && items.every(item => item.categoryID === IMPLANT_CATEGORY && item.groupID !== BOOSTER_GROUP)) {
      const available = await flow.implantCandidates(items).catch(() => []);
      if (current !== fromBay || selected.length !== ids.length || !ids.every(itemID => selected.includes(itemID))) return;
      if (available.length === items.length) entries.push({
        label: count(word(MENU.plugIn, "Plug in"), available.length), path: MENU.plugIn,
        run: () => void act(() => flow.plugInImplants(available)),
      }, 1);
    }
    if (!multi && offersResculpt(first, $stationState.online?.characterID, docked, fromBay)) entries.push({
      path: MENU.resculpt, label: word(MENU.resculpt, "Activate Resculpt Certificate"),
      run: () => activateItem(first.itemID, fromBay),
    }, 14);
    if (!multi && canUsePvpFilament(first, fromBay)) entries.push({
      path: PVP_FILAMENT_ACTIVATE_LABEL, label: filamentActionLabel(first.typeID),
      run: () => activateItem(first.itemID, fromBay),
    }, 14);
    // A pilot can board a vessel only from another bay. Launch is available
    if (fromBay === "cargo" && !docked && items.every(i => i.categoryID === 6 && !i.singleton)) {
      const assemble = await flow.cargoAssemblyAction(ids).catch(() => null);
      if (current !== fromBay || selected.length !== ids.length || !ids.every(itemID => selected.includes(itemID))) return;
      if (assemble) entries.push({
        path: MENU.assembleShip, label: count(word(MENU.assembleShip, "Assemble Ship"), items.length),
        run: () => void act(assemble),
      }, 1);
    }
    // from both the pilot's own bay and a maintenance inventory in space.
    const open = $inventoryState.container;
    const source = open && (fromBay === "container" || fromBay === tempKey(open.itemID, open.sharedBay)) ? open : null;
    const shared = source?.sharedBay;
    if (!docked && !multi && source && !shared && first.categoryID === 6) {
      const launch = flow.lootShipAction(source.itemID, first.itemID);
      if (launch) entries.push({
        path: MENU.launchArray, label: word(MENU.launchArray, "Launch Ship"),
        run: () => {
          moveError = "";
          selected = [];
          void launch().catch(cause => { moveError = cause instanceof Error ? cause.message : String(cause); });
        },
      }, 17);
    }
    const external = shared?.kind === "fleet" ? undefined : shared;
    const active = $flightState.status?.shipID;
    const host = fromBay === "shipMaintenance" ? active : external?.destinationID;
    if (!docked && !multi && first.categoryID === 6 && first.singleton && active && host) {
      const take = (method: "BoardStoredShip" | "LaunchFromContainer") => {
        moveError = "";
        selected = [];
        void flow.takeStoredShip(method, host, first.itemID, active).catch(cause => {
          moveError = cause instanceof Error ? cause.message : String(cause);
        });
      };
      const array = external?.kind === "array";
      if (external && host !== active) {
        const path = array ? MENU.boardArray : MENU.boardStored;
        entries.push({ path, label: word(path, array ? "Board Ship" : "Board Ship from Bay"), run: () => take("BoardStoredShip") }, array ? 1 : 14);
      }
      const path = array ? MENU.launchArray : MENU.launchStored;
      entries.push({ path, label: word(path, array ? "Launch Ship" : "Launch Ship from Bay"), run: () => take("LaunchFromContainer") }, 17);
    }
    entries.push({ label: word(MENU.market, "View Market Details"), path: MENU.market, run: () => showMarketDetails(first.typeID) }, 10);
    entries.push(multi
      ? { label: count(word(MENU.buyAll, "Buy All"), items.length), run: () => void flow.openMultiBuy(new Map(types.map((t) => [t, 1]))) }
      : { label: word(MENU.buy, "Buy This Type"), run: () => buyMarketType(first.typeID) }, 10, 2);
    // OfferCompressInSpace: a compressible type directly in the active ship in space (DirectlyCompressInSpace)
    // (items in a can or a wreck are not in the ship: no Compress, and no Jettison - IsJettisonable's jettisonableFlags,
    // read through gridcheck on Tritanium in a jetcan: Show Info | market | Compare)
    const inShip = !docked && !(fromBay === "container" || fromBay.startsWith("temp:"));
    const launchFrom = inShip && spaceHull ? deploymentSource($flightState.status, placeOf(fromBay)) : null;
    if (launchFrom && launchFrom.shipID === spaceHull) {
      const deploy = deployableSelection(items, spaceComponentsNow().deploy);
      if (deploy.length && deploy.length === items.length) entries.push({
        label: count(word(MENU.launchSelf, "Launch for Self"), deploy.length), path: MENU.launchSelf,
        run: () => { selected = []; moveError = ""; void flow.deployItems(deploy, launchFrom); },
      }, 1);
    }
    // itemCheckers.IsJettisonable: a hold among inventorycommon.const.jettisonableFlags (cargo, the mining, mineral,
    // ammo, planetary, asteroid, gas, ice, colony resources and expedition holds - not fuel, fleet, maintenance or the
    // ship holds), and no ship
    const bayFlag = fromBay === "cargo" ? CARGO_HOLD.flag : SHIP_HOLDS.find((h) => h.bayKey === fromBay)?.flag ?? null;
    const jettisonable = !docked && bayFlag !== null && JETTISONABLE_FLAGS.has(bayFlag) && items.every((i) => i.categoryID !== 6);
    if (inShip && one && compressible.has(one.typeID)) entries.push({ label: word(MENU.compress, "Compress"), run: () => void compressInSpace(items) }, 14);
    // OfferCompareButton: IsComparible (inventorycommon.const.compareCategories) with dogma attributes to show
    if (items.every((i) => i.categoryID !== null && COMPARE_CATEGORIES.includes(i.categoryID))) entries.push({ label: count(word(MENU.compare, "Compare"), items.length), run: () => typeCompareTarget.ask(items.map((i) => ({ typeID: i.typeID, itemID: i.itemID }))) }, 14);
    if (fromBay === "drone" || jettisonable) entries.push(fromBay === "drone"
      ? { label: count(word(MENU.launch, "Launch Drone", { numDrones: 1 }), units), run: () => void act(() => flow.launchDrones(ids)) }
      : { label: count(word(MENU.jettison, "Jettison"), units), run: () => void (async () => {
        // invItemFunctions.Jettison: ConfirmJettison (yes / no, a yes kept by its suppress box) before the ship's Jettison
        if (await flow.askClientDialog("ConfirmJettison", "Are you sure you want to jettison these items?", true)) await act(() => flow.jettisonItems(ids));
      })() }, fromBay === "drone" ? 1 : 17);
    // OfferLoadCharges takes one stack in either ship hold while in space.
    if (!multi && (fromBay === "cargo" || fromBay === "ammo") && first.categoryID === 8 && $space.snapshot?.ship && !docked) {
      entries.push({ label: word(MENU.loadCharges, "Load Charges"), run: () => void act(() => flow.loadChargeToAllModules(first.itemID, fromBay)) }, 14);
    }
    // OfferMoveToDroneBay: a drone not in the drone bay, the pilot in a ship in space, and a ship maintenance array or a
    // ship with hasShipMaintenanceBay within maxConfigureDistance (5,000 m of its surface), the pilot's own among the
    // ballpark's slim items (an Orca's pilot moves their own drones) - CHANGESGROUP; FitDrone
    if (fromBay !== "drone" && items.every((i) => i.categoryID === 18) && maintenanceNearby()) {
      entries.push({ label: word(MENU.moveToDroneBay, "Move to Drone Bay"), run: () => void act(() => flow.transferItems(ids, placeOf(fromBay), placeOf("drone"), null)) }, 11);
    }
    // docked, a ship in the Ship hangar: menusvc's entries the page has actions for, in its groups (read natively, 14660:
    // Board Ship ACTIONSGROUP | Show Info | Get Repair Quote, Insure ACTIONSGROUP2 | View Contents, Open Cargohold CONTAINERS |
    // the trade group | Change Name CHANGESGROUP | Compare ...)
    if (!multi && docked && fromBay === "shipHangar") {
      const row = $inventoryState.hangar.rows.find((r) => r.itemID === first.itemID) ?? null;
      const here = $inventoryState.structureID ?? $inventoryState.stationID;
      const own = !!row && row.ownerID === $stationState.online?.characterID && row.locationID === here && row.flagID === 4;
      const sel = { itemID: first.itemID, typeID: first.typeID, stationID: here ?? 0, categoryID: 6 };
      const online = $stationState.online;
      const repairHere = online?.structureID ? structureHasCapability($stationState.structureServiceIDs ?? null, "repair")
        : $stationState.station?.stationID === here && stationOffersRepair($stationState.station.security, $stationState.station.serviceIDs);
      const insureHere = online?.structureID ? $stationState.structureServiceIDs?.includes(9) === true
        : $stationState.station?.stationID === here && $stationState.station?.serviceIDs?.includes(21) === true;
      // OfferSimulateShipFitting: an assembled ship of the pilot's own - ACTIONSGROUP before Board Ship; tryFit.GhostFitShip (the
      // flown ship's own simulation, another ship's contents on its hull), the fitting window shown
      if (first.singleton && row?.ownerID === $stationState.online?.characterID) entries.push({ label: word("UI/Fitting/FittingWindow/SimulateShipFitting", "Simulate Fit"), run: () => void (first.itemID === $inventoryState.activeShipID ? flow.simulateShip() : flow.simulateHangarShip(first.itemID, first.typeID)).then(() => { dispatchEvent(new CustomEvent("companion:open-fitting")); }).catch(() => {}) }, 1, -1);
      if (first.singleton) entries.push({ label: word("UI/Inflight/BoardShip", "Board Ship"), run: () => void act(() => flow.boardShip(first.itemID)) }, 1);
      if (own && repairHere && row && isRepairableItem(row)) entries.push({ label: word("UI/Inventory/ItemActions/GetRepairQuote", "Get Repair Quote"), run: () => void flow.openAssetRepair([sel]).catch(() => {}) }, 2.5);
      if (own && insureHere && first.singleton && first.groupID !== 29) entries.push({ label: word("UI/Insurance/InsuranceWindow/Commands/Insure", "Insure"), run: () => { insuranceTarget.ask(first.itemID); dispatchEvent(new CustomEvent("companion:open-insurance")); } }, 2.5);
      if (own && first.singleton && first.groupID !== 29) entries.push({ label: word("UI/Inventory/ItemActions/ViewContents", "View Contents"), run: () => void flow.openAssetContainerContents(sel).catch(() => {}) }, 3);
      if (first.singleton) entries.push({ label: word("UI/Commands/OpenCargoHold", "Open Cargohold"), run: () => pickHangarShip(first.itemID) }, 3);
      // openFunctions.GetOpenShipBaysMenu: each hold the ship's type has (OfferOpen<hold>: OfferOpenCargoHold and the type's
      // attribute), after Open Cargohold in its order; the type's holds read before the menu shows (at most 2 s)
      if (first.singleton && first.groupID !== 29) {
        const holds = await Promise.race([flow.shipTypeHoldNames(first.typeID).catch(() => null), new Promise<null>((done) => setTimeout(() => done(null), 2000))]);
        OPEN_BAY_ENTRIES.forEach(([holdName, label, own], n) => {
          const bayKey = SHIP_HOLDS.find((h) => h.holdName === holdName)?.bayKey ?? null;
          if (holds?.has(holdName) && bayKey) entries.push({ label: word(label, own), run: () => openHangarShipBay(first.itemID, bayKey) }, 3, n + 1);
        });
      }
      if (own && first.singleton) entries.push({ label: word("UI/Commands/ChangeName", "Change Name"), run: () => void flow.renameShip(first.itemID).catch(() => {}) }, 11);
    }
    if (!multi) {
      entries.push({ label: word(MENU.info, "Show Info"), info: true, run: () => showInfo({ kind: "type", typeID: first.typeID, itemID: first.itemID }) }, 2);
      const hangarRow = docked && fromBay === "itemHangar"
        ? $inventoryState.hangar.rows.find(row => row.itemID === first.itemID) : undefined;
      const courier = courierPackageActions(first, hangarRow, $inventoryState.structureID ?? $inventoryState.stationID,
        $stationState.online?.characterID);
      if (courier.find) entries.push({
        label: word(COURIER_PACKAGE_WORDS.find, "Find Contract"),
        run: () => void useCourierPackage(flow, first.itemID, "find", showContract)
          .catch(cause => { moveError = cause instanceof Error ? cause.message : String(cause); }),
      }, 2, 1);
      if (courier.deliver) entries.push({
        label: word(COURIER_PACKAGE_WORDS.deliver, "Deliver Courier Package"),
        run: () => void act(() => useCourierPackage(flow, first.itemID, "deliver", showContract)),
      }, 1);
      entries.push({ label: word(MENU.contracts, "Find in Contracts"), run: () => findInContracts(first.typeID) }, 10, 4);
      entries.push({ label: word(MENU.assets, "Find Personal Assets"), run: () => findInPersonalAssets(typeName(first.typeID)) }, 10, 5);
      entries.push({ label: word(MENU.quickbar, "Add to Market Quickbar"), run: () => { changeQuickbar((q) => addType(q, first.typeID)); } }, 10, 6);
    }
    if (docked && (fromBay === "corpDeliveries" || fromBay.startsWith("corp:"))) {
      const here = $inventoryState.structureID ?? $inventoryState.stationID;
      const online = $stationState.online;
      const division = contractStockFlag(fromBay, here, $inventoryState.corp, online?.corpRole);
      if (here && division && online?.corporationID && items.length && items.every(item =>
        item.ownerID === online.corporationID && item.itemID !== $inventoryState.activeShipID && item.quantity > 0)) {
        const allowed = await flow.contractableTypes(types).catch(() => new Set<number>());
        if (current !== fromBay || selected.length !== ids.length || !ids.every(itemID => selected.includes(itemID))) return;
        if (types.every(typeID => allowed.has(typeID))) entries.push({
          label: word("UI/Inventory/ItemActions/CreateContract", "Create Contract"),
          run: () => {
            const member = $stationState.online;
            if (member?.corporationID !== online.corporationID || here !== ($inventoryState.structureID ?? $inventoryState.stationID)) return;
            if (!managesContracts(member.corporationID, member.corpRole)) {
              flow.sayDialog("ConNotContractManager", null, "The Contract Manager role is required.");
              return;
            }
            askContractItems(ids.map(itemID => ({ itemID, stationID: here, corporateDivision: division })));
            dispatchEvent(new CustomEvent("companion:open-create-contract"));
          },
        }, 10, 3);
      }
    }
    if (docked && (fromBay === "itemHangar" || fromBay === "shipHangar")) {
      const here = $inventoryState.structureID ?? $inventoryState.stationID;
      const pilot = $stationState.online?.characterID;
      const active = $inventoryState.activeShipID;
      // the pilot's own here in the hangar (StationPanel saleOrRepackageSelection)
      const owned = $inventoryState.hangar.rows.filter((r) => ids.includes(r.itemID) && r.itemID !== active && r.ownerID === pilot && r.locationID === here && r.flagID === 4 && r.quantity > 0);
      const sel = (r: (typeof owned)[number]) => ({ itemID: r.itemID, typeID: r.typeID, stationID: r.locationID!, categoryID: r.categoryID });
      if (owned.length === items.length && here) {
        const assembled = owned.filter((r) => r.singleton && canRepackageAssetType(r.typeID, r.categoryID, r.groupID, false));
        const packageTypes = assembled.length ? flow.repackableAssetTypes([...new Set(assembled.map((r) => r.typeID))]).catch(() => new Set<number>()) : Promise.resolve(new Set<number>());
        const reads = Promise.all([
          flow.contractableTypes(owned.map((r) => r.typeID)).catch(() => new Set<number>()),
          packageTypes,
          flow.marketableInventoryTypes(owned.map((r) => r.typeID)).catch(() => new Set<number>()),
          flow.trashableTypes(owned.map((r) => r.typeID)).catch(() => new Set<number>()),
        ]);
        // contextMenu.ShowMenu builds the whole menu first: its reads settle, at most 2 s
        const read = await Promise.race([reads, new Promise<null>((done) => setTimeout(() => done(null), 2000))]);
        if (read) {
          const [contractable, packages, marketable, trashable] = read;
          const sellable = owned.filter((r) => marketable.has(r.typeID) && (!r.singleton || packages.has(r.typeID)));
          if (sellable.length === owned.length) entries.push({ label: multi ? word("UI/Inventory/ItemActions/MultiSell", "Sell Items") : word("UI/Inventory/ItemActions/SellThisItem", "Sell This Item"), run: () => void flow.openAssetSale(sellable.map(sel)).catch(() => {}) }, 10, 1);
          if (owned.every((r) => contractable.has(r.typeID))) entries.push({ label: word("UI/Inventory/ItemActions/CreateContract", "Create Contract"), run: () => { askContractItems(owned.map((r) => ({ itemID: r.itemID, stationID: r.locationID! }))); dispatchEvent(new CustomEvent("companion:open-create-contract")); } }, 10, 3);
          const repack = assembled.filter((r) => packages.has(r.typeID));
          if (repack.length && repack.length === owned.length) entries.push({ label: word("UI/Inventory/ItemActions/Repackage", "Repackage"), run: () => void act(() => flow.repackageAssets(repack.map(sel))) }, 17);
          // OfferStripFitting (itemCheckers 846): an assembled ship, not a capsule, docked, directly in the personal hangar here -
          // DESTRUCTIVEGROUP after Repackage; menusvc.StripFitting: AskStripShip, then the ship's StripFitting
          const stripShip = !multi && fromBay === "shipHangar" && owned.length === 1 && owned[0]!.singleton && owned[0]!.categoryID === 6 && owned[0]!.groupID !== 29 ? owned[0]! : null;
          if (stripShip) entries.push({ label: word("UI/Inventory/ItemActions/StripFitting", "Strip Fitting"), run: () => void flow.stripShipFitting(stripShip.itemID).catch(() => {}) }, 17, 1);
          // OfferTrashIt (itemCheckers): not the active ship, IsTrashableType (is_trashable: not on list 298; not game time 943,
          // currency 1875, services 1301 or an inception package), the pilot's own directly in the personal hangar -
          // RAGEQUITGROUP before Reprocess; TrashInvItems: ConfirmTrashingSin / Plu, then TrashItems
          const NOT_TRASHED_GROUPS = [943, 1875, 1301], INCEPTION = [43930, 43931, 43932, 43933, 46260];
          if (owned.every((r) => trashable.has(r.typeID) && !NOT_TRASHED_GROUPS.includes(r.groupID ?? 0) && !INCEPTION.includes(r.typeID)))
            entries.push({ label: word("UI/Inventory/ItemActions/TrashIt", "Trash It..."), run: () => void (async () => {
              if (await flow.confirmTrashing(owned.map((r) => ({ typeID: r.typeID, quantity: r.singleton ? 1 : r.quantity })))) await act(() => flow.trashItems(owned.map((r) => r.itemID), { kind: "hangar" }));
            })() }, 18);
        }
      }
    }
    if (docked && fromBay === "itemHangar") {
      const here = $inventoryState.structureID ?? $inventoryState.stationID;
      const pilotRow = $inventoryState.hangar.rows.find((r) => r.itemID === first.itemID) ?? null;
      const flight = $flightState.status;
      // OfferFitToActiveShip (StationPanel hardwareSource): a module, charge-free hardware (categories 7, 32, 66) in the hangar, docked
      // in a ship that is not a capsule nor the structure - ACTIONSGROUP2 after Get Repair Quote (read natively, the lobby, 14633)
      if (!multi && pilotRow && flight?.docked && flight.shipID && flight.shipIsCapsule !== true && flight.shipID !== flight.structureID && [7, 32, 66].includes(pilotRow.categoryID ?? 0))
        entries.push({ label: word("UI/Inventory/ItemActions/FitToActiveShip", "Fit to Active Ship"), run: () => void act(() => flow.fitInventoryHardware(pilotRow, "hangar")) }, 2.5, 1);
      // OfferReprocess: where the place reprocesses (the station's service 5, a structure's reprocessing) - RAGEQUITGROUP, the
      // reprocessing window with the items (PlayApp reprocessSelection)
      // OfferUseFormula (a reaction formula: REACTION_GROUPS) / OfferUseBlueprint (a blueprint or an ancient relic, category 34):
      // no group (menusvc's unparsed entries) - ShowInIndustryWindow, the industry window with it in its view
      if (!multi && pilotRow && (pilotRow.categoryID === 9 || pilotRow.categoryID === 34)) {
        const formula = pilotRow.categoryID === 9 && [1888, 1889, 1890, 4097].includes(pilotRow.groupID ?? 0);
        entries.push({ label: formula ? word("UI/Industry/UseFormula", "Use Formula") : word("UI/Industry/UseBlueprint", "Use Blueprint"), run: () => { industryBlueprintTarget.ask(pilotRow.itemID); dispatchEvent(new CustomEvent("companion:open-industry")); } }, 14, -1);
      }
    }
    // OfferReprocess for the hangars' items and the Ship hangar's ships not flown (read natively 14666: an unfitted hangar
    // Rifter's menu ends Trash It..., Reprocess)
    if (docked && (fromBay === "itemHangar" || fromBay === "shipHangar")) {
      const here = $inventoryState.structureID ?? $inventoryState.stationID;
      const online = $stationState.online;
      const reprocessHere = online?.structureID ? structureHasCapability($stationState.structureServiceIDs ?? null, "reprocessing")
        : $stationState.station?.stationID === here && $stationState.station?.serviceIDs?.includes(5) === true;
      const reprocessable = $inventoryState.hangar.rows.filter((r) => ids.includes(r.itemID) && r.reprocessable && r.quantity > 0 && r.itemID !== $inventoryState.activeShipID);
      if (reprocessHere && reprocessable.length && reprocessable.length === items.length)
        entries.push({ label: word("UI/Inventory/ItemActions/Reprocess", "Reprocess"), run: () => dispatchEvent(new CustomEvent("companion:reprocess", { detail: { itemIDs: reprocessable.map((r) => r.itemID) } })) }, 18, 1);
    }
    const sorted: (ContextEntry | null)[] = [];
    ranked.map((r, n) => [r, n] as const).sort((a, b) => a[0][0] - b[0][0] || a[0][2] - b[0][2] || a[1] - b[1]).forEach(([[rank, entry]], n, all) => {
      if (n > 0 && all[n - 1]![0][0] !== rank) sorted.push(null);
      sorted.push(entry);
    });
    // InvItem.GetMenu: the items' menu, a line, then the container's (GetContainerMenu)
    menu.open(e.clientX, e.clientY, [...sorted, null, ...containerMenu()]);
  }
  /**
   * container.GetContainerMenu: Select All, Invert Selection; in the icon view (ShouldShowSortBy: not a scroll view mode) a
   * line and Sort By with the sort options; not view-only and offered (should_offer_stack_all), a line and Stack All.
   */
  function containerMenu(): (ContextEntry | null)[] {
    const ids = shown.map((i) => i.itemID);
    const out: (ContextEntry | null)[] = [
      { label: word("UI/Common/SelectAll", "Select All"), run: () => { selected = ids; } },
      { label: word("UI/Inventory/InvertSelection", "Invert Selection"), run: () => { selected = ids.filter((id) => !selected.includes(id)); } },
    ];
    if (viewMode === "icons") {
      const sub: (ContextEntry | null)[] = [];
      SORT_OPTIONS.forEach(([asc, desc, criteria, ownAsc, ownDesc], i) => {
        if (i > 0) sub.push(null);
        for (const [dir, label, own] of [[0, asc, ownAsc], [1, desc, ownDesc]] as const) {
          sub.push({ label: word(label, own), icon: sortBy === criteria && sortDir === dir ? "res:/UI/Texture/eveicon/system_icons/checkmark_16px.png" : null, run: () => { sortBy = criteria; sortDir = dir; } });
        }
      });
      // (no line between: the drawn client menu runs Select All, Invert Selection, Sort By, Stack All straight on, g335)
      out.push({ label: word("UI/Common/SortBy", "Sort By"), icon: "res:/UI/Texture/eveicon/system_icons/bars_sort_ascending_16px.png", sub });
    }
    if (bay && !(current === "container" || current.startsWith("temp:") || current.startsWith("hship:") || current === "deliveries" || current === "safety" || current.startsWith("wrap:") || current === "corpDeliveries" || current === "capsuleerDeliveries")) out.push({ label: word("UI/Inventory/StackAll", "Stack All"), icon: "res:/UI/Texture/eveicon/system_icons/stack_16px.png", run: stackAll });
    return out;
  }
  /** _get_view_mode_menu: each mode with its icon. */
  /** The scroll's hidden columns (filteredColumns, by default uix.GetInvItemDefaultHiddenHeaders: Category, Meta Level, Tech
   * Level), kept; its header's menu (allowFilterColumns, no smartSort): Hide <label> while more than one shows, a line, then
   * Show <label> for each hidden one. */
  const HIDDEN_KEY = "companion.ui.inventory.hiddenColumns";
  let hiddenCols = $state<number[]>((() => { try { const v = JSON.parse(globalThis.localStorage?.getItem(HIDDEN_KEY) ?? "null"); return Array.isArray(v) ? v.filter((n) => typeof n === "number") : [3, 7, 8]; } catch { return [3, 7, 8]; } })());
  function setHiddenCols(next: number[]): void {
    hiddenCols = next;
    try { globalThis.localStorage?.setItem(HIDDEN_KEY, JSON.stringify(next)); } catch { /* lasts the page */ }
  }
  /** The scroll's column widths (columnWidths): each header's ScaleHandle (8 wide at its right, the 1 px line at 3) dragged
   * to a width no narrower than MINCOLUMNWIDTH 24, kept; a double-click on it fits the column to its content again
   * (ResetColumnWidth). The inventory scroll has no smartSort, so no column reordering (ChangeColumnOrder). */
  const WIDTHS_KEY = "companion.ui.inventory.columnWidths";
  let colWidths = $state<Record<number, number>>((() => { try { const v = JSON.parse(globalThis.localStorage?.getItem(WIDTHS_KEY) ?? "null"); return v && typeof v === "object" ? v : {}; } catch { return {}; } })());
  function keepWidths(next: Record<number, number>): void {
    colWidths = next;
    try { globalThis.localStorage?.setItem(WIDTHS_KEY, JSON.stringify(next)); } catch { /* lasts the page */ }
  }
  function startScale(k: number, e: PointerEvent): void {
    e.preventDefault(); e.stopPropagation();
    const th = (e.currentTarget as HTMLElement).parentElement as HTMLElement;
    const x0 = e.clientX, w0 = th.getBoundingClientRect().width;
    const move = (m: PointerEvent) => { colWidths = { ...colWidths, [k]: Math.max(24, Math.round(w0 + m.clientX - x0)) }; };
    const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); keepWidths({ ...colWidths }); };
    addEventListener("pointermove", move); addEventListener("pointerup", up);
  }
  function resetWidth(k: number, e: MouseEvent): void { const th = (e.currentTarget as HTMLElement).closest("th"); if (th) keepWidths({ ...colWidths, [k]: fittedColumnWidth(th) }); }
  function headerMenu(k: number, e: MouseEvent): void {
    e.preventDefault();
    const entries: (ContextEntry | null)[] = [];
    const label = (n: number) => word(HEADERS[n]!, HEADER_OWN[n]!);
    if (HEADERS.length - hiddenCols.length > 1) entries.push({ label: word("/Carbon/UI/Common/Hide", `Hide ${label(k)}`, { label: label(k) }), run: () => setHiddenCols([...hiddenCols, k]) });
    const show = HEADERS.map((_, n) => n).filter((n) => hiddenCols.includes(n));
    if (show.length) entries.push(null);
    for (const n of show) entries.push({ label: word("/Carbon/UI/Common/Show", `Show ${label(n)}`, { label: label(n) }), run: () => setHiddenCols(hiddenCols.filter((x) => x !== n)) });
    menu.open(e.clientX, e.clientY, entries);
  }
  function viewModeMenu(e: MouseEvent): void {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menu.open(r.left, r.bottom, VIEW_MODES.map(([id, label, own, icon]) => ({ label: word(label, own), icon: `res:/ui/texture/eveicon/system_icons/${icon}_16px.png`, run: () => { viewMode = id; } })));
  }
  /** _get_sort_menu: each criterion ascending and descending, a line between, the one in use ticked. */
  function sortMenu(e: MouseEvent): void {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const entries: (ContextEntry | null)[] = [];
    SORT_OPTIONS.forEach(([asc, desc, criteria, ownAsc, ownDesc], i) => {
      if (i > 0) entries.push(null);
      for (const [dir, label, own] of [[0, asc, ownAsc], [1, desc, ownDesc]] as const) {
        entries.push({ label: word(label, own), icon: sortBy === criteria && sortDir === dir ? "res:/UI/Texture/eveicon/system_icons/checkmark_16px.png" : null, run: () => { sortBy = criteria; sortDir = dir; } });
      }
    });
    menu.open(r.left, r.bottom, entries);
  }
  /** _stack_all: invCont.StackAll of the bay shown. */
  function stackAll(): void {
    if (!bay || bay.key === "container" || bay.key.startsWith("temp:")) return;
    void act(async () => { await activeShipOpened(bay.key); await flow.stackContainer(bay.key.startsWith("corp:") ? { kind: "corp", division: Number(bay.key.slice(5)) } : bay.key === "itemHangar" || bay.key === "shipHangar" ? "hangar" : bay.key === "cargo" ? "cargo" : { kind: "shipBay", bay: bay.key }); });
  }
  /** CompressInSpaceController.CompressItems (ui/compressInSpace.ts). */
  const compressInSpace = (items: readonly { itemID: number }[]) => compressItemsInSpace(store, flow, items, (l, own) => word(l, own));
  /** What a move changes read again: the ship's holds, the drone bay, and an opened container (either window shows it). */
  async function refreshPlaces(): Promise<void> {
    const open = store.inventory.get().container;
    if (docked) { await Promise.all([flow.loadInventory().catch(() => {}), flow.loadCorpHangar().catch(() => {})]); return; }
    await Promise.all([flow.loadMiningHolds().catch(() => {}), flow.loadDrones().catch(() => {}),
      open ? flow.openContainer(open.itemID).catch(() => {}) : Promise.resolve()]);
  }
  async function act(run: () => Promise<void>): Promise<void> {
    moveError = "";
    try { await run(); } catch (cause) { moveError = cause instanceof Error ? cause.message : String(cause); }
    selected = [];
    await refreshPlaces();
  }
  async function dropOn(key: string, e: DragEvent): Promise<void> {
    dropKey = null;
    if (acceptsDrops(key) && dropGauge(e, flow.fighters, "bay")) return;
    const rack = rackUnload.take(e.dataTransfer, ship?.itemID);
    if (rack) {
      e.preventDefault();
      const to = rackDestination(key);
      if (!to) return;
      const current = () => {
        const now = rackDestination(key);
        return ship?.itemID === rack.shipID && now?.kind === to.kind &&
          (to.kind !== "container" || now.kind === "container" && now.itemID === to.itemID);
      };
      moveError = "";
      try { await flow.dropRackOnInventory(rack, to, current); }
      catch (cause) { moveError = cause instanceof Error ? cause.message : String(cause); }
      return;
    }
    const d = windowDrag.take(e.dataTransfer);
    if (!d || d.from === key) return;
    e.preventDefault();
    // (AssetSafetyDeliveries.acceptsDrops False; a wrap takes nothing in - invControllers._AddItem refuses an add to it)
    // (the corporation's deliveries take no drops: acceptsDrops False, oneWay)
    if (!acceptsDrops(key) || d.from === "safety") return;
    const source = d.source, destination = placeOf(key);
    // A maintenance bay has explicit vessel actions, never a cargo drop.
    if ([source, destination].some(p => p.kind === "container" && p.sharedBay && p.sharedBay.kind !== "fleet")) return;
    if (source.kind === "container" && destination.kind === "container" && source.itemID === destination.itemID) return;
    const shipID = store.flight.get().status?.shipID;
    // A drop on a tree node addresses that node even if another inventory
    // is displayed. Check access again after any quantity dialog.
    const stillHere = () => shipID === store.flight.get().status?.shipID &&
      (source.kind !== "container" || (source.itemID === store.inventory.get().container?.itemID &&
        source.sharedBay?.kind === store.inventory.get().container?.sharedBay?.kind)) &&
      (destination.kind !== "container" || (key.startsWith("temp:")
        ? locations.some(t => t.inRange && t.key === key)
        : destination.itemID === store.inventory.get().container?.itemID &&
          destination.sharedBay?.kind === store.inventory.get().container?.sharedBay?.kind));
    moveError = "";
    try {
      // the moves judge by the inventory's own rows (the cargo's and the open ship's bays), read first
      await flow.loadInventory();
      // (a hangar ship's bays read for it - one ship's bays at a time - where the move is into or out of one)
      const hangarShipID = [d.from, key].map((k) => (k.startsWith("hship:") ? Number(k.split(":")[1]) : 0)).find((n) => n > 0) ?? 0;
      if (hangarShipID) await flow.openShipBays(hangarShipID); else if (ship) await flow.openShipBays(ship.itemID);
      // The destination window may show only its own bay. Use the dragged stack and
      // let the flow check the source rows again before opening the quantity prompt.
      if (!stillHere()) return;
      let quantity: number | null = null;
      if (e.shiftKey && d.ids.length === 1) {
        if (d.stacks.length !== 1) return;
        if (d.stacks[0]!.quantity > 1) {
          quantity = await flow.askMoveQuantity(d.ids[0]!, source, destination);
          if (quantity === null || !stillHere()) return;
        }
      }
      await flow.transferItems(d.ids, source, destination, quantity);
      const inv = store.inventory.get();
      if (inv.actionError && !inv.actionErrorSaid) moveError = inv.actionError;
    } catch (cause) {
      moveError = cause instanceof Error ? cause.message : String(cause);
    }
    selected = [];
    await refreshPlaces();
  }
  /** InvContCapacityGauge.capacityText: the used volume (with what is being dragged in) over the capacity. */
  // a controller without capacity (hasCapacity False: Wreck, StationItems, StationShips, Deliveries) - ContainerCapacity of
  // its items' volumes summed (GetItemVolume), no fill; with one ContainerQuantityAndCapacity, a used of 0 written 0 where the
  // read gave an int (the active ship's, godma) and 0.0 where a float (a hangar ship's GetCapacity)
  const noCapacityKeys = new Set(["itemHangar", "shipHangar", "deliveries", "safety", "corpDeliveries", "capsuleerDeliveries"]);
  const capacityText = $derived(!bay ? "" : bay.hasCapacity === false || noCapacityKeys.has(bay.key) || (bay.key.startsWith("wrap:") && $inventoryState.container?.safety != null)
    ? `${secondaryVolume ? `(${fmt1(secondaryVolume)}) ` : ""}${fmt1(inventoryVolume(bay.items ?? [], volumes))} m³`
    : `${secondaryVolume ? `(${fmt1(secondaryVolume)}) ` : ""}${(bay.used ?? 0) === 0 && additionalVolume === 0 && !bay.key.startsWith("hship:") ? "0" : fmt1((bay.used ?? 0) + additionalVolume)}/${bay.capacity === null ? "?" : fmt1(bay.capacity)} m³`);
</script>

{#snippet techBadge(typeID: number)}
  {@const tl = techLevelIcon(metaGroups[typeID])}
  {#if tl}<img class="techlvl" alt="" title={tl.hint} src={clientTexture(tl.path)} />{/if}
{/snippet}
<div class="inv" class:container={containerMode} class:compact={$compactSig} class:nosidebar={!hasTree} bind:this={invRoot} bind:clientWidth={inventoryWidth}>
  {#if hasTree}
    <div class="tree" bind:this={treeEl} style:width={`${treeWidth - 8}px`}>
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (An adjustable separator is focusable and takes arrow keys.) -->
      <div class="divider tree-divider" role="separator" aria-orientation="vertical" aria-label="Inventory sidebar width" tabindex="0"
        aria-valuemin={45} aria-valuenow={treeWidth} aria-valuemax={treeMax}
        onpointerdown={e => dragDivider(e, true)} onkeydown={e => stepDivider(e, true)}></div>
    <div class="nodes">
      <!-- InventoryPrimary._RefreshTree builds the whole tree at once: nothing drawn while the station inventory is read, the
           tree pane's LoadingWheel (64, its looped video) centred after 500 ms (_ShowTreeLoadingWheel) -->
      {#if dockedLoading}
        {#if wheelDue}<span class="load-wheel" aria-hidden="true"></span>{/if}
      {:else}
      {#if ship}
        <!-- invWindow.OnTreeViewDblClick: an entry with a container opens in a window of its own with Always open in separate
             window on (always_open_secondary_inventory_setting), else its children are shown or hidden -->
        <!-- TreeDataShip.GetHint: the type name, with TreeDataInv's "[<shortcut>]" (ShortcutBrackets) of OpenCargoHoldOfActiveShip where it has one -->
        <div title={typeName(ship.typeID) + shortcutHint("OpenCargoHoldOfActiveShip")} onmouseenter={() => { void playUiEvent("ui_button_soft2_play"); spaceHover(ship.itemID, true); }} onmouseleave={() => spaceHover(ship.itemID, false)} class="node" data-tree-node="cargo" class:sel={current === "cargo"} class:drop={dropKey === "cargo"} role="treeitem" aria-selected={current === "cargo"} tabindex="-1"
          onclick={(e) => { void playUiEvent("msg_ListEntryClick_play"); spaceSelect(ship.itemID); if (e.shiftKey) openBayInNewWindow("cargo", word("UI/Neocom/ActiveShipCargoBtn", "Active ship")); else current = "cargo"; }} onkeydown={() => {}} oncontextmenu={(e) => cargoNodeMenu(e)}
          ondblclick={() => { if (invAlwaysSeparate.get()) openBayInNewWindow("cargo", word("UI/Neocom/ActiveShipCargoBtn", "Active ship")); else toggleTree(); }}
          ondragover={dragOver("cargo")} ondragleave={() => (dropKey = null)} ondrop={(e) => void dropOn("cargo", e)}>
          <!-- (TreeViewEntry.OnToggleBtnClick: the toggle's own sounds, not a button's) -->
          <button type="button" class="exp" data-own-sound class:open={treeOpen} aria-label="Expand" onclick={(e) => { e.stopPropagation(); toggleTree(); }}></button>
          <span class="ticon"><TypeIcon typeID={ship.typeID} name={shipLabel} size="sm" /></span>
          <span class="tlabel">{shipLabel}</span>
          <!-- TreeViewEntryWithTag: the cargo's tag (ButtonIndicator, important) at the entry's right, TAG_PADDING 4 -->
          {#if $unseenCargo.length}<span class="ntag" aria-hidden="true"></span>{/if}
        </div>
        {#if treeOpen}
          {#each shipBays as b, i (b.key)}
            <div title={b.key === "drone" ? shortcutHint("OpenDroneBayOfActiveShip").trim() || undefined : undefined} onmouseenter={() => void playUiEvent("ui_button_soft2_play")} class="node sub"
              class:sharing={treeWidth < 216 && !!shipCfg && (b.key === "fleet" || b.key === "shipMaintenance")} data-tree-node={b.key} class:endgroup={docked && i === shipBays.length - 1} class:sel={current === b.key} class:drop={dropKey === b.key} role="treeitem" aria-selected={current === b.key} tabindex="-1"
              onclick={(e) => { void playUiEvent("msg_ListEntryClick_play"); if (e.shiftKey) openBayInNewWindow(b.key, b.label); else current = b.key; }}
              ondblclick={() => { if (invAlwaysSeparate.get()) openBayInNewWindow(b.key, b.label); }} onkeydown={() => {}} oncontextmenu={(e) => (b.key === "fleet" || b.key === "shipMaintenance" ? cargoNodeMenu(e) : bayNodeMenu(e, b.key, b.label))}
              ondragover={dragOver(b.key)} ondragleave={() => (dropKey = null)} ondrop={(e) => void dropOn(b.key, e)}>
              <span class="ticon"><img src={clientTexture(BAY_ICON[b.key] ?? "res:/UI/Texture/WindowIcons/cargo.png")} alt=""></span>
              <span class="tlabel">{b.label}</span>
              {#if (b.key === "fleet" || b.key === "shipMaintenance") && shipCfg}
                {@const keys = ACCESS_KEYS[b.key]}
                <span class="access">
                  <button type="button" class="acc fleet" class:on={shipCfg[keys[0]]} aria-pressed={!!shipCfg[keys[0]]}
                    disabled={$sharing?.busy || shipCfg[keys[0]] == null} title={shipCfg[keys[0]] ? word("UI/Inventory/DisableAccessToFleetMembers", "Disable access to fleet members") : word("UI/Inventory/EnableAccessToFleetMembers", "Enable access to fleet members")}
                    ondblclick={(e) => e.stopPropagation()} onclick={(e) => { e.stopPropagation(); void toggleAccess(b.key as "fleet" | "shipMaintenance", 0); }}></button>
                  <button type="button" class="acc corp" class:on={shipCfg[keys[1]]} aria-pressed={!!shipCfg[keys[1]]}
                    disabled={$sharing?.busy || shipCfg[keys[1]] == null} title={shipCfg[keys[1]] ? word("UI/Inventory/DisableAccessToCorpMembers", "Disable access to corporation members") : word("UI/Inventory/EnableAccessToCorpMembers", "Enable access to corporation members")}
                    ondblclick={(e) => e.stopPropagation()} onclick={(e) => { e.stopPropagation(); void toggleAccess(b.key as "fleet" | "shipMaintenance", 1); }}></button>
                </span>
              {/if}
            </div>
          {/each}
          {#if !shipBays.length && !activeBaysPending && (docked ? activeBays?.shipID === ship.itemID : $fitting.activeShipID === spaceHull && $fitting.shipAttributes)}
            <!-- TreeDataShip.GetChildren: no bays and no containers - a TreeData labelled NoAdditionalBays (<color=gray>), level 1, no icon -->
            <div class="node sub nobays endgroup" role="treeitem" aria-selected="false" tabindex="-1">
              <span class="tlabel">{word("UI/Inventory/NoAdditionalBays", "No additional bays")}</span>
            </div>
          {/if}
        {/if}
      {/if}
      {#if docked && tree?.full}
        <!-- the station roots after the active ship (read natively at Jita 4-4): Ship hangar (StationShips, shiphangar.png) with its
             ships one level in (TreeDataShip: <name> (<type>), ships.png), then Item hangar (StationItems, itemHangar.png) -->
        {#each stationRoots as b}
          <div onmouseenter={() => void playUiEvent("ui_button_soft2_play")} class="node root" class:sel={current === b.key} class:drop={dropKey === b.key} role="treeitem" aria-selected={current === b.key} tabindex="-1" data-tree-node={b.key}
            onclick={() => { void playUiEvent("msg_ListEntryClick_play"); current = b.key; }} onkeydown={() => {}}
            ondragover={dragOver(b.key)} ondragleave={() => (dropKey = null)} ondrop={(e) => void dropOn(b.key, e)}>
            {#if b.key === "safety"}
              <button type="button" class="exp" data-own-sound class:open={safetyOpen} aria-label="Expand" onclick={(e) => { e.stopPropagation(); safetyOpen = !safetyOpen; void playUiEvent(safetyOpen ? "ui_expand_play" : "ui_collapse_play"); }}></button>
            {:else if b.key === "shipHangar" && hangarShips(b.items).length > 0}
              <button type="button" class="exp" data-own-sound class:open={shipsOpen} aria-label="Expand" onclick={(e) => { e.stopPropagation(); shipsOpen = !shipsOpen; void playUiEvent(shipsOpen ? "ui_expand_play" : "ui_collapse_play"); }}></button>
            {:else}<span class="exp-space"></span>{/if}
            <span class="ticon"><img src={clientTexture(b.key === "shipHangar" ? "res:/ui/Texture/WindowIcons/shiphangar.png" : b.key === "deliveries" || b.key === "safety" ? "res:/ui/Texture/WindowIcons/personalDeliveries.png" : "res:/ui/Texture/WindowIcons/itemHangar.png")} alt=""></span>
            <span class="tlabel">{b.label}</span>
          </div>
          {#if b.key === "safety" && safetyOpen}
            {#each safetyWraps as w, i (w.id)}
              {@const opened = expandedCorpWrap === w.id}
              {#if w.corporate}
                {@const divisions = opened && $inventoryState.container?.itemID === w.id
                  ? ($inventoryState.container.safety?.divisions ?? []).filter((division) => division.name !== null) : []}
                <div onmouseenter={() => void playUiEvent("ui_button_soft2_play")} class="node sub hship" class:endgroup={i === safetyWraps.length - 1 && !divisions.length}
                  role="treeitem" aria-expanded={opened} tabindex="-1" data-tree-node={`wrap:${w.id}`} onclick={() => toggleCorpWrap(w.id)} onkeydown={() => {}}>
                  <button type="button" class="exp" data-own-sound class:open={opened} aria-label="Expand" onclick={(e) => { e.stopPropagation(); toggleCorpWrap(w.id); }}></button>
                  <span class="ticon"><img src={clientTexture("res:/UI/Texture/WindowIcons/corpHangar.png")} alt=""></span>
                  <span class="tlabel">{w.name}</span>
                </div>
                {#each divisions as division, j (division.divisionID)}
                  {@const key = `wrap:${w.id}:${division.divisionID}`}
                  <div onmouseenter={() => void playUiEvent("ui_button_soft2_play")} class="node sub2" class:sel={current === key} class:endgroup={i === safetyWraps.length - 1 && j === divisions.length - 1}
                    role="treeitem" aria-selected={current === key} tabindex="-1" data-tree-node={key} onclick={() => pickSafetyDivision(w.id, division.divisionID)} onkeydown={() => {}}>
                    <span class="ticon"><img src={clientTexture(division.divisionID === 62 ? "res:/UI/Texture/WindowIcons/corpdeliveries.png" : division.divisionID === 14 ? "res:/UI/Texture/WindowIcons/goalDeliveries.png" : "res:/UI/Texture/WindowIcons/corporation.png")} alt=""></span>
                    <span class="tlabel">{division.name}</span>
                  </div>
                {/each}
              {:else}
                <div onmouseenter={() => void playUiEvent("ui_button_soft2_play")} class="node sub" class:sel={current === `wrap:${w.id}`} class:endgroup={i === safetyWraps.length - 1} role="treeitem" aria-selected={current === `wrap:${w.id}`} tabindex="-1"
                  data-tree-node={`wrap:${w.id}`} onclick={() => pickWrap(w.id)} onkeydown={() => {}}>
                  <span class="ticon"><TypeIcon typeID={w.typeID} name={w.name} size="sm" /></span>
                  <span class="tlabel">{w.name}</span>
                </div>
              {/if}
            {/each}
          {/if}
          {#if b.key === "shipHangar" && shipsOpen}
            {#each hangarShips(b.items) as s, i (s.itemID)}
              {@const shipOpen = hangarShipOpen === s.itemID && $inventoryState.openShip?.itemID === s.itemID && $inventoryState.openShip.loaded}
              {@const last = i === hangarShips(b.items).length - 1}
              <!-- TreeDataShip one level in: its toggle (HasChildren) in the spacer, a click showing its cargo -->
              <div onmouseenter={() => void playUiEvent("ui_button_soft2_play")} class="node sub hship" class:sel={current === `hship:${s.itemID}`} class:endgroup={last && !shipOpen} role="treeitem" aria-selected={current === `hship:${s.itemID}`} tabindex="-1" title={typeName(s.typeID)}
                data-tree-node={`hship:${s.itemID}`} onclick={() => pickHangarShip(s.itemID)} onkeydown={() => {}}
                class:drop={dropKey === `hship:${s.itemID}`} ondragover={dragOver(`hship:${s.itemID}`)} ondragleave={() => (dropKey = null)} ondrop={(e) => void dropOn(`hship:${s.itemID}`, e)}>
                <button type="button" class="exp" data-own-sound class:open={hangarShipOpen === s.itemID} aria-label="Expand" onclick={(e) => { e.stopPropagation(); toggleHangarShip(s.itemID); }}></button>
                <span class="ticon"><img src={clientTexture("res:/ui/Texture/WindowIcons/ships.png")} alt=""></span>
                <span class="tlabel">{hangarShipLabel(s.itemID, s.typeID)}</span>
              </div>
              {#if shipOpen}
                {@const kids = hangarShipBays(s.itemID)}
                {#each kids as k, j}
                  <div onmouseenter={() => void playUiEvent("ui_button_soft2_play")} class="node sub2" class:sel={current === k.key} class:endgroup={j === kids.length - 1} role="treeitem" aria-selected={current === k.key} tabindex="-1" data-tree-node={k.key}
                    onclick={() => { void playUiEvent("msg_ListEntryClick_play"); current = k.key; }} onkeydown={() => {}}
                    class:drop={dropKey === k.key} ondragover={dragOver(k.key)} ondragleave={() => (dropKey = null)} ondrop={(e) => void dropOn(k.key, e)}>
                    <span class="ticon"><img src={clientTexture(BAY_ICON[k.key.split(":")[2] ?? ""] ?? "res:/UI/Texture/WindowIcons/cargo.png")} alt=""></span>
                    <span class="tlabel">{k.label}</span>
                  </div>
                {:else}
                  <div class="node sub2 nobays endgroup" role="treeitem" aria-selected="false" tabindex="-1">
                    <span class="tlabel">{word("UI/Inventory/NoAdditionalBays", "No additional bays")}</span>
                  </div>
                {/each}
              {/if}
            {/each}
          {/if}
        {/each}
        {#if $inventoryState.corp.available}
          <!-- TreeDataStationCorp: Corporation hangars (corpHangar.png), a folder - its click shows or hides the divisions
               (StationCorpHangar, corporation.png) one level in -->
          <div onmouseenter={() => void playUiEvent("ui_button_soft2_play")} class="node root" role="treeitem" aria-selected="false" aria-expanded={corpOpen} tabindex="-1" data-tree-node="corp"
            onclick={() => { corpOpen = !corpOpen; void playUiEvent(corpOpen ? "ui_expand_play" : "ui_collapse_play"); }} onkeydown={() => {}}>
            <button type="button" class="exp" data-own-sound class:open={corpOpen} aria-label="Expand" onclick={(e) => { e.stopPropagation(); corpOpen = !corpOpen; void playUiEvent(corpOpen ? "ui_expand_play" : "ui_collapse_play"); }}></button>
            <span class="ticon"><img src={clientTexture("res:/ui/Texture/WindowIcons/corpHangar.png")} alt=""></span>
            <span class="tlabel">{word("UI/Inventory/CorporationHangars", "Corporation hangars")}</span>
          </div>
          {#if corpOpen}
            {#each corpBays as b, i}
              <div onmouseenter={() => void playUiEvent("ui_button_soft2_play")} class="node sub" class:endgroup={i === corpBays.length - 1} class:sel={current === b.key} class:drop={dropKey === b.key} role="treeitem" aria-selected={current === b.key} tabindex="-1" data-tree-node={b.key}
                onclick={() => { void playUiEvent("msg_ListEntryClick_play"); current = b.key; }} onkeydown={() => {}}
                ondragover={dragOver(b.key)} ondragleave={() => (dropKey = null)} ondrop={(e) => void dropOn(b.key, e)}>
                <span class="ticon"><img src={clientTexture(b.key === `corp:${CORP_PROJECTS_DIVISION}`
                  ? "res:/UI/Texture/WindowIcons/goalDeliveries.png" : "res:/UI/Texture/WindowIcons/corporation.png")} alt=""></span>
                <span class="tlabel">{b.label}</span>
              </div>
            {/each}
          {/if}
        {/if}
        <!-- TreeDataInv of StationCorpDeliveries (corpdeliveries.png) and CorporationItemDeliveries (goalDeliveries.png) -->
        {#each bays.filter((x) => x.key === "corpDeliveries" || x.key === "capsuleerDeliveries") as b (b.key)}
          <div onmouseenter={() => void playUiEvent("ui_button_soft2_play")} class="node root" class:sel={current === b.key} role="treeitem" aria-selected={current === b.key} tabindex="-1" data-tree-node={b.key}
            onclick={() => { void playUiEvent("msg_ListEntryClick_play"); current = b.key; }} onkeydown={() => {}}>
            <span class="exp-space"></span>
            <span class="ticon"><img src={clientTexture(b.key === "corpDeliveries" ? "res:/UI/Texture/WindowIcons/corpdeliveries.png" : "res:/UI/Texture/WindowIcons/goalDeliveries.png")} alt=""></span>
            <span class="tlabel">{b.label}</span>
          </div>
        {/each}
      {/if}
      {#if tree?.full}
        <!-- TreeDataPlexVault, the last root (plex_32_gradient_yellow) -->
        <div onmouseenter={() => void playUiEvent("ui_button_soft2_play")} class="node root" role="treeitem" aria-selected="false" tabindex="-1" data-tree-node="plexVault" onclick={openVault} onkeydown={() => {}}>
          <span class="exp-space"></span>
          <span class="ticon"><img src={clientTexture("res:/UI/Texture/Plex/plex_32_gradient_yellow.png")} alt=""></span>
          <span class="tlabel">{word("UI/PlexVault/PlexVault", "PLEX Vault")}</span>
        </div>
      {/if}
      {#each locations as t (t.key)}
        <!-- SpaceComponentInventory is a root entry. A can or wreck also has a remove sprite. -->
        <div onmouseenter={() => { void playUiEvent("ui_button_soft2_play"); spaceHover(t.id, true); }} onmouseleave={() => spaceHover(t.id, false)} class="node temp" class:shared={!!t.label && treeWidth < 290} aria-label={t.name} title={t.dist ? `${t.name} ${t.dist}` : t.name} data-tree-node={t.key} class:far={!t.inRange} class:sel={current === t.key} role="treeitem" aria-selected={current === t.key} tabindex="-1"
          class:drop={dropKey === t.key} onclick={(e) => { void playUiEvent("msg_ListEntryClick_play"); spaceSelect(t.id); showLocation(t.key, e.shiftKey); }}
          ondblclick={() => { if (invAlwaysSeparate.get() && t.inRange) showLocation(t.key, true); }} onkeydown={() => {}} oncontextmenu={(e) => locationMenu(t, e)}
          ondragover={t.inRange ? dragOver(t.key) : undefined} ondragleave={() => (dropKey = null)}
          ondrop={t.inRange ? (e) => void dropOn(t.key, e) : undefined}>
          {#if t.removable}
            <!-- (a plain Sprite in the client, its OnClick Remove: no button sounds) -->
            <button type="button" class="tremove" data-own-sound title={word("UI/Common/Buttons/Close", "Close")} aria-label={word("UI/Common/Buttons/Close", "Close")}
              style:background-image={`url(${clientTexture("res:/UI/Texture/icons/73_16_210.png")})`} onclick={(e) => { e.stopPropagation(); removeTemp(t.key); }}></button>
          {/if}
          <span class="ticon"><img src={t.icon} alt=""></span>
          {#if t.label && treeWidth < 290}
            <span class="bay-label">
              <span class="tlabel">{t.label.service}</span>
              <span class="bay-host"><span class="tlabel">{t.label.host}</span>{#if t.dist}<span class="tdist">{t.dist}</span>{/if}</span>
            </span>
          {:else}
            <span class="tlabel">{t.name}{#if t.dist}{" "}<span class="tdist">{t.dist}</span>{/if}</span>
          {/if}
        </div>
      {/each}
      {/if}
    </div>
    <!-- InvFilters' header (a double-click expands or collapses it), FilterEntry rows under it while expanded -->
    <div class="fbox" class:open={filtersOpen} style:height={filtersOpen ? `${clampFilters(filtersHeight)}px` : undefined}>
    <div class="fdrag" class:live={filtersOpen} role="presentation" onpointerdown={startFiltersDrag}></div>
    <div class="filters" role="presentation" ondblclick={toggleFiltersOpen}><span class="caret" class:open={filtersOpen} role="button" tabindex="-1" onclick={toggleFiltersOpen} onkeydown={() => {}}></span><span class="flabel">{word("UI/Inventory/Filters/MyFilters", "My filters")}</span><span class="fon" class:lit={activeFilters.length > 0} role="button" tabindex="-1" onclick={() => (checkedFilters = [])} onkeydown={() => {}}></span><span class="plus" role="button" tabindex="-1" onkeydown={() => {}} onclick={() => dispatchEvent(new CustomEvent("companion:open-filter-window", { detail: { filter: null } }))} title={word("UI/Inventory/CreateFilter", "Create Filter")} style:background-image={`url("${clientTexture("res:/ui/texture/eveicon/system_icons/add_16px.png")}")`}></span></div>
    {#if filtersOpen}
      <div class="flist">
        {#each itemFilters as f (f[0])}
          <label class="fentry" oncontextmenu={(e) => filterMenu(e, f[0])} onmouseenter={() => void playUiEvent("ui_button_soft2_play")} ondblclick={(e) => { e.preventDefault(); checkedFilters = [f[0]]; }}>
            <input type="checkbox" checked={checkedFilters.includes(f[0])} onchange={(e) => setFilterChecked(f[0], e.currentTarget.checked)} /><span>{f[0]}</span>
          </label>
        {/each}
      </div>
    {/if}
    </div>
  </div>
  {/if}
  <div class="right">
    {#if bayMode === "corpHangar" && corpBays.length}
      <select aria-label="Corporation division" bind:value={current}>
        {#each corpBays as division (division.key)}
          <option value={division.key}>{division.label}</option>
        {/each}
      </select>
    {/if}
    <!-- _ShowInvContLoadingWheel: the right pane's LoadingWheel centred after 500 ms until the container is shown -->
    {#if dockedLoading && wheelDue}<span class="load-wheel" aria-hidden="true"></span>{/if}
    <!-- _top_action_container: gone in compact mode (_get_top_action_container_display), the search in the header -->
    {#if !$compactSig}
    <div class="top">
      <button type="button" class="tool" title={word("UI/Inventory/StackAll", "Stack All")} disabled={!bay || current === "container" || current.startsWith("temp:")} onclick={stackAll} style:background-image={`url(${clientTexture("res:/ui/texture/eveicon/system_icons/stack_16px.png")})`}></button>
      <button type="button" class="tool" title={word("UI/Inventory/ViewModeWithCurrent", `View mode (${vm[2]})`, { current_view_mode: word(vm[1], vm[2]) })} onclick={viewModeMenu}
        style:background-image={`url(${clientTexture(`res:/ui/texture/eveicon/system_icons/${vm[3]}_16px.png`)})`}></button>
      {#if viewMode === "icons"}
        <button type="button" class="tool" title={word("UI/Common/SortBy", "Sort by")} onclick={sortMenu} style:background-image={`url(${clientTexture("res:/ui/texture/eveicon/system_icons/bars_sort_ascending_16px.png")})`}></button>
      {/if}
      <div class="filter-pane" bind:clientWidth={filterPaneWidth}>
        <!-- InvContCapacityGauge.GetHint: its capacity text -->
        <div class="gauge" title={capacityText || undefined}>
          <span class="gfill" use:morphFill={{ width: fill }}></span>
          <span class="gfill add" class:over={addOver} use:morphFill={{ width: addFill, left: fill }}></span>
          <span class="gfill sec" use:morphFill={{ width: secondaryFill }}></span>
          <span class="gtext" class:long={capacityText.length > 24}>{capacityText}</span>
        </div>
        <!-- InvContQuickFilter: the SingleLineEdit (hint text UI/Common/Search) and its clear button (ShowClearButton: the
             73_16_210 ButtonIcon, 16 x 16 at the right, shown once there is text; hint UI/Inventory/Clear) -->
        <span class="search-box" style:width={`${searchWidth - 8}px`}>
          <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (An adjustable separator is focusable and takes arrow keys.) -->
          <span class="divider search-divider" role="separator" aria-orientation="vertical" aria-label="Inventory search width" tabindex="0"
            aria-valuemin={128} aria-valuenow={searchWidth} aria-valuemax={searchMax}
            onpointerdown={e => dragDivider(e, false)} onkeydown={e => stepDivider(e, false)}></span>
          <input class="search" placeholder="Search" value={$filterSig} oninput={(e) => filterSig.set((e.target as HTMLInputElement).value)} />
          {#if $filterSig}
            <button type="button" class="sclear" title={word("UI/Inventory/Clear", "Clear")} aria-label={word("UI/Inventory/Clear", "Clear")}
              style:background-image={`url(${clientTexture("res:/UI/Texture/icons/73_16_210.png")})`} onclick={() => filterSig.set("")}></button>
          {/if}
        </span>
      </div>
    </div>
    {:else}
    <!-- compact: topRightCont2 5 high (padBottom 8) holding only the capacity gauge, its label hidden (read natively, 14649:
         420 x 5 at the items' left) -->
    <div class="gauge strip" title={capacityText || undefined}>
      <span class="gfill" use:morphFill={{ width: fill }}></span>
      <span class="gfill add" class:over={addOver} use:morphFill={{ width: addFill, left: fill }}></span>
    </div>
    {/if}
    {#if current === "fighter" && ship?.itemID}
      <FighterBayTubes {flow} {store} host={ship.itemID} />
    {/if}
    <div class="items" role="list" tabindex="-1" onclick={(e) => { selected = []; (e.currentTarget as HTMLElement).focus({ preventScroll: true }); }} onkeydown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") { e.preventDefault(); e.stopPropagation(); selected = shown.map((i) => i.itemID); } else if (!e.ctrlKey && !e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) { if (viewMode !== "icons") { e.preventDefault(); e.stopPropagation(); browseItems(e.key === "ArrowUp", e.shiftKey, e.currentTarget as HTMLElement); } } else if (!e.ctrlKey && !e.altKey && (e.key === "Home" || e.key === "End")) { e.preventDefault(); e.stopPropagation(); scrollListHomeEnd(e.currentTarget.firstElementChild as HTMLElement ?? e.currentTarget, e.key === "End"); } }} oncontextmenu={(e) => { e.preventDefault(); menu.open(e.clientX, e.clientY, containerMenu()); }}
      ondragover={areaDragOver} ondragleave={areaDragLeave}
      ondrop={(e) => { addStacks = null; void dropOn(areaKey, e); }}>
      {#if !bay && bayMode && !dockedLoading && !activeBaysPending && (docked || spaceBays)}
        <p role="status" class="none">{bayMode !== "corpHangar" ? "This inventory location is unavailable." :
          $inventoryState.corp.reason === "NO_CORP_OFFICE" ? "Your corporation has no office here." :
          "No accessible corporation hangar here."}</p>
      {:else if dockedLoading || bay && bay.items === null}
        <p class="none">…</p>
      {:else if !shown.length}
        <!-- UpdateHint: with items filtered out UI/Inventory/NothingFoundFiltered, else UI/Common/NothingFound -->
        <p class="none">{filtered > 0 ? word("UI/Inventory/NothingFoundFiltered", `Nothing Found (${filtered} filtered)`, { numFilters: filtered }) : word("UI/Common/NothingFound", "Nothing Found")}</p>
      {:else if viewMode !== "icons"}
        <!-- the scroll of listentry.InvItem rows under GetInvItemDefaultHeaders: details with the 32 px icon and the
             label 46 in, list without the icon -->
        <table class="rows" class:details={viewMode === "details"}>
          <thead><tr>{#each HEADERS as h, k}<th class:sorted={column === k} class:hid={hiddenCols.includes(k)} style:width={colWidths[k] ? `${colWidths[k]}px` : null} style:min-width={colWidths[k] ? `${colWidths[k]}px` : null} style:max-width={colWidths[k] ? `${colWidths[k]}px` : null} onclick={() => sortByColumn(k)} oncontextmenu={(e) => headerMenu(k, e)}>{word(h, HEADER_OWN[k]!)}{#if column === k}<span class="dir" class:down={reversed}></span>{/if}<span class="scaler" role="separator" aria-orientation="vertical" onpointerdown={(e) => startScale(k, e)} onclick={(e) => e.stopPropagation()} ondblclick={(e) => { e.stopPropagation(); resetWidth(k, e); }}></span></th>{/each}</tr></thead>
          <tbody>
            {#each shown as i (i.itemID)}
              {@const fa = facts[i.typeID]}
              {@const unitVolume = inventoryUnitVolume(i, volumes)}
              <tr use:itemTipOwner={i.quantity} class:selected={selected.includes(i.itemID)} class:unseen={viewMode !== "details" && current === "cargo" && $unseenCargo.includes(i.itemID)} draggable="true" onmouseenter={hoverSound} onpointermove={(e) => itemTip(i, e)} onmouseleave={itemTipOff} onclick={(e) => clickItem(i.itemID, e)} ondblclick={() => activateItem(i.itemID, current)} ondragstart={(e) => dragStart(i.itemID, e)} oncontextmenu={(e) => itemMenu(i.itemID, e)}>
                <td class="nm" class:hid={hiddenCols.includes(0)}>{#if viewMode === "details"}<span class="ricon">{#if blueprintIconStyle(i.categoryID, i.groupID, i.blueprintCopy === true)}<BlueprintIcon typeID={i.typeID} name={typeName(i.typeID)} size="md" style={blueprintIconStyle(i.categoryID, i.groupID, i.blueprintCopy === true) ?? "original"} />{:else}<TypeIcon typeID={i.typeID} name={typeName(i.typeID)} size="md" />{/if}{@render techBadge(i.typeID)}{#if current === "cargo" && $unseenCargo.includes(i.itemID)}<span class="newtag" aria-hidden="true"></span>{/if}</span>{:else}<span class="ltl">{@render techBadge(i.typeID)}</span>{/if}{typeName(i.typeID)}</td>
                <!-- uix columns (read through gridcheck): QUANTITY GetItemQty - none for a singleton; META_LEVEL FmtAmt where the
                     type has one (0 blank); TECH_LEVEL FmtAmt, and where evetypes has none the client prints None -->
                <td class="num" class:hid={hiddenCols.includes(1)}>{i.singleton ? "" : i.quantity.toLocaleString("en-US")}</td>
                <td class:hid={hiddenCols.includes(2)}>{groupName(i.typeID)}</td>
                <td class:hid={hiddenCols.includes(3)}>{categoryName(i.typeID)}</td>
                <td class:hid={hiddenCols.includes(4)}>{sizeCell(fa?.col)}</td>
                <td class:hid={hiddenCols.includes(5)}>{slotCell(fa?.col)}</td>
                <td class="num" class:hid={hiddenCols.includes(6)}>{unitVolume != null ? volCell(unitVolume * i.quantity) : ""}</td>
                <td class="num" class:hid={hiddenCols.includes(7)}>{fa?.meta ? fa.meta.toLocaleString("en-US") : ""}</td>
                <td class="num" class:hid={hiddenCols.includes(8)}>{fa?.loaded ? (fa.tech ? fa.tech.toLocaleString("en-US") : "None") : ""}</td>
                <td class="num" class:hid={hiddenCols.includes(9)}>{prices?.get(i.typeID) ? fmtIskCell((prices.get(i.typeID) ?? 0) * i.quantity) : ""}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      {:else}
        {#each shown as i (i.itemID)}
          <div class="item" use:itemTipOwner={i.quantity} class:selected={selected.includes(i.itemID)} onmouseenter={hoverSound} onpointermove={(e) => itemTip(i, e)} onmouseleave={itemTipOff} role="listitem" draggable="true"
            onclick={(e) => clickItem(i.itemID, e)} ondblclick={() => activateItem(i.itemID, current)} onkeydown={() => {}} ondragstart={(e) => dragStart(i.itemID, e)} oncontextmenu={(e) => itemMenu(i.itemID, e)}>
            <span class="icon">{#if blueprintIconStyle(i.categoryID, i.groupID, i.blueprintCopy === true)}<BlueprintIcon typeID={i.typeID} name={typeName(i.typeID)} size="lg" style={blueprintIconStyle(i.categoryID, i.groupID, i.blueprintCopy === true) ?? "original"} />{:else}<TypeIcon typeID={i.typeID} name={typeName(i.typeID)} size="lg" />{/if}
              <!-- InvItem.AddTag: newItemTagLine, 2 px TOTOP_NOPUSH over the icon in the important colour -->
              {#if current === "cargo" && $unseenCargo.includes(i.itemID)}<span class="newtag" aria-hidden="true"></span>{/if}
              {@render techBadge(i.typeID)}
              {#if !i.singleton}<span class="qty">{fmtAmtShort(i.quantity)}</span>{/if}</span>
            <span class="iname">{typeName(i.typeID)}</span>
          </div>
        {/each}
      {/if}
    </div>
    <div class="foot">
      <span class="count" class:filtered={filtered > 0}>{selectedItems.length
        ? word("UI/Inventory/NumItemsAndSelected2", `${shown.length} Items (${selectedItems.length} selected)`, { numItems: shown.length, numSelected: selectedItems.length, numFilteredTxt: filtered > 0 ? word("UI/Inventory/NumFiltered", `(${filtered} filtered)`, { numFiltered: filtered }) : "" })
        : word("UI/Inventory/NumItems2", `${shown.length} Items`, { numItems: shown.length, numFilteredTxt: filtered > 0 ? word("UI/Inventory/NumFiltered", `(${filtered} filtered)`, { numFiltered: filtered }) : "" })}</span>
      {#if moveError}<span class="err">{moveError}</span>{/if}
      <!-- UpdateIskPriceLabel: FmtISKAndRound(total, False) - three figures (2,468 -> 2,470 ISK, read through gridcheck) -->
      <span class="price">{word("UI/Inventory/EstIskPrice2", `${iskAndRound(isk)} Est. price`, { iskString: iskAndRound(isk) })}</span>
      {#if (containerMode || current.startsWith("temp:")) && lootable}
        <!-- BaseCelestialContainer.GetSpecialActions: Loot All for a lootable can or wreck (ShipCargo().AddItems of its items),
             in specialActionsCont at the right of the window's foot, 16 from the labels, a Density.COMPACT Button -->
        <span class="special"><button type="button" class="client-btn compact" onclick={lootAllIntoCargo}>{word("UI/Inventory/LootAll", "Loot All")}</button></span>
      {/if}
    </div>
  </div>
  {#if filament}
    {#key filament.itemID}
      <PvpFilamentActivation {store} {flow} typeID={filament.typeID} onClose={() => (filament = null)} />
    {/key}
  {/if}
</div>

<style>
  .special { margin-left: auto; padding-left: 16px; display: flex; flex: none; }
  /* measured in the client through gridcheck: the tree, filters and footer TextBody / EveLabelMedium 14, the search 14,
     the capacity EveLabelSmall 12, Nothing Found EveCaptionLarge 24 */
  /* the tree entries TextCustom at TextColor.NORMAL 0.75, the selected one HIGHLIGHT 0.9 (read through gridcheck) */
  .inv { position: relative; display: flex; height: 100%; min-height: 0; font-size: 14px; color: rgba(255, 255, 255, 0.75); user-select: none; }
  /* the tree column 152 wide (gridcheck: mainCont 18..170), its dragArea's 1 px line at its right, the right side's buttons from 12 past it (182) */
  /* eveLoadingWheel.LoadingWheel: 64 x 64, uiconst.CENTER in its parent, BlendMode.ADD */
  /* (default_colorType COLORTYPE_UIHILIGHT, the theme's focus colour, multiplies the video - SpriteEffect.COPY - before it is added) */
  .load-wheel { position: absolute; left: 50%; top: 50%; width: 30px; height: 30px; margin: -15px 0 0 -15px;
    border: 2px solid var(--line, #2b3540); border-top-color: var(--theme-focus, #58a7bf); border-radius: 50%;
    animation: inventory-load-spin 850ms linear infinite; pointer-events: none; }
  @keyframes inventory-load-spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .load-wheel { animation: none; } }
  .tree { position: relative; flex: none; display: flex; flex-direction: column; background: rgba(255, 255, 255, 0.03); margin: 0 12px 0 0; }
  .divider { position: absolute; width: 8px; top: 0; bottom: 0; z-index: 1; cursor: col-resize; touch-action: none; }
  .tree-divider { right: -8px; }
  .search-divider { left: -8px; }
  .divider::before { content: ""; position: absolute; left: 3px; top: 0; bottom: 0; width: 1px; background: transparent; transition: background 150ms; }
  .search-divider::before { background: rgb(255 255 255 / 10%); }
  .divider:is(:hover, :focus-visible, :active)::before { background: var(--theme-focus, #58a7bf); }
  /* invWindow's tree (read through gridcheck): a ScrollContainer padLeft -8 with 16 on top; each TreeViewEntry 24 high, its
     spacer (1 + level) * LEFTPUSH 8 + 16 wide with the 16 px toggle at its right (the Neocom arrowDown in it, padded 4 4 5 5,
     LED grey, turned a quarter while collapsed), the icon height - 2 = 22, the TextBody label 4 after it */
  .nodes { flex: 1; overflow: auto; padding: 16px 0 0; margin-left: -8px; }
  .node { position: relative; display: flex; align-items: center; gap: 0; height: 24px; padding: 0; cursor: default; }
  /* TreeViewEntry (read through gridcheck): a ListEntryUnderlay 23 high, THEME_FOCUSDARK at 0.2 hovered and 0.4 selected, and
     for the selected one a SelectionIndicatorLine 1 x 16 at (4, 4) in 0.69 grey */
  .node::before { content: ""; position: absolute; left: 0; right: 0; top: 0; height: 23px; background: var(--theme-focus-dark, #305665); opacity: 0; pointer-events: none; }
  .node:hover::before { opacity: 0.2; }
  .node.sel::before { opacity: 0.4; }
  .node.sel::after { content: ""; position: absolute; left: 4px; top: 4px; width: 1px; height: 16px; background: rgb(176, 176, 176); pointer-events: none; }
  .node.sel { color: rgba(255, 255, 255, 0.9); }
  .node > * { position: relative; }
  .node.sub { padding-left: 32px; }
  /* a level-1 entry with children: its spacer (1 + 1) * 8 + 16 = 32, the toggle at its right; level 2 spacer 40 */
  .node.sub.hship { padding-left: 8px; }
  .node.sub2 { padding-left: 40px; }
  /* a root entry with no toggle: its spacer (1 + 0) * 8 + 16 = 24 wide; NoAdditionalBays' <color=gray> label */
  .exp-space { flex: none; width: 24px; }
  .node.nobays .tlabel { color: rgb(128, 128, 128); }
  /* an expanded entry's children end 8 above the next entry (natively: the ship's last child ends at 114, Ship hangar at 122;
     the last hangar ship at 818, Item hangar at 826; Item hangar to Corporation hangars and Corporation deliveries to PLEX
     Vault no gap) */
  .node.endgroup { margin-bottom: 8px; }
  /* a temporary location (read through gridcheck on a can in ActiveShipCargo): a root entry 8 below the one before, the
     remove sprite 16 x 16 at 24, the icon at 44, the label at 70, its distance <color=#66FFFFFF> */
  .node.temp { margin-top: 8px; padding-left: 24px; }
  /* Keep both service names readable in the default tree, even on the same hull. */
  .node.temp.shared { height: 38px; padding-left: 8px; padding-right: 1px; }
  .node.shared .tremove { margin-right: 2px; }
  .node.shared .ticon { width: 16px; height: 16px; margin-right: 2px; }
  .node.shared .ticon img { width: 16px; height: 16px; }
  .node.shared::before { height: 37px; }
  .node.shared.sel::after { height: 30px; }
  .bay-label { display: grid; min-width: 0; flex: 1; font-size: 12px; line-height: 15px; }
  .bay-host { display: flex; align-items: center; gap: 5px; min-width: 0; color: rgba(255, 255, 255, 0.62); }
  .bay-host .tdist { white-space: nowrap; flex: none; color: inherit; }
  .node.far .bay-host { color: inherit; }
  .tremove { flex: none; width: 16px; height: 16px; min-height: 0; margin-right: 4px; padding: 0; border: 0; background: center / 16px 16px no-repeat; cursor: pointer; }
  .tdist { color: rgba(255, 255, 255, 0.4); }
  /* TreeViewEntry.SetAccessability (invWindow.UpdateCelestialEntryStatus every 500 ms): out of range the icon and the
     label TextColor.DISABLED 0.3 (selected or not) */
  /* every entry's icon at 0.75 (read through gridcheck on the client's ShipHangar, ShipDroneBay and the rest) */
  .ticon :global(img) { opacity: 0.75; }
  .node.temp.far .ticon img { opacity: 0.3; }
  .node.temp.far, .node.temp.far.sel { color: rgba(255, 255, 255, 0.3); }
  .exp { flex: none; width: 24px; height: 24px; min-height: 0; padding: 0; border: 0; background: transparent; position: relative; cursor: pointer; }
  .exp::before { content: ""; position: absolute; left: 12px; top: 8px; width: 7px; height: 7px; background: #8a8a8a;
    mask: url(/client-res/ui/texture/classes/neocom/arrowdown.png) center / 7px 7px no-repeat; -webkit-mask: url(/client-res/ui/texture/classes/neocom/arrowdown.png) center / 7px 7px no-repeat;
    transform: rotate(-90deg); transition: transform .15s; }
  .exp.open::before { transform: none; }
  /* UpdateToggleBtnSpriteColor: the arrow WHITE on the selected entry, LED_GREY (#8A8A8A) on the others */
  .node.sel .exp::before { background: #fff; }
  .ticon { width: 22px; height: 22px; flex: none; display: grid; overflow: hidden; margin-right: 4px; }
  .ticon :global(.type-icon) { width: 22px; height: 22px; }
  .ticon :global(.type-icon img) { width: 22px; height: 22px; }
  .ticon img { width: 22px; height: 22px; }
  .node.sub.sharing { padding-left: 20px; min-height: 24px; height: auto; }
  .node.sharing::before { height: calc(100% - 1px); }
  .node.sharing.sel::after { height: calc(100% - 8px); }
  .node.sharing .ticon, .node.sharing .ticon img { width: 16px; height: 16px; }
  .node.sharing .tlabel { white-space: normal; text-wrap: balance; line-height: 14px; font-size: 12px; padding: 2px 0; }
  .tlabel { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .access { display: flex; flex: none; height: 16px; margin-left: 3px; }
  .acc { all: unset; position: relative; width: 14px; height: 16px; cursor: pointer; background: rgba(255, 255, 255, 0.75); }
  .acc + .acc { margin-left: 1px; }
  .acc:hover { background: rgba(255, 255, 255, 0.9); }
  .node .access .acc.on { background: rgb(26, 255, 26); }
  .node .access .acc:disabled { cursor: default; opacity: 0.6; }
  .node .access .acc:focus-visible { background-color: rgb(159, 211, 255); }
  .acc.fleet { mask: url(/client-res/ui/texture/classes/inventory/fleetaccess.png) center / 14px 14px no-repeat; -webkit-mask: url(/client-res/ui/texture/classes/inventory/fleetaccess.png) center / 14px 14px no-repeat; }
  .acc.corp { mask: url(/client-res/ui/texture/classes/inventory/corpaccess.png) center / 12px 12px no-repeat; -webkit-mask: url(/client-res/ui/texture/classes/inventory/corpaccess.png) center / 12px 12px no-repeat; }
  .ntag { flex: none; width: 2px; height: 16px; margin: 0 4px 0 auto; background: rgb(243, 144, 88); box-shadow: 0 0 4px rgba(243, 144, 88, 0.5); }
  /* listentry.InvItem.Load: details - the line on the 32 px icon; list - TOTOP_NOPUSH across the entry */
  /* uix.GetTechLevelIcon: 16 x 16 at the entry's top left (icons: the icon's corner; details: the row's, 5 out from the icon) */
  .item .icon .techlvl { position: absolute; left: 0; top: 0; width: 16px; height: 16px; z-index: 1; max-width: none; }
  /* list: the row's own corner (the live client g304: badge 288,631 on the 396 x 21 row at 288,631) */
  .rows td.nm { position: relative; }
  .rows .ltl .techlvl { position: absolute; left: 0; top: 0; width: 16px; height: 16px; z-index: 1; max-width: none; }
  .rows .ricon .techlvl { position: absolute; left: -5px; top: -5px; width: 16px; height: 16px; z-index: 1; max-width: none; }
  .rows .ricon .newtag, .item .icon .newtag { position: absolute; left: 0; right: 0; top: 0; height: 2px; background: rgb(243, 144, 88); box-shadow: 0 0 4px rgba(243, 144, 88, 0.5); z-index: 1; pointer-events: none; }
  /* InvFilters: a drag area 8 high (its line at 3) over the filterHeaderCont, 24 high, padRight 8: expandFiltersBtn 24 wide
     with the 7 px Neocom arrowDown, the Label 14, createFilterBtn 24 x 24 with eveicon.add 16 at the right */
  .fbox { flex: none; display: flex; flex-direction: column; min-height: 0; }
  /* the drag area: 8 high, its line at 3; it resizes only while the filters are expanded */
  .fdrag { flex: none; height: 8px; position: relative; }
  .fdrag::before { content: ""; position: absolute; left: 0; right: 0; top: 3px; height: 1px; background: rgba(255, 255, 255, 0.1); }
  .fdrag.live { cursor: ns-resize; }
  .fdrag.live:hover::before { background: rgba(255, 255, 255, 0.25); }
  .filters { position: relative; flex: none; display: flex; align-items: center; height: 24px; padding: 0 8px 0 0; color: rgba(255, 255, 255, 0.75); }
  .filters .flabel { flex: 1; font-size: 14px; }
  .filters .plus:hover { opacity: 1; }
  .filters .plus { flex: none; width: 24px; height: 24px; background: center / 16px 16px no-repeat; opacity: 0.75; cursor: pointer; }
  .filters .caret { flex: none; width: 24px; height: 24px; position: relative; cursor: pointer; }
  /* filtersEnabledBtn: 24 wide, the radio button's back at 0.4 and its colour SUCCESS_GREEN faded in while a filter is on;
     a click turns every filter off */
  .filters .fon { flex: none; width: 24px; height: 24px; position: relative; cursor: pointer; }
  .filters .fon::before { content: ""; position: absolute; left: 7px; top: 7px; width: 10px; height: 10px; border-radius: 50%; background: rgba(255, 255, 255, 0.16); box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.2); transition: background .3s; }
  .filters .fon.lit::before { background: rgba(141, 193, 105, 0.9); }
  /* FilterEntry: 22 high, the checkbox at 5 with its label, ListEntryUnderlay under the mouse */
  .flist { flex: 1; min-height: 0; overflow-y: auto; }
  .fentry { display: flex; align-items: center; gap: 6px; height: 22px; padding-left: 5px; color: rgba(255, 255, 255, 0.75); font-size: 14px; white-space: nowrap; cursor: pointer; }
  .fentry:hover { background: color-mix(in srgb, var(--theme-focus-dark, #305665) 20%, transparent); }
  .fentry input { width: 14px; height: 14px; margin: 0; accent-color: rgb(88, 167, 191); flex: none; }
  .fentry span { overflow: hidden; text-overflow: ellipsis; }
  .filters .caret::before { content: ""; position: absolute; left: 9px; top: 9px; width: 7px; height: 7px; background: rgba(255, 255, 255, 0.5);
    mask: url(/client-res/ui/texture/classes/neocom/arrowdown.png) center / 7px 7px no-repeat; -webkit-mask: url(/client-res/ui/texture/classes/neocom/arrowdown.png) center / 7px 7px no-repeat; transform: rotate(180deg); }
  .filters .caret.open::before { transform: none; }
  .right { position: relative; flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .top { display: flex; align-items: center; gap: 0; height: 24px; margin-bottom: 16px; }
  /* ButtonIcon: its icon TextColor.NORMAL (0.75), HIGHLIGHT (0.9) hovered (read through gridcheck on Stack All, View mode, Sort By) */
  .tool { padding: 0; border: 0; background-color: transparent; cursor: pointer; width: 24px; height: 24px; flex: none; background: center / 16px 16px no-repeat; opacity: 0.75; }
  .tool:disabled { opacity: 0.3; cursor: default; }
  .tool:enabled:hover { opacity: 0.9; }
  /* the top row's dividerParent (gridcheck, 600 wide window): InvContCapacityGauge 170 wide at 262, the dragArea 8 (its
     DividerLine at 3), the quick filter the rest (142, to the content's right) */
  /* dividerParent: the gauge fills what the actions and the search (searchDividerCont, 150 with its handle) leave (natively 170
     wide with the sidebar, 338 without) */
  .filter-pane { flex: 1; display: flex; min-width: 0; margin-left: 8px; }
  .gauge { position: relative; flex: 1; container-type: inline-size; min-width: 0; height: 24px; margin: 0; background: rgba(0, 0, 0, 0.4); }
  .gauge.strip { flex: none; height: 5px; margin: 0 0 8px; }
  /* compact: the right pane 8 after the tree (_ExpandTree: invCont / topRightCont2 padLeft 8 in compact, 16 else; read natively,
     14649: invCont and the gauge at 170 by the tree's 10 + 160) */
  .inv.compact .tree { margin-right: 8px; }
  /* the sidebar hidden (_CollapseTree): the action container padLeft -4, rightCont and invCont padLeft 0, bottomRightCont 0 */
  .inv.nosidebar .top .tool:first-child { margin-left: -4px; }
  .inv.nosidebar .items, .inv.nosidebar .foot { padding-left: 0; }
  /* its fills (gridcheck): the bg black 0.4, the gauge THEME_FOCUSDARK at 0.6 (Photon 48, 86, 101), the label EveLabelSmall
     white 0.75 at 8, 1 below the middle */
  .gfill { position: absolute; left: 0; top: 0; bottom: 0; background: color-mix(in srgb, var(--theme-focus-dark, #305665) 60%, transparent); }
  /* capacityGaugeSec, over the gauge: the selected items' share in THEME_FOCUS 0.6 */
  .gfill.sec { background: color-mix(in srgb, var(--theme-focus, #58a7bf) 60%, transparent); }
  /* capacityGaugeAdd, after the gauge: what is dragged over it, THEME_FOCUS 0.6 or eveColor.WARNING_ORANGE (#F39058) */
  .gfill.add { background: color-mix(in srgb, var(--theme-focus, #58a7bf) 60%, transparent); }
  .gfill.add.over { background: rgb(243, 144, 88); }
  .gtext { overflow: hidden; right: 2px; text-overflow: ellipsis; position: absolute; left: 8px; top: 1px; line-height: 24px; font-size: 12px; font-family: var(--font-small); color: rgba(255, 255, 255, 0.75); white-space: nowrap; }
  /* Keep the selected, used and maximum volumes readable without moving the search divider. */
  @container (max-width: 200px) {
    .gtext.long { left: 4px; right: 4px; font-family: inherit; }
  }
  @container (max-width: 175px) {
    .gtext.long { font-size: 11px; }
  }
  .search-box { position: relative; flex: none; min-width: 0; margin-left: 8px; display: flex; }
  /* the live client (gridcheck g253): in the 142 x 24 edit at 121, 4 (5 from its right), opacity 1 */
  .sclear { position: absolute; right: 5px; top: 50%; width: 16px; height: 16px; min-height: 0; max-height: 16px; box-sizing: border-box; margin-top: -8px; padding: 0; border: 0; background: center / 16px 16px no-repeat; cursor: pointer; }
  .search { width: auto; flex: 1; min-width: 0; margin-left: 0; height: 24px; box-sizing: border-box; border: 0; background: rgba(0, 0, 0, 0.3); color: #fff; padding: 0 6px; font-size: 14px; }
  /* the ShipCargo scroll's entries and the footer's labels from 16 past the tree column (186) */
  /* the icon view: InvItem 64 wide, GetEntryColMargin 16 between columns, rows of GetEntryHeight (103) touching */
  .items { padding-left: 4px; flex: 1; overflow: auto; display: flex; flex-wrap: wrap; align-content: flex-start; gap: 0 16px; }
  /* Scroll.ShowHint: EveCaptionLarge (24) centred, padding 16 all round, TextColor.SECONDARY (0.5), faded in over 0.3 s */
  /* ScrollContainer.ShowNoContentHint: an EveCaptionLarge (24, line spacing -0.12: a 30 px line, TextColor.HIGHLIGHT) at opacity 0.3,
     padding 16, centred (measured on the live client, gridcheck: the label box at 202,102 364 x 30 in a 600 x 450 inventory window) */
  .none { width: 100%; box-sizing: border-box; margin: 0; padding: 12px 16px 16px; text-align: center; font-size: 24px; line-height: 30px; color: rgba(255, 255, 255, 0.3); letter-spacing: 0.5px; animation: none-in 0.3s; }
  @keyframes none-in { from { opacity: 0; } to { opacity: 1; } }
  .item { width: 64px; height: 103px; display: flex; flex-direction: column; align-items: center; }
  .icon { position: relative; width: 64px; height: 64px; display: grid; background: rgba(255, 255, 255, 0.05); }
  .icon :global(.type-icon) { width: 64px; height: 64px; }
  /* InvItem qtypar: BOTTOMRIGHT at 2, 2, black OPACITY_BG 0.9, its EveLabelSmall padded 4 1 4 0, FmtAmt(qty, "ss") */
  /* InvItemIconContainer's qtypar (read through gridcheck on a Tritanium stack): 2 in from the icon's corner, its 12 px
     EveLabelSmall white 4 in and 1 down (17 high); the itemNameLabel at 0.75 */
  .qty { position: absolute; right: 2px; bottom: 2px; padding: 1px 4px 0; background: rgba(0, 0, 0, 0.9); font-size: 12px; font-family: var(--font-small); line-height: 16px; color: #fff; }
  /* InvItem (gridcheck): 64 x 103, its quantity EveLabelSmall 12, its name a centred Label 14, 70 wide */
  .iname { margin-top: 2px; width: 70px; text-align: center; font-size: 14px; line-height: 18px; color: rgba(255, 255, 255, 0.75); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  /* numItemsLabel / totalPriceLabel: TextColor.SECONDARY 0.5 */
  .foot { padding-left: 4px; display: flex; align-items: center; gap: 8px; height: 24px; color: rgba(255, 255, 255, 0.5); }
  .count { font-weight: 700; }
  /* UpdateNumberOfItems: with items filtered out, its text SUCCESS_GREEN */
  .count.filtered { color: #8dc169; }
  .rows { width: 100%; border-collapse: collapse; font-size: 12px; align-self: flex-start; }
  /* the scroll's ColumnHeaders (gridcheck, details): 24 high, the EveLabelSmall 12 at 8 */
  .rows th { position: sticky; top: 0; text-align: left; font-weight: 400; font-family: var(--font-small); color: rgba(255, 255, 255, 0.5); padding: 0 8px; height: 24px; box-sizing: border-box; white-space: nowrap; background: rgba(0, 0, 0, 0.4); }
  /* uix.GetInvItemDefaultHiddenHeaders: Category, Meta Level and Tech Level hidden by default */
  .rows .hid { display: none; }
  .rows th { overflow: hidden; text-overflow: clip; }
  .rows .scaler { position: absolute; top: 0; right: 0; width: 8px; height: 24px; cursor: col-resize; }
  .rows .scaler::after { content: ""; position: absolute; left: 3px; top: 4px; width: 1px; height: 16px; background: rgba(255, 255, 255, 0.15); }
  .rows tr.unseen td { box-shadow: inset 0 2px 0 rgb(243, 144, 88); }
  .rows td { padding: 0 6px; height: 20px; white-space: nowrap; border-bottom: 1px solid rgba(255, 255, 255, 0.04); }
  /* the details' Item entry 42 high, its EveLabelMedium 14, the 32 px icon at 5, 5 and the text 9 after it (46) */
  .rows.details td { height: 42px; font-size: 14px; }
  .rows.details td.nm { padding-left: 0; }
  /* the list's Item entry (gridcheck, VIEWMODE_LIST): 21 high, its EveLabelMedium 14 from 12 */
  .rows:not(.details) td { height: 21px; font-size: 14px; }
  .rows:not(.details) td.nm { padding-left: 12px; }
  /* (the scroll's entries' ListEntryUnderlay: THEME_FOCUSDARK at 0.2 under the mouse, 0.4 selected) */
  .rows tr:hover td { background: color-mix(in srgb, var(--theme-focus-dark, #305665) 20%, transparent); }
  .rows tr.selected td { background: color-mix(in srgb, var(--theme-focus-dark, #305665) 40%, transparent); }
  .rows .num { text-align: right; }
  .rows th { cursor: pointer; }
  /* the scroll's ColumnHeader (read through gridcheck on the cargo's list view): its EveLabelSmall at white 0.5, sorted
     or not; the sorted one's direction_indicator a 16 px caret at 0.75, 4 from its right (before the scaler) */
  .rows th.sorted { color: rgba(255, 255, 255, 0.5); }
  .rows th .dir { position: absolute; right: 4px; top: 4px; width: 16px; height: 16px; opacity: 0.75; background: url(/client-res/ui/texture/eveicon/system_icons/caret_up_16px.png) center / 16px no-repeat; }
  .rows th .dir.down { background-image: url(/client-res/ui/texture/eveicon/system_icons/caret_down_16px.png); }
  .rows .nm { display: flex; align-items: center; gap: 9px; }
  .ricon { position: relative; width: 32px; height: 32px; display: grid; margin-left: 5px; }
  .ricon :global(.type-icon) { width: 32px; height: 32px; }
  .err { color: #d08a6a; }
  /* the selection frame, and a bay a drag may drop on */
  /* InvItem in the icon view (read in item.py): hovered or selected, the icon padded 4 in (_get_icon_frame_padding), the
     ItemSelectionFrame's 2 px FRAME_BORDER2 in the UI highlight colour with its glow at 0.5, the ListEntryUnderlay in
     THEME_FOCUSDARK at 0.2 hovered, 0.4 selected */
  /* InvItem: _get_icon_frame_padding 4 hovered or selected - the icon (still 64) clipped 4 px in, not scaled */
  .item .icon :global(.type-icon) { transition: clip-path .1s; }
  /* ItemSelectionFrame: FRAME_BORDER2_CORNER0 in UIHILIGHT, glow 0.5, only on a selected item (hovered: the underlay alone) */
  .item.selected .icon { box-shadow: inset 0 0 0 2px var(--theme-focus, #58a7bf), 0 0 6px color-mix(in srgb, var(--theme-focus, #58a7bf) 50%, transparent); }
  .item:hover .icon { background: color-mix(in srgb, var(--theme-focus-dark, #305665) 20%, transparent); }
  .item.selected .icon { background: color-mix(in srgb, var(--theme-focus-dark, #305665) 40%, transparent); }
  .item:hover .icon :global(.type-icon), .item.selected .icon :global(.type-icon) { clip-path: inset(4px); }
  /* TreeViewEntry.OnDragEnter: the hover underlay, as the mouse over it (hoverBG.hovered) */
  .node.drop:not(.sel)::before { opacity: 0.2; }
</style>
