<script lang="ts">
  import PlexVaultBalance, { type PlexVaultStoreActions } from "./PlexVaultBalance.svelte";
  import { PLEX_TYPE_ID } from "../bridge/plexVault.ts";
  // THE STATION PANEL — the right-hand dock panel while DOCKED.
  //
  // Everything a docked pilot reaches for, as table rows rather than tiles: the
  // bays of the ship they have open, the hulls in the ship hangar, the item
  // hangar, the corporation's divisions, any container they opened, and the
  // station's own services and guests. One location at a time, chosen from a
  // tab row (or a dropdown when the panel is narrow).
  //
  // ⚠ DOCKED ONLY, AND THAT IS LOAD-BEARING.
  //
  // The right-hand dock panel shows this while docked and the compact Overview
  // while in space. `InventoryShip.svelte` — the panel this one replaces in the
  // dock — is STILL mounted in space, as the Neocom's floating "Inventory &
  // Ship" window and as a mobile panel, so the two coexist on purpose. This
  // file is only ever mounted from a branch already guarded by `isDocked`
  // (DockPanel's docked arm, MobileWorkspace's docked home), which is what
  // keeps a change made here from reaching a pilot in space. See
  // `dockPanelStates.test.ts`, which fails if it ever does.
  //
  // The RULES it obeys — where a stack may go, what a bay is called, how full
  // it is in words, how much of a stack fits — are not in this file. They are
  // in `inventoryModel.ts`, shared with InventoryShip, because two panels that
  // disagreed about any of them would move the same stack two different ways.
  //
  // ⚠ ABSENT IS NOT EMPTY IS NOT UNKNOWN. A hull with no ore hold, a hull whose
  // ore hold could not be read, and an ore hold that is genuinely empty are
  // three different states and are drawn three different ways — plus a fourth,
  // a bay nobody could even check, which is named out loud rather than silently
  // treated as absent. This is the invariant the panel exists to keep.
  //
  // ⚠ AND VOLUME IS USUALLY UNKNOWN. Ship-bay contents carry no per-unit m³ at
  // all (the read does not send it), so the m³ columns are empty in the bays
  // view. That is normal. Unknown renders as "—" / "not known", never 0.
  import { onMount, tick, untrack } from "svelte";
  import { INVENTORY_POINTERS } from "../play/uiPointer.ts";
  import { inventoryWindowsOpen, markItemSeen, markPlaceSeen, unseenItems, type BadgePlace } from "../play/inventoryBadging.ts";
  import { shipHoldTarget } from "./shipHold.ts";
  import { shipTraitIcon } from "./shipTraitIcons.ts";
  import TypeIcon from "./TypeIcon.svelte";
  import { CLONE_GRADE_ALPHA } from "../bridge/cloneGrade.ts";
  import { invItemColumns, INV_ITEM_COLUMN_WORDS, INV_ITEM_DEFAULT_HIDDEN, type InvItem } from "./invItemColumns.ts";
  import type { AssetTypeFacts } from "../app/flow.ts";
  import BlueprintIcon from "./BlueprintIcon.svelte";
  import { blueprintIconStyle } from "./blueprintIconStyle.ts";
  import InventoryFilters from "./InventoryFilters.svelte";
  import StationOfficeActions from "./StationOfficeActions.svelte";
  import { FILTER_FIELD, matchInventoryFilter, roundInventoryFilterPrice, type InventoryFilter, type InventoryFilterFacts } from "../bridge/inventoryFilters.ts";
  import { ITEM_FITTING_FILTER_FIELDS, loadInventoryFilterFacts, loadInventoryItemFittingFacts, TYPE_FILTER_FIELDS } from "../app/inventoryFilterFacts.ts";
  import { showInfo } from "./showInfo.ts";
  import { showMarketDetails, buyMarketType } from "./marketDetails.ts";
  import { findInContracts } from "./contractsSearch.ts";
  import { findInPersonalAssets } from "./assetsSearch.ts";
  import { changeQuickbar } from "./marketQuickbar.ts";
  import { addType } from "../bridge/marketQuickbar.ts";
  import { COMPARE_CATEGORIES } from "../bridge/dogmaAttributeGroups.ts";
  import { typeCompareTarget } from "./typeCompare.ts";
  import { insuranceTarget } from "./insuranceTarget.ts";
  import { openFittingWindow } from "./fittingWindowTarget.ts";
  import KeyActivationWindow from "./KeyActivationWindow.svelte";
  import PvpFilamentActivation from "./PvpFilamentActivation.svelte";
  import { isOwnedPvpFilament, PVP_FILAMENT_ACTIVATE_LABEL, PVP_FILAMENT_GROUP } from "../bridge/pvpFilamentEvents.ts";
  import { ABYSS_WINDOW_LABELS, offersActivateAbyssalKey, type FilamentPlace } from "../bridge/abyssalKeys.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import {
    canMergeStacks,
    divisionLabel,
    isBoardableShip,
    isOpenableContainer,
    isUnassembledContainer,
    offersAssembleContainer,
  } from "../bridge/inventoryShip.ts";
  import {
    DRAG_MIME,
    MARKET_ITEM_DRAG_MIME,
    carriesOurPayload,
    decodeDrag,
    dropOnPlaceVerdict,
    encodeDrag,
    type DragPayload,
  } from "./dragDrop.ts";
  import { acceptPlexVaultDrag, plexDepositSource, readPlexVaultDrop } from "./plexVaultDrop.ts";
  import {
    amount,
    amountText,
    bayIsActionable,
    bayPlace,
    capacityText,
    fillPercent,
    hangarThings,
    isNamedItem,
    matchesFilter,
    mergeOrder,
    moveDestinations,
    moveQuantityFor,
    nextSort,
    orderedPresentBays,
    parseMoveQuantity,
    placeKey,
    placeName,
    roomFreeText,
    roomUsedText,
    rowsIn,
    samePlace,
    shipRows,
    shortLabel,
    sortInventoryRows,
    stateText,
    sumVolume,
    totalVolume,
    uncheckedShipBays,
    volumeCell,
    volumeText,
    type MoveDestination,
    type SortKey,
    type SortOrder,
  } from "./inventoryModel.ts";
  import {
    repairButtonWords,
    repairChargeWords,
    repairQuoteTotal,
    type RepairQuotePart,
    type RepairQuoteRow,
  } from "../bridge/repairQuotes.ts";
  import { isRepairableItem, stationOffersRepair } from "../bridge/repairShop.ts";
  import { canRepackageAssetType } from "../bridge/assetRepackage.ts";
  import { isSessionLost } from "../app/flow.ts";
  import { CONFIRM_MOVE_TO_NEWBIE_SHIP, GROUP_CORVETTE } from "../bridge/shipWrites.ts";
  import { ordinaryContainerStackPlace } from "../bridge/inventoryWrites.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import { resolvedName, nameKey, type NameKind, type NameRef } from "../store/names.ts";
  import { formatIsk } from "./isk.ts";
  import { structureHasCapability } from "../nav/dockableLocation.ts";
  import { bracketIcon, loadBrackets } from "../play/brackets.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow, PersonalAssetSelection } from "../app/flow.ts";
  import { IMPLANT_CATEGORY, PLUG_IN_LABEL, type ImplantItem } from "../bridge/implants.ts";
  import { BOOSTER_GROUP, CONSUME_BOOSTER_LABEL } from "../bridge/boosters.ts";
  import { offersResculpt, RESCULPT_CERTIFICATE_LABEL } from "../bridge/resculpt.ts";
  import type {
    CapacityInfo,
    InventoryItemRow,
    InventoryPlace,
    ShipBay,
  } from "../store/types.ts";

  let {
    store,
    flow,
    ping = 0,
    isDocked = true,
    onCollapse = null,
    onClose = null,
    expanded = false,
    onToggleExpand = null,
    lobbyHangars = false,
    onOpenInventory,
    onReprocess,
    onCreateContract = null,
    inventoryVaultRequested = false,
    vaultStoreActions,
  }: {
    store: ClientStore;
    flow: AppFlow;
    /**
     * Bumped when the Neocom's "Inventory & Ship" is picked while docked — snap
     * to the ship's bays so the pick visibly responds even when the panel was
     * already on screen. 0 = never picked; never fires on mount.
     */
    ping?: number;
    inventoryVaultRequested?: boolean;
    vaultStoreActions?: PlexVaultStoreActions;
    /**
     * Whether the pilot is DOCKED.
     *
     * ⚠ THIS PANEL IS THE IN-SPACE "Inventory & Ship" WINDOW TOO NOW, and that
     * is what this flag is for. It replaced `InventoryShip.svelte`, which drew
     * the Ship Hangar, Item Hangar and Corporate Hangar tabs while flying —
     * three places a pilot in space cannot reach at all. They were not empty:
     * they showed whatever the last docked read had left in the store, which is
     * worse than empty, because a stale list of hulls in a station reads as
     * something you could act on.
     *
     * In space the panel offers the ship's own bays and any container opened on
     * the grid, and nothing else. `moveDestinations` is told the same thing, so
     * the "Move to…" menu cannot offer a hangar either.
     *
     * ⚠ THE DEFAULT IS `true`. Every mount that existed before this prop was a
     * docked one (the dock frame, the mobile home), so the default has to leave
     * them alone; only the in-space caller writes it down.
     */
    isDocked?: boolean;
    /**
     * Fold the panel to the dock's thin strip. The panel carries its own header
     * (it replaces the dock frame's), so the frame's collapse control lives
     * here. Null when there is nothing to collapse into — the mobile home.
     */
    onCollapse?: (() => void) | null;
    /** Close the window this panel is in (a desktop window's close); null where it is not in one. */
    onClose?: (() => void) | null;
    /** The panel currently has the whole work area. */
    expanded?: boolean;
    /**
     * Ask the shell to give the panel the whole work area, or hand it back.
     * ⚠ The panel only EMITS this; the shell owns whether it may happen, and
     * gates it on being docked. Null where there is nothing to expand into.
     */
    onToggleExpand?: (() => void) | null;
    /** Show the ship and item hangars inside Station Services. */
    lobbyHangars?: boolean;
    onOpenInventory?: () => void;
    onReprocess?: (itemIDs: readonly number[]) => void;
    /** Open the create contract window on these items (menusvc QuickContract). */
    onCreateContract?: ((items: readonly { readonly itemID: number; readonly stationID: number }[]) => void) | null;
  } = $props();
  const panelID = $props.id();
  const REPAIR_QUOTE_LABEL = "UI/Inventory/ItemActions/GetRepairQuote";
  const REPACKAGE_LABEL = "UI/Inventory/ItemActions/Repackage";
  const SPLIT_STACK_LABEL = "UI/Inventory/ItemActions/SplitStack";
  const MARKET_DETAILS_LABEL = "UI/Inventory/ItemActions/ViewTypesMarketDetails";
  const SELL_ITEM_LABEL = "UI/Inventory/ItemActions/SellThisItem";
  const MOVE_TO_PLEX_VAULT = "UI/Inventory/ItemActions/RedeemCurrency";
  const SELL_ITEMS_LABEL = "UI/Inventory/ItemActions/MultiSell";
  $effect(() => { if (lobbyHangars) flow.requestWords(["UI/Station/Ships", "UI/Station/Items", "UI/Common/Search", "UI/Inventory/Clear", ...LOBBY_CONTAINER_MENU_WORDS, ...INV_ITEM_COLUMN_WORDS]); });

  // Stable store identity for this component's life; the slices are
  // Svelte-store-contract signals.
  // svelte-ignore state_referenced_locally
  const inventory = store.inventory;
  // svelte-ignore state_referenced_locally
  const station = store.station;
  // svelte-ignore state_referenced_locally
  const flight = store.flight;
  // svelte-ignore state_referenced_locally
  const names = store.names;
  // svelte-ignore state_referenced_locally
  const fitting = store.fitting;
  // svelte-ignore state_referenced_locally
  const space = store.space;
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // the session's canInsure: the station's insurance service (21) or the structure's (9), as PlayApp's insuranceAvailable
  const insuranceOffered = $derived($station?.online?.structureID
    ? $station.structureServiceIDs?.includes(9) === true
    : ($station?.online?.stationID != null && $station.station?.stationID === $station.online.stationID &&
      $station.station.serviceIDs?.includes(21) === true));
  const repairQuoteLabel = $derived(plainText($words.templates[REPAIR_QUOTE_LABEL] ?? "") || "Get Repair Quote");
  const repackageLabel = $derived(plainText($words.templates[REPACKAGE_LABEL] ?? "") || "Repackage");
  // svelte-ignore state_referenced_locally
  const safetyDeliveries = flow.safetyDeliveries;
  const localSafety = $derived(isDocked && $safetyDeliveries?.characterID === $station.online?.characterID
    && $safetyDeliveries?.locationID === ($inventory.stationID ?? $inventory.structureID)
    && $safetyDeliveries?.corporationID === $station.online?.corporationID
    && $safetyDeliveries?.corpRole === ($station.online?.corpRole ?? "0") ? $safetyDeliveries : null);

  // --- a filament's Activate (bridge/abyssalKeys.ts) -------------------------
  //
  // An Abyssal filament the pilot owns, where the pilot is, offers "Activate" with the filament named, on its menu and
  // by a double click on its row (itemCheckers.OfferActivateAbyssalKey; menusvc.py 394 and 395; item.py 850 and 851).
  // Where the pilot is: the station's item hangar it is docked in, and its ship's bays but not the ship maintenance bay
  // (baseCheckers.IsInPilotLocation: not flagShipHangar, 90). What the panel lists in those places is the pilot's own;
  // a corporation's division is the corporation's, and a container's contents are not offered yet.
  function filamentPlace(place: InventoryPlace): FilamentPlace {
    if (place.kind === "hangar") return isDocked ? "dockedHangar" : "elsewhere";
    if (place.kind === "cargo") return "ship";
    if (place.kind === "shipBay") return place.bay === "shipMaintenance" ? "shipHangar" : "ship";
    return "elsewhere";
  }
  function activatable(row: InventoryItemRow, place: InventoryPlace): boolean {
    const where = filamentPlace(place);
    if (row.groupID === PVP_FILAMENT_GROUP) {
      return isDocked && where !== "elsewhere" &&
        isOwnedPvpFilament(row.groupID, row.ownerID, $station.online?.characterID);
    }
    return offersActivateAbyssalKey(row.groupID, where !== "elsewhere", where);
  }
  /** The menu's words for it: 'UI/Commands/ActivateAbyssalKey' with the filament's type. */
  function activateWords(row: InventoryItemRow): string {
    const template = $words.templates[row.groupID === PVP_FILAMENT_GROUP ? PVP_FILAMENT_ACTIVATE_LABEL : ABYSS_WINDOW_LABELS.activateKey];
    return typeof template === "string"
      ? plainText(formatTemplate(template, { item: row.typeID }, { nameOf: (kind, id) => resolvedName($names.resolved, kind, id, "") }))
      : `Activate ${nameOf(row)}`;
  }
  // A packaged container, assembled from its menu's Assemble Container where the pilot is docked and it lies where
  // the pilot is (itemCheckers.OfferAssembleContainer), or by a double click on it where it lies where the pilot is
  // (item.py OnDblClick 826 to 839). Where the pilot is (IsInPilotLocation): the hangar it is docked in, the active
  // ship's holds but the ship maintenance bay (not flagShipHangar), the corporation's office here, a container open
  // here. A place the panel lists read-only (another ship's bays) offers neither.
  const ASSEMBLE_CONTAINER_LABEL = "UI/Inventory/ItemActions/AssembleContainer";
  function inPilotLocation(place: InventoryPlace): boolean {
    if (place.kind === "hangar") return isDocked;
    if (place.kind === "shipBay") return place.bay !== "shipMaintenance";
    return true;
  }
  function assemblable(row: InventoryItemRow, place: InventoryPlace): boolean {
    return offersAssembleContainer(row, isDocked, inPilotLocation(place));
  }
  function offersResculptCertificate(row: InventoryItemRow, place: InventoryPlace): boolean {
    const activeCargo = place.kind === "cargo" ||
      (place.kind === "shipBay" && place.bay === "cargo" && openShip?.itemID === $inventory.activeShipID);
    return offersResculpt(row, $station.online?.characterID, isDocked,
      place.kind === "hangar" ? "itemHangar" : activeCargo ? "cargo" : "");
  }
  function assembleWords(): string {
    const template = $words.templates[ASSEMBLE_CONTAINER_LABEL];
    return typeof template === "string" ? plainText(formatTemplate(template, {}, { nameOf: () => "" })) : "Assemble";
  }
  /**
   * A double click on a row, as on the client's item (item.py OnDblClick, 803 to 839): an assembled container opened;
   * where the place may be changed, a packaged one assembled where it lies where the pilot is, and a filament's key
   * window opened.
   */
  function doubleClicked(row: InventoryItemRow, group: Group): void {
    if (isOpenableContainer(row)) {
      openInventoryContainer(row);
      return;
    }
    if (group.readOnly) return;
    if (offersResculptCertificate(row, group.place)) {
      void run(() => flow.activateResculptCertificate(row.itemID));
      return;
    }
    if (activatable(row, group.place)) {
      openKeyWindow(row);
      return;
    }
    if (isUnassembledContainer(row) && inPilotLocation(group.place)) {
      void run(() => flow.assembleContainer(row.itemID, group.place));
    }
  }
  /** The filament whose key activation window is open (KeyActivationWindow.Open: one at a time). */
  let activatingKey = $state<{ itemID: number; typeID: number; groupID: number | null; quantity: number; ownedByPilot: boolean } | null>(null);
  function openKeyWindow(row: InventoryItemRow): void {
    menu = null;
    activatingKey = { itemID: row.itemID, typeID: row.typeID, groupID: row.groupID, quantity: row.quantity, ownedByPilot: true };
  }

  // ⚠ NOT `class:active`. The app's component layer styles a bare
  // `button.active` as a FILLED ACCENT control, and that selector outranks a
  // plain `.stn-tab` — the first build came out with a solid blue tab instead
  // of an underlined one. The panel's state classes avoid every bare name the
  // stylesheet already claims.

  // --- what is on screen ----------------------------------------------------

  type View = "ship" | "ships" | "hangar" | "corp" | "safety" | "container" | "services" | "plexVault";

  // the Hangars tab's Ships / Items TabGroup keeps its choice (settingsID lobbyInventoryPanel; AutoSelect: Ships first)
  const LOBBY_INVENTORY_TAB_KEY = "companion.user.tabgroup.lobbyInventoryPanel";
  const keptLobbyView = (): View => {
    try { return localStorage.getItem(LOBBY_INVENTORY_TAB_KEY) === "hangar" ? "hangar" : "ships"; } catch { return "ships"; }
  };
  let view = $state<View>(untrack(() => lobbyHangars ? keptLobbyView() : "ship"));
  $effect(() => {
    if (lobbyHangars && (view === "ships" || view === "hangar")) { try { localStorage.setItem(LOBBY_INVENTORY_TAB_KEY, view); } catch { /* not kept */ } }
  });
  const groupedViews: readonly View[] = ["ship", "hangar", "corp", "container"];
  const displayKey = "companion.ui.inventory.dockedView";
  let displayMode = $state<"icons" | "details" | "list">("details");
  if (typeof localStorage !== "undefined") {
    try {
      const saved = localStorage.getItem(displayKey);
      if (saved === "icons" || saved === "list") displayMode = saved;
    } catch {}
  }
  // the lobby's InvContViewBtns (Cards, Icons, Details, List): its own kept mode for the item hangar; the page has no card view and its
  // ships table one layout, so Cards is off and the ships view stays in details
  const LOBBY_CONTAINER_MENU_WORDS = ["UI/Common/SelectAll", "UI/Inventory/InvertSelection", "UI/Common/SortBy", "UI/Inventory/StackAll", "UI/Common/Name", "UI/Inventory/NameReversed",
    "UI/Inventory/ItemQuantity", "UI/Inventory/QuantityReversed", "UI/Common/Type", "UI/Inventory/TypeReversed", "UI/Inventory/EstPrice", "UI/Inventory/EstPriceReversed"];
  const lobbyWord = (label: string, fallback: string) => plainText($words.templates[label] ?? "") || fallback;
  const lobbyDisplayKey = "companion.ui.inventory.lobbyView";
  // the lobby's Items view opens in Icons (natively: StationItems' InvItem rows of 64 x 103)
  let lobbyDisplay = $state<"icons" | "details" | "list">("icons");
  if (typeof localStorage !== "undefined") {
    try {
      const saved = localStorage.getItem(lobbyDisplayKey);
      if (saved === "details" || saved === "list") lobbyDisplay = saved;
    } catch {}
  }
  const groupDisplay = $derived(isDocked ? (lobbyHangars ? (view === "ships" ? (lobbyShipView === "cards" ? "details" : lobbyShipView) : lobbyDisplay) : displayMode) : "details");
  // the lobby ships' view (StationShips' availableViewModes): Cards (ShipItemCard, the client's lobby default), Icons, Details, List, kept apart
  const lobbyShipViewKey = "companion.ui.inventory.lobbyShipView";
  let lobbyShipView = $state<"cards" | "icons" | "details" | "list">("cards");
  if (typeof localStorage !== "undefined") {
    try { const saved = localStorage.getItem(lobbyShipViewKey); if (saved === "icons" || saved === "details" || saved === "list") lobbyShipView = saved; } catch {}
  }
  // The lobby Items view's Details / List columns past Name and Quantity, as the client's item scroll shows them
  // (uix.GetItemData / _item_column_value_getter_by_column, shared with the assets windows: invItemColumns.ts) - Group,
  // Size, Slot, Volume, Est. Price (GetInvItemDefaultHiddenHeaders hide Category, Meta and Tech level)
  let lobbyFacts = $state.raw<ReadonlyMap<number, AssetTypeFacts>>(new Map());
  const lobbyColumnsShown = $derived(lobbyHangars && (view === "hangar" || (view === "ships" && lobbyShipView !== "cards")) && groupDisplay !== "icons");
  $effect(() => {
    if (!lobbyColumnsShown) return;
    const typeIDs = [...new Set($inventory.hangar.rows.map((row) => row.typeID))].filter((id) => !lobbyFacts.has(id));
    if (!typeIDs.length) return;
    void flow.assetTypeFacts(typeIDs).then((read) => { lobbyFacts = new Map([...lobbyFacts, ...read]); }).catch(() => {});
  });
  const lobbyNameOf = (kind: NameKind, id: number) => resolvedName($names.resolved, kind, id, "");
  const lobbyText = (label: string, args: Record<string, unknown> = {}) => formatTemplate($words.templates[label] ?? "", args as never, { nameOf: lobbyNameOf });
  const lobbyExtraColumns = $derived(invItemColumns({ text: lobbyText, nameOf: lobbyNameOf, facts: () => lobbyFacts, templates: () => $words.templates })
    .filter((column) => !INV_ITEM_DEFAULT_HIDDEN.includes(column.label) && column.label !== "UI/Common/Name" && column.label !== "UI/Common/Quantity"));
  function lobbyInvItem(row: InventoryItemRow): InvItem {
    // rec.stacksize: an assembled item's stack is 1 (estPrice = stacksize * average price)
    return { itemID: row.itemID, typeID: row.typeID, stacksize: Math.max(1, row.quantity), singleton: row.blueprintCopy ? 2 : row.singleton ? 1 : 0 };
  }
  // InvItem loads the frame for types restricted for Alpha. Only Alpha sees the hover glyph.
  let lobbyOmega = $state.raw<ReadonlyMap<number, boolean>>(new Map());
  let lobbyOmegaRace = $state<number | null>(null);
  $effect(() => {
    const race = $station.online?.raceID ?? null;
    if (!lobbyHangars || race === null) return;
    if (lobbyOmegaRace !== race) {
      lobbyOmegaRace = race;
      lobbyOmega = new Map();
    }
    for (const typeID of new Set($inventory.hangar.rows.map((row) => row.typeID))) {
      if (lobbyOmega.has(typeID)) continue;
      lobbyOmega = new Map([...lobbyOmega, [typeID, false]]);
      void flow.typeRestrictedForAlpha(typeID).then((restricted) => {
        if (restricted && lobbyOmegaRace === race) lobbyOmega = new Map([...lobbyOmega, [typeID, true]]);
      }).catch(() => {});
    }
  });
  const showLobbyOmega = (typeID: number) => lobbyHangars && lobbyOmega.get(typeID) === true;
  const lobbyAlpha = $derived($station.cloneGrade === CLONE_GRADE_ALPHA);
  // ShipItemCard's traits: the hangar ships' info bubble elements' icons (TraitAttributeIcon), read once a type
  let shipTraits = $state.raw<Readonly<Record<number, readonly string[]>>>({});
  $effect(() => {
    if (!lobbyHangars) return;
    const typeIDs = [...new Set($inventory.hangar.rows.filter((row) => row.categoryID === 6).map((row) => row.typeID))].filter((id) => !(id in shipTraits));
    if (!typeIDs.length) return;
    void flow.shipTraitIcons(typeIDs).then((read) => { shipTraits = { ...shipTraits, ...read }; }).catch(() => {});
  });
  // ShipItemCard's faction logo (get_faction_logo_flat(evetypes.GetFactionID(typeID))), read once a type
  let shipFactionLogos = $state.raw<Readonly<Record<number, string | null>>>({});
  $effect(() => {
    if (!lobbyHangars) return;
    const typeIDs = [...new Set($inventory.hangar.rows.filter((row) => row.categoryID === 6).map((row) => row.typeID))].filter((id) => !(id in shipFactionLogos));
    if (!typeIDs.length) return;
    void flow.typeFactionLogos(typeIDs).then((read) => { shipFactionLogos = { ...shipFactionLogos, ...read }; }).catch(() => {});
  });
  // bracketMgr's tables, for the ship cards' group icon (bracketSvc.GetBracketIcon)
  let bracketsReady = $state(false);
  void loadBrackets().then(() => { bracketsReady = true; });
  // A ship's context menu in the client's order: the entries by their menu group (menuUtil.GetMenuGroup - fitting 11, info 7,
  // repair 19, open 3, market 2, the ship 4, compare, repackage / strip 5, reprocess 13) with a separator between groups
  // (natively docked-lobby-card-menu.py, evidence/native-lobby-card-menu-14623.json); every entry carries its place.
  // ("container": an item's menu keeps its own entries as they are and only the container's - 90 and on - go to its end)
  function clientMenuOrder(node: HTMLElement, enabled: "ship" | "container" | false) {
    let on = enabled;
    let observer: MutationObserver | null = null;
    const arrange = () => {
      if (!on) return;
      // moving the focused entry drops its focus (and with it the panel's Escape): give it back after
      const focused = node.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
      observer?.disconnect();
      for (const sep of node.querySelectorAll(":scope > .stn-menu-sep-auto")) sep.remove();
      const items = [...node.querySelectorAll<HTMLElement>(":scope > .stn-menu-item")];
      const placed = items.filter((item) => item.dataset.menuOrder !== undefined).sort((a, b) => Number(a.dataset.menuOrder) - Number(b.dataset.menuOrder));
      let group: string | undefined;
      // the container's own entries (90 and on) close the menu, after any entry that has no place of its own
      const tail = placed.filter((item) => Number(item.dataset.menuOrder) >= 90);
      const head = on === "ship" ? [...placed.filter((item) => Number(item.dataset.menuOrder) < 90), ...items.filter((item) => item.dataset.menuOrder === undefined)]
        : items.filter((item) => !tail.includes(item));
      if (on === "container") { for (const item of head) node.append(item); group = head.length ? "head" : undefined; }
      for (const item of on === "ship" ? [...head, ...tail] : tail) {
        if (group !== undefined && item.dataset.menuGroup !== group) { const sep = document.createElement("div"); sep.className = "stn-menu-sep-auto"; sep.setAttribute("role", "separator"); node.append(sep); }
        group = item.dataset.menuGroup;
        node.append(item);
      }
      focused?.focus();
      observer?.observe(node, { childList: true });
    };
    observer = new MutationObserver(arrange);
    arrange();
    return { update(next: "ship" | "container" | false) { on = next; arrange(); }, destroy() { observer?.disconnect(); } };
  }
  let lobbyViewClicked = $state.raw<ReadonlySet<string>>(new Set());
  function setLobbyShipView(mode: "cards" | "icons" | "details" | "list"): void {
    lobbyShipView = mode;
    try { localStorage.setItem(lobbyShipViewKey, mode); } catch {}
  }
  function setLobbyDisplay(mode: "icons" | "details" | "list"): void {
    lobbyDisplay = mode;
    try { localStorage.setItem(lobbyDisplayKey, mode); } catch {}
  }
  $effect(() => {
    if (!lobbyHangars && isDocked) {
      try { localStorage.setItem(displayKey, displayMode); } catch {}
    }
  });
  $effect(() => {
    if (inventoryVaultRequested && !lobbyHangars) untrack(() => goTo("plexVault"));
  });
  $effect(() => {
    if (lobbyHangars) return;
    const show = (event: Event) => {
      const next = (event as CustomEvent<"ship" | "container">).detail;
      if (next === "ship" || next === "container") goTo(next);
    };
    window.addEventListener("companion:station-inventory-location", show);
    return () => window.removeEventListener("companion:station-inventory-location", show);
  });
  // neocomInventoryBadging docked: this panel is the station's Inventory - an item made while it shows a hangar is not
  // badged (Inventory.IsOpenByWindowClass), and a hangar shown is seen once another place is shown after it or the
  // panel closes (OnInventoryContainerShown / OnStationServicesHangarDeselected / OnInventoryClosed)
  const BADGE_PLACE: Partial<Record<View, BadgePlace>> = { hangar: "StationItems", ships: "StationShips" };
  let shownPlace: BadgePlace | null = null;
  $effect(() => {
    const place = BADGE_PLACE[view] ?? null;
    untrack(() => {
      if (shownPlace && shownPlace !== place) markPlaceSeen(shownPlace);
      if (!shownPlace && place) inventoryWindowsOpen.update((n) => n + 1);
      if (shownPlace && !place) inventoryWindowsOpen.update((n) => n - 1);
      shownPlace = place;
    });
  });
  onMount(() => () => { if (shownPlace) { markPlaceSeen(shownPlace); inventoryWindowsOpen.update((n) => n - 1); shownPlace = null; } });
  let query = $state("");
  let itemFilters = $state<readonly InventoryFilter[]>([]);
  let filterPrices = $state<ReadonlyMap<number, number | null> | null>(null);
  let filterPriceError = $state(false);
  let filterTypeFacts = $state<ReadonlyMap<number, InventoryFilterFacts>>(new Map());
  let filterItemFitting = $state<ReadonlyMap<number, InventoryFilterFacts>>(new Map());
  let filterTypeError = $state(false);
  let filterItemError = $state(false);
  const typeFilterFields = $derived([...new Set(itemFilters.flatMap(([, , conditions]) => conditions.map(([field]) => field)))]
    .filter(field => TYPE_FILTER_FIELDS.has(field)).sort((a, b) => a - b).join(","));
  const itemFilterFields = $derived(typeFilterFields.split(",").map(Number).filter(field => ITEM_FITTING_FILTER_FIELDS.has(field)).join(","));
  const needsFilterPrices = $derived(itemFilters.some(([, , conditions]) => conditions.some(([field]) => field === FILTER_FIELD.price)));
  $effect(() => { if (!$station.online?.characterID) itemFilters = []; });
  $effect(() => {
    if (!needsFilterPrices) return;
    let current = true;
    filterPriceError = false;
    void flow.cfgAveragePrices().then(prices => {
      if (current) { filterPrices = prices; filterPriceError = prices === null; }
    }).catch(() => { if (current) filterPriceError = true; });
    return () => { current = false; };
  });
  let sort = $state<SortOrder>({ key: "name", dir: 1 });
  // ⚠ NUMBER, NOT TEXT. The Qty box is `<input type="number">` and Svelte binds
  // one back as a number (null while it is empty), so typing this as a string
  // was wrong about its own state and crashed the move that read it.
  let moveQty = $state<number | null>(null);
  let busy = $state(false);
  let error = $state("");
  /** Which bays the player has folded away, by bay key. */
  let collapsedBays = $state<Record<string, boolean>>({});

  // A selection only ever means something inside ONE place; ticking somewhere
  // else starts over. The ticked IDS live in the store; WHERE they were ticked
  // is this panel's own business.
  let selectionPlace = $state<InventoryPlace | null>(null);

  /**
   * The move or trash waiting to be confirmed, and nothing else. Every move is
   * confirmed — a stack sent to the wrong hold is a trip back, and a trashed
   * stack is gone for good.
   */
  type Pending =
    | { readonly kind: "move"; readonly place: InventoryPlace; readonly label: string }
    | { readonly kind: "trash" };
  let pending = $state<Pending | null>(null);

  /** The row whose "▾" menu is open, and where to draw it. */
  let menu = $state<{
    row: InventoryItemRow;
    place: InventoryPlace;
    targets: readonly MoveDestination[];
    x: number;
    y: number;
    contextAnchor?: HTMLElement;
    anchorScrollTop?: number;
    implants?: readonly ImplantItem[];
    booster?: { count: number; consume: () => Promise<void> };
    ship?: boolean;
    repackageItems?: readonly PersonalAssetSelection[];
    marketDetails?: boolean;
    sellItems?: readonly PersonalAssetSelection[];
    /** OfferCreateContract (itemCheckers.py 283 to 299): contractable, not the active ship, the pilot's own, directly in the personal hangar - QuickContract, contracts.OpenCreateContract(items). */
    createContractItems?: readonly { readonly itemID: number; readonly stationID: number }[];
    /** laid out but not shown until its late reads settle (the client shows a menu whole) */
    building?: boolean;
  } | null>(null);
  // the item menu's TRADEGROUP after View Market Details (menusvc: BuyThisType, FindInContracts, FindPersonalAssets, AddTypeToMarketQuickbar)
  const MARKET_MENU_WORDS = ["UI/Inventory/ItemActions/BuyThisType", "UI/Inventory/ItemActions/FindInContracts", "UI/Inventory/ItemActions/FindPersonalAssets", "UI/Inventory/ItemActions/AddTypeToMarketQuickbar",
    "UI/Compare/CompareButton", "UI/Fitting/FittingWindow/SimulateShipFitting", "UI/Inventory/ItemActions/ViewContents", "UI/Insurance/InsuranceWindow/Commands/Insure"];
  let panelEl = $state<HTMLElement | null>(null);
  // whether the content scrolls (the lobby's Hangars lists narrow their rows 16 then, as the client's clipper beside its Scrollbar)
  let contentEl = $state<HTMLDivElement | null>(null);
  let contentScrolls = $state(false);
  $effect(() => {
    const el = contentEl;
    if (!el) return;
    const check = () => { contentScrolls = el.scrollHeight > el.clientHeight + 0.5; };
    const resized = new ResizeObserver(check);
    resized.observe(el);
    const changed = new MutationObserver(check);
    changed.observe(el, { childList: true, subtree: true });
    check();
    return () => { resized.disconnect(); changed.disconnect(); };
  });
  // on the play page every menu is the client's ContextMenu: its entries in menuUtil.menuHierarchy group order (clientMenuOrder)
  const inPlayPage = $derived(!!panelEl?.closest(".fly-windows"));

  /** Escape closes whichever popover is open, before anything else reads it. */
  function onKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape") return;
    if (menu === null && !targetMenuOpen) return;
    const anchor = menu?.contextAnchor;
    menu = null;
    targetMenuOpen = false;
    anchor?.focus();
    event.stopPropagation();
  }
  /** The narrow tier's "Move to… ▾": one control instead of a row of them. */
  let targetMenuOpen = $state(false);

  const selection = $derived($inventory.selection);
  // corvetteButton.py: the lobby's button is out of use aboard a corvette, which it tells by the hull's group.
  const aboardCorvette = $derived($flight.status?.shipGroupID === GROUP_CORVETTE);
  const openShip = $derived($inventory.openShip);
  const container = $derived($inventory.container);
  // invControllers.ItemWreck / ItemFloatingCargo: a wreck or a can in space is lootable where its ball's group is one of
  // LOOT_GROUPS (wreck, cargo, freight, spawn and spew containers, overseer's belongings, mission container, auto
  // looter, mobile home), and the window offers Loot All (GetSpecialActions).
  const LOOT_GROUPS = new Set([186, 12, 649, 306, 1207, 496, 952, 1250, 1246]);
  const lootable = $derived(!isDocked && container !== null && container !== undefined
    && LOOT_GROUPS.has($space.snapshot?.entities.find((e) => e.itemID === container.itemID)?.groupID ?? -1));
  // invWindow.RemoveItem / OnWreckLootAll -> RemoveWreckEntryOrClose: in space, a loot-group container left empty (its
  // last item taken, or Loot All) closes the window (CloseByUser; LOOT_GROUPS_NOCLOSE, the auto looter and the mobile
  // home, stay open); and _DoBallRemove: a container whose ball leaves the park is no longer shown. Only for one seen
  // as lootable in the park first, so that a snapshot not yet holding it closes nothing.
  const LOOT_GROUPS_NOCLOSE = new Set([1250, 1246]);
  let lootSeen: { itemID: number; groupID: number; hadRows: boolean } | null = null;
  function leaveContainer(): void {
    lootSeen = null;
    view = "ship";
    void flow.openContainer(null).catch(() => {});
    onClose?.();
  }
  $effect(() => {
    const c = container;
    if (isDocked || !c) { lootSeen = null; return; }
    const ball = $space.snapshot?.entities.find((e) => e.itemID === c.itemID) ?? null;
    if (lootable && lootSeen?.itemID !== c.itemID) lootSeen = { itemID: c.itemID, groupID: ball?.groupID ?? -1, hadRows: false };
    if (!lootSeen || lootSeen.itemID !== c.itemID) return;
    if (!ball && $space.snapshot) { untrack(leaveContainer); return; }
    if (c.rows.length > 0) { lootSeen.hadRows = true; return; }
    if (lootSeen.hadRows && !LOOT_GROUPS_NOCLOSE.has(lootSeen.groupID)) untrack(leaveContainer);
  });
  /** LootAll: every item in it to the ship's cargo hold at once (ShipCargo().AddItems, the one MultiAdd). */
  function lootAll(): void {
    const c = container;
    if (!c || c.rows.length === 0) return;
    void run(() => flow.transferItems(c.rows.map((r) => r.itemID), { kind: "container", itemID: c.itemID }, { kind: "cargo" }));
  }

  $effect(() => {
    if (ping > 0) {
      view = "ship";
    }
  });

  // A can or a wreck opened by Open Cargo (flow.openCargo): its place shown, as the client's Inventory.OpenOrShow
  // shows it in the primary window; also where this window is drawn for it.
  // svelte-ignore state_referenced_locally
  const cargoShown = flow.cargoShown;
  let servedCargoShown = 0;
  $effect(() => {
    const shown = $cargoShown;
    if (lobbyHangars || shown === null || shown.n === servedCargoShown) return;
    servedCargoShown = shown.n;
    if ($inventory.container?.itemID === shown.itemID) view = "container";
  });

  // A hold asked for from outside the inventory is unfolded on the requested hull.
  const holdRequests = shipHoldTarget.requests;
  let explicitHoldRequested = false;
  $effect(() => {
    if (lobbyHangars) return;
    void $holdRequests;
    const hold = untrack(() => shipHoldTarget.take());
    if (hold === null) return;
    untrack(() => {
      const { key, shipID } = hold;
      explicitHoldRequested = shipID !== null;
      view = "ship";
      collapsedBays = { ...collapsedBays, [key]: false };
      const inventory = store.inventory.get();
      const target = shipID ?? inventory.activeShipID;
      void (async () => {
        if (target !== null && inventory.openShip?.itemID !== target) await flow.openShipBays(target).catch(() => {});
        await tick();
        document.querySelector(`[data-bay-group="${key}"]`)?.scrollIntoView({ block: "nearest" });
      })();
    });
  });

  // The container closed under us (or was never open): fall back rather than
  // sit on a location that no longer exists.
  $effect(() => {
    if (view === "container" && !$inventory.container) {
      view = "hangar";
    }
  });

  // --- names ----------------------------------------------------------------

  /** uix.GetItemName: a named item's own name (cfg.evelocations) where it has one, its type's otherwise. */
  function nameOf(row: InventoryItemRow): string {
    const own = isNamedItem(row) ? $names.resolved[nameKey("evelocation", row.itemID)] : null;
    return typeof own === "string" && own !== "" ? own : resolvedName($names.resolved, "type", row.typeID);
  }

  function nameOnly(id: number | null, kind: NameKind): string {
    return resolvedName($names.resolved, kind, id, "—");
  }

  /** The corporations with an office here, by name, as the retail lobby lists them. */
  const officeRows = $derived(
    ($station.offices?.corporationIDs ?? [])
      .map((corporationID) => ({ corporationID, name: nameOnly(corporationID, "corporation") }))
      .sort((left, right) => left.name.localeCompare(right.name) || left.corporationID - right.corporationID),
  );

  function typeName(typeID: number | null): string {
    if (typeID === null || typeID <= 0) {
      return "your ship";
    }
    return $names.resolved[nameKey("type", typeID)] ?? "your ship";
  }

  const inventoryRows = $derived([
    ...$inventory.hangar.rows, ...$inventory.cargo.rows, ...($inventory.container?.rows ?? []),
    ...$inventory.corp.divisions.flatMap(division => division.rows),
    ...($inventory.openShip?.bays.flatMap(bay => bay.items ?? []) ?? []),
  ]);
  const filterTypeIDs = $derived(typeFilterFields ? [...new Set(inventoryRows.map(row => row.typeID))]
    .sort((a, b) => a - b).join(",") : "");
  const filterItemKeys = $derived(itemFilterFields ? [...new Set(inventoryRows.map(row => `${row.itemID}:${row.typeID}`))].sort().join(",") : "");
  $effect(() => {
    const ids = filterTypeIDs;
    const fields = typeFilterFields;
    if (!fields || !ids) return;
    const wanted = new Set(fields.split(",").map(Number));
    const raceID = wanted.has(FILTER_FIELD.clone) ? $station.online?.raceID ?? null : null;
    let current = true;
    filterTypeError = false;
    void loadInventoryFilterFacts(ids.split(",").map(Number), wanted, flow.requestOptions(), raceID).then(facts => {
      if (!current) return;
      filterTypeFacts = facts;
      filterTypeError = [...facts.values()].some(row => [...wanted].some(field => row[field] === undefined));
    }).catch(() => { if (current) filterTypeError = true; });
    return () => { current = false; };
  });
  $effect(() => {
    const keys = filterItemKeys;
    const fields = itemFilterFields;
    if (!keys || !fields) { filterItemFitting = new Map(); filterItemError = false; return; }
    let current = true;
    const wanted = new Set(fields.split(",").map(Number));
    const items = keys.split(",").map(key => {
      const [itemID, typeID] = key.split(":").map(Number);
      return { itemID: itemID!, typeID: typeID! };
    });
    // Until this read finishes, a type default cannot distinguish a stock item from a modified one.
    filterItemFitting = new Map(items.map(({ itemID }) => [itemID, {}]));
    filterItemError = false;
    void loadInventoryItemFittingFacts(items, wanted, flow.requestOptions()).then(facts => {
      if (!current) return;
      filterItemFitting = facts;
      filterItemError = [...facts.values()].some(row => [...wanted].some(field => row[field] === undefined));
    }).catch(() => { if (current) filterItemError = true; });
    return () => { current = false; };
  });

  // R7c — every typeID on screen resolves to a NAME, batched and cached by the
  // flow. Fire-and-forget so rows render at once and gain their names.
  $effect(() => {
    const refs: NameRef[] = [];
    const ship = $inventory.openShip;
    for (const row of inventoryRows) {
      refs.push({ kind: "type", id: row.typeID });
      // A named item's own name, as the client names it (uix.GetItemName).
      if (isNamedItem(row)) refs.push({ kind: "evelocation", id: row.itemID });
      if (row.categoryID) {
        refs.push({ kind: "category", id: row.categoryID });
      }
    }
    if ($inventory.container) {
      refs.push({ kind: "type", id: $inventory.container.typeID });
    }
    if (ship && ship.typeID > 0) {
      refs.push({ kind: "type", id: ship.typeID });
    }
    const bits = $station.bits;
    if (bits) {
      if (bits.ownerID) refs.push({ kind: "owner", id: bits.ownerID });
      if (bits.stationTypeID) refs.push({ kind: "type", id: bits.stationTypeID });
    }
    for (const guest of $station.guests) {
      refs.push({ kind: "character", id: guest.characterID });
      if (guest.corporationID) refs.push({ kind: "corporation", id: guest.corporationID });
      if (guest.allianceID) refs.push({ kind: "alliance", id: guest.allianceID });
    }
    for (const corporationID of $station.offices?.corporationIDs ?? []) {
      refs.push({ kind: "corporation", id: corporationID });
    }
    // the lobby ship cards' group line (ShipItemCard: the ship's group name)
    // (the typeGroup name kind is keyed by the type: its group's name)
    if (lobbyHangars) for (const typeID of new Set($inventory.hangar.rows.map((row) => row.typeID))) refs.push({ kind: "typeGroup", id: typeID });
    if (refs.length > 0) {
      flow.requestNames(refs);
    }
  });

  // --- doing things ---------------------------------------------------------

  async function run(action: () => Promise<void>): Promise<void> {
    if (busy) {
      return;
    }
    busy = true;
    error = "";
    try {
      await action();
    } catch (cause) {
      error = isSessionLost(cause)
        ? "The live session ended (idle timeout or another client took over)."
        : panelErrorWords(cause);
    } finally {
      busy = false;
    }
  }

  onMount(() => {
    flow.requestWords([ABYSS_WINDOW_LABELS.activateKey, PVP_FILAMENT_ACTIVATE_LABEL, CONFIRM_MOVE_TO_NEWBIE_SHIP, ASSEMBLE_CONTAINER_LABEL, RESCULPT_CERTIFICATE_LABEL,
      "UI/Inventory/AssetSafety/AssetSafetyDeliveries", REPAIR_QUOTE_LABEL, REPACKAGE_LABEL, "UI/Inventory/ItemActions/CreateContract", SPLIT_STACK_LABEL, PLUG_IN_LABEL, CONSUME_BOOSTER_LABEL,
      MARKET_DETAILS_LABEL, SELL_ITEM_LABEL, SELL_ITEMS_LABEL, MOVE_TO_PLEX_VAULT, ...MARKET_MENU_WORDS]);
    void run(async () => {
      await flow.loadInventory();
      if (lobbyHangars) return;
      await flow.loadCorpHangar();
      // Open the ACTIVE hull's bays up front, so the panel lands on what the
      // player is flying instead of asking them to pick a ship first.
      const activeID = store.inventory.get().activeShipID;
      if (activeID !== null && !explicitHoldRequested) {
        await flow.openShipBays(activeID).catch(() => {});
      }
    });
  });

  /** Re-read everything this panel shows, including the station's own row. */
  function refreshAll(): void {
    void run(async () => {
      await flow.loadInventory();
      await flow.loadCorpHangar();
      const open = store.inventory.get().openShip;
      if (open) {
        await flow.openShipBays(open.itemID);
      }
      await flow.refreshStationPanel();
    });
  }

  // --- selection ------------------------------------------------------------

  function clearPending(): void {
    pending = null;
    menu = null;
    targetMenuOpen = false;
  }

  function toggle(row: InventoryItemRow, place: InventoryPlace): void {
    clearPending();
    if (!samePlace(selectionPlace, place)) {
      // Ticking in a new place starts over — a tick made in the hangar must
      // never be applied to a corporation division.
      flow.clearSelection();
      selectionPlace = place;
    }
    flow.toggleSelection(row.itemID);
    // InvItem.Select -> MarkAsSeen
    markItemSeen(row.itemID);
  }

  function isPicked(row: InventoryItemRow, place: InventoryPlace): boolean {
    return samePlace(selectionPlace, place) && selection.includes(row.itemID);
  }

  /** Tick every row shown in this group, or untick the lot. */
  function toggleGroup(group: Group, allPicked: boolean): void {
    clearPending();
    flow.clearSelection();
    if (allPicked) {
      selectionPlace = null;
      return;
    }
    selectionPlace = group.place;
    for (const row of group.shown) {
      flow.toggleSelection(row.itemID);
    }
  }

  function clearSelection(): void {
    clearPending();
    flow.clearSelection();
    selectionPlace = null;
  }

  /** The ticked rows, resolved back to rows in the place they were ticked in. */
  const selectedRows = $derived.by<readonly InventoryItemRow[]>(() => {
    const place = selectionPlace;
    if (!place) {
      return [];
    }
    return rowsIn($inventory, place).filter((row) => selection.includes(row.itemID));
  });

  /**
   * ⚠ COUNTED FROM THE ROWS, NOT FROM THE TICKED IDS. The two disagree the
   * moment a mutation succeeds: the ids the server has just moved are still in
   * the store's selection, but they are no longer rows in the place they were
   * ticked in. Counting ids put "1 selected · 0 m³" in the bar after a completed
   * move — a selection the bar could not act on and a volume of nothing.
   */
  const selectedCount = $derived(selectedRows.length);
  const selectedVolume = $derived(sumVolume(selectedRows));

  /**
   * The m³ a move sends. Where it is a part of the one ticked stack, that is the quantity the move itself sends
   * (`moveQuantityFor`: a typed one, or what fits in a ship hold); before a destination is picked, the typed one.
   * Otherwise the whole selection. Both said the whole stack's m³ when only the typed part of it moved.
   */
  function movingVolume(destination: InventoryPlace | null): number | null {
    const row = selectedRows.length === 1 ? selectedRows[0]! : null;
    if (row === null) return selectedVolume;
    let quantity = parseMoveQuantity(moveQty);
    if (destination !== null) {
      const verdict = moveQuantityFor({ inventory: $inventory, destination, selection, selectedRows, typedQuantity: moveQty });
      quantity = verdict.kind === "move" ? verdict.quantity : null;
    }
    return quantity === null || quantity >= row.quantity ? selectedVolume : totalVolume({ ...row, quantity });
  }
  const barVolume = $derived(movingVolume(null));
  const pendingVolume = $derived(pending?.kind === "move" ? movingVolume(pending.place) : selectedVolume);
  const mergeable = $derived(
    selectedRows.length === 2 && canMergeStacks(selectedRows[0]!, selectedRows[1]!),
  );
  /** The quantity box is only meaningful for ONE loose stack of more than one. */
  const showQty = $derived(
    selectedRows.length === 1 && !selectedRows[0]!.singleton && selectedRows[0]!.quantity > 1,
  );

  // --- where things can go --------------------------------------------------

  function containerName(): string {
    const open = $inventory.container;
    if (!open) {
      return "Container";
    }
    const safetyDivision = open.safety?.divisions.find(division => division.divisionID === open.safety?.divisionID);
    if (safetyDivision?.name) return `${open.name ?? ""} / ${safetyDivision.name}`;
    if (open.name !== undefined) return open.name;
    return resolvedName($names.resolved, "type", open.typeID) || "Container";
  }

  /**
   * Where the contents of ONE place can be sent.
   *
   * ⚠ Per PLACE, not per location. The bays view is several places at once, and
   * a row in the ore hold must not be offered a move to the ore hold — so each
   * group asks for its own list, and the quick-move button on a row reads
   * correctly before anything is ticked.
   */
  function targetsFrom(place: InventoryPlace | null): readonly MoveDestination[] {
    return moveDestinations($inventory, place, containerName(), isDocked);
  }

  /** The place the current location IS, for the action bar before a tick. */
  function viewPlace(): InventoryPlace | null {
    if (view === "hangar") return { kind: "hangar" };
    if (view === "corp") return { kind: "corp", division: $inventory.corp.selectedDivision };
    if (view === "container" && container) return { kind: "container", itemID: container.itemID };
    return null;
  }

  /** What the action bar offers: the place the selection was made in wins. */
  const targets = $derived(targetsFrom(selectionPlace ?? viewPlace()));

  function destinationCapacity(place: InventoryPlace): CapacityInfo | null {
    if (place.kind === "cargo") {
      return $inventory.cargo.capacity;
    }
    if (place.kind === "shipBay") {
      const bay = $inventory.openShip?.bays.find((entry) => entry.key === place.bay);
      return bay?.capacity ?? null;
    }
    if (place.kind === "container") {
      return $inventory.container?.capacity ?? null;
    }
    // The station hangar and the corporation divisions have no real limit.
    return null;
  }

  /** Ask for a move of the current selection. Nothing moves until it is confirmed. */
  function askMove(destination: MoveDestination): void {
    if (selectedCount === 0) {
      return;
    }
    menu = null;
    targetMenuOpen = false;
    pending = { kind: "move", place: destination.place, label: destination.label };
  }

  /** A row's own move button: it becomes the selection, then asks. */
  function askMoveOne(row: InventoryItemRow, place: InventoryPlace, destination: MoveDestination): void {
    flow.clearSelection();
    selectionPlace = place;
    flow.toggleSelection(row.itemID);
    menu = null;
    pending = { kind: "move", place: destination.place, label: destination.label };
  }

  function askTrash(): void {
    if (selectedCount === 0) {
      return;
    }
    menu = null;
    pending = { kind: "trash" };
  }

  async function confirmPending(): Promise<void> {
    const asked = pending;
    if (!asked) {
      return;
    }
    if (asked.kind === "trash") {
      const place = selectionPlace;
      if (!place || selection.length === 0) {
        return;
      }
      await run(async () => {
        await flow.trashItems([...selection], place);
        finishAction();
      });
      return;
    }
    const from = selectionPlace;
    if (!from || selection.length === 0) {
      return;
    }
    // HOW MUCH to send is the model's decision: a typed quantity wins, and
    // otherwise a single stack into a ship hold is clamped to what fits,
    // because the server refuses an overflowing move outright rather than
    // partially filling it.
    const verdict = moveQuantityFor({
      inventory: $inventory,
      destination: asked.place,
      selection,
      selectedRows,
      typedQuantity: moveQty,
    });
    if (verdict.kind === "refused") {
      error = verdict.message;
      pending = null;
      return;
    }
    await run(async () => {
      await flow.transferItems([...selection], from, asked.place, verdict.quantity);
      finishAction();
    });
  }

  /**
   * What every successful mutation leaves behind: nothing. The ticked ids are
   * dropped too — they name rows that are no longer where they were ticked, and
   * leaving them in the store makes the action bar offer to act on them again.
   */
  function finishAction(): void {
    flow.clearSelection();
    selectionPlace = null;
    // The amount goes with the selection it was typed for: leaving it behind
    // silently splits the NEXT stack somebody ticks.
    moveQty = null;
    pending = null;
    targetMenuOpen = false;
    menu = null;
  }

  async function mergeSelection(): Promise<void> {
    const place = selectionPlace;
    const order = mergeOrder(selectedRows);
    if (!place || !order) {
      return;
    }
    await run(async () => {
      await flow.mergeStacks(order.source.itemID, order.destination.itemID, place);
      finishAction();
    });
  }

  // --- the row menu ---------------------------------------------------------
  //
  // ⚠ ABSOLUTE, NOT FIXED, AND OUTSIDE THE SCROLLER. It is positioned against
  // the panel deliberately, which keeps it attached while the dock column is
  // dragged. (The panel's `container-type: inline-size` is NOT what rules out
  // `fixed`: measured 2026-10-17, a fixed child of an inline-size or size
  // container lands where it is asked. `filter`, `backdrop-filter` and
  // `contain: layout` are what move it, as inside a `.win`: ui/portal.ts.) It
  // is rendered at the panel's root rather than inside the scrolling list, so
  // opening it can never make the list taller.
  function openMenu(
    event: MouseEvent,
    row: InventoryItemRow,
    place: InventoryPlace,
    where: readonly MoveDestination[],
  ): void {
    event.stopPropagation();
    const button = event.currentTarget as HTMLElement;
    const panel = panelEl;
    if (!panel) {
      return;
    }
    const anchor = button.getBoundingClientRect();
    const frame = panel.getBoundingClientRect();
    const height = 34 + (where.length + (activatable(row, place) ? 1 : 0) + (assemblable(row, place) ? 1 : 0)) * 30;
    const width = 190;
    // Below the button, flipped above when there is no room, and clamped so the
    // menu is never drawn off the side of a narrow panel.
    const below = anchor.bottom - frame.top + 4;
    const above = anchor.top - frame.top - height - 4;
    menu = {
      row,
      place,
      targets: where,
      x: Math.max(4, Math.min(anchor.right - frame.left - width, frame.width - width - 4)),
      y: below + height > frame.height ? Math.max(4, above) : below,
    };
  }

  // --- dragging (R78) -------------------------------------------------------
  //
  // An accelerator, not a replacement: tick-then-move is untouched. A drag
  // reuses the SELECTION rather than carrying its own item list, so a dropped
  // stack goes through exactly the same confirm and the same fit clamp.
  let dropPlaceKey = $state<string | null>(null);

  function startDrag(event: DragEvent, row: InventoryItemRow, place: InventoryPlace): void {
    if (!isPicked(row, place)) {
      flow.clearSelection();
      selectionPlace = place;
      flow.toggleSelection(row.itemID);
      clearPending();
    }
    const payload: DragPayload = {
      kind: "inventoryItem",
      itemID: row.itemID,
      typeID: row.typeID,
      itemIDs: selection,
      from: place,
    };
    event.dataTransfer?.setData(DRAG_MIME, encodeDrag(payload));
    const marketRows = selectedRows.length ? selectedRows : [row];
    event.dataTransfer?.setData(MARKET_ITEM_DRAG_MIME, JSON.stringify(marketRows.map(({ typeID }) => ({ typeID }))));
    event.dataTransfer?.setData("text/plain", nameOf(row));
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = "copyMove";
    }
  }

  function overPlace(event: DragEvent, place: InventoryPlace): void {
    if (!carriesOurPayload(event.dataTransfer?.types as string[] | undefined)) {
      return;
    }
    // preventDefault is what MAKES an element a drop target; without it the
    // browser refuses the drop and shows the "no entry" cursor.
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = "move";
    }
    dropPlaceKey = placeKey(place);
  }

  function dropOnPlace(event: DragEvent, place: InventoryPlace, label: string): void {
    dropPlaceKey = null;
    event.preventDefault();
    const payload = decodeDrag(event.dataTransfer?.getData(DRAG_MIME) ?? null);
    if (event.shiftKey && isDocked && payload?.kind === "inventoryItem" &&
        (payload.itemIDs?.length ?? 1) === 1 && samePlace(payload.from, place) &&
        (place.kind === "hangar" || place.kind === "cargo")) {
      const stack = rowsIn($inventory, place).find(row => row.itemID === payload.itemID);
      if (stack && !stack.singleton && stack.quantity > 1) {
        const kind = place.kind;
        void run(() => flow.splitInventoryStack(stack.itemID, kind));
        return;
      }
    }
    const verdict = dropOnPlaceVerdict(payload, place);
    if (verdict !== null) {
      // Refused, and SAID — through the panel's own message line, so a rejected
      // drop reads the same way a rejected click does.
      error = verdict;
      return;
    }
    // One item off a slot of the active ship, onto this place (invControllers BaseInvContainer.AddItems 509 to 517):
    // a module is UnloadModuleToContainer to its container, a charge UnloadAmmoToContainer. It carries no selection.
    if (payload?.kind === "fittedModule" || payload?.kind === "fittedCharge") {
      const taken = payload;
      void run(async () => {
        // (Each re-reads every open place itself: the open container it went into too.)
        if (taken.kind === "fittedModule") await flow.unloadModuleToPlace(taken.itemID, place);
        else await flow.unloadChargeToPlace(taken.flagID, place);
      });
      return;
    }
    if (payload?.kind !== "inventoryItem") return;
    const dragged = new Set(payload.itemIDs ?? [payload.itemID]);
    const sourceRows = rowsIn($inventory, payload.from).filter(row => dragged.has(row.itemID));
    if (!sourceRows.some(row => row.itemID === payload.itemID)) return;
    flow.clearSelection();
    selectionPlace = payload.from;
    for (const row of sourceRows) flow.toggleSelection(row.itemID);
    pending = { kind: "move", place, label };
  }

  function overPlexVault(event: DragEvent): void {
    if (isDocked && !busy) acceptPlexVaultDrag(event);
  }

  function dropInPlexVault(event: DragEvent): void {
    if (!isDocked || busy) return;
    const deposit = readPlexVaultDrop(event, $inventory, flow);
    if (!deposit) return;
    if (view !== "plexVault") goTo("plexVault");
    void run(() => flow.depositVaultPlex(deposit.source, deposit.stacks));
  }

  // --- the groups a location is made of -------------------------------------

  interface Group {
    readonly key: string;
    readonly title: string;
    readonly place: InventoryPlace;
    /** null means the contents could not be READ. `[]` means we looked. */
    readonly rows: readonly InventoryItemRow[] | null;
    /** The rows after the filter and the sort — what is actually drawn. */
    readonly shown: readonly InventoryItemRow[];
    readonly capacity: CapacityInfo | null;
    /** A real limit to fill toward, or a place that only reports room used. */
    readonly hasLimit: boolean;
    readonly collapsible: boolean;
    readonly collapsed: boolean;
    readonly readOnly: boolean;
    readonly error: string | null;
    readonly emptyText: string;
    /** Where this place's contents may be sent. Excludes the place itself. */
    readonly targets: readonly MoveDestination[];
    /** The native header stacks the selected controller's own locationFlag. */
    readonly stackKey: Parameters<AppFlow["stackContainer"]>[0] | null;
  }

  function stackCount(g: Group): string {
    if (g.rows === null) {
      return "";
    }
    return g.rows.length === 1 ? "1 stack" : `${g.rows.length} stacks`;
  }

  function lobbyQuickMatch(row: InventoryItemRow, name: string): boolean {
    const input = query.toLowerCase();
    if (input === "" || String(row.itemID) === input) return true;
    return name.toLowerCase().includes(input) || typeName(row.typeID).toLowerCase().includes(input);
  }

  function shownByFilters(row: InventoryItemRow): boolean {
    const name = nameOf(row);
    // the lobby's InvContQuickFilter (container.py QuickFilter): the text as typed, lowered - the itemID exactly, or in the
    // item's name or its type's name
    if (lobbyHangars ? !lobbyQuickMatch(row, name) : !matchesFilter(name, query)) return false;
    const price = filterPrices?.get(row.typeID);
    const facts = { ...filterTypeFacts.get(row.typeID),
      ...(filterPrices === null ? {} : { [FILTER_FIELD.price]: price == null ? null : roundInventoryFilterPrice(price) }) };
    const fitting = filterItemFitting.get(row.itemID);
    if (fitting) {
      delete facts[FILTER_FIELD.cpu];
      delete facts[FILTER_FIELD.power];
      Object.assign(facts, fitting);
    }
    return itemFilters.every(filter => matchInventoryFilter(row, name, filter, facts) !== false);
  }

  function present(rows: readonly InventoryItemRow[]): readonly InventoryItemRow[] {
    return lobbyHangars && lobbySort ? lobbySortRows(rows.filter(shownByFilters)) : sortInventoryRows(rows.filter(shownByFilters), sort, nameOf);
  }

  // The lobby container menu's Sort By (container.py GetContainerMenu / SortIconsBy: name, qty, type, estPrice, each with its
  // reverse) - kept for the panel's lobby views once chosen
  type LobbySortKey = "name" | "qty" | "type" | "estPrice";
  let lobbySort = $state<{ key: LobbySortKey; reversed: boolean } | null>(null);
  let lobbySortOpen = $state(false);
  function lobbySortRows(rows: readonly InventoryItemRow[]): readonly InventoryItemRow[] {
    const order = lobbySort;
    if (!order) return rows;
    const price = (row: InventoryItemRow) => (lobbyFacts.get(row.typeID)?.averagePrice ?? 0) * Math.max(1, row.quantity);
    const value = (row: InventoryItemRow): string | number => order.key === "name" ? nameOf(row).toLowerCase() : order.key === "qty" ? (row.singleton ? 0 : row.quantity)
      : order.key === "type" ? typeName(row.typeID).toLowerCase() : price(row);
    const sorted = [...rows].sort((a, b) => { const x = value(a), y = value(b); return typeof x === "string" ? x.localeCompare(y as string) : (x as number) - (y as number); });
    return order.reversed ? sorted.reverse() : sorted;
  }
  function lobbyMenuGroup(): Group | null {
    return view === "hangar" ? hangarGroup : view === "ships" && lobbyShipView !== "cards" ? lobbyShipsGroup : null;
  }
  // container.py SelectAll / InvertSelection: the scroll's every entry selected, or each entry's selection flipped
  function lobbySelectAll(group: Group): void {
    clearPending();
    flow.clearSelection();
    selectionPlace = group.place;
    for (const row of group.shown) flow.toggleSelection(row.itemID);
  }
  function lobbyInvertSelection(group: Group): void {
    const was = new Set(samePlace(selectionPlace, group.place) ? selection : []);
    clearPending();
    flow.clearSelection();
    selectionPlace = group.place;
    for (const row of group.shown) if (!was.has(row.itemID)) flow.toggleSelection(row.itemID);
  }

  function makeGroup(over: Partial<Group> & Pick<Group, "key" | "title" | "place" | "rows">): Group {
    const rows = over.rows;
    return {
      shown: rows === null ? [] : present(rows),
      capacity: null,
      hasLimit: false,
      collapsible: false,
      collapsed: false,
      readOnly: false,
      error: null,
      // ⚠ FOUND LIVE: THIS NAMED THE HANGAR TO A PILOT IN SPACE, who has none.
      // The sentence was written for the docked panel, where "the hangar" is
      // one tab away; out on a belt it points at a place the player cannot
      // reach and the server will not move anything into.
      emptyText: isDocked
        ? "Empty — move things here from the hangar."
        : "Empty — move things here from your other bays, or from a container on the grid.",
      targets: targetsFrom(over.place),
      stackKey: null,
      ...over,
    } as Group;
  }

  const bayGroups = $derived.by<readonly Group[]>(() => {
    const ship = openShip;
    if (!ship) {
      return [];
    }
    return orderedPresentBays(ship).map((bay: ShipBay) =>
      makeGroup({
        key: bay.key,
        title: bay.label,
        place: bayPlace(bay),
        rows: bay.items,
        capacity: bay.capacity,
        hasLimit: true,
        collapsible: true,
        collapsed: collapsedBays[bay.key] === true,
        readOnly: !bayIsActionable(ship.itemID, bay, $inventory.activeShipID),
        error: bay.error,
        stackKey: bayIsActionable(ship.itemID, bay, $inventory.activeShipID)
          ? bay.key === "cargo" ? "cargo" : { kind: "shipBay", bay: bay.key }
          : null,
      }),
    );
  });

  const selectedDivision = $derived(
    $inventory.corp.divisions.find(
      (entry) => entry.division === $inventory.corp.selectedDivision,
    ) ?? null,
  );

  const hangarGroup = $derived(
    makeGroup({
      key: "hangar",
      title: "Item hangar",
      place: { kind: "hangar" },
      rows: $inventory.hangar.error ? null : hangarThings($inventory),
      // The client's Item hangar has no capacity (invCtrl.StationItems, hasCapacity False): no gauge, and the volume
      // of what it shows, ships not among it (container.py UpdateLabel over GetItems, IsItemHere).
      capacity: usedOnly(hangarThings($inventory)),
      hasLimit: false,
      error: $inventory.hangar.error,
      stackKey: "hangar",
      emptyText: $inventory.loaded ? "Nothing here but your ships." : "Looking through your hangar…",
    }),
  );

  // the lobby Ships view in Icons / Details / List: the StationShips container's items as the item scroll draws them
  // StationShips._SortActiveShip: whatever the sort, the active ship first
  const lobbyShipsGroup = $derived.by<Group>(() => {
    const g = makeGroup({ key: "lobbyShips", title: "Ships", place: { kind: "hangar" }, rows: $inventory.hangar.error ? null : ships, error: $inventory.hangar.error,
      emptyText: $inventory.loaded ? "You have no ships here." : "Looking for your ships…" });
    const active = g.shown.find((row) => row.itemID === $inventory.activeShipID);
    return active ? { ...g, shown: [active, ...g.shown.filter((row) => row !== active)] } : g;
  });

  const corpGroup = $derived.by<Group | null>(() => {
    const division = selectedDivision;
    if (!division) {
      return null;
    }
    return makeGroup({
      key: `corp:${division.division}`,
      title: divisionLabel(division.division, division.name),
      place: { kind: "corp", division: division.division },
      rows: division.error ? null : division.rows,
      error: division.error,
      // The native header dispatches StackAll through the division's controller (oneWay prompt and own flag).
      stackKey: { kind: "corp", division: division.division },
      emptyText:
        "Nothing here. This division is either empty or your corporation roles do not let you see it — the server decides, and it does not say which.",
    });
  });

  /** The room what is in a place takes, as a capacity with no limit; null where a row's volume is not known. */
  function usedOnly(rows: readonly InventoryItemRow[]): CapacityInfo | null {
    const used = sumVolume(rows);
    return used === null ? null : { used, capacity: 0 };
  }

  const containerGroup = $derived.by<Group | null>(() => {
    const open = container;
    if (!open) {
      return null;
    }
    return makeGroup({
      key: `container:${open.itemID}`,
      title: containerName(),
      place: { kind: "container", itemID: open.itemID },
      rows: open.error ? null : open.rows,
      stackKey: isDocked ? ordinaryContainerStackPlace($inventory, $station.online?.characterID ?? null) : null,
      // A wreck has no capacity in the client (ItemWreck): no gauge, and the volume of what is in it
      // (container.py UpdateLabel, UI/Inventory/ContainerCapacity); not known where a row's volume is not.
      capacity: open.hasCapacity === false ? usedOnly(open.rows) : open.capacity,
      hasLimit: open.hasCapacity !== false,
      error: open.error,
      emptyText: "This container is empty.",
    });
  });

  const uncheckedBays = $derived(uncheckedShipBays(openShip));
  /** A strategic cruiser's group (IsModularShip): its subsystems are chosen before it is assembled. */
  const isModularShipGroup = (groupID: number | null): boolean => groupID === 963;
  /** A ship in the hangar as the panel says it: docked there, or packaged, with how many of it the stack holds. */
  function shipState(ship: InventoryItemRow): string {
    return ship.singleton ? "Docked here" : `Packaged · ${ship.quantity.toLocaleString()}`;
  }
  const ships = $derived(shipRows($inventory));
  const shownShips = $derived(ships.filter(shownByFilters));

  // --- the locations --------------------------------------------------------

  interface Location {
    readonly id: View;
    readonly label: string;
    readonly badge: string;
  }

  function bayItemCount(): number {
    return bayGroups.reduce((total, group) => total + (group.rows?.length ?? 0), 0);
  }

  /**
   * The places this panel can show, for the state the pilot is actually in.
   *
   * ⚠ IN SPACE THAT IS THE SHIP'S OWN BAYS, AND A CONTAINER ON THE GRID. The
   * ship hangar, the item hangar, the corp hangar and the station's services
   * are all things you reach from INSIDE a station; a flying pilot cannot open
   * any of them, and the server refuses every move into them.
   *
   * They are not drawn empty, they are not drawn disabled — they are ABSENT.
   * A tab wearing "you cannot use this right now" is a tab a pilot still has to
   * read past on every single visit, and there is nothing behind these four but
   * whatever the last docked read happened to leave in the store.
   */
  const locations = $derived.by<readonly Location[]>(() => {
    if (lobbyHangars) return [
      { id: "ships", label: $words.templates["UI/Station/Ships"] || "Ships", badge: "" },
      { id: "hangar", label: $words.templates["UI/Station/Items"] || "Items", badge: "" },
    ];
    const list: Location[] = [
      {
        id: "ship",
        label: openShip ? `${typeName(hullTypeID)} bays` : "Ship bays",
        badge: openShip ? `${bayItemCount()}` : "",
      },
    ];
    if (isDocked) {
      list.push({ id: "ships", label: "Ship hangar", badge: `${ships.length}` });
      list.push({ id: "hangar", label: "Item hangar", badge: `${hangarThings($inventory).length}` });
      if (localSafety && (localSafety.wraps.length || localSafety.error)) {
        list.push({ id: "safety", label: $words.templates["UI/Inventory/AssetSafety/AssetSafetyDeliveries"] ?? "Asset Deliveries", badge: `${localSafety.wraps.length}` });
      }
      // The badge counts what is in the division on screen, the way every other
      // location's does; WHICH division is named by the chips inside the view,
      // where there is room for it.
      list.push({
        id: "corp",
        label: "Corp hangar",
        badge: selectedDivision ? `${selectedDivision.rows.length}` : "",
      });
    }
    if (container) {
      list.push({ id: "container", label: containerName(), badge: `${container.rows.length}` });
    }
    list.push({ id: "plexVault", label: "PLEX Vault", badge: "" });
    if (isDocked) {
      // Named for what the pilot is docked in: the panel heads a structure's "Structure services".
      list.push({ id: "services", label: $station.online?.structureID ? "Structure services" : "Station services", badge: "" });
    }
    return list;
  });

  /**
   * A view the current state no longer offers falls back to the ship's bays.
   *
   * Undocking with the Item hangar open would otherwise leave the panel sitting
   * on a location that is not in its own tab strip, showing a list of things in
   * a station the pilot has just left.
   */
  $effect(() => {
    if (!locations.some((location) => location.id === view)) {
      view = lobbyHangars ? "ships" : "ship";
    }
  });

  const isInventoryView = $derived(
    view === "ship" || view === "hangar" || view === "corp" || view === "container",
  );

  function goTo(next: View): void {
    view = next;
    clearSelection();
    query = "";
  }

  function sortBy(key: SortKey): void {
    sort = nextSort(sort, key);
  }

  function sortArrow(key: SortKey): string {
    return sort.key === key ? (sort.dir === 1 ? "▲" : "▼") : "";
  }

  // --- the header hint ------------------------------------------------------

  const stationHint = $derived.by<string>(() => {
    const here = $station.station;
    if (!here) {
      return $station.online?.structureID ? ($flight.structureName ?? "Player structure") : "";
    }
    return here.solarSystemName ? `${here.stationName} · ${here.solarSystemName}` : here.stationName;
  });

  // --- what the panel has to say --------------------------------------------

  interface Note {
    readonly text: string;
    readonly bad: boolean;
  }

  const notes = $derived.by<readonly Note[]>(() => {
    const list: Note[] = [];
    const outcome = $inventory.lastOutcome;
    if (outcome) {
      list.push({ text: outcome.message, bad: !outcome.applied });
    }
    // (A refusal the client's own dialog said is not said again here: ClientDialogs.svelte.)
    if ($inventory.actionError && !$inventory.actionErrorSaid) {
      list.push({ text: `Last action failed: ${$inventory.actionError}`, bad: true });
    }
    if (error) {
      list.push({ text: error, bad: true });
    }
    if ($station.readError) {
      list.push({ text: `Some station details could not be loaded: ${$station.readError}`, bad: true });
    }
    return list;
  });

  // --- the repair shop ------------------------------------------------------
  //
  // Unlike the two ship swaps beside it a repair COSTS ISK, so it is two
  // presses: "Repair ship" only asks the shop for a quote, and the charge waits
  // for a second press that names the price. The shop decides what is damaged —
  // this panel never judges a hitpoint total.
  let repairQuote = $state<readonly RepairQuoteRow[] | null>(null);
  let repairNote = $state("");

  /** What the pilot is docked in, for the lobby's own words: its guests' and its offices'. */
  const dockedPlace = $derived($station.online?.structureID ? "structure" : "station");
  let quotedShipID = $state<number | null>(null);

  // A quote names ITEM IDS on one hull. Board another ship and those ids are no
  // longer what is in front of the player, so the standing quote is dropped
  // rather than left there to be paid for.
  $effect(() => {
    if (repairQuote !== null && $inventory.activeShipID !== quotedShipID) {
      repairQuote = null;
      repairNote = "";
    }
  });

  const repairTotal = $derived(repairQuote === null ? null : repairQuoteTotal(repairQuote));

  // One row per damaged PART. A hull's quote carries its modules and bay drones
  // under the hull's key, so a row per key read "Retriever" when only a drone
  // in its bay was chewed.
  const repairParts = $derived((repairQuote ?? []).flatMap((quote) => quote.parts));

  function quotedTypeID(itemID: number): number | null {
    for (const slot of $fitting.slots) {
      if (slot.module !== null && slot.module.itemID === itemID) {
        return slot.module.typeID;
      }
    }
    const row =
      $inventory.hangar.rows.find((r) => r.itemID === itemID) ??
      $inventory.cargo.rows.find((r) => r.itemID === itemID);
    return row ? row.typeID : null;
  }

  /**
   * The open hull's TYPE, from whichever source actually has it.
   *
   * ⚠ `openShip.typeID` IS 0 IN SPACE, AND THAT IS NOT A BUG IN THIS PANEL.
   * The flow reads it off the row the player clicked the hull FROM — a row in
   * the ship hangar or the cargo hold — and in space there is no ship hangar to
   * click one in, so it falls back to 0 and the tab reads "your ship bays".
   *
   * The snapshot has it: the same hull, from the ship the pilot is flying. It
   * is only used when the open ship IS that ship, so this can never name one
   * hull with another's type.
   */
  const hullTypeID = $derived.by<number>(() => {
    const open = openShip;
    if (!open) {
      return 0;
    }
    if (open.typeID > 0) {
      return open.typeID;
    }
    const ship = $space.snapshot?.ship ?? null;
    return ship && ship.itemID === open.itemID ? ship.typeID : 0;
  });

  /**
   * The OPEN HULL's own type name, for the tab that says whose bays these are.
   *
   * ⚠ FOUND LIVE IN SPACE: the tab read "your ship bays" rather than
   * "Procurer bays". Docked, the ship hangar's rows carry that typeID and the
   * row sweep asks for it as a side effect; in space there is no ship hangar,
   * so nothing was asking and the fallback stood in permanently. A panel that
   * needs a name asks for it — the same lesson the module rack learned.
   */
  $effect(() => {
    if (hullTypeID > 0 && $names.resolved[nameKey("type", hullTypeID)] === undefined) {
      flow.requestNames([{ kind: "type", id: hullTypeID }]);
    }
  });

  // R7d — a quoted item renders as its type NAME; its item id is never shown.
  $effect(() => {
    const refs: NameRef[] = [];
    for (const part of repairParts) {
      const typeID = part.typeID ?? quotedTypeID(part.itemID);
      if (typeID !== null) {
        refs.push({ kind: "type", id: typeID });
      }
    }
    if (refs.length > 0) {
      flow.requestNames(refs);
    }
  });

  function quotedName(part: RepairQuotePart): string {
    const typeID = part.typeID ?? quotedTypeID(part.itemID);
    return typeID === null ? "Something on your ship" : nameOnly(typeID, "type");
  }

  /** "73%" health left, as the client's repair window shows it; "" when unknown. */
  function quotedHealth(part: RepairQuotePart): string {
    if (part.damage === null || part.maxHealth === null || !(part.maxHealth > 0)) {
      return "";
    }
    const left = Math.max(0, part.maxHealth - Math.ceil(part.damage)) / part.maxHealth;
    return `${Math.floor(left * 100)}%`;
  }

  async function askRepairQuote(): Promise<void> {
    const rows = await flow.quoteShipRepair();
    quotedShipID = store.inventory.get().activeShipID;
    repairQuote = rows;
    repairNote =
      rows === null
        ? "There is no ship to repair — board one first."
        : rows.length === 0
          ? "The repair shop finds nothing damaged."
          : "";
  }

  async function payRepairQuote(rows: readonly RepairQuoteRow[]): Promise<void> {
    await flow.repairShip(rows);
    await askRepairQuote();
  }

  function showInventoryLocation(next: "ship" | "container"): void {
    if (!lobbyHangars) {
      view = next;
      return;
    }
    onOpenInventory?.();
    void tick().then(() => dispatchEvent(new CustomEvent("companion:station-inventory-location", { detail: next })));
  }

  function openInventoryContainer(row: InventoryItemRow): void {
    void run(async () => {
      await flow.openContainer(row.itemID);
      if (lobbyHangars) showInventoryLocation("container");
      else if ($inventory.container?.itemID === row.itemID) goTo("container");
    });
  }

  /** Hand a hull to the bays view. One piece of state, not two views fighting. */
  function openInBays(row: InventoryItemRow): void {
    if (lobbyHangars) {
      shipHoldTarget.ask("cargo", row.itemID);
      return;
    }
    showInventoryLocation("ship");
    void run(() => flow.openShipBays(row.itemID));
  }

  function showShipInfo(row: InventoryItemRow): void {
    showInfo(row.singleton
      ? { kind: "ship", typeID: row.typeID, itemID: row.itemID }
      : { kind: "type", typeID: row.typeID });
  }

  function activateShipRow(row: InventoryItemRow): void {
    if (!isDocked || busy) return;
    if (row.itemID === $inventory.activeShipID) {
      openFittingWindow();
    } else if (isBoardableShip(row, $inventory.activeShipID)) {
      void run(() => flow.boardShip(row.itemID));
    } else if (!row.singleton && !isModularShipGroup(row.groupID)) {
      void run(() => flow.assembleShip(row.itemID, true));
    }
  }

  function closeMenuOnScroll(): void {
    // A right-click can follow a scroll before the browser dispatches its event.
    // Close only if the content has moved since the context menu was placed.
    if (menu && (!menu.contextAnchor || menu.anchorScrollTop !== contentEl?.scrollTop)) menu = null;
  }

  function openRowContextMenu(
    event: MouseEvent | KeyboardEvent, row: InventoryItemRow, place: InventoryPlace,
    targets: readonly MoveDestination[], ship = false,
  ): void {
    if (!panelEl || !isDocked) return;
    event.preventDefault();
    event.stopPropagation();
    const contextAnchor = event.currentTarget as HTMLElement;
    const anchor = contextAnchor.getBoundingClientRect();
    const frame = panelEl.getBoundingClientRect();
    const pointer = event instanceof MouseEvent && (event.clientX || event.clientY);
    const x = (pointer ? event.clientX : anchor.left) - frame.left;
    const y = (pointer ? event.clientY : anchor.bottom) - frame.top;
    targetMenuOpen = false;
    // the client builds the whole menu before it shows it (contextMenu.ShowMenu: GetMenu, then CreateMenuView): the menu is laid
    // out hidden until its late reads below settle (at most 2 s), then shown and focused
    menu = { row, place, targets, x, y, contextAnchor, anchorScrollTop: contentEl?.scrollTop, ship, building: true };
    const opened = menu;
    const alignPopover = (focus: boolean) => {
      if (menu !== opened || !panelEl) return;
      const popover = panelEl.querySelector<HTMLElement>(".stn-context-menu");
      if (!popover) return;
      opened.x = Math.max(4, Math.min(x, frame.width - popover.offsetWidth - 4));
      opened.y = Math.max(4, Math.min(y, frame.height - popover.offsetHeight - 4));
      if (focus) popover.querySelector("button")?.focus();
    };
    void tick().then(() => alignPopover(false));
    const owned = saleOrRepackageSelection(row, place, ship);
    const boosterRead = lobbyHangars && !ship && place.kind === "hangar" && row.groupID === BOOSTER_GROUP &&
      owned.some(item => item.itemID === row.itemID)
      ? flow.boosterAction(owned, "itemHangar").then(consume => {
          if (menu === opened && opened.building && consume) opened.booster = { consume, count: owned.length };
        }).catch(() => {})
      : Promise.resolve();
    const implantRead = !ship && (place.kind === "hangar" || place.kind === "cargo") && row.categoryID === IMPLANT_CATEGORY && row.groupID !== BOOSTER_GROUP
      ? flow.implantCandidates(owned.length ? owned : [row]).then(available => {
          if (menu === opened && opened.building && available.length === (owned.length || 1) && available.some(item => item.itemID === row.itemID)) {
            opened.implants = available;
          }
        }).catch(() => {})
      : Promise.resolve();
    // MergeMenus keeps an entry only every item gives: Create Contract where each item's type is_contractable
    let contractRead: Promise<unknown> = Promise.resolve();
    if (onCreateContract && owned.some(item => item.itemID === row.itemID)) {
      contractRead = flow.contractableTypes(owned.map(item => item.typeID)).then(async contractable => {
        if (menu !== opened || !owned.every(item => contractable.has(item.typeID))) return;
        opened.createContractItems = owned.map(item => ({ itemID: item.itemID, stationID: item.locationID! }));
        await tick();
        alignPopover(false);
      }).catch(() => {});
    }
    const assembled = owned.filter(item => item.singleton && canRepackageAssetType(item.typeID, item.categoryID, item.groupID, false));
    const packageTypes = assembled.length
      ? flow.repackableAssetTypes([...new Set(assembled.map(item => item.typeID))]).catch(() => new Set<number>())
      : Promise.resolve(new Set<number>());
    const repackageRead = packageTypes.then(async types => {
      if (menu !== opened || !row.singleton || !types.has(row.typeID) || !assembled.some(item => item.itemID === row.itemID)) return;
      opened.repackageItems = assembled.filter(item => types.has(item.typeID)).map(assetSelection);
      await tick();
      alignPopover(false);
    });
    const marketRead = flow.marketableInventoryTypes([row.typeID, ...owned.map(item => item.typeID)]).then(async types => {
      if (menu !== opened || !types.has(row.typeID)) return;
      opened.marketDetails = true;
      const packages = await packageTypes;
      if (menu !== opened) return;
      const sellable = owned.filter(item => types.has(item.typeID) && (!item.singleton || packages.has(item.typeID)));
      if (sellable.some(item => item.itemID === row.itemID)) opened.sellItems = sellable.map(assetSelection);
      await tick();
      alignPopover(false);
    }).catch(() => {});
    void Promise.race([Promise.allSettled([contractRead, repackageRead, marketRead, implantRead, boosterRead]), new Promise((done) => setTimeout(done, 2000))]).then(async () => {
      if (menu !== opened) return;
      opened.building = false;
      await tick();
      alignPopover(true);
    });
  }

  function shipRowKeydown(event: KeyboardEvent, row: InventoryItemRow): void {
    if (event.target !== event.currentTarget) return;
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
      openRowContextMenu(event, row, { kind: "hangar" }, [], true);
    }
    else if (event.key === "Enter") {
      event.preventDefault();
      activateShipRow(row);
    }
  }

  function consumeFromMenu(): void {
    const order = menu?.booster;
    if (order) contextAction(() => void run(async () => {
      try { await order.consume(); } finally { await flow.loadInventory().catch(() => {}); }
    }));
  }

  function plugFromMenu(): void {
    const implants = menu?.implants;
    if (implants?.length) contextAction(() => void run(() => flow.plugInImplants(implants)));
  }

  function contextAction(action: (row: InventoryItemRow) => void): void {
    const opened = menu;
    if (!opened?.contextAnchor) return;
    menu = null;
    opened.contextAnchor.focus();
    action(opened.row);
  }

  function hardwareSource(row: InventoryItemRow, place: InventoryPlace): "hangar" | "cargo" | null {
    const pilot = $flight.status;
    if (!isDocked || !pilot?.docked || !pilot.shipID || pilot.shipIsCapsule === true ||
        pilot.shipID === pilot.structureID || ![7, 32, 66].includes(row.categoryID ?? 0)) return null;
    if (place.kind === "hangar") return "hangar";
    if (place.kind === "cargo" ||
        (place.kind === "shipBay" && place.bay === "cargo" && openShip?.itemID === pilot.shipID)) return "cargo";
    return null;
  }

  function reprocessingRows(place: InventoryPlace): readonly InventoryItemRow[] {
    if (!onReprocess || !isDocked) return [];
    if (place.kind === "hangar") return $inventory.hangar.rows;
    if (place.kind === "cargo" && openShip?.itemID === $inventory.activeShipID) return $inventory.cargo.rows;
    return [];
  }

  function reprocessingSelection(row: InventoryItemRow, place: InventoryPlace): number[] {
    const selected = isPicked(row, place) ? new Set(selection) : new Set([row.itemID]);
    return reprocessingRows(place)
      .filter(item => selected.has(item.itemID) && item.reprocessable && item.quantity > 0 && item.itemID !== $inventory.activeShipID)
      .map(item => item.itemID);
  }

  function repairSelection(row: InventoryItemRow, place: InventoryPlace) {
    const online = $station.online;
    const locationID = online?.structureID ?? online?.stationID;
    if (!isDocked || place.kind !== "hangar" || locationID == null ||
        locationID !== ($inventory.structureID ?? $inventory.stationID)) return [];
    const here = $station.station;
    const available = online?.structureID
      ? structureHasCapability($station.structureServiceIDs ?? null, "repair")
      : here?.stationID === locationID && stationOffersRepair(here.security, here.serviceIDs);
    if (!available) return [];
    const picked = isPicked(row, place) ? new Set(selection) : new Set([row.itemID]);
    return $inventory.hangar.rows.filter(item => picked.has(item.itemID) && item.ownerID === online?.characterID &&
      item.locationID === locationID && item.flagID === 4 && isRepairableItem(item))
      .map(item => ({ itemID: item.itemID, typeID: item.typeID, stationID: locationID }));
  }

  function saleOrRepackageSelection(row: InventoryItemRow, place: InventoryPlace, ship: boolean): InventoryItemRow[] {
    const online = $station.online;
    const locationID = online?.structureID ?? online?.stationID;
    if (place.kind !== "hangar" || !online || locationID == null ||
        locationID !== ($inventory.structureID ?? $inventory.stationID)) return [];
    const activeShipID = $flight.status?.shipID ?? $inventory.activeShipID;
    const picked = !ship && isPicked(row, place) ? new Set(selection) : new Set([row.itemID]);
    return $inventory.hangar.rows.filter(item => picked.has(item.itemID) && item.itemID !== activeShipID &&
      item.ownerID === online.characterID && item.locationID === locationID && item.flagID === 4 && item.quantity > 0);
  }

  function assetSelection(item: InventoryItemRow): PersonalAssetSelection {
    return { itemID: item.itemID, typeID: item.typeID, stationID: item.locationID! };
  }

  function fitHardware(row: InventoryItemRow, place: InventoryPlace): void {
    const source = hardwareSource(row, place);
    if (source) void run(() => flow.fitInventoryHardware(row, source));
  }

  /**
   * How full this hull's CARGO HOLD is — one reading, because that is the one
   * that fits a column and the one a player checks before loading.
   *
   * ⚠ Only the hull whose bays have actually been READ can answer: the slice
   * holds the bays of ONE ship at a time (`openShip`), and reading every hull's
   * bays would be a bound-object call per hull on every refresh. Every other
   * row is a dash — never a number this panel worked out for itself.
   */
  function cargoSummary(shipItemID: number): string {
    const ship = openShip;
    if (!ship || ship.itemID !== shipItemID || !ship.loaded) {
      return "—";
    }
    const cargo = orderedPresentBays(ship).find((bay) => bay.key === "cargo");
    return cargo ? capacityText(cargo.capacity) : "—";
  }
</script>

<!-- ONE ROW, used by every bay, the item hangar, a corporation division and an
     open container. Every location shows the same thing in the same order, so a
     player learns one row and not five. -->
{#snippet itemRow(group: Group, row: InventoryItemRow)}
  {@const picked = isPicked(row, group.place)}
  {@const openable = isOpenableContainer(row)}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions a11y_no_noninteractive_tabindex -->
  <li
    class="stn-row"
    class:picked
    class:lobby-active-ship={lobbyHangars && row.itemID === $inventory.activeShipID}
    class:readonly={group.readOnly}
    tabindex={isDocked && !group.readOnly ? 0 : undefined}
    draggable={group.readOnly ? "false" : "true"}
    ondragstart={(event) => startDrag(event, row, group.place)}
    oncontextmenu={event => { if (!group.readOnly) openRowContextMenu(event, row, group.place, group.targets); }}
    onkeydown={event => {
      if (!group.readOnly && event.target === event.currentTarget &&
          (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))) {
        openRowContextMenu(event, row, group.place, group.targets);
      }
    }}
    onclick={(event) => {
      if ((event.target as HTMLElement).closest("button, input, label")) return;
      if (!group.readOnly) toggle(row, group.place);
    }}
    ondblclick={(event) => {
      if ((event.target as HTMLElement).closest("button, input, label")) return;
      doubleClicked(row, group);
    }}
  >
    <span class="stn-cell-pick">
      {#if !group.readOnly}
        <input
          type="checkbox"
          aria-label="Select {nameOf(row)}"
          checked={picked}
          disabled={busy}
          onchange={() => toggle(row, group.place)}
        />
      {/if}
    </span>
    <!-- the active ship's activeShipHighlite (item.py: bgSelected framed 6 in COLOR_ACTIVESHIP and a 1 px frame at 0.4), the ship's bracket at the icon's top right in Icons -->
    {#if lobbyHangars && row.itemID === $inventory.activeShipID}<span class="lobby-active-hilite" aria-hidden="true"></span>{/if}
    {#if lobbyHangars && groupDisplay === "icons" && row.categoryID === 6 && bracketsReady && bracketIcon({ typeID: row.typeID, groupID: row.groupID, categoryID: row.categoryID })}<img class="lobby-bracket" alt="" width="16" height="16" src={bracketIcon({ typeID: row.typeID, groupID: row.groupID, categoryID: row.categoryID })} />{/if}
    <span class="stn-cell-icon">
      <!-- item.py InvItem: LoadIconByTypeID(isCopy=node.isBlueprint and node.isCopy) - a blueprint framed as the client draws one -->
      {#if blueprintIconStyle(row.categoryID, row.groupID, row.blueprintCopy === true)}<BlueprintIcon typeID={row.typeID} name={nameOf(row)} size={groupDisplay === "icons" ? "lg" : "sm"} style={blueprintIconStyle(row.categoryID, row.groupID, row.blueprintCopy === true) ?? "original"} />
      {:else}<TypeIcon typeID={row.typeID} name={nameOf(row)} size={groupDisplay === "icons" ? "lg" : "sm"} />{/if}
      {#if groupDisplay !== "list" && showLobbyOmega(row.typeID)}<span class="lobby-omega" class:restricted={lobbyAlpha} aria-hidden="true"></span>{/if}
      <!-- InvItem.AddTag: an unseen item's newItemTagLine, 2 px over the top of its icon (important colour) -->
      {#if $unseenItems.some((u) => u.itemID === row.itemID)}<span class="stn-new-line" aria-hidden="true"></span>{/if}
    </span>
    <span class="stn-cell-name">
      <span class="stn-name" title={nameOf(row)}>{nameOf(row)}</span>
      <!-- Only shown at the narrow tier, where there is no room for the m³ and
           state columns; it is the same two readings, on one line. -->
      <span class="stn-meta">
        {#if totalVolume(row) !== null}{volumeCell(totalVolume(row))} m³ · {/if}{stateText(row)}
      </span>
    </span>
    <!-- The number, always. An assembled thing is called one in the State
         column beside it (and in the narrow tier's meta line), so captioning
         this cell "assembled" too said it twice and left the quantity nowhere. -->
    <!-- GetItemQty: nothing for a singleton (an assembled item) in the lobby's item scroll -->
    <span class="stn-cell-qty">{lobbyHangars && row.singleton ? "" : amount(row.quantity)}</span>
    {#if lobbyColumnsShown}{#each lobbyExtraColumns as column (column.label)}<span class="lobby-col" class:right={column.right}>{column.text(lobbyInvItem(row))}</span>{/each}{/if}
    <span class="stn-cell-unit">{volumeCell(row.volume ?? null)}</span>
    <span class="stn-cell-vol">{volumeCell(totalVolume(row))}</span>
    <span class="stn-cell-state">{stateText(row)}</span>
    <span class="stn-cell-move">
      {#if group.readOnly}
        <span class="stn-muted">read-only</span>
      {:else if openable}
        <button
          type="button"
          class="stn-btn stn-btn-quick"
          disabled={busy}
          onclick={() => run(async () => { await flow.openContainer(row.itemID); showInventoryLocation("container"); })}
        >
          Open
        </button>
      {:else if group.targets.length > 0}
        <button
          type="button"
          class="stn-btn stn-btn-quick"
          disabled={busy}
          onclick={() => askMoveOne(row, group.place, group.targets[0]!)}
          title="Move {nameOf(row)} to {group.targets[0]!.label}"
        >
          <span class="stn-quick-long">to {group.targets[0]!.label}</span><span
            class="stn-quick-short">to {shortLabel(group.targets[0]!.label)}</span>
        </button>
      {/if}
      {#if !group.readOnly && (group.targets.length > 0 || activatable(row, group.place) || assemblable(row, group.place))}
        <button
          type="button"
          class="stn-btn stn-btn-more"
          aria-label="Where else to send {nameOf(row)}"
          disabled={busy}
          onclick={(event) => openMenu(event, row, group.place, group.targets)}
        >
          ▾
        </button>
      {/if}
    </span>
  </li>
{/snippet}

<!-- ONE GROUP: a header that says how full the place is, a column header, and
     the rows. In the bays view the header folds the bay away. -->
{#snippet group(g: Group)}
  {@const allPicked = g.shown.length > 0 && g.shown.every((row) => isPicked(row, g.place))}
  <section class="stn-group" data-bay-group={g.key}>
    <div class="stn-group-head">
      {#if g.collapsible}
        <button
          type="button"
          class="stn-group-toggle"
          aria-expanded={!g.collapsed}
          onclick={() => (collapsedBays = { ...collapsedBays, [g.key]: !g.collapsed })}
        >
          <span class="stn-chevron" aria-hidden="true">{g.collapsed ? "▶" : "▼"}</span>
          <span class="stn-group-title">{g.title}</span>
        </button>
      {:else}
        <span class="stn-group-title">{g.title}</span>
      {/if}
      <span class="stn-group-count">{stackCount(g)}</span>
      <!-- The bar is a summary; the numbers beside it are the real reading, so
           the bar is never the only way to tell how full a place is. -->
      <span class="stn-bar" class:nolimit={!g.hasLimit || !g.capacity}>
        <span
          class="stn-bar-fill"
          class:full={fillPercent(g.capacity) > 90}
          style="width: {g.hasLimit ? fillPercent(g.capacity) : 0}%"
        ></span>
      </span>
      <span class="stn-group-cap" class:unknown={!g.capacity}>
        {g.hasLimit ? capacityText(g.capacity) : roomUsedText(g.capacity)}
      </span>
      {#if g.stackKey && (g.rows && g.rows.length > 1 || !lobbyHangars && isDocked)}
        <button
          type="button"
          class="stn-btn stn-stack"
          data-ui-pointer={!lobbyHangars && isDocked ? INVENTORY_POINTERS.stackAll : undefined}
          disabled={busy || !g.rows || g.rows.length < 2}
          onclick={() => run(() => flow.stackContainer(g.stackKey!))}
        >
          Stack all
        </button>
      {/if}
    </div>

    {#if !g.collapsed}
      {#if groupDisplay !== "icons"}<div class="stn-colhead" data-display={groupDisplay}>
        <span class="stn-cell-pick">
          {#if !g.readOnly && g.shown.length > 0}
            <input
              type="checkbox"
              aria-label="Select everything shown in {g.title}"
              checked={allPicked}
              disabled={busy}
              onchange={() => toggleGroup(g, allPicked)}
            />
          {/if}
        </span>
        <span class="stn-cell-icon"></span>
        <button type="button" class="stn-sort stn-cell-name" class:on={sort.key === "name"} onclick={() => sortBy("name")}>
          {#if lobbyColumnsShown}{plainText(lobbyText("UI/Common/Name")) || "Name"}{#if sort.key === "name"}<img class="lobby-caret" alt="" width="16" height="16" src={`/client-res/ui/texture/eveicon/system_icons/caret_${sort.dir === 1 ? "up" : "down"}_16px.png`} />{/if}{:else}Name {sortArrow("name")}{/if}
        </button>
        <button type="button" class="stn-sort stn-cell-qty" class:on={sort.key === "qty"} onclick={() => sortBy("qty")}>
          {#if lobbyColumnsShown}{plainText(lobbyText("UI/Common/Quantity")) || "Quantity"}{#if sort.key === "qty"}<img class="lobby-caret" alt="" width="16" height="16" src={`/client-res/ui/texture/eveicon/system_icons/caret_${sort.dir === 1 ? "up" : "down"}_16px.png`} />{/if}{:else}Qty {sortArrow("qty")}{/if}
        </button>
        {#if lobbyColumnsShown}{#each lobbyExtraColumns as column (column.label)}<span class="lobby-col lobby-col-head">{plainText(lobbyText(column.label))}</span>{/each}{/if}
        <span class="stn-cell-unit">m³ / unit</span>
        <button type="button" class="stn-sort stn-cell-vol" class:on={sort.key === "vol"} onclick={() => sortBy("vol")}>
          Total m³ {sortArrow("vol")}
        </button>
        <span class="stn-cell-state">State</span>
        <span class="stn-cell-move">Move</span>
      </div>{/if}

      <!-- The list is the drop target for its own place: drag a row from one
           hangar onto another's list to move it. A read-only place (a bay on a
           hull you are not flying) takes no drops. -->
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <ul
        class="stn-rows"
        data-display={groupDisplay}
        class:drop-target={dropPlaceKey === placeKey(g.place)}
        ondragover={(event) => !g.readOnly && overPlace(event, g.place)}
        ondragleave={() => (dropPlaceKey = null)}
        ondrop={(event) => !g.readOnly && dropOnPlace(event, g.place, g.title)}
      >
        {#if g.error}
          <!-- ⚠ The read FAILED. This is not an empty place, and must never be
               drawn as one. -->
          <li class="stn-empty bad">What is in here could not be read: {g.error}</li>
        {:else if g.rows === null}
          <li class="stn-empty bad">What is in here could not be read.</li>
        {:else if g.rows.length === 0}
          <li class="stn-empty">{g.emptyText}</li>
        {:else if g.shown.length === 0}
          <li class="stn-empty">No matches.</li>
        {:else}
          {#each g.shown as row (row.itemID)}
            {@render itemRow(g, row)}
          {/each}
        {/if}
      </ul>
    {/if}
  </section>
{/snippet}

{#snippet repairControls()}
  <p class="stn-controls">
    <button type="button" class="stn-btn stn-btn-wide" disabled={busy} onclick={() => run(askRepairQuote)}>
      Repair ship
    </button>
  </p>
  {#if repairQuote !== null && repairQuote.length > 0}
    <div class="table-wrap overflow-x-auto">
      <table class="reflow">
        <thead><tr><th>Damaged</th><th>Health</th><th>Cost</th></tr></thead>
        <tbody>
          {#each repairParts as part, index (`${part.itemID}:${index}`)}
            <tr>
              <td data-label="Damaged">{quotedName(part)}</td>
              <td data-label="Health">{quotedHealth(part) || "—"}</td>
              <td data-label="Cost">{part.cost === null ? "—" : formatIsk(part.cost.toFixed(2))}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <p class="stn-note">{repairChargeWords(repairTotal, formatIsk)}</p>
    <p class="stn-controls">
      <button type="button" class="stn-btn stn-btn-go" disabled={busy}
        onclick={() => run(() => payRepairQuote(repairQuote ?? []))}>
        {repairButtonWords(repairParts.length, repairTotal)}
      </button>
      <button type="button" class="stn-btn" disabled={busy} onclick={() => { repairQuote = null; repairNote = ""; }}>
        Cancel
      </button>
    </p>
  {:else if repairNote}
    <p class="stn-note">{repairNote}</p>
  {/if}
{/snippet}

{#snippet guestsBlock()}
  <!--
    The lobby's guests (dockedUI/guests.py), in a station's services and in a structure's alike: who is docked
    here, read from the station's guests or from the structure's.
  -->
  <div class="stn-group-head">
    <span class="stn-group-title">Guests</span>
    <span class="stn-group-count">{$station.guests.length} in {dockedPlace}</span>
    <span class="stn-group-gap"></span>
    <button
      type="button"
      class="stn-icon-btn"
      title="Refresh the guest list"
      aria-label="Refresh the guest list"
      disabled={busy}
      onclick={() => run(() => flow.refreshStationPanel())}
    >
      <span aria-hidden="true">↻</span>
    </button>
  </div>
  {#if $station.guests.length === 0}
    <p class="stn-note">No guests reported yet.</p>
  {:else}
    <div class="table-wrap overflow-x-auto">
      <table class="guests reflow">
        <thead>
          <tr><th>Character</th><th>Corporation</th><th>Alliance</th></tr>
        </thead>
        <tbody>
          {#each $station.guests as guest (guest.characterID)}
            <tr class={guest.characterID === $station.online?.characterID ? "self" : ""}>
              <td data-label="Character">
                {guest.characterID === $station.online?.characterID
                  ? `${$station.online?.characterName} (you)`
                  : nameOnly(guest.characterID, "character")}
              </td>
              <td data-label="Corporation">{nameOnly(guest.corporationID, "corporation")}</td>
              <td data-label="Alliance">{nameOnly(guest.allianceID, "alliance")}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
{/snippet}

{#snippet officesBlock()}
  <!--
    The lobby's offices (dockedUI/offices.py), in a station's services and in a structure's alike: the
    corporations with an office here, and the lobby's two buttons. A structure has no count of free offices.
  -->
  <div class="stn-group-head stn-offices-head">
    <span class="stn-group-title">Offices</span>
    {#if $station.offices?.available}
      <span class="stn-group-count">
        {$station.offices.corporationIDs.length} rented{$station.offices.freeOffices === null ? "" : ` · ${$station.offices.freeOffices} free`}
      </span>
    {/if}
    <span class="stn-group-gap"></span>
    <button
      type="button"
      class="stn-icon-btn"
      title={`List the offices in this ${dockedPlace}`}
      aria-label={`List the offices in this ${dockedPlace}`}
      disabled={busy}
      onclick={() => run(() => flow.loadStationOffices())}
    >
      <span aria-hidden="true">↻</span>
    </button>
  </div>
  {#if $station.offices === null}
    <p class="stn-note">Not listed yet. Press ↻ to list this {dockedPlace}'s offices.</p>
  {:else if !$station.offices.available}
    <p class="stn-note">This pilot's connection does not carry a {dockedPlace}'s offices.</p>
  {:else if officeRows.length === 0}
    <p class="stn-note">No corporation has an office here.</p>
  {:else}
    <ul class="stn-offices">
      {#each officeRows as office (office.corporationID)}
        <li>{office.name}</li>
      {/each}
    </ul>
  {/if}
  {#if $station.offices?.ownOffice}
    <p class="stn-note">Your corporation has an office here.</p>
  {/if}
  <StationOfficeActions {store} {flow} disabled={busy} />
{/snippet}

{#snippet sessionControls()}
  <h3 class="stn-section">Session</h3>
  <p class="stn-controls">
    <button type="button" class="stn-btn stn-btn-ghost" disabled={busy} onclick={() => run(() => flow.releaseSession())}>
      Go offline
    </button>
    <button type="button" class="stn-btn stn-btn-danger" disabled={busy} onclick={() => run(() => flow.logout({ forgetAccount: true }))}>
      Log out
    </button>
  </p>
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="stn-panel" class:lobby-hangars={lobbyHangars} bind:this={panelEl} onkeydown={onKeydown}>
  <!-- ============================================================= header -->
  {#if !lobbyHangars}<div class="stn-head">
    <!--
      ⚠ "STATION" IS ONLY TRUE HALF THE TIME NOW. The panel is the "Inventory &
      Ship" window in space as well, where a header naming a station the pilot
      undocked from is exactly the kind of stale label this rewrite exists to
      remove. In space it says what it is actually showing.
    -->
    <span class="stn-head-title">{isDocked ? $station.online?.structureID ? "Structure" : "Station" : "Ship"}</span>
    <span class="stn-head-hint">{stationHint}</span>
    {#if view !== "plexVault"}<button
      type="button"
      class="stn-icon-btn"
      title="Refresh"
      aria-label="Refresh"
      disabled={busy}
      onclick={refreshAll}
    >
      <span aria-hidden="true">↻</span><span class="stn-icon-word">Refresh</span>
    </button>{/if}
    {#if onToggleExpand}
      <button
        type="button"
        class="stn-icon-btn"
        title={expanded ? "Give the work area back" : "Take the whole work area"}
        aria-label={expanded ? "Give the work area back" : "Take the whole work area"}
        aria-pressed={expanded}
        onclick={onToggleExpand}
      >
        <span aria-hidden="true">{expanded ? "⤡" : "⤢"}</span>
      </button>
    {/if}
    {#if onCollapse}
      <button type="button" class="stn-icon-btn" title="Collapse" aria-label="Collapse" onclick={onCollapse}>
        <span aria-hidden="true">›</span>
      </button>
    {/if}
  </div>

  {/if}

  <!-- =========================================================== locations -->
  <div class="stn-locations">
    <div class="stn-tabs" role="tablist" aria-label="Locations">
      {#each locations as location (location.id)}
        <button
          type="button"
          role="tab"
          id="{panelID}-tab-{location.id}"
          class="stn-tab"
          class:on={view === location.id}
          aria-selected={view === location.id}
          aria-controls="{panelID}-view-{location.id}"
          onclick={() => goTo(location.id)}
          ondragover={(event) => {
            if (location.id === "plexVault") overPlexVault(event);
            else if (lobbyHangars && location.id === "hangar") overPlace(event, { kind: "hangar" });
          }}
          ondragleave={() => (dropPlaceKey = null)}
          ondrop={(event) => {
            if (location.id === "plexVault") { dropInPlexVault(event); return; }
            if (!lobbyHangars || location.id !== "hangar" || !carriesOurPayload(event.dataTransfer?.types)) return;
            if (view !== "hangar") goTo("hangar");
            dropOnPlace(event, { kind: "hangar" }, "Item hangar");
          }}
        >
          {location.label}
          {#if location.badge}<span class="stn-badge">{location.badge}</span>{/if}
          <!-- TreeViewEntryWithTag: a hangar with unseen items carries the important tag (ButtonIndicator 2 x 16, THEME_ALERT) -->
          {#if BADGE_PLACE[location.id] && $unseenItems.some((u) => u.place === BADGE_PLACE[location.id])}<span class="stn-unseen" aria-hidden="true"></span>{/if}
        </button>
      {/each}
    </div>
    <!-- The same locations for a panel too narrow for a tab row. Only one of
         the two is ever displayed, so neither is announced twice. -->
    <select
      class="stn-picker"
      aria-label="Location"
      value={view}
      onchange={(event) => goTo((event.currentTarget as HTMLSelectElement).value as View)}
    >
      {#each locations as location (location.id)}
        <option value={location.id}>{location.label}{location.badge ? ` (${location.badge})` : ""}</option>
      {/each}
    </select>
    {#if !lobbyHangars && isDocked && groupedViews.includes(view)}
      <select class="stn-view-mode" aria-label="Change Inventory View" title="Change Inventory View"
        data-ui-pointer={INVENTORY_POINTERS.viewMode} bind:value={displayMode}>
        <option value="icons">Icons</option>
        <option value="details">Details</option>
        <option value="list">List</option>
      </select>
    {/if}
    {#if lobbyHangars}
      <div class="lobby-view-btns" role="group" aria-label="Change Inventory View">
        <!-- InvContViewBtns: Cards only where the container has cards (the ships); the items have Icons, Details, List -->
        {#each [["cards", "Cards", "card_view"], ["icons", "Icons", "grid_view"], ["details", "Details", "details_view"], ["list", "List", "list_view"]].filter(([mode]) => view === "ships" || mode !== "cards") as [mode, label, icon] (mode)}
          <!-- InvContViewBtns.UpdateButtons runs from a click (_SetViewMode), so a button shows selected only once one was clicked here -->
          {@const on = lobbyViewClicked.has(view) && mode === (view === "ships" ? lobbyShipView : lobbyDisplay)}
          <button type="button" class="lobby-view-btn" class:on title={label} aria-label={label} aria-pressed={on}
            disabled={view !== "ships" && mode === "cards"}
            onclick={() => { lobbyViewClicked = new Set([...lobbyViewClicked, view]); if (view === "ships") setLobbyShipView(mode as "cards" | "icons" | "details" | "list"); else if (mode !== "cards") setLobbyDisplay(mode as "icons" | "details" | "list"); }}>
            <span class="lobby-view-icon" style:--icon={`url(/client-res/ui/texture/eveicon/system_icons/${icon}_16px.png)`}></span></button>
        {/each}
      </div>
    {/if}
    {#if view !== "plexVault"}<label class="stn-filter">
      {#if !lobbyHangars}<span class="stn-filter-glyph" aria-hidden="true">⌕</span>{/if}
      <input type="search" placeholder={lobbyHangars ? plainText($words.templates["UI/Common/Search"] ?? "") || "Search" : "Filter…"} aria-label="Filter this location by name" bind:value={query} />
      <!-- SingleLineEditText.ShowClearButton (UI/Inventory/Clear): 73_16_210 at 0.75, shown while there is text -->
      {#if lobbyHangars && query !== ""}<button type="button" class="lobby-filter-clear" title={plainText($words.templates["UI/Inventory/Clear"] ?? "") || "Clear"} onclick={() => { query = ""; }}><img alt="" src="/client-res/ui/texture/icons/73_16_210.png" width="16" height="16" /></button>{/if}
    </label>{/if}
  </div>

  {#if $station.online?.characterID && view !== "plexVault"}
    {#key $station.online.characterID}
      <InventoryFilters {store} {flow} onFilters={filters => { itemFilters = filters; }}
        selectedTypes={itemID => selectedRows.some(row => row.itemID === itemID) ? selectedRows.map(row => row.typeID) : []} />
    {/key}
  {/if}
  {#if needsFilterPrices && filterPriceError}<p class="stn-note">Average prices could not be loaded for the filter.</p>{/if}
  {#if typeFilterFields && filterTypeError || itemFilterFields && filterItemError}<p class="stn-note">Some items could not be checked against the active filters.</p>{/if}

  <!-- =============================================================== notes -->
  {#if notes.length > 0}
    <div class="stn-notes">
      {#each notes as note, index (index)}
        <p class="stn-note" class:bad={note.bad}>{note.text}</p>
      {/each}
    </div>
  {/if}

  <!-- ============================================================= content -->
  <div class="stn-content" class:scrolls={contentScrolls} bind:this={contentEl} onscroll={closeMenuOnScroll}>
    {#if view === "plexVault"}
      <section class="stn-view" id="{panelID}-view-plexVault" role="tabpanel" aria-labelledby="{panelID}-tab-plexVault"
        ondragover={overPlexVault} ondrop={dropInPlexVault}>
        <PlexVaultBalance {flow} {store} storeActions={vaultStoreActions} />
      </section>
    {/if}
    <!-- ------------------------------------------------------- ship bays -->
    <section class="stn-view" id="{panelID}-view-ship" role="tabpanel" aria-labelledby="{panelID}-tab-ship" hidden={view !== "ship"}>
      {#if !openShip}
        <p class="stn-note">
          {$inventory.activeShipID ? "Opening your ship…" : "Pick a hull in the ship hangar to see its bays."}
        </p>
      {:else if openShip.error}
        <!-- The read failed outright, so NOTHING is known about this hull's
             bays. That is emphatically not "this ship has no bays". -->
        <p class="stn-note bad">
          This ship's bays could not be read, so we cannot say what it has: {openShip.error}
        </p>
      {:else if !openShip.loaded}
        <p class="stn-note">Looking inside this ship…</p>
      {:else if bayGroups.length === 0}
        <p class="stn-note">
          {uncheckedBays.length > 0
            ? "None of this ship's bays could be read, so we cannot say what it has."
            : "This ship has no bays that can hold anything."}
        </p>
      {:else}
        {#each bayGroups as bay (bay.key)}
          {@render group(bay)}
        {/each}
        {#if openShip.itemID !== $inventory.activeShipID}
          <p class="stn-note">Board this ship to move things in and out of it.</p>
        {/if}
      {/if}
      {#if uncheckedBays.length > 0 && !openShip?.error}
        <!-- ⚠ Named out loud, so a bay we failed to check is never mistaken for
             a bay the hull does not have. -->
        <p class="stn-note">
          These bays could not be checked, so we cannot say whether this ship has them:
          {uncheckedBays.map((bay) => bay.label).join(", ")}.
        </p>
      {/if}
    </section>

    <!-- ----------------------------------------------------- ship hangar -->
    <!--
      ⚠ THE STATION-ONLY VIEWS ARE NOT RENDERED IN SPACE AT ALL.

      Every location renders and the inactive ones carry `hidden`, so a
      selection survives a tab switch — that is the panel's design and it is
      tested. But `hidden` is the wrong tool for a place the pilot cannot reach:
      it would leave the ship hangar, the item hangar and the corp hangar
      building their groups out of whatever the last docked read left in the
      store, one poll at a time, for a hull that is out on a belt.

      Absent means absent. The tab strip drops them (see `locations`) and so
      does the DOM.
    -->
    {#if isDocked}
    <section class="stn-view" id="{panelID}-view-ships" role="tabpanel" aria-labelledby="{panelID}-tab-ships" hidden={view !== "ships"}>
      <div class="stn-group-head">
        <span class="stn-group-title">Your ships</span>
        <span class="stn-group-count">
          {$inventory.loaded ? `${ships.length} here` : "looking…"}
        </span>
      </div>
      {#if $inventory.hangar.error}
        <p class="stn-note bad">Your ships could not be listed: {$inventory.hangar.error}</p>
      {:else if ships.length === 0}
        <p class="stn-note">{$inventory.loaded ? "You have no ships here." : "Looking for your ships…"}</p>
      {:else if shownShips.length === 0}
        <p class="stn-note">No ships match the active filters.</p>
      {:else if lobbyHangars && lobbyShipView === "cards"}
        <!-- itemShip.ShipItemCard (Cards): a 235 x 106 card, its MainContainer 3 in - the hull's icon 64 (iconWrapper, 2 in), the content 6 after it
             (the group line 16 high, the name - TextBody bold, HIGHLIGHT - and the type - TextDetail, SECONDARY), the bottom row 30 high (2 in) on
             background_cut_bottom_left_right at white 0.05 with Active (TextBody, SUCCESS) at its right; card_fill (cornerSize 9) in THEME_ACCENT 0.2
             and card_indicator (9) in SUCCESS for the active ship; 6 between cards (natively the Rifter's card at 18, 486, its icon at 23, 491, its
             name at 95, 516, Active at 201, 563 - native-lobby-hangars-14604) -->
        <ul class="lobby-ship-cards">
          {#each [...lobbySortRows(shownShips)].sort((a, b) => Number(b.itemID === $inventory.activeShipID) - Number(a.itemID === $inventory.activeShipID)) as ship (ship.itemID)}
            {@const flying = ship.itemID === $inventory.activeShipID}
            <!-- svelte-ignore a11y_no_noninteractive_tabindex a11y_no_noninteractive_element_interactions -->
            <li class="lobby-ship-card" class:flying class:picked={openShip?.itemID === ship.itemID} tabindex="0" aria-label={nameOf(ship)}
              draggable="true" ondragstart={event => startDrag(event, ship, { kind: "hangar" })}
              oncontextmenu={event => openRowContextMenu(event, ship, { kind: "hangar" }, [], true)}
              onkeydown={event => shipRowKeydown(event, ship)}
              ondblclick={() => activateShipRow(ship)}>
              <!-- background_frame (card_fill 9 in THEME_FOCUS, 0.2 idle, 0.3 hovered) over the card_mask_frame (::before) -->
              <span class="lsc-fill"></span>
              <!-- the faction logo (factionIcon 96, white 0.05, centred in a 90 x 75 Transform 45 from the right) -->
              {#if shipFactionLogos[ship.typeID]}<img class="lsc-faction" alt="" src={`/client-res/ui/texture/eveicon/faction_logos/${shipFactionLogos[ship.typeID]}_64px.png`} />{/if}
              <!-- hoverBg (bgWhite in black 0.5) and hoverIcon (32 at 0.75: the fitting window icon for the active ship, board for another) over the hull -->
              <span class="lsc-icon">
                <TypeIcon typeID={ship.typeID} name={nameOf(ship)} size="md" />
                {#if showLobbyOmega(ship.typeID)}
                  <span class="lobby-omega" class:restricted={lobbyAlpha} aria-hidden="true"></span>
                {/if}
                {#if !lobbyAlpha || !showLobbyOmega(ship.typeID)}
                  <button type="button" class="lsc-hover" aria-label={nameOf(ship)} tabindex="-1" onclick={() => activateShipRow(ship)}><img alt="" width="32" height="32" src={flying ? "/client-res/ui/texture/windowicons/fitting.png" : "/client-res/ui/texture/eveicon/control_icons/board_32px.png"} /></button>
                {/if}
              </span>
              <!-- CardSelectionFrame: card_outline (9) in THEME_FOCUS, shown hovered or selected -->
              <span class="lsc-outline"></span>
              <span class="lsc-content">
                <!-- groupCont: the group's bracket icon (GetBracketIcon, TextColor.NORMAL) and its name 20 in (TextDetail, SECONDARY) -->
                <span class="lsc-group">{#if bracketsReady && bracketIcon({ typeID: ship.typeID, groupID: ship.groupID, categoryID: ship.categoryID })}<img alt="" src={bracketIcon({ typeID: ship.typeID, groupID: ship.groupID, categoryID: ship.categoryID })} width="16" height="16" />{/if}<span>{resolvedName($names.resolved, "typeGroup", ship.typeID, "")}</span><img class="lsc-fitting" class:fitted={flying && $fitting.slots.some((slot) => slot.module !== null)} alt="" src="/client-res/ui/texture/eveicon/system_icons/fitting_16px.png" width="16" height="16" /></span>
                <span class="lsc-name">{nameOf(ship)}</span>
                <span class="lsc-type">{typeName(ship.typeID)}</span>
              </span>
              <!-- the bottom row: the traits (TraitAttributeIcon 16, 24 apart, 8 in, at SECONDARY) and Active at the right -->
              <span class="lsc-bottom"><span class="lsc-traits">{#each shipTraits[ship.typeID] ?? [] as icon, index (index)}<img alt="" src={shipTraitIcon(icon)} width="16" height="16" />{/each}</span>{#if flying}<span class="lsc-active">Active</span>{/if}</span>
            </li>
          {/each}
        </ul>
      {:else if lobbyHangars}
        {@render group(lobbyShipsGroup)}
      {:else}
        <div class="stn-colhead stn-ship-colhead">
          <span></span>
          <span>Ship</span>
          <span class="stn-cell-bays">Cargo hold</span>
          <span class="stn-cell-status">Status</span>
          <span class="stn-cell-move">Actions</span>
        </div>
        <ul class="stn-rows">
          {#each shownShips as ship (ship.itemID)}
            {@const flying = ship.itemID === $inventory.activeShipID}
            <!-- The focusable inventory entry exposes the same actions with a keyboard. -->
            <!-- svelte-ignore a11y_no_noninteractive_tabindex a11y_no_noninteractive_element_interactions -->
            <li class="stn-row stn-ship-row" class:flying class:picked={openShip?.itemID === ship.itemID}
              tabindex="0" aria-label={nameOf(ship)}
              draggable="true" ondragstart={event => startDrag(event, ship, { kind: "hangar" })}
              oncontextmenu={event => openRowContextMenu(event, ship, { kind: "hangar" }, [], true)}
              onkeydown={event => shipRowKeydown(event, ship)}
              ondblclick={event => { if (!(event.target as Element).closest("button")) activateShipRow(ship); }}>
              <span class="stn-cell-render">
                <TypeIcon typeID={ship.typeID} name={nameOf(ship)} size="md" />
                {#if $unseenItems.some((u) => u.itemID === ship.itemID)}<span class="stn-new-line" aria-hidden="true"></span>{/if}
              </span>
              <span class="stn-cell-name">
                <span class="stn-name stn-ship-name">{nameOf(ship)}</span>
                <span class="stn-meta">{flying ? "You are flying this" : shipState(ship)}</span>
              </span>
              <span class="stn-cell-bays">{ship.singleton ? cargoSummary(ship.itemID) : ""}</span>
              <span class="stn-cell-status" class:accent={flying}>
                {flying ? "You are flying this" : shipState(ship)}
              </span>
              <span class="stn-cell-move">
                <!-- A packaged ship has no holds to open and is not boarded: the client opens and boards an assembled
                     one alone (menusvc.ActivateShip and its Open, `if invItem.singleton`). -->
                {#if ship.singleton}
                  <button type="button" class="stn-btn" disabled={busy} onclick={() => openInBays(ship)}>
                    Open
                  </button>
                  <!-- The client's Change Name (itemCheckers.OfferChangeName): an assembled ship of the pilot's own in
                       the hangar where it is docked, which every ship this list shows is. -->
                  <button type="button" class="stn-btn" disabled={busy} onclick={() => run(() => flow.renameShip(ship.itemID))}>
                    Rename
                  </button>
                {:else if !isModularShipGroup(ship.groupID)}
                  <!-- A packaged ship, the client's two: Assemble Ship, and Board Ship (assembled first, then boarded:
                       invItemFunctions.AssembleAndBoardShip). A modular ship's subsystems are asked first: not offered. -->
                  <button type="button" class="stn-btn" disabled={busy} onclick={() => run(() => flow.assembleShip(ship.itemID, false))}>
                    Assemble
                  </button>
                  <button type="button" class="stn-btn stn-btn-quick" disabled={busy} onclick={() => run(() => flow.assembleShip(ship.itemID, true))}>
                    Board
                  </button>
                {/if}
                {#if isBoardableShip(ship, $inventory.activeShipID)}
                  <button
                    type="button"
                    class="stn-btn stn-btn-quick"
                    disabled={busy}
                    onclick={() => run(() => flow.boardShip(ship.itemID))}
                  >
                    Board
                  </button>
                {/if}
              </span>
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    <!-- ----------------------------------------------------- item hangar -->
    <section class="stn-view" id="{panelID}-view-hangar" role="tabpanel" aria-labelledby="{panelID}-tab-hangar" hidden={view !== "hangar"}>
      {@render group(hangarGroup)}
    </section>

    <!-- ------------------------------------------------ corporation hangar -->
    <section class="stn-view" id="{panelID}-view-safety" role="tabpanel" aria-labelledby="{panelID}-tab-safety" hidden={view !== "safety"}>
      {#if localSafety?.error}
        <p class="stn-note bad">Asset deliveries could not be read: {localSafety.error}</p>
      {:else if localSafety}
        <ul class="stn-controls">
          {#each localSafety.wraps.filter(wrap => wrap.name.toLowerCase().includes(query.toLowerCase())) as wrap (wrap.row.itemID)}
            <li><button type="button" class="stn-btn" disabled={busy} onclick={() => void run(async () => {
              await flow.openContainer(wrap.row.itemID);
              view = "container";
              clearSelection();
            })}>{wrap.name}{#if wrap.row.ownerID === $station.online?.corporationID} <span class="stn-badge">Corporation</span>{/if}</button></li>
          {/each}
        </ul>
      {/if}
    </section>

    <section class="stn-view" id="{panelID}-view-corp" role="tabpanel" aria-labelledby="{panelID}-tab-corp" hidden={view !== "corp"}>
      {#if !$inventory.corp.loaded}
        <p class="stn-note">Loading the corporation hangar…</p>
      {:else if !$inventory.corp.available}
        <p class="stn-note">
          {#if $inventory.corp.reason === "NO_CORP_OFFICE"}
            Your corporation has no office at this station.
          {:else}
            The corporation hangar could not be read: {$inventory.corp.reason ?? "unknown reason"}
          {/if}
        </p>
      {:else}
        <div class="stn-divisions">
          {#each $inventory.corp.divisions as division (division.division)}
            <button
              type="button"
              class="stn-chip"
              class:on={division.division === $inventory.corp.selectedDivision}
              disabled={busy}
              onclick={() => {
                clearSelection();
                flow.selectCorpDivision(division.division);
              }}
            >
              {divisionLabel(division.division, division.name)}
              <span class="stn-badge">{division.rows.length || ""}</span>
            </button>
          {/each}
        </div>
        {#if corpGroup}
          {@render group(corpGroup)}
        {/if}
      {/if}
    </section>

    <!-- -------------------------------------------------- open container -->
    {/if}

    <!-- A container is opened ON THE GRID as well as in a station, so it is the
         one non-ship location a flying pilot can reach. -->
    <section class="stn-view" id="{panelID}-view-container" role="tabpanel" aria-labelledby="{panelID}-tab-container" hidden={view !== "container"}>
      {#if containerGroup}
        <p class="stn-controls">
          <button
            type="button"
            class="stn-btn"
            disabled={busy}
            onclick={() => {
              const backToSafety = container?.typeID === 60 && localSafety?.wraps.length;
              void run(() => flow.openContainer(null));
              view = backToSafety ? "safety" : "hangar";
            }}
          >
            ← Back to {container?.typeID === 60 && localSafety?.wraps.length ? "Asset Deliveries" : "the item hangar"}
          </button>
          {#if lootable}
            <button type="button" class="stn-btn" disabled={busy || !container?.rows.length} onclick={lootAll}>Loot All</button>
          {/if}
        </p>
        {#if container?.safety}
          <div class="stn-divisions" aria-label="Asset Safety divisions">
            {#each container.safety.divisions as division (division.divisionID)}
              <button type="button" class="stn-chip" class:on={container.safety.divisionID === division.divisionID}
                disabled={busy} onclick={() => { clearPending(); flow.selectSafetyDivision(division.divisionID); }}>
                {division.name ?? "Unavailable delivery division"} <span class="stn-badge">({division.rows.length})</span>
              </button>
            {/each}
          </div>
          {#if container.safety.divisionID === null}
            <p class="stn-note">Choose a division to view its assets.</p>
          {:else}
            {@render group(containerGroup)}
          {/if}
        {:else}
          {@render group(containerGroup)}
        {/if}
      {/if}
    </section>

    <!-- -------------------------------------------------- station services -->
    {#if isDocked && !$station.online?.structureID}
    <section class="stn-view stn-services" id="{panelID}-view-services" role="tabpanel" aria-labelledby="{panelID}-tab-services" hidden={view !== "services"}>
      <div class="stn-services-col">
        <h3 class="stn-section">Station</h3>
        <dl class="stn-facts">
          <dt>Owner</dt>
          <dd>{nameOnly($station.bits?.ownerID ?? null, "owner")}</dd>
          <dt>Type</dt>
          <dd>{nameOnly($station.bits?.stationTypeID ?? null, "type")}</dd>
          <dt>Security</dt>
          <dd>{$station.station?.security?.toFixed(2) ?? "—"}</dd>
        </dl>

        <h3 class="stn-section">Ship</h3>
        <p class="stn-controls">
          <!-- The repair shop. This press only ASKS for the quote; the wallet is
               charged by the priced press that appears with the answer. -->
          <button type="button" class="stn-btn stn-btn-wide" disabled={busy || aboardCorvette} title={aboardCorvette ? "You are already aboard a corvette." : undefined} onclick={() => run(() => flow.boardCorvette())}>
            Board corvette
          </button>
          <button type="button" class="stn-btn stn-btn-wide" disabled={busy} onclick={() => run(() => flow.leaveShip())}>
            Leave ship → capsule
          </button>
        </p>
        {@render repairControls()}
        {@render sessionControls()}
      </div>

      <div class="stn-services-col">
        {@render guestsBlock()}

        {@render officesBlock()}
      </div>
    </section>
    {:else if isDocked}
    <section class="stn-view stn-services" id="{panelID}-view-services" role="tabpanel" aria-labelledby="{panelID}-tab-services" hidden={view !== "services"}>
      <div class="stn-services-col">
        <h3 class="stn-section">Structure services</h3>
        {#if $station.structureServiceIDs === null}
          <p class="stn-note">{$station.readError ?? "Checking current structure services…"}</p>
        {:else}
          <p class="stn-note">Personal hangar: {structureHasCapability($station.structureServiceIDs, "personalInventory") ? "available" : "unavailable"}</p>
          <p class="stn-note">Corporation offices: {structureHasCapability($station.structureServiceIDs, "corporationHangar") ? "available" : "unavailable"}</p>
          <p class="stn-note">Manual fitting: {structureHasCapability($station.structureServiceIDs, "fitting") ? "available" : "unavailable"}</p>
          <p class="stn-note">Reprocessing: {structureHasCapability($station.structureServiceIDs, "reprocessing") ? "online; refine from the Mining window" : "unavailable"}</p>
          <p class="stn-note">Market: {structureHasCapability($station.structureServiceIDs, "market") ? "online; action support is separate" : "unavailable"}</p>
          <p class="stn-note">Industry: {structureHasCapability($station.structureServiceIDs, "industry") ? "online; facility authority is separate" : "unavailable"}</p>
          <p class="stn-note">Repair: {structureHasCapability($station.structureServiceIDs, "repair") ? "available" : "unavailable"}</p>
        {/if}
        {#if structureHasCapability($station.structureServiceIDs, "repair")}
          {@render repairControls()}
        {/if}
        {@render sessionControls()}
      </div>
      {#if $station.guests.length > 0 || structureHasCapability($station.structureServiceIDs, "corporationHangar")}
      <div class="stn-services-col">
        {#if $station.guests.length > 0}
          {@render guestsBlock()}
        {/if}
        {#if structureHasCapability($station.structureServiceIDs, "corporationHangar")}
          {@render officesBlock()}
        {/if}
      </div>
      {/if}
    </section>
    {/if}
  </div>

  <!-- ========================================================== action bar -->
  {#if isInventoryView && (!lobbyHangars || selectedCount > 0 || pending)}
    <div class="stn-actions" class:armed={selectedCount > 0}>
      {#if pending}
        <!-- ⚠ Every move is confirmed. A stack in the wrong hold is a trip back;
             a trashed stack is gone for good. -->
        <span class="stn-ask">
          {#if pending.kind === "trash"}
            Trash <b>{selectedCount}</b> {selectedCount === 1 ? "stack" : "stacks"} ·
            <b>{volumeText(selectedVolume)}</b>? This cannot be undone.
          {:else}
            Move <b>{selectedCount}</b> {selectedCount === 1 ? "stack" : "stacks"} ·
            <b>{volumeText(pendingVolume)}</b> to <b class="stn-accent">{pending.label}</b>?
            <span class="stn-muted">{roomFreeText(destinationCapacity(pending.place))}</span>
          {/if}
        </span>
        <span class="stn-actions-gap"></span>
        <button
          type="button"
          class="stn-btn {pending.kind === 'trash' ? 'stn-btn-danger-go' : 'stn-btn-go'}"
          disabled={busy}
          onclick={() => void confirmPending()}
        >
          {pending.kind === "trash" ? "Trash items" : "Confirm move"}
        </button>
        <button type="button" class="stn-btn stn-btn-ghost" disabled={busy} onclick={clearPending}>
          Cancel
        </button>
      {:else}
        <span class="stn-sel-mark"></span>
        <span class="stn-sel-count">{selectedCount} selected</span>
        <span class="stn-sel-vol">{selectedCount > 0 ? volumeText(barVolume) : ""}</span>
        {#if showQty}
          <label class="stn-qty">
            Qty
            <input type="number" min="1" placeholder="all" bind:value={moveQty} disabled={busy} />
          </label>
        {/if}
        <span class="stn-actions-gap"></span>
        <!-- Both controls are always here and the tier displays one. A row of
             ten destination buttons is right on a wide panel and swamps a
             narrow one, where it wrapped to four lines and took half the
             height the list needed. -->
        <span class="stn-targets">
          <span class="stn-targets-label">Move to</span>
          {#each targets as target (target.label)}
            <button
              type="button"
              class="stn-btn"
              disabled={busy || selectedCount === 0}
              onclick={() => askMove(target)}
            >
              {target.label}
            </button>
          {/each}
        </span>
        <button
          type="button"
          class="stn-btn stn-target-toggle"
          disabled={busy || selectedCount === 0}
          aria-expanded={targetMenuOpen}
          onclick={() => (targetMenuOpen = !targetMenuOpen)}
        >
          Move to… ▾
        </button>
        {#if mergeable}
          <button type="button" class="stn-btn" disabled={busy} onclick={() => void mergeSelection()}>
            Merge the two stacks
          </button>
        {/if}
        <button
          type="button"
          class="stn-btn stn-btn-danger"
          disabled={busy || selectedCount === 0}
          onclick={askTrash}
        >
          Trash…
        </button>
        {#if selectedCount > 0}
          <button type="button" class="stn-btn stn-btn-ghost" disabled={busy} onclick={clearSelection}>
            Clear
          </button>
        {/if}
      {/if}
    </div>
  {/if}

  {#if targetMenuOpen && selectedCount > 0}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="stn-menu-shade" onclick={() => (targetMenuOpen = false)}></div>
    <div class="stn-menu stn-target-menu">
      <p class="stn-menu-head">Move {selectedCount} · {volumeText(barVolume)}</p>
      {#each targets as target (target.label)}
        <button type="button" class="stn-menu-item" disabled={busy} onclick={() => askMove(target)}>
          {target.label}
        </button>
      {/each}
    </div>
  {/if}

  {#if activatingKey}
    {#key activatingKey.itemID}
      {#if activatingKey.groupID === PVP_FILAMENT_GROUP}
        <PvpFilamentActivation {store} {flow} typeID={activatingKey.typeID} onClose={() => (activatingKey = null)} />
      {:else}
        <KeyActivationWindow {store} {flow} item={activatingKey} onClose={() => (activatingKey = null)} />
      {/if}
    {/key}
  {/if}
  <!-- The row menu. Rendered at the panel's root, never inside the scrolling
       list, so opening it cannot make the list taller. See openMenu for why it
       is absolute rather than fixed. -->
  {#if menu}
    {@const repairItems = repairSelection(menu.row, menu.place)}
    {@const plexSource = isDocked ? plexDepositSource(menu.place, $inventory, flow) : null}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="stn-menu-shade" onclick={() => (menu = null)}></div>
    <div class="stn-menu" use:clientMenuOrder={menu.ship === true || inPlayPage ? "ship" : lobbyHangars ? "container" : false} style:visibility={menu.building ? "hidden" : null} class:stn-context-menu={menu.contextAnchor !== undefined}
      class:stn-ship-menu={menu.ship === true} style="left: {menu.x}px; top: {menu.y}px">
      <p class="stn-menu-head">{nameOf(menu.row)}</p>
      {#if menu.ship}
        {@const ship = menu.row}
        {@const active = ship.itemID === $inventory.activeShipID}
        <button type="button" class="stn-menu-item"  data-menu-group="20" data-menu-order="20" data-menu-icon="info" onclick={() => contextAction(showShipInfo)}>Show Info</button>
        {#if !ship.singleton && !isModularShipGroup(ship.groupID)}
          <button type="button" class="stn-menu-item" disabled={busy}
             data-menu-group="70" data-menu-order="69" onclick={() => contextAction(row => void run(() => flow.assembleShip(row.itemID, false)))}>Assemble Ship</button>
        {/if}
        {#if (!ship.singleton && !isModularShipGroup(ship.groupID)) || isBoardableShip(ship, $inventory.activeShipID)}
          <button type="button" class="stn-menu-item" disabled={busy}
             data-menu-group="10" data-menu-order="11" onclick={() => contextAction(activateShipRow)}>Board Ship</button>
        {/if}
        <!-- OfferSimulateShipFitting: Simulate Fit (ACTIONSGROUP) - the page simulates the active ship (flow.simulateShip) and opens the fitting window -->
        {#if active && ship.singleton}
          <button type="button" class="stn-menu-item" data-menu-group="10" data-menu-order="10"
            onclick={() => contextAction(() => void flow.simulateShip().then(() => { dispatchEvent(new CustomEvent("companion:open-fitting")); }).catch(() => {}))}>{plainText($words.templates["UI/Fitting/FittingWindow/SimulateShipFitting"] ?? "") || "Simulate Fit"}</button>
        {/if}
        <!-- OfferViewContents: the pilot's own assembled ship (no capsule) directly in the personal hangar - View Contents
             (CONTAINERS): invItemFunctions.GetContainerContents, the ContainerContentWindow (the page's ContainerContents) -->
        {#if ship.singleton && ship.groupID !== 29 && ship.flagID === 4 && ship.ownerID === $station?.online?.characterID}
          <button type="button" class="stn-menu-item" disabled={busy} data-menu-group="40" data-menu-order="40"
            onclick={() => contextAction((row) => void run(() => flow.openAssetContainerContents({ ...assetSelection(row), categoryID: row.categoryID })))}>{plainText($words.templates["UI/Inventory/ItemActions/ViewContents"] ?? "") || "View Contents"}</button>
        {/if}
        <!-- OfferInsureItem: a singleton ship, docked where it is, the station's insurance service, the pilot's own, insurable (not a
             capsule) - Insure: InsuranceSvc.Insure (InsAskAcceptTerms, then the terms), here the insurance window asked for it -->
        {#if ship.singleton && ship.groupID !== 29 && insuranceOffered && ship.ownerID === $station?.online?.characterID && ship.locationID === ($inventory.structureID ?? $inventory.stationID)}
          <button type="button" class="stn-menu-item" disabled={busy} data-menu-group="30" data-menu-order="30.5"
            onclick={() => contextAction((row) => { insuranceTarget.ask(row.itemID); dispatchEvent(new CustomEvent("companion:open-insurance")); })}>{plainText($words.templates["UI/Insurance/InsuranceWindow/Commands/Insure"] ?? "") || "Insure"}</button>
        {/if}
        {#if ship.singleton && ship.groupID !== 29}
          <button type="button" class="stn-menu-item" disabled={busy}
             data-menu-group="40" data-menu-order="41" data-menu-icon="inventory" onclick={() => contextAction(openInBays)}>{plainText($words.templates["UI/Commands/OpenCargoHold"] ?? "") || "Open Cargohold"}</button>
        {/if}
        {#if active && ship.groupID !== 29}
          <button type="button" class="stn-menu-item" disabled={busy}
             data-menu-group="60" data-menu-order="60" onclick={() => contextAction(() => void run(() => flow.leaveShip()))}>Leave Ship</button>
        {/if}
        {#if ship.singleton}
          <button type="button" class="stn-menu-item" disabled={busy}
             data-menu-group="60" data-menu-order="61" onclick={() => contextAction(row => void run(() => flow.renameShip(row.itemID)))}>Change Name</button>
        {/if}
        {#if reprocessingSelection(ship, menu.place).includes(ship.itemID)}
          <button type="button" class="stn-menu-item" disabled={busy}
             data-menu-group="80" data-menu-order="81" onclick={() => contextAction(row => onReprocess?.([row.itemID]))}>Reprocess</button>
        {/if}
      {:else}
        {#if menu.contextAnchor}
          {@const reprocessIDs = reprocessingSelection(menu.row, menu.place)}
          {@const place = menu.place}
          <button type="button" class="stn-menu-item"
            data-menu-group="20" data-menu-order="20" data-menu-icon="info" onclick={() => contextAction(row => showInfo({ kind: "type", typeID: row.typeID, itemID: row.itemID }))}>Show Info</button>
        {#if menu.booster}
          <button type="button" class="stn-menu-item" disabled={busy} data-menu-group="10" data-menu-order="12"
            onclick={consumeFromMenu}>
            {plainText($words.templates[CONSUME_BOOSTER_LABEL] ?? "") || "Consume"}{menu.booster.count > 1 ? ` (${menu.booster.count})` : ""}
          </button>
        {/if}
        {#if menu.implants?.length}
          {@const implants = menu.implants}
          <button type="button" class="stn-menu-item" disabled={busy} data-menu-group="10" data-menu-order="12"
            onclick={plugFromMenu}>
            {plainText($words.templates[PLUG_IN_LABEL] ?? "") || "Plug in"}{implants.length > 1 ? ` (${implants.length})` : ""}
          </button>
        {/if}
          {#if place.kind === "corp" && !menu.row.singleton && menu.row.quantity > 1 &&
            menu.row.ownerID === $station.online?.corporationID &&
            (!isPicked(menu.row, place) || selection.length === 1) &&
            $inventory.corp.divisions.some(division => division.division === place.division && division.canTake)}
            <button type="button" class="stn-menu-item" disabled={busy} data-menu-group="none" data-menu-order="65"
              onclick={() => {
                const source = place;
                contextAction(row => void run(() => flow.splitInventoryStack(row.itemID, source)));
              }}>
              {plainText($words.templates[SPLIT_STACK_LABEL] ?? "") || "Split Stack"}
            </button>
          {/if}
          {#if isOpenableContainer(menu.row)}
            <button type="button" class="stn-menu-item" disabled={busy} data-menu-group="none" data-menu-order="65.1"
              onclick={() => contextAction(openInventoryContainer)}>Open Container</button>
          {/if}
          {#if hardwareSource(menu.row, menu.place)}
            <button type="button" class="stn-menu-item" disabled={busy} data-menu-group="30" data-menu-order="31"
              onclick={() => {
                const place = menu!.place;
                contextAction(row => fitHardware(row, place));
              }}>Fit to Active Ship</button>
          {/if}
          {#if reprocessIDs.includes(menu.row.itemID)}
            <button type="button" class="stn-menu-item" disabled={busy} data-menu-group="80" data-menu-order="81"
              onclick={() => {
                const itemIDs = reprocessIDs;
                contextAction(() => onReprocess?.(itemIDs));
              }}>Reprocess</button>
          {/if}
        {/if}
        {#if activatable(menu.row, menu.place)}
          <button type="button" class="stn-menu-item" data-menu-group="none" data-menu-order="65.2" onclick={() => openKeyWindow(menu!.row)}>
            {activateWords(menu.row)}
          </button>
        {/if}
        {#if !menu.readOnly && offersResculptCertificate(menu.row, menu.place)}
          <button type="button" class="stn-menu-item" disabled={busy} data-menu-group="none" data-menu-order="65.3"
            onclick={() => contextAction(row => void run(() => flow.activateResculptCertificate(row.itemID)))}>
            {plainText($words.templates[RESCULPT_CERTIFICATE_LABEL] ?? "") || "Activate Resculpt Certificate"}
          </button>
        {/if}
        {#if assemblable(menu.row, menu.place)}
          <button
            type="button"
            class="stn-menu-item"
            data-menu-group="30" data-menu-order="32"
            disabled={busy}
            onclick={() => {
              const { row, place } = menu!;
              menu = null;
              void run(() => flow.assembleContainer(row.itemID, place));
            }}
          >
            {assembleWords()}
          </button>
        {/if}
        {#each menu.targets as target (target.label)}
          <button
            type="button"
            class="stn-menu-item"
            data-menu-group="none" data-menu-order="65.4"
            disabled={busy}
            onclick={() => askMoveOne(menu!.row, menu!.place, target)}
          >
            Move to {target.label}
          </button>
        {/each}
      {/if}
      {#if menu.contextAnchor && repairItems.some(item => item.itemID === menu?.row.itemID)}
        <button type="button" class="stn-menu-item" disabled={busy} data-menu-group="30" data-menu-order="30"
          onclick={() => {
            const items = repairItems;
            contextAction(() => void run(() => flow.openAssetRepair(items)));
          }}>{repairQuoteLabel}</button>
      {/if}
      {#if menu.repackageItems?.length}
        <button type="button" class="stn-menu-item" disabled={busy} data-menu-group="70" data-menu-order="70"
          onclick={() => {
            const items = menu?.repackageItems;
            if (items) contextAction(() => void run(() => flow.repackageAssets(items)));
          }}>{repackageLabel}</button>
      {/if}
      {#if menu.marketDetails}
        <button type="button" class="stn-menu-item" data-menu-group="50" data-menu-order="50" data-menu-icon="market" onclick={() => contextAction(row => showMarketDetails(row.typeID))}>
          {plainText($words.templates[MARKET_DETAILS_LABEL] ?? "") || "View Market Details"}
        </button>
        <button type="button" class="stn-menu-item" data-menu-group="50" data-menu-order="52" onclick={() => contextAction(row => buyMarketType(row.typeID))}>{plainText($words.templates["UI/Inventory/ItemActions/BuyThisType"] ?? "") || "Buy This Type"}</button>
        <button type="button" class="stn-menu-item" data-menu-group="50" data-menu-order="54" onclick={() => contextAction(row => findInContracts(row.typeID))}>{plainText($words.templates["UI/Inventory/ItemActions/FindInContracts"] ?? "") || "Find in Contracts"}</button>
        <button type="button" class="stn-menu-item" data-menu-group="50" data-menu-order="55" onclick={() => contextAction(row => findInPersonalAssets(typeName(row.typeID)))}>{plainText($words.templates["UI/Inventory/ItemActions/FindPersonalAssets"] ?? "") || "Find in Personal Assets"}</button>
        <button type="button" class="stn-menu-item" data-menu-group="50" data-menu-order="56" onclick={() => contextAction(row => changeQuickbar((q) => addType(q, row.typeID)))}>{plainText($words.templates["UI/Inventory/ItemActions/AddTypeToMarketQuickbar"] ?? "") || "Add to Market Quickbar"}</button>
      {/if}
      <!-- Compare (UI/Compare/CompareButton, no menu group: after the ship group) for a type the compare tool takes -->
      {#if menu.contextAnchor && menu.row.categoryID !== null && menu.row.categoryID !== undefined && COMPARE_CATEGORIES.includes(menu.row.categoryID)}
        <button type="button" class="stn-menu-item" data-menu-group="none" data-menu-order="65.5" onclick={() => contextAction(row => typeCompareTarget.ask([{ typeID: row.typeID, itemID: row.itemID }]))}>{plainText($words.templates["UI/Compare/CompareButton"] ?? "") || "Compare"}</button>
      {/if}
      {#if menu.contextAnchor && plexSource && menu.row.typeID === PLEX_TYPE_ID}
        <button type="button" class="stn-menu-item" disabled={busy}
          onclick={() => {
            const source = plexSource;
            contextAction(row => void run(() => flow.depositVaultPlex(source, [row])));
          }}>
          {plainText($words.templates[MOVE_TO_PLEX_VAULT] ?? "") || "Move to PLEX Vault"}
        </button>
      {/if}
      {#if menu.createContractItems?.length}
        <button type="button" class="stn-menu-item" data-stn-create-contract disabled={busy} data-menu-group="50" data-menu-order="53"
          onclick={() => {
            const items = menu?.createContractItems;
            if (items) contextAction(() => onCreateContract?.(items));
          }}>{plainText($words.templates["UI/Inventory/ItemActions/CreateContract"] ?? "") || "Create Contract"}</button>
      {/if}
      {#if menu.sellItems?.length}
        <button type="button" class="stn-menu-item" disabled={busy} data-menu-group="50" data-menu-order="51"
          onclick={() => {
            const items = menu?.sellItems;
            if (items) contextAction(() => void run(() => flow.openAssetSale(items)));
          }}>
          {menu.sellItems.length === 1
            ? plainText($words.templates[SELL_ITEM_LABEL] ?? "") || "Sell This Item"
            : plainText($words.templates[SELL_ITEMS_LABEL] ?? "") || "Sell Items"}
        </button>
      {/if}
      <!-- GetContainerMenu at the menu's end: Select All, Invert Selection | Sort By (outside the scroll views: Icons, Cards) | Stack All -->
      {#if lobbyHangars && menu.contextAnchor}
        {@const containerGroup = lobbyMenuGroup()}
        {#if containerGroup}
          <button type="button" class="stn-menu-item" data-menu-group="90" data-menu-order="90" onclick={() => contextAction(() => lobbySelectAll(containerGroup))}>{lobbyWord("UI/Common/SelectAll", "Select All")}</button>
          <button type="button" class="stn-menu-item" data-menu-group="90" data-menu-order="91" onclick={() => contextAction(() => lobbyInvertSelection(containerGroup))}>{lobbyWord("UI/Inventory/InvertSelection", "Invert Selection")}</button>
        {/if}
        {#if groupDisplay === "icons" || (view === "ships" && lobbyShipView === "cards")}
          <button type="button" class="stn-menu-item lobby-sort-by" data-menu-group="92" data-menu-order="92" aria-expanded={lobbySortOpen} onclick={() => { lobbySortOpen = !lobbySortOpen; }}>{lobbyWord("UI/Common/SortBy", "Sort By")}</button>
          {#if lobbySortOpen}
            {#each [["name", false, "UI/Common/Name", "Name"], ["name", true, "UI/Inventory/NameReversed", "Name (Reversed)"], ["qty", false, "UI/Inventory/ItemQuantity", "Quantity"], ["qty", true, "UI/Inventory/QuantityReversed", "Quantity (Reversed)"],
              ["type", false, "UI/Common/Type", "Type"], ["type", true, "UI/Inventory/TypeReversed", "Type (Reversed)"], ["estPrice", false, "UI/Inventory/EstPrice", "Est. Price"], ["estPrice", true, "UI/Inventory/EstPriceReversed", "Est. Price (Reversed)"]] as [key, reversed, label, fallback], index (index)}
              <button type="button" class="stn-menu-item lobby-sort-option" class:on={lobbySort?.key === key && lobbySort.reversed === reversed} data-menu-group={`92${key}`} data-menu-order={93 + index * 0.1}
                onclick={() => { lobbySort = { key: key as LobbySortKey, reversed: reversed as boolean }; lobbySortOpen = false; contextAction(() => {}); }}>{lobbyWord(label as string, fallback as string)}</button>
            {/each}
          {/if}
        {/if}
        {#if (view === "hangar" || view === "ships") && hangarGroup.stackKey}
          <button type="button" class="stn-menu-item" data-menu-group="94" data-menu-order="94" disabled={busy} onclick={() => contextAction(() => void run(() => flow.stackContainer(hangarGroup.stackKey!)))}>{lobbyWord("UI/Inventory/StackAll", "Stack All")}</button>
        {/if}
      {/if}
    </div>
  {/if}
</div>


<style>
  .stn-view-mode {
    color: inherit;
    background: var(--stn-surface);
    border: 1px solid var(--stn-line);
    padding: 4px;
  }
  .stn-rows[data-display="icons"] {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(116px, 1fr));
    gap: 5px;
    padding: 5px;
  }
  .stn-rows[data-display="icons"] > .stn-row {
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 3px;
    position: relative;
    padding: 5px;
    border: 1px solid var(--stn-line);
  }
  .stn-rows[data-display="icons"] > .stn-row.picked { border-color: var(--stn-accent-strong); }
  .stn-rows[data-display="icons"] .stn-cell-icon { grid-column: 1 / -1; justify-self: center; }
  .stn-rows[data-display="icons"] :global(.type-icon) { width: 48px; height: 48px; }
  .stn-rows[data-display="icons"] .stn-cell-pick { display: flex; position: absolute; top: 4px; left: 4px; }
  .stn-rows[data-display="icons"] .stn-cell-move, .stn-rows[data-display="icons"] .stn-empty { grid-column: 1 / -1; }
  .stn-rows[data-display="icons"] :is(.stn-cell-unit, .stn-cell-vol, .stn-cell-state, .stn-meta) { display: none; }
  .stn-rows[data-display="list"] > .stn-row { min-height: 30px; }
  .stn-rows[data-display="list"] .stn-cell-icon :global(.type-icon) { width: 18px; height: 18px; }
  /* lobbyWnd InventoryPanel: Ships / Items as a TabGroup - label-wide tabs (EveLabelMedium 14, white 0.5, 0.9 selected or hovered), 24 apart,
     32 high, a DividerLine (white 0.1) under the tabs only and a SILVER_GREY (0.69) SelectionIndicatorLine under the selected one; the
     InventoryContainer's InvContQuickFilter (100 x 24) at the right 8 under it. Natively the labels at 421 (Ships 18, Items 73), the
     lines at 445, the filter at 162, 454 (native-lobby-hangars-14604) */
  .lobby-hangars .stn-locations { display: grid; grid-template-columns: max-content 1fr; row-gap: 8px; padding: 0; background: none; border: 0; }
  .lobby-hangars .stn-tabs { display: flex; gap: 24px; height: 32px; box-shadow: inset 0 -1px 0 rgba(255, 255, 255, 0.1); }
  .lobby-hangars .stn-tab { height: 32px; min-height: 0; padding: 0; border: 0; border-radius: 0; background: none; color: rgba(255, 255, 255, 0.5);
    font: 14px/18px var(--font); box-shadow: none; transition: color 0.3s; }
  .lobby-hangars .stn-tab:hover { color: rgba(255, 255, 255, 0.9); background: none; transition: color 0.1s; }
  .lobby-hangars .stn-tab.on { color: rgba(255, 255, 255, 0.9); background: none; box-shadow: inset 0 -1px 0 rgb(176, 176, 176); }
  /* InvContQuickFilter: a SingleLineEditText 100 x 24 on its InputUnderlay (a 1 px frame in white 0.05 over black 0.1), the text
     8 in (EveLabelMedium, white 0.75; the Search hint 0.5), the clear button 16 at 5 from the right */
  .lobby-hangars .stn-filter { grid-row: 2; grid-column: 1 / -1; justify-self: end; box-sizing: border-box; width: 100px; height: 24px; min-width: 0; padding: 0 4px 0 7px; gap: 4px;
    border: 1px solid rgba(255, 255, 255, 0.05); background: rgba(0, 0, 0, 0.1); }
  .lobby-hangars .stn-filter input { font: 14px/18px var(--font); color: rgba(255, 255, 255, 0.75); padding: 0; height: 18px; }
  .lobby-hangars .stn-filter input::placeholder { color: rgba(255, 255, 255, 0.5); opacity: 1; }
  .lobby-hangars .stn-filter input::-webkit-search-cancel-button { display: none; }
  .lobby-filter-clear { flex: none; display: grid; place-items: center; width: 16px; height: 16px; min-height: 0; padding: 0; border: 0; background: none; cursor: pointer; }
  .lobby-filter-clear img { opacity: 0.75; }
  /* InvContViewBtns: four ButtonIcons 24 x 24 side by side, their icons 16 in white 0.75 (natively at 18 / 42 / 66 / 90, 454) */
  .lobby-ship-cards { list-style: none; margin: 8px 0 0; padding: 0; display: grid; gap: 6px; }
  /* the lobby's InventoryContainer has no group head over its list */
  .lobby-hangars .stn-view .stn-group-head { display: none; }
  /* the lobby Items view in Icons: InvItem 64 wide, its icon 64 and the name under it (Label, maxLines 2, 2 in, -3 each side, white 0.75) */
  /* the icons view (container.py): InvItem.GetEntryColMargin 16 between columns, VIEW_MODE_ROW_PADDING[VIEWMODE_ICONS] 12 between rows */
  .lobby-hangars .stn-rows[data-display="icons"] { grid-template-columns: repeat(auto-fill, 64px); column-gap: 16px; row-gap: 12px; padding: 0; margin-top: 8px; }
  .lobby-hangars .stn-rows[data-display="icons"] > .stn-row { display: flex; flex-direction: column; align-items: center; width: 64px; height: 103px; padding: 0; gap: 0; border: 0; overflow: visible; }
  .lobby-hangars .stn-rows[data-display="icons"] :global(.type-icon) { width: 64px; height: 64px; }
  .lobby-hangars .stn-rows[data-display="icons"] .stn-cell-name { width: 70px; margin-top: 2px; text-align: center; }
  .lobby-hangars .stn-rows[data-display="icons"] .stn-name { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; white-space: normal; overflow: hidden;
    font: 14px/18px var(--font); color: rgba(255, 255, 255, 0.75); }
  .lobby-hangars .stn-rows[data-display="icons"] :is(.stn-cell-move, .stn-cell-pick) { display: none; }
  /* InvItem's icon on a white 0.05 Fill (Icons 64, Details 32); hovered (ShowHilite) a ListEntryUnderlay in THEME_FOCUSDARK at 0.2,
     1 short of the bottom - under the icon in Icons, the whole row in Details / List - and in Icons the ItemSelectionFrame
     (FRAME_BORDER2_CORNER0 in THEME_FOCUS) with the icon's frame padded 4 (the icon clipped to 56) */
  .lobby-hangars .stn-rows:is([data-display="icons"], [data-display="details"]) .stn-cell-icon { position: relative; background: rgba(255, 255, 255, 0.05); }
  .lobby-hangars .stn-rows[data-display="icons"] .stn-cell-icon { width: 64px; height: 64px; }
  .lobby-hangars .stn-rows .stn-row:hover { background: none; }
  .lobby-hangars .stn-rows[data-display="icons"] > .stn-row:hover .stn-cell-icon { background: linear-gradient(color-mix(in srgb, var(--theme-focus-dark, #305665) 20%, transparent), color-mix(in srgb, var(--theme-focus-dark, #305665) 20%, transparent)) top / 100% calc(100% - 1px) no-repeat, rgba(255, 255, 255, 0.05);
    box-shadow: inset 0 0 0 2px var(--theme-accent, rgb(88, 167, 191)); }
  .lobby-hangars .stn-rows[data-display="icons"] > .stn-row:hover .stn-cell-icon > :global(:not(.lobby-omega)) { clip-path: inset(4px); }
  .lobby-hangars .stn-rows:is([data-display="details"], [data-display="list"]) > .stn-row:hover { background: linear-gradient(color-mix(in srgb, var(--theme-focus-dark, #305665) 20%, transparent), color-mix(in srgb, var(--theme-focus-dark, #305665) 20%, transparent)) top / 100% calc(100% - 1px) no-repeat; }
  /* selected (InvItem.Select): the underlay at 0.4 and, in Icons, the selection frame and the icon padded 4 as hovered; no left border */
  .lobby-hangars .stn-rows .stn-row.picked { background: none; border-left-color: transparent; }
  .lobby-hangars .stn-rows[data-display="icons"] > .stn-row.picked .stn-cell-icon { background: linear-gradient(color-mix(in srgb, var(--theme-focus-dark, #305665) 40%, transparent), color-mix(in srgb, var(--theme-focus-dark, #305665) 40%, transparent)) top / 100% calc(100% - 1px) no-repeat, rgba(255, 255, 255, 0.05);
    box-shadow: inset 0 0 0 2px var(--theme-accent, rgb(88, 167, 191)); }
  .lobby-hangars .stn-rows[data-display="icons"] > .stn-row.picked .stn-cell-icon > :global(:not(.lobby-omega)) { clip-path: inset(4px); }
  .lobby-hangars .stn-rows:is([data-display="details"], [data-display="list"]) > .stn-row.picked { background: linear-gradient(color-mix(in srgb, var(--theme-focus-dark, #305665) 40%, transparent), color-mix(in srgb, var(--theme-focus-dark, #305665) 40%, transparent)) top / 100% calc(100% - 1px) no-repeat; }
  /* the lobby Ships view (StationShips) in Icons / Details / List: ShipItemIcon cells 80 across and 115 down (64 + 16, 103 + 12),
     the ship's bracket 16 at the icon's top right (47, 1); the scroll's columns Name 96 (62 in List), Quantity 58, Group 90,
     Size 38, Slot 36, Volume 112, Est. Price 133; the active ship's activeShipHighlite - bgSelected framed 6 and a 1 px frame
     at 0.4 in COLOR_ACTIVESHIP (0, 0.6, 0), 5 / 3 outside the cell in Icons, the row 1 short of its bottom in Details / List */
  .lobby-hangars .stn-group[data-bay-group="lobbyShips"] .stn-rows[data-display="icons"] { column-gap: 16px; row-gap: 12px; }
  .lobby-hangars .stn-group[data-bay-group="lobbyShips"] .stn-colhead[data-display="details"] { grid-template-columns: 96px 58px 90px 38px 36px 112px 133px; }
  .lobby-hangars .stn-group[data-bay-group="lobbyShips"] .stn-rows[data-display="details"] > .stn-row { grid-template-columns: 32px 59px 58px 90px 38px 36px 112px 133px; }
  .lobby-hangars .stn-group[data-bay-group="lobbyShips"] :is(.stn-colhead, .stn-rows > .stn-row)[data-display="list"], .lobby-hangars .stn-group[data-bay-group="lobbyShips"] .stn-rows[data-display="list"] > .stn-row { grid-template-columns: 62px 58px 90px 38px 36px 112px 133px; }
  .lobby-hangars .stn-rows > .stn-row.lobby-active-ship { position: relative; }
  .lobby-active-hilite { position: absolute; inset: 0 0 1px 0; pointer-events: none; box-shadow: inset 0 0 0 1px rgba(0, 153, 0, 0.4); }
  .lobby-active-hilite::before { content: ""; position: absolute; inset: 0; background: rgb(0, 153, 0); -webkit-mask-box-image: url(/client-res/ui/texture/classes/invitem/bgselected.png) 6 fill / 6px; }
  .lobby-hangars .stn-rows[data-display="icons"] .lobby-active-hilite { inset: -3px -5px; }
  .lobby-bracket { position: absolute; left: 47px; top: 1px; z-index: 1; pointer-events: none; }
  .lobby-omega { position: absolute; inset: 0; z-index: 1; pointer-events: none; opacity: 0.8; }
  .lsc-icon .lobby-omega { inset: 2px auto auto 2px; width: 64px; height: 64px; }
  .lobby-omega::before, .lobby-omega::after { content: ""; position: absolute; inset: 0; transition: opacity 0.3s; }
  .lobby-omega::before { opacity: 0.7; border: 6px solid transparent; border-image: url(/client-res/ui/texture/classes/clonegrade/omega_overlay_1_64.png) 6 fill / 6px; }
  .lobby-omega::after { opacity: 0; background: rgba(0, 0, 0, 0.75) url(/client-res/ui/texture/classes/clonegrade/omega_icon.png) center / 40px 40px no-repeat; }
  .stn-rows[data-display="details"] .lobby-omega { opacity: 1; }
  .stn-rows[data-display="details"] .lobby-omega::after { background-size: 20px 20px; }
  :is(.stn-row, .lobby-ship-card):hover .lobby-omega::before,
  :is(.stn-row, .lobby-ship-card):hover .lobby-omega.restricted::after { opacity: 1; transition-duration: 0.15s; }
  /* the lobby Items view in Details / List: the scroll's ColumnHeaders 24 high (EveLabelSmall white 0.5, 8 in, 4 down) over Name
     (182 in Details, 148 in List - the icon inside it) and Quantity (62); Details rows 42 high (the icon 32 at 5, 5, the name
     EveLabelMedium white 0.75 46 in), List rows 21 high (no icon, the name 12 in); the further columns lie past the window */
  .lobby-hangars .stn-colhead { height: 24px; margin-top: 8px; padding: 0; column-gap: 0; border: 0; background: none;
    font: 12px/16px var(--font); letter-spacing: normal; text-transform: none; color: rgba(255, 255, 255, 0.5); }
  /* the ColumnHeaders' lefts as the client's (each header 4 wider than its pitch, its scaler over the next): Name 178 (144 in
     List), Quantity 58, Group 160, Size 38, Slot 36, Volume 69, Est. Price 95; the scroll runs sideways past the window */
  .lobby-hangars .stn-colhead[data-display="details"] { grid-template-columns: 178px 58px 160px 38px 36px 69px 95px; width: max-content; min-width: 100%; }
  .lobby-hangars .stn-colhead[data-display="list"] { grid-template-columns: 144px 58px 160px 38px 36px 69px 95px; width: max-content; min-width: 100%; }
  .lobby-hangars .stn-group:has(> .stn-colhead) { overflow-x: auto; }
  .lobby-hangars .stn-rows:is([data-display="details"], [data-display="list"]) { width: max-content; min-width: 100%; }
  .lobby-hangars .stn-colhead .stn-sort { position: relative; }
  .lobby-caret { position: absolute; right: 0; top: 4px; opacity: 0.75; }
  .lobby-col { padding: 0 8px; font: 14px/18px var(--font); color: rgba(255, 255, 255, 0.75); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lobby-col.right { text-align: right; }
  .lobby-hangars .stn-colhead .lobby-col-head { font: inherit; color: inherit; line-height: 24px; }
  .lobby-hangars .stn-colhead :is(.stn-cell-pick, .stn-cell-icon, .stn-cell-unit, .stn-cell-vol, .stn-cell-state, .stn-cell-move) { display: none; }
  .lobby-hangars .stn-colhead .stn-sort { height: 24px; padding: 0 8px; text-align: left; color: inherit; }
  .lobby-hangars .stn-rows:is([data-display="details"], [data-display="list"]) > .stn-row { column-gap: 0; padding: 0; border: 0; }
  .lobby-hangars .stn-rows[data-display="details"] > .stn-row { grid-template-columns: 32px 141px 58px 160px 38px 36px 69px 95px; min-height: 42px; height: 42px; padding-left: 5px; }
  .lobby-hangars .stn-rows[data-display="details"] .stn-cell-icon :global(.type-icon) { width: 32px; height: 32px; }
  .lobby-hangars .stn-rows[data-display="details"] .stn-cell-name { padding-left: 9px; }
  .lobby-hangars .stn-rows[data-display="list"] > .stn-row { grid-template-columns: 144px 58px 160px 38px 36px 69px 95px; min-height: 21px; height: 21px; align-items: start; padding-top: 2px; box-sizing: border-box; }
  .lobby-hangars .stn-rows[data-display="list"] .stn-cell-icon { display: none; }
  .lobby-hangars .stn-rows[data-display="list"] .stn-cell-name { padding-left: 12px; }
  .lobby-hangars .stn-rows:is([data-display="details"], [data-display="list"]) .stn-name { font: 14px/18px var(--font); color: rgba(255, 255, 255, 0.75); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lobby-hangars .stn-rows:is([data-display="details"], [data-display="list"]) :is(.stn-meta, .stn-cell-pick, .stn-cell-unit, .stn-cell-vol, .stn-cell-state, .stn-cell-move) { display: none; }
  .lobby-hangars .stn-rows:is([data-display="details"], [data-display="list"]) .stn-cell-qty { padding-right: 8px; font: 14px/18px var(--font); color: rgba(255, 255, 255, 0.75); text-align: right; }
  .lobby-ship-card { position: relative; box-sizing: border-box; width: 235px; max-width: 100%; height: 106px; padding: 3px; display: grid;
    grid-template-columns: 68px 1fr; grid-template-rows: 1fr 32px; cursor: default; outline: none; }
  .lobby-ship-card::before, .lobby-ship-card::after { content: ""; position: absolute; inset: 3px; pointer-events: none; }
  .lobby-ship-card::before { background: rgba(0, 0, 0, 0.9); -webkit-mask-box-image: url(/client-res/ui/texture/classes/hangar/card_fill.png) 16 fill / 16px; }
  .lsc-fill { position: absolute; inset: 3px; pointer-events: none; background: var(--theme-accent, rgb(88, 167, 191)); opacity: 0.2; transition: opacity 0.25s;
    -webkit-mask-box-image: url(/client-res/ui/texture/classes/hangar/card_fill.png) 9 fill / 9px; }
  .lobby-ship-card:hover .lsc-fill { opacity: 0.3; }
  .lsc-outline { position: absolute; inset: 0; pointer-events: none; background: var(--theme-accent, rgb(88, 167, 191)); opacity: 0; transition: opacity 0.1s;
    -webkit-mask-box-image: url(/client-res/ui/texture/classes/hangar/card_outline.png) 9 fill / 9px; }
  .lobby-ship-card:hover .lsc-outline, .lobby-ship-card.picked .lsc-outline { opacity: 1; }
  .lobby-ship-card::after { background: var(--theme-accent, rgb(88, 167, 191)); opacity: 0; transition: opacity 0.1s; -webkit-mask-box-image: url(/client-res/ui/texture/classes/hangar/card_indicator.png) 9 fill / 9px; }
  .lobby-ship-card:hover::after { opacity: 1; }
  .lobby-ship-card.flying::after { opacity: 1; background: rgb(141, 193, 105); -webkit-mask-box-image: url(/client-res/ui/texture/classes/hangar/card_indicator.png) 9 fill / 9px; }
  .lsc-faction { position: absolute; left: 116px; top: 5px; width: 97px; height: 97px; opacity: 0.05; pointer-events: none; transition: transform 0.25s, opacity 0.25s; }
  .lobby-ship-card:hover .lsc-faction { transform: scale(1.1237); opacity: 0.025; }
  .lsc-hover { position: absolute; left: 2px; top: 2px; width: 64px; height: 64px; min-height: 0; padding: 0; border: 0; display: grid; place-items: center; cursor: pointer;
    background: rgba(0, 0, 0, 0.5); -webkit-mask: url(/client-res/ui/texture/classes/shiptree/groups/bgwhite.png) center / 100% 100%; opacity: 0; transition: opacity 0.25s; }
  .lsc-hover img { opacity: 0.75; }
  .lobby-ship-card:hover .lsc-hover { opacity: 1; }
  .lsc-icon { position: relative; grid-row: 1; grid-column: 1; padding: 2px; }
  .lsc-icon :global(.type-icon) { width: 64px; height: 64px; }
  .lsc-content { position: relative; grid-row: 1; grid-column: 2; display: flex; flex-direction: column; min-width: 0; padding: 6px 6px 0; }
  .lsc-group { position: relative; height: 16px; flex: none; margin-bottom: 5px; display: block; }
  .lsc-group img { position: absolute; left: 0; top: 0; opacity: 0.75; }
  /* FittedItemsIcon: at the group line's right, SECONDARY - HIGHLIGHT where the ship has modules fitted or drones in its bay */
  .lsc-group img.lsc-fitting { left: auto; right: 0; opacity: 0.5; }
  .lsc-group img.lsc-fitting.fitted { opacity: 0.9; }
  .lsc-group span { position: absolute; left: 20px; top: 0; font: 12px/16px var(--font); color: rgba(255, 255, 255, 0.5); white-space: nowrap; }
  .lsc-name { font: 700 14px/18px var(--font); color: rgba(255, 255, 255, 0.9); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lsc-type { font: 12px/16px var(--font); color: rgba(255, 255, 255, 0.5); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lsc-bottom { position: relative; grid-row: 2; grid-column: 1 / -1; display: flex; justify-content: flex-end; align-items: center; margin: 0 2px 2px;
    background: linear-gradient(rgba(255, 255, 255, 0.05), rgba(255, 255, 255, 0.05)); }
  .lsc-traits { flex: 1; display: flex; gap: 8px; padding-left: 8px; min-width: 0; overflow: hidden; }
  .lsc-traits img { flex: none; opacity: 0.5; }
  .lsc-active { padding: 0 12px; font: 14px/18px var(--font); color: rgb(141, 193, 105); }
  .lobby-view-btns { grid-row: 2; grid-column: 1; display: flex; }
  .lobby-view-btn { display: grid; place-items: center; width: 24px; height: 24px; min-height: 0; padding: 0; border: 0; background: none; cursor: pointer; }
  /* ButtonIcon (iconSize 16 not under noBgSize 1: no hover background): the icon NORMAL white 0.75, HIGHLIGHT 0.9 under the
     mouse, THEME_ACCENT selected, DISABLED 0.3 */
  .lobby-view-icon { width: 16px; height: 16px; background: rgba(255, 255, 255, 0.75); -webkit-mask: var(--icon) center / 16px 16px no-repeat; mask: var(--icon) center / 16px 16px no-repeat; }
  .lobby-view-btn.on .lobby-view-icon { background: var(--theme-accent, rgb(88, 167, 191)); }
  .lobby-view-btn:hover:enabled .lobby-view-icon { background: rgba(255, 255, 255, 0.9); }
  .lobby-view-btn:disabled { cursor: default; }
  .lobby-view-btn:disabled .lobby-view-icon { background: rgba(255, 255, 255, 0.3); }
  /* the lobby's inventory has no saved-filter section (the inventory window's tree has them) */
  .lobby-hangars :global(.inventory-filters) { display: none; }
  .lobby-hangars .stn-picker { display: none; }
  .lobby-hangars { flex: 1; height: auto; min-height: 160px; }
  /* the Hangars lists' scroll as natively (docked-lobby-scroll-rows.py 14667, docked-lobby-items-scroll.py 14670): not scrolling
     the clipper 18..262, the rows 244 wide, no bar; scrolling the clipper 18..246 - 228 wide -, 8 clear, the 8 wide Scrollbar at 254 */
  .lobby-hangars .stn-content.scrolls { padding-right: 8px; }
  /* (each 228 wide Row holds a 235 wide ShipItemCard, cut at the clipper's right edge) */
  .lobby-hangars .lobby-ship-cards { overflow-x: clip; }
  .stn-context-menu { max-height: calc(100% - 8px); overflow-y: auto; }
  /* made by clientMenuOrder, so outside the component's scoping */
  :global(.stn-menu-sep-auto) { flex: none; height: 1px; margin: 4px 0; background: rgba(255, 255, 255, 0.1); }
  /* the play page's StationPanel menus (the lobby's and the Inventory window's) as the client's ContextMenu: no header, 8 in on its MenuUnderlay (a 1 px white 0.1 frame over the blurred scene,
     (0.024, 0.039, 0.047)); MenuEntryView rows 22 high, the TextBody 14 px white 0.75 28 in, the icon 16 at 4, 3 (a group icon -
     Show Info's info on its circle in THEME_ACCENT 0.75 - or the entry's eveicon at 0.75); the Lines white 0.1, 6 above and below */
  :global(.fly-windows) .stn-menu { padding: 8px; min-width: 196px; background: rgb(6, 10, 12); border: 1px solid rgba(255, 255, 255, 0.1); box-shadow: none; }
  :global(.fly-windows) .stn-menu-head { display: none; }
  :global(.fly-windows) .stn-menu-item { position: relative; flex: none; box-sizing: border-box; min-height: 0; height: 22px; padding: 2px 8px 2px 28px; font: 14px/18px var(--font); color: rgba(255, 255, 255, 0.75); }
  :global(.fly-windows) .stn-menu :global(.stn-menu-sep-auto) { margin: 6px 0; }
  /* MenuEntryView hovered: its MenuEntryUnderlay (THEME_FOCUSDARK, OPACITY_HOVER 0.2, padded 1 left and top, padBottom 1) and the
     label and icon in TextColor.HIGHLIGHT (white 0.9); disabled: the label (0.5, 0.5, 0.5) and the icon at 0.5 */
  :global(.fly-windows) .stn-menu-item:hover:not(:disabled) { color: rgba(255, 255, 255, 0.9);
    background: linear-gradient(color-mix(in srgb, var(--theme-focus-dark, #305665) 20%, transparent), color-mix(in srgb, var(--theme-focus-dark, #305665) 20%, transparent)) 1px 1px / calc(100% - 1px) calc(100% - 2px) no-repeat; }
  :global(.fly-windows) .stn-menu-item:hover:not(:disabled)[data-menu-icon]:not([data-menu-icon="info"])::before { opacity: 0.9; }
  :global(.fly-windows) .stn-menu-item:disabled { color: rgb(128, 128, 128); }
  :global(.fly-windows) .stn-menu-item:disabled[data-menu-icon]::before { opacity: 0.5; }
  :global(.fly-windows) .stn-menu-item[data-menu-icon]::before { content: ""; position: absolute; left: 4px; top: 3px; width: 16px; height: 16px; opacity: 0.75; background: center / 16px 16px no-repeat; }
  :global(.fly-windows) .stn-menu-item[data-menu-icon="inventory"]::before { background-image: url(/client-res/ui/texture/eveicon/system_icons/inventory_16px.png); }
  :global(.fly-windows) .stn-menu-item[data-menu-icon="market"]::before { background-image: url(/client-res/ui/texture/eveicon/system_icons/market_details_16px.png); }
  :global(.fly-windows) .stn-menu-item[data-menu-icon="info"]::before { opacity: 1; background: url(/client-res/ui/texture/classes/menu/icons/info.png) center / 16px 16px no-repeat,
    color-mix(in srgb, var(--theme-accent, rgb(88, 167, 191)) 75%, transparent); -webkit-mask: url(/client-res/ui/texture/classes/menu/icons/circlebg.png) center / 16px 16px no-repeat; }
  .lobby-sort-by::after { content: "\25B8"; float: right; opacity: 0.5; }
  .lobby-sort-option { padding-left: 24px; }
  .lobby-sort-option.on { color: var(--theme-accent, rgb(88, 167, 191)); }
</style>
