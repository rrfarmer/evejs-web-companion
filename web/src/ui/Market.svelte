<script lang="ts">
  // Market page (goal R16): an item's order book by station name, the player's
  // own orders, their trades, what they have locked in escrow, and their ISK.
  //
  // A pure reader of the store's market slice. Every call lives on the BFF and
  // in app/flow.ts; every identifier is translated to a name in
  // bridge/market.ts or resolved through the shared name cache before it
  // reaches this file. Nothing here shows a typeID, a stationID, a systemID or
  // an orderID (R7d) — an order is identified by what it is for, where it is
  // and at what price. Prices are decimal strings formatted by `formatIsk`,
  // never JS numbers, because ISK exceeds 2^53 in ordinary play.
  //
  // THE SORTING AND FILTERING HERE IS THE POINT. Retail implements it in a
  // client-local service called `marketQuote`; there is no server call for it.
  // So it is implemented client-side here too, which is also why re-sorting the
  // book costs no round-trip.
  import { getContext, onDestroy, onMount, tick } from "svelte";
  import { portal } from "./portal.ts";
  import { marketDetailsTarget } from "./marketDetails.ts";
  import {
    DURATION_CHOICES,
    FILL_STATE_LABELS,
    bestPrices,
    canReadCorporationOrders,
    checkPrice,
    checkQuantity,
    distanceLabel,
    brokerFeeBasisWords,
    brokerFeeWords,
    estimateBrokerFee,
    historyDayText,
    filterByJumps,
    formatIsk,
    iskDelta,
    rangeLabel,
    sortOrderBook,
  } from "../bridge/market.ts";
  import { isSessionLost } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow } from "../app/flow.ts";
  import type { MarketTypeMatch } from "../app/api.ts";
  import type { MarketOrderRow, MarketOwnOrderRow, MarketSide } from "../store/types.ts";
  import type { MarketGroupScope } from "../bridge/market.ts";
  import { MARKET_POINTERS } from "../play/uiPointer.ts";
  import { resolvedName, type NameRef } from "../store/names.ts";
  // R27 — the shared item icon: one cached picture per thing, falling back
  // to a name-derived tile whenever the icon cache has no entry (or no cache).
  import TypeIcon from "./TypeIcon.svelte";
  import BlueprintIcon from "./BlueprintIcon.svelte";
  import { blueprintIconStyle } from "./blueprintIconStyle.ts";
  import MarketPriceHistory from "./MarketPriceHistory.svelte";
  import ShipTraits from "./ShipTraits.svelte";
  import { clientTexture } from "./skillGroupIcons.ts";
  import NamePopup from "./NamePopup.svelte";
  import { marketQuickbar, changeQuickbar } from "./marketQuickbar.ts";
  import { ASSET_ITEM_DRAG_MIME, MARKET_ITEM_DRAG_MIME, decodeAssetItemDrag, decodeMarketItemDrag } from "./dragDrop.ts";
  import { LINK_DRAG_TYPE } from "../bridge/skillPlanLink.ts";
  import { linkScheme, parseShowInfoUrl } from "../bridge/showInfoLink.ts";
  import {
    addFolder,
    addType,
    childrenOf,
    deleteFolder,
    isFolder,
    isType,
    removeType,
    renameFolder,
    setExtraText,
    typesUnderFolder,
    quickbarQuantity,
    type QuickbarEntry,
  } from "../bridge/marketQuickbar.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { COMPARE_CATEGORIES } from "../bridge/dogmaAttributeGroups.ts";
  import { assetSearchTextForType } from "../bridge/assetSearch.ts";
  import type { JsonValue } from "../bridge/wire.ts";
  import type { TypeMetaFacts } from "../app/api.ts";
  import type { RequiredSkills } from "../bridge/missingSkills.ts";
  import { showInfo } from "./showInfo.ts";
  import { buyMarketType, showMarketDetails } from "./marketDetails.ts";
  import { findInContracts } from "./contractsSearch.ts";
  import { findInPersonalAssets } from "./assetsSearch.ts";
  import { compareType } from "./typeCompare.ts";
  import PlaceRouteMenu from "./PlaceRouteMenu.svelte";
  import type { MarketBrowseIndex, MarketGroupNode, MarketTypeLocation } from "../app/api.ts";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import { celestialRouteEntries, isDeprecatedStationType, isWaypointPlace } from "../nav/waypoints.ts";
  import { avoidanceItems } from "../nav/autopilotSettings.ts";
  import { AVOID_WORDS, avoidEntryWords } from "./avoidLocation.ts";
  import { startLinkDrag } from "./linkFollowers.ts";
  import type { BookmarkPlace } from "../bridge/locationsList.ts";
  import BookmarkWindow from "./BookmarkWindow.svelte";
  import HomeStationPanel from "./HomeStationPanel.svelte";
  import { fittedColumnWidth } from "./scrollColumnFit.ts";
  import { hasMoonStationManagerRole } from "../bridge/moonMining.ts";

  let { store, flow, ordersOnly = false, onOpenOrders, onToggleStore, onOpenIndustry, onBuyPlex, onShowSystem, onShowMapBrowser, onOpenStructureProfile }: {
    store: ClientStore;
    flow: AppFlow;
    ordersOnly?: boolean;
    onOpenOrders?: () => void;
    onToggleStore?: () => void;
    onOpenIndustry?: () => void;
    onBuyPlex?: () => void;
    onShowSystem?: (systemID: number) => void;
    onShowMapBrowser?: (systemID: number) => void;
    onOpenStructureProfile?: (structureID: number) => void;
  } = $props();

  // svelte-ignore state_referenced_locally
  const market = store.market;
  // svelte-ignore state_referenced_locally
  const station = store.station;
  // svelte-ignore state_referenced_locally
  const identity = store.session;
  // svelte-ignore state_referenced_locally
  const names = store.names;
  // svelte-ignore state_referenced_locally
  const words = store.words;
  const skills = $derived(store.skills);
  const fitting = $derived(store.fitting);
  const traits = $derived(flow.shipTraits);
  const quickbar = marketQuickbar;

  // --- The Quickbar (the market window's left tabs, marketbase.py 378 to 381: Browse and Quickbar) ---------------
  //
  // The market's quickbar (bridge/marketQuickbar.ts, kept by ui/marketQuickbar.ts): its folders, each a group that
  // opens (QuickbarGroup), and its types (QuickbarItem), each list sorted by name (LoadQuickBarItems and
  // GetGroupSubContent, 1641 to 1817: folders first, then types). A type is written with its extra text where it has
  // one (QuickbarTypeNameWithExtraText); one the market does not sell is faded, with the client's hint, and does
  // nothing when clicked (QuickbarItem.Load and OnClick). A type clicked shows its market (the scroll's selection).
  // Above it, New Folder and Reset (ResetQuickbar's question); the import and export menus are not the page's.
  //
  // A folder's menu (QuickbarGroup.GetMenu: ListGroup.GetMenu, 284 to 311, then GroupMenu and Buy All): Expand or
  // Collapse, Change Label, Delete Folder (ConfirmDeleteFolder), New Folder (maxdepth 99: always), and Buy All where it
  // or its folders hold any type (GetTypesUnderFolder: the multibuy with each type and its quantity). The market
  // ticker's entries are not the page's. A type's menu (GetQuickItemMenu, 577 to 588, then the type's menu): Add or
  // Edit Additional Text, Remove; then Show Info, View Market Details, Find in Contracts, Find Personal Assets and
  // Compare as the type's menu offers them (menusvc.GetMenuFromItemIDTypeID). A browsed type's menu (OnTypeMenu, 1489 to
  // 1496): Add to Market Quickbar and Show Info.
  const QUICKBAR_WORDS: Readonly<Record<string, string>> = {
    "UI/Market/Browse": "Browse",
    // (MarketBase's right-side tab bar and the window's WalletBalance, asked with these)
    "UI/Common/Details": "Details",
    // MarketData's lists (marketbase.MarketData, quote.py's cells)
    "UI/Market/Marketbase/Sellers": "Sellers",
    "UI/Market/Marketbase/Buyers": "Buyers",
    "UI/Market/Marketbase/Jumps": "Jumps",
    "UI/Common/Quantity": "Quantity",
    "UI/Market/Marketbase/Price": "Price",
    "UI/Common/Location": "Location",
    "UI/Market/Marketbase/ExpiresIn": "Expires in",
    "UI/Common/Range": "Range",
    "UI/Market/MarketQuote/HeaderMinVolumn": "Min Volume",
    "UI/Common/LocationTypes/Station": "Station",
    "UI/Common/LocationTypes/System": "System",
    "UI/Market/Marketbase/PowerRequirementMet": "Powergrid requirement met",
    "UI/Market/Marketbase/PowerRequirementNotMet": "Powergrid requirement not met",
    "UI/Market/Marketbase/CpuRequirementMet": "CPU requirement met",
    "UI/Market/Marketbase/CpuRequirementNotMet": "CPU requirement not met",
    "UI/ExpertSystem/AssociatedSystemAvailable": "An Expert System is available for this item",
    "UI/ExpertSystem/AssociatedSystemActive": "An Expert System is active for this item",
    "UI/Common/LocationTypes/SolarSystem": "Solar System",
    "UI/Common/LocationTypes/Region": "Region",
    "UI/Common/LocationTypes/Unreachable": "Unreachable",
    "UI/Market/MarketQuote/NumberOfJumps": "{[numeric]num} Jumps",
    "UI/Market/MarketQuote/Expired": "Expired",
    "UI/Market/Marketbase/CommandPlaceBuyOrder": "Place Buy Order",
    "UI/Common/Groups": "Groups",
    "Tooltips/Market/MarketGroupsTab": "Browse items in the selected group",
    "UI/Market/Marketbase/SelectGroupToBrowse": "Select a market group to browse.",
    "UI/Market/Marketbase/NoItemsAvailable": "There are no items available in this market group.",
    "UI/Market/Marketbase/DisableShowOnlyAvailable": 'Try to turn off the "Show only available" check box on the left if you want to browse the items that are in this market group.',
    "UI/Market/ShowOnlyAvailable": "Show only available",
    "UI/Market/RangeFilter": "Range Filter",
    "UI/Market/FiltersDontApply": "Filters don't apply when search is active",
    "UI/Market/Marketbase/BrowseFilters": "Browse Filters",
    "UI/Common/Show all": "Show all",
    "UI/Market/Marketbase/FilterBySkills": "Filter by skills",
    "UI/Market/Marketbase/FilterByCPUAndPowergrid": "Filter by CPU and powergrid",
    "UI/Market/Marketbase/FilterByUntrainedSkills": "Filter by untrained skills",
    "UI/Browser/BrowserSettings/ResetCacheLocation": "Reset",
    "UI/Common/LocationTypes/Station": "Station",
    "UI/Common/LocationTypes/SolarSystem": "Solar System",
    "UI/Common/LocationTypes/Region": "Region",
    "UI/Market/Marketbase/NoneAvailable": "None available",
    "UI/Market/Marketbase/BestPriceIn": "Best price in {place} is:",
    "UI/Market/Marketbase/InThisStation": "in this station",
    "UI/Market/Marketbase/InThisSystem": "in this system",
    "UI/Market/Marketbase/JumpsAway": '{jumps} {[numeric]jumps -> "jump", "jumps"} away.',
    "UI/Market/Marketbase/UnitsAvailable": "Units available: {quantity}, {numberOfJumps}",
    "UI/Market/Marketbase/UnitsAvailableGlobal": "Units available: {quantity}",
    "UI/Common/LocationTypes/System": "System",
    "UI/Market/Marketbase/CommandViewDetails": "View Details",
    "UI/Market/MarketQuote/CommandBuy": "Buy",
    "UI/Industry/ViewInIndustry": "View in Industry",
    "UI/Market/Marketbase/ExportToFile": "Export to File",
    "Tooltips/Market/MarketDetailsExportFile": "Export the order book to a text file",
    "UI/Market/MarketWindow/ExportNoData": "There were no buy or sell orders found.",
    // the Price History tab (pricehistorychart.py, marketGraph.py)
    "UI/PriceHistory/ShowGraph": "Show Graph",
    "UI/PriceHistory/ShowTable": "Show Table",
    "/Carbon/UI/Common/Time": "Time",
    "UI/Common/DateWords/Month": "Month",
    "UI/Common/DateWords/Months": "Months",
    "UI/Common/DateWords/Year": "Year",
    "UI/Common/DateWords/Days": "Days",
    "UI/Common/Date": "Date",
    "UI/Market/PriceHistory": "Orders",
    "UI/Market/PriceHistory/Quantity": "Quantity",
    "UI/Market/PriceHistory/LowestPrice": "Lowest",
    "UI/Market/PriceHistory/HighestPrice": "Highest",
    "UI/Market/PriceHistory/AveragePrice": "Average",
    "UI/PriceHistory/MedianDayPrice": "Median Day Price",
    "UI/PriceHistory/MinMax": "Min/Max",
    "UI/PriceHistory/MovingAvg": "Moving Avg. ({numDays})",
    "/Carbon/UI/Common/WrittenDateTimeQuantityShort/Day": "{value}d",
    "UI/PriceHistory/DonchianChannel": "Donchian Channel",
    "UI/PriceHistory/Volume": "Volume",
    "UI/Market/Marketbase/NoTypeSelected": "No Type Selected",
    "UI/Market/Marketbase/FindInBrowseTab": "Find Group in Browse Tab",
    "UI/Market/Marketbase/NoTypeToBuy": "You cannot place a buy order when there is no type selected",
    "UI/Market/MarketData": "Market Data",
    "UI/Market/Marketbase/PriceHistory": "Price History",
    "Tooltips/Market/MarketDetailsData": "The orders for the selected item",
    "Tooltips/Market/MarketDetailsHistory": "The selected item's price history",
    "Tooltips/StationServices/MarketOrders": "Market Orders",
    "UI/VirtualGoodsStore/VgsName": "New Eden Store",
    "UI/VirtualGoodsStore/Buttons/BuyPlex": "Buy PLEX",
    "Tooltips/Neocom/Vgs_description": "Open the New Eden Store",
    "UI/Market/Multibuy": "Multibuy",
    "UI/Market/Multibuy_description": "Buy several items at once",
    "Tooltips/Market/MarketDetailsTab": "The selected item's orders",
    "UI/Commands/OpenWallet": "Open the wallet",
    "UI/Market/WalletBalanceUnavailable": "Unavailable",
    "UI/Market/QuickBar": "Quickbar",
    "UI/Market/FactionAndStoryline": "Faction & Storyline",
    "Tooltips/Market/MarketQuickbarNewFolder": "Make a folder",
    "Tooltips/Market/MarketQuickbarReset": "Empty it",
    "UI/Market/Marketbase/FolderName": "Folder",
    "UI/Market/Marketbase/TypeFolderName": "Its name",
    "UI/Market/Marketbase/QuickbarTypeNameWithExtraText": "{typeName} [{extraText}]",
    "UI/Market/Marketbase/NotAvailableOnMarket": "Not sold on the market",
    "UI/Market/Marketbase/EditAdditionalText": "Change its note",
    "UI/Market/Marketbase/AddAdditionalText": "Give it a note",
    "UI/Market/Marketbase/TypeInAdditionalText": "Its note",
    "UI/Market/Remove": "Take out",
    "UI/Market/NewFolder": "Make a folder",
    "/Carbon/UI/Controls/ScrollEntries/ChangeLabel": "Rename",
    "/Carbon/UI/Controls/ScrollEntries/DeleteFolder": "Delete",
    "/Carbon/UI/Controls/ScrollEntries/TypeInNewName": "New name",
    "/Carbon/UI/Controls/ScrollEntries/TypeInNewFolderName": "The folder's new name",
    "UI/Market/MarketQuote/BuyAll": "Buy them all",
    "UI/Common/PleaseTypeSomething": "Type something first.",
    "UI/Common/Expand": "Open it",
    "UI/Common/Collapse": "Close it",
    "UI/Common/NothingFound": "Nothing here",
    "UI/Common/Buttons/OK": "OK",
    "UI/Common/Buttons/Cancel": "Cancel",
    "UI/Common/Buttons/Yes": "Yes",
    "UI/Common/Buttons/No": "No",
    "UI/Inventory/ItemActions/AddTypeToMarketQuickbar": "Put in the quickbar",
    "UI/Commands/ShowInfo": "About it",
    "UI/Inventory/ItemActions/ViewTypesMarketDetails": "Its market",
    "UI/Inventory/ItemActions/FindInContracts": "Contracts of it",
    "UI/Inventory/ItemActions/FindPersonalAssets": "Where you have it",
    "UI/Inventory/AssetSearch/KeywordTypeExact": "typeExact",
    "UI/Compare/CompareButton": "Side by side",
    "dialog:ResetQuickbar/title": "Empty the quickbar?",
    "dialog:ResetQuickbar/body": "Everything in the quickbar goes.",
    "dialog:ConfirmDeleteFolder/title": "Delete the folder?",
    "dialog:ConfirmDeleteFolder/body": "The folder and all in it go.",
    "dialog:cannotTradeOnMarket/body": "{[item]typeID.name} is not traded on the market.",
  };
  function qbWord(label: string, args: Readonly<Record<string, JsonValue>> = {}): string {
    const template = $words.templates[label];
    const text = typeof template === "string" && template !== "" ? template : QUICKBAR_WORDS[label] ?? "";
    return plainText(formatTemplate(text, args, { nameOf: (kind, id) => resolvedName($names.resolved, kind, id, "") }));
  }

  let leftTab = $state<"browse" | "quickbar">("browse");
  let qbOpen = $state<Record<number, boolean>>({});
  let qbFacts = $state.raw<ReadonlyMap<number, TypeMetaFacts | null>>(new Map());
  type QbMenuTarget =
    | { readonly kind: "folder"; readonly entry: QuickbarEntry }
    | { readonly kind: "type"; readonly entry: QuickbarEntry }
    | { readonly kind: "browse"; readonly typeID: number };
  let qbMenu = $state<(QbMenuTarget & { readonly x: number; readonly y: number }) | null>(null);
  // Shut by its flag, the menu last shown kept: its values are read as it is taken down, and must never be null then.
  let qbMenuUp = $state(false);
  let browseMenuCategory = $state<{ readonly typeID: number; readonly categoryID: number | null } | null>(null);
  /** The name popup up (NamePopup), and what its OK does. */
  let naming = $state<{ readonly caption: string; readonly label: string; readonly value: string; readonly maxLength: number | null; readonly refuses: boolean; readonly ok: (text: string) => void } | null>(null);
  let namingUp = $state(false);
  /** The client's question up (its dialog), and what its answer does. */
  let question = $state<{ readonly title: string; readonly body: string; readonly answer: (yes: boolean) => void } | null>(null);
  let questionUp = $state(false);
  let qbNotice = $state("");

  // The quickbar's types: their facts (market group, published, category: the client's types records) and names.
  $effect(() => {
    const typeIDs = $quickbar.entries.flatMap((entry) => (isType(entry) ? [entry.label] : []));
    if (typeIDs.length === 0) return;
    flow.requestNames(typeIDs.map((id) => ({ kind: "type" as const, id })));
    void flow.typeFacts(typeIDs).then((facts) => {
      if (facts !== null) qbFacts = facts;
    });
  });

  onMount(() => {
    flow.requestWords(Object.keys(QUICKBAR_WORDS));
  });

  $effect(() => {
    if (!qbMenuUp) return;
    const close = (event: Event): void => {
      if (!(event.target instanceof Element && event.target.closest(".hull-menu"))) qbMenuUp = false;
    };
    const key = (event: KeyboardEvent): void => {
      if (event.key === "Escape") qbMenuUp = false;
    };
    const timer = setTimeout(() => {
      window.addEventListener("pointerdown", close);
      window.addEventListener("keydown", key);
    });
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", key);
    };
  });

  function openQbMenu(menu: QbMenuTarget, event: MouseEvent): void {
    event.preventDefault();
    qbMenu = { ...menu, x: event.clientX, y: event.clientY };
    qbMenuUp = true;
    if (menu.kind !== "browse" || !onOpenIndustry || groupFacts?.has(menu.typeID) || qbFacts.has(menu.typeID)) return;
    void flow.typeFacts([menu.typeID]).then(facts => {
      if (qbMenu?.kind === "browse" && qbMenu.typeID === menu.typeID) {
        browseMenuCategory = { typeID: menu.typeID, categoryID: facts?.get(menu.typeID)?.categoryID ?? null };
      }
    }).catch(() => {});
  }

  /** A folder's or the top's entries (GetItems), folders then types, each sorted by name. */
  function qbChildren(parent: number): { readonly folders: QuickbarEntry[]; readonly types: QuickbarEntry[] } {
    const entries = childrenOf($quickbar, parent);
    return {
      folders: entries.filter(isFolder).sort((left, right) => String(left.label).localeCompare(String(right.label))),
      types: entries.filter(isType).sort((left, right) => typeName(Number(left.label)).localeCompare(typeName(Number(right.label)))),
    };
  }

  function qbTypeLabel(entry: QuickbarEntry): string {
    const name = typeName(Number(entry.label));
    const extraText = entry.extraText ?? "";
    return extraText !== "" ? qbWord("UI/Market/Marketbase/QuickbarTypeNameWithExtraText", { typeName: name, extraText: String(extraText) }) : name;
  }

  /** QuickbarItem.Load: a type the market does not sell (no market group); unknown while its facts are not had. */
  const qbUnsold = (typeID: number): boolean => qbFacts.has(typeID) && (qbFacts.get(typeID)?.marketGroupID ?? null) === null;

  function qbClick(entry: QuickbarEntry): void {
    const typeID = Number(entry.label);
    if (qbUnsold(typeID)) return;
    chooseItem({ typeID, name: typeName(typeID), groupName: "" });
  }

  function qbToggled(id: number, event: Event): void {
    const open = (event.currentTarget as HTMLDetailsElement).open;
    if ((qbOpen[id] === true) !== open) qbOpen[id] = open;
  }

  /** The window's NewFolder and AddNewQuickbarFolder: the name popup, then the folder. */
  function newFolder(parent: number): void {
    qbMenuUp = false;
    namingUp = true;
    naming = {
      caption: qbWord("UI/Market/Marketbase/FolderName"),
      label: qbWord("UI/Market/Marketbase/TypeFolderName"),
      value: "",
      maxLength: 20,
      refuses: true,
      ok: (text) => {
        namingUp = false;
        changeQuickbar((quickbar) => addFolder(quickbar, text, parent).quickbar);
      },
    };
  }

  /** ListGroup.ChangeLabel: the list group's popup (no length), then RenameFolder. */
  function changeLabel(entry: QuickbarEntry): void {
    qbMenuUp = false;
    namingUp = true;
    naming = {
      caption: qbWord("/Carbon/UI/Controls/ScrollEntries/TypeInNewName"),
      label: qbWord("/Carbon/UI/Controls/ScrollEntries/TypeInNewFolderName"),
      value: "",
      maxLength: null,
      refuses: true,
      ok: (text) => {
        namingUp = false;
        changeQuickbar((quickbar) => renameFolder(quickbar, entry.id, text));
      },
    };
  }

  /** ListGroup.DeleteFolder: ConfirmDeleteFolder, then GroupDeleteFolder. */
  function deleteQbFolder(entry: QuickbarEntry): void {
    qbMenuUp = false;
    questionUp = true;
    question = {
      title: qbWord("dialog:ConfirmDeleteFolder/title"),
      body: qbWord("dialog:ConfirmDeleteFolder/body"),
      answer: (yes) => {
        questionUp = false;
        if (yes) changeQuickbar((quickbar) => deleteFolder(quickbar, entry.id));
      },
    };
  }

  /** ResetQuickbar: its question, then all of it gone and the numbering from nought. */
  function resetQuickbar(): void {
    questionUp = true;
    question = {
      title: qbWord("dialog:ResetQuickbar/title"),
      body: qbWord("dialog:ResetQuickbar/body"),
      answer: (yes) => {
        questionUp = false;
        if (yes) changeQuickbar(() => ({ entries: [], lastID: 0 }));
      },
    };
  }

  /** EditExtraText: the popup (the type's name its caption, at most 25, nothing refused), then the text kept. */
  function editExtraText(entry: QuickbarEntry): void {
    qbMenuUp = false;
    namingUp = true;
    naming = {
      caption: typeName(Number(entry.label)),
      label: qbWord("UI/Market/Marketbase/TypeInAdditionalText"),
      value: String(entry.extraText ?? ""),
      maxLength: 25,
      refuses: false,
      ok: (text) => {
        namingUp = false;
        changeQuickbar((quickbar) => setExtraText(quickbar, entry.id, text));
      },
    };
  }

  /**
   * The window's AddTypeToQuickBar (1512 to 1518: marketQuote.AddToQuickBar at the top, no extra text): refused, with
   * the client's cannotTradeOnMarket, for a type the market does not sell.
   */
  async function addToQuickbar(typeIDs: readonly number[], parent = 0): Promise<void> {
    qbMenuUp = false;
    const facts = await flow.typeFacts(typeIDs);
    const accepted: number[] = [];
    qbNotice = "";
    for (const typeID of typeIDs) {
      const type = facts?.get(typeID) ?? null;
      if (type !== null && type.marketGroupID === null) {
        qbNotice = qbWord("dialog:cannotTradeOnMarket/body", { typeID });
        break;
      }
      accepted.push(typeID);
    }
    changeQuickbar((quickbar) => parent === 0 || quickbar.entries.some(entry => entry.id === parent && isFolder(entry))
      ? accepted.reduce((next, typeID) => addType(next, typeID, parent, ""), quickbar) : quickbar);
  }

  function overQuickbar(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes(ASSET_ITEM_DRAG_MIME)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  }

  function openMultibuy(wanted = new Map<number, number>()): void {
    void flow.openMultiBuy(wanted).catch(() => {});
  }

  function overMultibuy(event: DragEvent): void {
    const data = event.dataTransfer;
    if (!data || !data.types.some(type => type === MARKET_ITEM_DRAG_MIME || type === ASSET_ITEM_DRAG_MIME || type === LINK_DRAG_TYPE)) return;
    event.preventDefault();
    data.dropEffect = "copy";
  }

  function dropOnMultibuy(event: DragEvent): void {
    const data = event.dataTransfer;
    const wanted = decodeMarketItemDrag(data?.getData(MARKET_ITEM_DRAG_MIME));
    if (!wanted.size) {
      for (const { typeID } of decodeAssetItemDrag(data?.getData(ASSET_ITEM_DRAG_MIME))) wanted.set(typeID, 1);
    }
    const rawLinks = data?.getData(LINK_DRAG_TYPE);
    if (!wanted.size && rawLinks) {
      try {
        const payload: unknown = JSON.parse(rawLinks);
        for (const item of Array.isArray(payload) ? payload : [payload]) {
          if (!item || typeof item !== "object" || !("url" in item) || typeof item.url !== "string" || linkScheme(item.url) !== "showinfo") continue;
          const typeID = parseShowInfoUrl(item.url)?.typeID;
          if (typeID && typeID > 0) wanted.set(typeID, 1);
        }
      } catch { /* malformed link drag */ }
    }
    if (!wanted.size) return;
    event.preventDefault();
    event.stopPropagation();
    if (wanted.delete(44992)) flow.sayDialog("CannotPutPlexInMarketMultiBuy", null, "PLEX cannot be added to Multibuy.");
    openMultibuy(wanted);
  }

  function dragMarketType(event: DragEvent, typeID: number, quantity = 1): void {
    const data = event.dataTransfer;
    if (!data) return;
    data.setData(MARKET_ITEM_DRAG_MIME, JSON.stringify([{ typeID, quantity }]));
    data.effectAllowed = "copy";
  }

  function dropOnQuickbar(event: DragEvent, parent: number): void {
    const rows = decodeAssetItemDrag(event.dataTransfer?.getData(ASSET_ITEM_DRAG_MIME));
    if (rows.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    void addToQuickbar([...new Set(rows.map(row => row.typeID))], parent).catch(() => {});
  }

  /** The type's menu as menusvc gives it (the page's part of it): what is offered of a type, by its facts. */
  function typeMenuOffers(typeID: number): { readonly market: boolean; readonly published: boolean; readonly compare: boolean } {
    const facts = qbFacts.get(typeID) ?? null;
    return {
      market: facts !== null && facts.marketGroupID !== null,
      published: facts !== null && facts.published,
      compare: facts !== null && facts.categoryID !== null && COMPARE_CATEGORIES.includes(facts.categoryID),
    };
  }

  // industryCommon.IsBlueprintCategory accepts ordinary blueprints and ancient relics.
  function isBlueprintCategory(categoryID: number | null | undefined): boolean {
    return categoryID === 9 || categoryID === 34;
  }

  function viewInIndustry(typeID: number, categoryID: number | null | undefined): void {
    if (!onOpenIndustry || !isBlueprintCategory(categoryID)) return;
    flow.requestIndustryBlueprintPreview(typeID, categoryID !== 34);
    onOpenIndustry();
  }
  // ⚠ SELLING NEEDS THE HANGAR. PlaceMultiSellOrder moves a specific STACK into
  // escrow, so a sell must name an itemID — "10 of Tritanium" is not something
  // the market can act on. The hangar the Inventory page already reads is where
  // those stacks come from.
  // svelte-ignore state_referenced_locally
  const inventory = store.inventory;

  let busy = $state(false);
  let error = $state("");

  /** Which of the four views is showing. */
  let tab = $state<"book" | "groups" | "orders" | "trades" | "escrow">("book");
  let ordersReady = $state(false);
  let orderPage = $state<"orders" | "corporation" | "history">("orders");
  let exportNote = $state("");
  const canExportCorpOrders = $derived(canReadCorporationOrders($station.online?.corpRole));
  const corporationOrderPage = $derived(ordersOnly && orderPage === "corporation" && canExportCorpOrders);
  const corporationOrderChanges = $derived(flow.corporationMarketChanged);
  let corporateOrders = $state.raw<readonly MarketOwnOrderRow[] | null>(null);
  let readCorporationID = $state<number | null>(null);
  const corporationID = $derived($station.online?.corporationID ?? null);
  let corporateOrderError = $state("");
  let corporateOrderRevision = $state(0);
  let corporateOrderDivisions = $state.raw<Readonly<Record<string, string | null>>>({});
  const orderPilotID = $derived($station.online?.characterID);
  const orderRowMenu = new ContextMenu();
  let orderMenuRequest = 0;
  let orderBookmark = $state<BookmarkPlace | null>(null);
  let orderHomeStationID = $state<number | null>(null);
  /** menuFunctions._SetStructureName's NamePopup: the structure, its fixed "<system> - " prefix and the name it starts with. */
  let orderNaming = $state<{ readonly structureID: number; readonly prefix: string; readonly value: string } | null>(null);
  function closeOrderRowMenu() {
    orderMenuRequest++;
    orderRowMenu.close();
  }
  onDestroy(closeOrderRowMenu);
  const orderMenuWords = {
    cancel: ["UI/Market/Orders/CancelOrder", "Cancel Order"],
    modify: ["UI/Market/Orders/ModifyOrder", "Modify Order"],
    info: ["UI/Commands/ShowInfo", "Show Info"],
    details: ["UI/Inventory/ItemActions/ViewTypesMarketDetails", "View Market Details"],
    industry: ["UI/Industry/ViewInIndustry", "View in Industry"],
    contracts: ["UI/Inventory/ItemActions/FindInContracts", "Find in Contracts"],
    assets: ["UI/Inventory/ItemActions/FindPersonalAssets", "Find in Personal Assets"],
    compare: ["UI/Compare/CompareButton", "Compare"],
    location: ["UI/Common/Location", "Location"],
    system: ["UI/Common/SolarSystem", "Solar System"],
    destination: ["UI/Inflight/SetDestination", "Set Destination"],
    add: ["UI/Inflight/AddWaypoint", "Add Waypoint"],
    remove: ["UI/Inflight/RemoveWaypoint", "Remove Waypoint"],
    bookmark: ["UI/Inflight/BookmarkLocation", "Save Location…"],
    map: ["UI/Commands/ShowLocationOnMap", "Show on Map"],
    mapBrowser: ["UI/Inflight/ShowInMapBrowser", "Show in Mapbrowser (Solar System)"],
    home: ["UI/Menusvc/SetHomeStation", "Set Home Station"],
    travel: ["UI/Fleet/FleetBroadcast/Commands/BroadcastTravelTo", "Broadcast: Travel To"],
    editProfile: ["UI/Commands/EditProfileForStructure", "Edit Profile for Structure"],
    setName: ["UI/Commands/SetName", "Set Name"],
    nameCaption: ["UI/Menusvc/SetName", "Set Name"],
    nameLabel: ["UI/Menusvc/TypeInNewName", "Type in new name"],
  } as const;
  const orderExportWords = [
    "UI/Market/Orders/MyOrders", "UI/Market/Orders/CorporationOrders", "UI/Market/Orders/MyOrderHistory",
    "Tooltips/Market/MarketMyOrdersExportButton", "Tooltips/Market/MarketCorpOrdersExport", "UI/Market/MarketWindow/ExportNoData",
    "UI/Market/MarketQuote/headerIssuedBy", "UI/Market/MarketQuote/headerWalletDivision", "UI/Corporations/Common/CorporateDivisionMasterWallet",
    "UI/Market/Orders/CancelOrder", "UI/Market/Orders/ModifyOrder", "UI/Inventory/ItemActions/ViewTypesMarketDetails", "UI/Commands/ShowInfo",
    "UI/Market/Orders/Selling", "UI/Market/Orders/Buying", "UI/Market/Orders/FilterTypes", "UI/Market/Orders/NoOrdersFound",
    "UI/Market/Marketbase/NoOrdersMatched", "UI/Common/Type", "UI/Common/Quantity", "UI/Market/MarketQuote/headerPrice",
    "UI/Common/Station", "UI/Common/LocationTypes/Region", "UI/Common/Range", "UI/Market/MarketQuote/HeaderMinVolumn",
    "UI/Market/Marketbase/ExpiresIn", "UI/Market/MarketQuote/Expired", "UI/Common/LocationTypes/Station",
    "UI/Common/LocationTypes/SolarSystem", "UI/Market/MarketQuote/NumberOfJumps",
  ];
  $effect(() => { if (orderPage === "corporation" && !canExportCorpOrders) selectOrderPage("orders"); });
  $effect(() => {
    if (!corporationOrderPage) return;
    void corporateOrderRevision;
    void $corporationOrderChanges;
    const owner = corporationID;
    let current = true;
    corporateOrderError = "";
    void flow.readCorporationMarketOrders().then(rows => {
      if (!current) return;
      readCorporationID = owner;
      corporateOrders = rows.filter(row => row.state === "open");
    })
      .catch(cause => {
        if (!current) return;
        readCorporationID = owner;
        corporateOrders = [];
        corporateOrderError = cause instanceof Error ? cause.message : String(cause);
      });
    return () => { current = false; };
  });
  $effect(() => {
    if (!corporationOrderPage) return;
    void $station.online?.corporationID;
    let current = true;
    corporateOrderDivisions = {};
    void flow.corporationWalletDivisionNames().then(names => { if (current) corporateOrderDivisions = names; }).catch(() => undefined);
    return () => { current = false; };
  });
  function selectOrderPage(page: "orders" | "corporation" | "history") {
    closeOrderRowMenu();
    closeModify();
    cancellingOrderID = null;
    corporateOrders = null;
    orderPage = page;
  }
  function corporateOrderDivision(key: number | undefined) {
    if (!key || key < 1000 || key > 1006) return "";
    return corporateOrderDivisions[String(key - 999)] ?? (key === 1000
      ? qbWord("UI/Corporations/Common/CorporateDivisionMasterWallet") || "Master Wallet" : `Wallet Division ${key - 999}`);
  }
  function canEditOpenOrder(order: MarketOwnOrderRow): boolean {
    return !order.isCorp || (orderPilotID != null && order.issuerID === orderPilotID);
  }
  function orderMenuEntry(key: keyof typeof orderMenuWords, run?: () => void): ContextEntry {
    const [path, fallback] = orderMenuWords[key];
    return { path, label: qbWord(path) || fallback, run };
  }
  function runOrderLocationAction(action: () => Promise<void>): void {
    void action().catch(cause => {
      if (cause?.code === "SESSION_REQUEST_RETIRED") return;
      const note = cause instanceof Error ? cause.message : String(cause);
      flow.sayDialog("CustomNotify", { type: "dict", entries: [["notify", note]] }, note);
    });
  }
  function orderLocationActions(place: NonNullable<Awaited<ReturnType<AppFlow["marketOrderLocation"]>>>): ContextEntry[] {
    const { id, typeID, systemID } = place;
    const answer: ContextEntry[] = [];
    const flight = store.flight.get().status;
    const online = store.station.get().online;
    const here = flight?.solarSystemID ?? online?.solarSystemID ?? null;
    const waypoint = isWaypointPlace(id, place.kind === "structure");
    const route = celestialRouteEntries(id, waypoint, here, flow.waypoints.get());
    const info = typeID === null ? null : { ...orderMenuEntry("info", () => showInfo(place.kind === "system"
      ? { kind: "mapLocation", typeID, itemID: id } : { kind: "spaceObject", typeID, itemID: id })), info: true };
    // OrderEntry.GetMenu's Location submenu (3698585): Show Info leads for a station and a structure alike
    if (place.kind !== "system" && info) answer.push(info);
    if (route.setDestination) answer.push(orderMenuEntry("destination", () => flow.setDestination(id)));
    if (route.addWaypoint) answer.push(orderMenuEntry("add", () => flow.addWaypoint(id)));
    if (route.removeWaypoint) answer.push(orderMenuEntry("remove", () => flow.clearWaypoints(id)));
    const deprecated = typeID !== null && isDeprecatedStationType(typeID);
    const ownStructure = place.structure?.inSpace === true && online != null && place.structure.ownerID === online.corporationID;
    // celestialCheckers.OfferSetName: the owner corporation's Station Manager (2048) or Director (1), the structure in space
    const prefixSystem = systemID === null ? "" : resolvedName($names.resolved, "system", systemID, "");
    if (ownStructure && prefixSystem && (BigInt(online.corpRole ?? "0") & 2049n) !== 0n) {
      answer.push(orderMenuEntry("setName", () => {
        orderBookmark = null;
        orderHomeStationID = null;
        // deployment.GetStructureNamePrefix: "<solar system> - ", put before a current name that lacks it
        const prefix = `${prefixSystem} - `;
        const current = stationName(id);
        orderNaming = { structureID: id, prefix, value: current.startsWith(prefix) ? current : prefix + current };
      }));
    }
    if (ownStructure && hasMoonStationManagerRole(online!.corpRole) && onOpenStructureProfile) {
      answer.push(orderMenuEntry("editProfile", () => onOpenStructureProfile(id)));
    }
    if (typeID !== null && waypoint && !deprecated && store.fleet.get().availability === "ready") {
      answer.push({
        ...orderMenuEntry("travel", () => runOrderLocationAction(() => flow.broadcastTravelToLocation(id, typeID))),
        icon: "res:/UI/Texture/classes/Fleet/Broadcast/16/travelTo.png",
      });
    }
    // A station's Save Location precedes Set Home Station in the installed menu (13897)
    if (place.kind !== "structure" && typeID !== null && !deprecated) answer.push(orderMenuEntry("bookmark", () => {
      orderHomeStationID = null;
      flow.requestNames([{ kind: "type", id: typeID }]);
      orderBookmark = { itemID: id, name: () => place.kind === "system" ? systemName(id) : stationName(id), typeName: () => typeName(typeID), askIfKnown: true };
    }));
    const docked = flight?.docked ?? (online?.stationID != null || online?.structureID != null);
    // celestialCheckers.OfferSetHomeStation: a station or an in-space dockable structure, never in a Triglavian system
    if (place.kind !== "system" && docked && !deprecated && !place.triglavian &&
        (place.kind !== "structure" || place.structure?.inSpace === true)) answer.push(orderMenuEntry("home", () => {
      orderBookmark = null;
      orderHomeStationID = id;
    }));
    if (place.kind === "system" && isWaypointPlace(id)) {
      if (systemID !== null && onShowSystem) answer.push(orderMenuEntry("map", () => onShowSystem?.(systemID)));
      if (systemID !== null && onShowMapBrowser) {
        const [path, fallback] = orderMenuWords.mapBrowser;
        const locationType = qbWord("UI/Common/LocationTypes/SolarSystem") || "Solar System";
        answer.push({ path, label: qbWord(path, { locationType }) || fallback, run: () => onShowMapBrowser?.(systemID) });
      }
      const avoided = avoidanceItems(flow.autopilotSettings()).includes(id);
      answer.push({
        path: avoided ? AVOID_WORDS.stopAvoiding : AVOID_WORDS.avoid,
        label: avoidEntryWords(avoided, id, $words.templates, (kind, key) =>
          resolvedName($names.resolved, kind, key, kind === "typeGroup" ? "Solar System" : String(key))),
        run: () => { if (avoided) flow.stopAvoidingLocation(id); else flow.avoidLocation(id); },
      });
    }
    if (place.kind === "system" && info) answer.push(info);
    return answer;
  }
  async function openOrderRowMenu(order: MarketOwnOrderRow, row: HTMLElement, x: number, y: number) {
    closeOrderRowMenu();
    const request = orderMenuRequest;
    const [facts, place] = await Promise.all([
      flow.typeFacts([order.typeID]).catch(() => null),
      flow.marketOrderLocation(order.stationID, order.solarSystemID),
    ]);
    const locationActions = place ? orderLocationActions(place) : [];
    if (request !== orderMenuRequest || !row.isConnected) return;
    const entries: (ContextEntry | null)[] = [];
    const typeID = order.typeID;
    const type = facts?.get(typeID);
    if (canEditOpenOrder(order) && !busy) {
      entries.push(orderMenuEntry("cancel", () => { closeModify(); cancellingOrderID = order.orderID; }),
        orderMenuEntry("modify", () => startModify(order)), null);
    }
    entries.push({ ...orderMenuEntry("info", () => showInfo({ kind: "type", typeID })), info: true });
    if (onOpenIndustry && isBlueprintCategory(type?.categoryID)) {
      entries.push(orderMenuEntry("industry", () => viewInIndustry(typeID, type?.categoryID)));
    }
    entries.push(orderMenuEntry("details", () => showMarketDetails(typeID)));
    if (type?.published) {
      entries.push(orderMenuEntry("contracts", () => findInContracts(typeID)),
        orderMenuEntry("assets", () => findInPersonalAssets(assetSearchTextForType(qbWord("UI/Inventory/AssetSearch/KeywordTypeExact"), typeName(typeID)))));
    }
    if (type?.categoryID != null && COMPARE_CATEGORIES.includes(type.categoryID)) {
      entries.push(orderMenuEntry("compare", () => compareType(typeID)));
    }
    if (place && locationActions.length) {
      entries.push(null, { ...orderMenuEntry(place.kind === "system" ? "system" : "location"), sub: locationActions });
    }
    orderRowMenu.open(x, y, entries);
  }
  function dragOpenOrder(event: DragEvent, typeID: number) {
    dragMarketType(event, typeID);
    startLinkDrag(event, `showinfo:${typeID}`, typeName(typeID));
  }
  /** MarketBase.LoadDetails' detail tabs (the play page): Market Data (the order lists) or Price History. */
  let detailTab = $state<"marketdata" | "pricehistory">("marketdata");

  // The pilot's trades, as the client's market service keeps them (marketSvc.GetPersonalMarketTransactions): read
  // once as this view is chosen, the same read the wallet's Market Transactions shows, and let go when the pilot's
  // own orders change.
  // svelte-ignore state_referenced_locally
  const trades = flow.marketTransactions;
  $effect(() => {
    if (tab === "trades") void flow.loadMarketTransactions().catch(() => undefined);
  });
  $effect(() => {
    const refs: NameRef[] = [];
    for (const row of $trades.transactions) {
      refs.push({ kind: "type", id: row.typeID });
      refs.push({ kind: "station", id: row.stationID });
    }
    if (refs.length > 0) flow.requestNames(refs);
  });

  // --- Item search ---------------------------------------------------------
  let query = $state("");
  let matches = $state<readonly MarketTypeMatch[]>([]);
  let searchActive = $state(false);
  let focusedBrowseType = $state<number | null>(null);
  let browseItems: HTMLElement;
  let chosenName = $state("");
  // The chosen item's book is drawn under the browse tree, and an order's draft under the whole book, out of sight in a
  // window of its first size: choosing an item or pressing Offer to buy looked like a click that did nothing, and what
  // placing the order did is said at the window's head, far above the draft. The heading is brought to the top of
  // whatever scrolls the window, once it is drawn.
  let windowHead = $state<HTMLElement | undefined>();
  let bookHeading = $state<HTMLElement | undefined>();
  let draftHeading = $state<HTMLElement | undefined>();
  async function bringToTop(which: "head" | "book" | "draft"): Promise<void> {
    await tick();
    const heading = which === "head" ? windowHead : which === "book" ? bookHeading : draftHeading;
    let scroller = heading?.parentElement ?? null;
    while (scroller && scroller.scrollHeight <= scroller.clientHeight) {
      scroller = scroller.parentElement;
    }
    if (heading && scroller) {
      scroller.scrollTop += heading.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    }
  }
  // The market read as the window opens: of the type whose market details were asked for from outside it
  // (marketDetails.ts, marketutils.ShowMarketDetails), where one opened it, else of none; and of each type asked for
  // so while it is open.
  const marketDetailsRequests = marketDetailsTarget.requests;
  let marketFirstRead = true;
  $effect(() => {
    if (ordersOnly) return;
    const revision = $marketDetailsRequests;
    if (busy) return;
    const wanted = marketDetailsTarget.take();
    if (!marketFirstRead && wanted === null) return;
    marketFirstRead = false;
    chosenName = "";
    if (wanted !== null) closeDraft();
    void run(async () => {
      await flow.loadMarket(wanted?.typeID ?? null);
      if (wanted && marketDetailsRequests.get() === revision && (wanted.buy || tab === "groups")) {
        tab = "book";
        if (wanted.buy) {
          detailTab = "marketdata";
          startDraft("buy", true, wanted.quantity);
        }
      }
    });
  });

  // --- Client-local book controls (retail's `marketQuote`) -----------------
  /** -1 means "no limit"; anything else caps how far away an order may be. */
  let maxJumps = $state(-1);

  // --- Placing / changing orders (Slice B) ---------------------------------
  type Draft = {
    readonly side: MarketSide;
    price: string;
    quantity: string;
    durationDays: number;
  };
  let draft = $state<Draft | null>(null);
  /** True once the player has asked to see the confirmation step. */
  let confirming = $state(false);
  /** The order the player has armed a cancel for. */
  let cancellingOrderID = $state<string | null>(null);
  /** The order being repriced, and the new price they typed. */
  let modifyingOrderID = $state<string | null>(null);
  let modifyPrice = $state("");
  let confirmingModify = $state(false);
  /** The hangar stack a sell will hand over. Null until one is picked. */
  let sellItemID = $state<number | null>(null);

  function typeName(typeID: number): string {
    return resolvedName($names.resolved, "type", typeID, "an unnamed item");
  }

  /**
   * MarketData's scrolls sort by a column header (eveScroll smartSort, the sort_<header> values quote.py sets): by
   * price at first - the sellers up, the buyers down - and a header clicked again turns its order round.
   */
  type QuoteKey = "jumps" | "qty" | "price" | "location" | "range" | "minvol" | "expires";
  let sellSort = $state<{ key: QuoteKey; up: boolean }>({ key: "price", up: true });
  let buySort = $state<{ key: QuoteKey; up: boolean }>({ key: "price", up: false });
  function quoteSortValue(order: MarketOrderRow, key: QuoteKey): number | string {
    switch (key) {
      // (GetJumps: in this station -1)
      case "jumps": return order.jumps === 0 && (order.stationID === $market.stationID || order.stationID === $market.structureID) ? -1 : order.jumps;
      case "qty": return order.volumeRemaining;
      case "price": return Number(order.price);
      case "location": return stationName(order.stationID).toLowerCase();
      // (GetRange: station 0, system 0.5, region the most, else the jumps)
      case "range": return order.range === -1 ? 0 : order.range === 0 ? 0.5 : order.range === 32767 ? Number.MAX_SAFE_INTEGER : order.range;
      case "minvol": return Math.min(order.volumeRemaining, order.minimumVolume);
      case "expires": return order.issuedAt === null ? 0 : Number(order.issuedAt) + order.durationDays * 864_000_000_000;
    }
  }
  function quoteSorted(list: readonly MarketOrderRow[], sort: { key: QuoteKey; up: boolean }): MarketOrderRow[] {
    return [...list].sort((a, b) => {
      const x = quoteSortValue(a, sort.key), y = quoteSortValue(b, sort.key);
      const c = typeof x === "string" ? x.localeCompare(String(y)) : x - (y as number);
      return sort.up ? c : -c;
    });
  }
  function quoteHeader(sort: { key: QuoteKey; up: boolean }, key: QuoteKey): { key: QuoteKey; up: boolean } {
    return sort.key === key ? { key, up: !sort.up } : { key, up: true };
  }

  /** quote.py GetJumps: in this station (the session's station or structure) Station, else at 0 System; Unreachable; the number. */
  function quoteJumps(order: MarketOrderRow): string {
    if (order.jumps === 0) return qbWord(order.stationID === $market.stationID || order.stationID === $market.structureID ? "UI/Common/LocationTypes/Station" : "UI/Common/LocationTypes/System");
    if (order.jumps === 1000000) return qbWord("UI/Common/LocationTypes/Unreachable");
    return String(order.jumps);
  }
  /** quote.py GetRange: rangeStation -1, rangeSolarSystem 0, rangeRegion 32767, else NumberOfJumps. */
  function quoteRange(order: Pick<MarketOrderRow, "range">): string {
    if (order.range === -1) return qbWord("UI/Common/LocationTypes/Station");
    if (order.range === 0) return qbWord("UI/Common/LocationTypes/SolarSystem");
    if (order.range === 32767) return qbWord("UI/Common/LocationTypes/Region");
    return qbWord("UI/Market/MarketQuote/NumberOfJumps", { num: order.range });
  }
  /** quote.py GetExpiresIn: the issue date plus the duration less now, Expired below nought, else FmtDate(exp, 'ss') (days, hours, minutes, seconds). */
  function quoteExpires(order: Pick<MarketOrderRow, "issuedAt" | "durationDays">): string {
    if (order.issuedAt === null) return "—";
    const issuedMs = Number(order.issuedAt / 10000n - 11644473600000n);
    const left = issuedMs + order.durationDays * 86_400_000 - Date.now();
    if (!(left >= 0)) return qbWord("UI/Market/MarketQuote/Expired");
    let sec = Math.floor(left / 1000);
    const d = Math.floor(sec / 86400); sec -= d * 86400;
    const h = Math.floor(sec / 3600); sec -= h * 3600;
    const m = Math.floor(sec / 60); sec -= m * 60;
    return [d ? `${d}d` : "", h ? `${h}h` : "", m ? `${m}m` : "", `${sec}s`].filter(Boolean).join(" ");
  }

  function stationName(stationID: number): string {
    return resolvedName($names.resolved, "station", stationID, "an unnamed station");
  }

  function systemName(solarSystemID: number): string {
    return resolvedName($names.resolved, "system", solarSystemID, "an unknown system");
  }

  /** How far away an order is, the order's station checked against the pilot's own (quote.py GetJumps). */
  function orderDistance(order: MarketOrderRow): string {
    return distanceLabel(order.jumps, order.stationID === $market.stationID || order.stationID === $market.structureID);
  }

  /** A retail FILETIME as a plain date. Never rendered as a number. */
  function dateText(filetime: bigint | null): string {
    if (filetime === null) {
      return "—";
    }
    const unixMs = Number(filetime / 10000n - 11644473600000n);
    if (!Number.isFinite(unixMs) || unixMs <= 0) {
      return "—";
    }
    return new Date(unixMs).toLocaleDateString();
  }

  async function run(action: () => Promise<void>): Promise<void> {
    busy = true;
    error = "";
    try {
      await action();
    } catch (cause) {
      error = isSessionLost(cause)
        ? "Your session ended. Pick your character again."
        : cause instanceof Error
          ? cause.message
          : String(cause);
    } finally {
      busy = false;
    }
  }

  function search(): void {
    if (query.trim().length < 2) {
      searchActive = false;
      matches = [];
      return;
    }
    focusedBrowseType = null;
    void run(async () => {
      matches = await flow.findMarketTypes(query);
      searchActive = true;
    });
  }

  function chooseItem(match: MarketTypeMatch): void {
    if (tab === "groups") tab = "book";
    chosenName = match.name;
    exportNote = "";
    matches = [];
    query = "";
    searchActive = false;
    closeDraft();
    void run(async () => {
      await flow.loadMarket(match.typeID);
      await bringToTop("book");
    });
  }

  function refresh(): void {
    void run(() => flow.loadMarket($market.typeID));
  }

  function refreshOrders(): void {
    if (corporationOrderPage) {
      corporateOrderRevision++;
      return;
    }
    void run(async () => {
      await flow.loadMarketOrders();
      ordersReady = true;
    });
  }

  function exportOrders(corporation: boolean): void {
    exportNote = "";
    void run(async () => {
      const text = await flow.exportMarketOrders(corporation);
      if (text === null) {
        exportNote = qbWord("UI/Market/MarketWindow/ExportNoData");
        return;
      }
      const label = corporation ? qbWord("UI/Market/Orders/CorporationOrders") || "Corporation Orders"
        : qbWord("UI/Market/Orders/MyOrders") || "My Orders";
      downloadMarketExport(label, text, false);
    });
  }

  function exportBook(typeID: number): void {
    const name = chosenName || typeName(typeID);
    exportNote = "";
    void run(async () => {
      const result = await flow.exportMarketBook(typeID);
      if (result === null) {
        exportNote = qbWord("UI/Market/MarketWindow/ExportNoData");
        return;
      }
      downloadMarketExport(`${result.region}-${name.replaceAll('"', '')}`, result.text, true);
    });
  }

  function downloadMarketExport(label: string, text: string, includeSeconds: boolean): void {
    const timestamp = new Date().toISOString().slice(0, includeSeconds ? 19 : 16).replaceAll("-", ".").replace("T", " ").replaceAll(":", "");
    const filename = `${label.replace(/[\\/:*?"<>|]+/g, "_")}-${timestamp}.txt`;
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    exportNote = filename;
  }

  // --- The book, sorted and filtered client-side ---------------------------

  const sells = $derived.by(() =>
    filterByJumps(sortOrderBook($market.sells, "sell"), maxJumps),
  );
  const buys = $derived.by(() =>
    filterByJumps(sortOrderBook($market.buys, "buy"), maxJumps),
  );
  const best = $derived.by(() => bestPrices({ sells: $market.sells, buys: $market.buys }));

  const openOrders = $derived.by(() =>
    $market.ownOrders.filter((order) => order.state === "open"),
  );
  const displayedOpenOrders = $derived(corporationOrderPage ? (readCorporationID === corporationID ? corporateOrders ?? [] : []) : openOrders);
  const openOrdersError = $derived(corporationOrderPage ? corporateOrderError : $market.ownOrdersError);
  const orderColumns = {
    type: ["UI/Common/Type", "Type"],
    quantity: ["UI/Common/Quantity", "Quantity"],
    price: ["UI/Market/MarketQuote/headerPrice", "Price"],
    station: ["UI/Common/Station", "Station"],
    region: ["UI/Common/LocationTypes/Region", "Region"],
    range: ["UI/Common/Range", "Range"],
    minimum: ["UI/Market/MarketQuote/HeaderMinVolumn", "Min volume"],
    expires: ["UI/Market/Marketbase/ExpiresIn", "Expires in"],
    issuer: ["UI/Market/MarketQuote/headerIssuedBy", "Issued by"],
    division: ["UI/Market/MarketQuote/headerWalletDivision", "Wallet Division"],
  } as const;
  type OrderColumn = keyof typeof orderColumns;
  const sellOrderColumns: readonly OrderColumn[] = ["type", "quantity", "price", "station", "region", "expires"];
  const buyOrderColumns: readonly OrderColumn[] = ["type", "quantity", "price", "station", "region", "range", "minimum", "expires"];
  const corporateOrderColumns = $derived(corporationOrderPage ? ["issuer", "division"] as const : []);
  const orderLayoutKey = "evejs.ui.marketOrders.layout";
  const orderHeaderWords = {
    primary: "/Carbon/UI/Commands/CmdMakePrimary",
    hide: "/Carbon/UI/Common/Hide",
    show: "/Carbon/UI/Common/Show",
  };
  const minOrderColumnWidth = 24;
  type OrderColumnLayout = { hidden: OrderColumn[]; primary: OrderColumn | null; widths: Partial<Record<OrderColumn, number>> };
  function readOrderLayout() {
    const defaults = { split: 0.5, sell: { hidden: [], primary: null, widths: {} }, buy: { hidden: [], primary: null, widths: {} } };
    try {
      const saved = JSON.parse(localStorage.getItem(orderLayoutKey) ?? "null");
      if (!saved) return defaults;
      const isColumn = (key: unknown): key is OrderColumn => typeof key === "string" && Object.hasOwn(orderColumns, key);
      const side = (key: MarketSide): OrderColumnLayout => ({
        hidden: Array.isArray(saved[key]?.hidden) ? saved[key].hidden.filter(isColumn) : [],
        primary: isColumn(saved[key]?.primary) ? saved[key].primary : null,
        widths: Object.fromEntries(Object.entries(saved[key]?.widths ?? {}).filter(
          ([column, width]) => isColumn(column) && typeof width === "number" && Number.isFinite(width) && width >= minOrderColumnWidth,
        )),
      });
      return { split: Number.isFinite(saved.split) ? clampOrderSplit(saved.split) : 0.5, sell: side("sell"), buy: side("buy") };
    } catch {
      return defaults;
    }
  }
  const orderLayout = $state(readOrderLayout());
  function saveOrderLayout() {
    try { localStorage.setItem(orderLayoutKey, JSON.stringify(orderLayout)); } catch { /* Keep the in-memory layout. */ }
  }
  function clampOrderSplit(value: number): number {
    return Math.min(0.75, Math.max(0.25, value));
  }
  let releaseOrderDivider: (() => void) | null = null;
  onDestroy(() => releaseOrderDivider?.());
  function dragOrderDivider(event: PointerEvent) {
    const handle = event.currentTarget as HTMLElement;
    const height = (handle.parentElement?.clientHeight ?? 0) - handle.offsetHeight;
    if (event.button !== 0 || height <= 0) return;
    event.preventDefault();
    handle.focus();
    releaseOrderDivider?.();
    const start = orderLayout.split;
    const move = (next: PointerEvent) => {
      if (next.pointerId === event.pointerId) orderLayout.split = clampOrderSplit(start + (next.clientY - event.clientY) / height);
    };
    const finish = (next: PointerEvent) => {
      if (next.pointerId !== event.pointerId) return;
      releaseOrderDivider?.();
      saveOrderLayout();
    };
    releaseOrderDivider = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      releaseOrderDivider = null;
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
  }
  function keyOrderDivider(event: KeyboardEvent) {
    const { key } = event;
    if (key !== "ArrowUp" && key !== "ArrowDown" && key !== "Home" && key !== "End") return;
    event.preventDefault();
    orderLayout.split = key === "Home" ? 0.25 : key === "End" ? 0.75 :
      clampOrderSplit(orderLayout.split + (key === "ArrowDown" ? 0.05 : -0.05));
    saveOrderLayout();
  }
  let releaseOrderColumn: (() => void) | null = null;
  onDestroy(() => releaseOrderColumn?.());
  function resizeOrderColumn(side: MarketSide, key: OrderColumn, event: PointerEvent) {
    const handle = event.currentTarget as HTMLElement;
    const header = handle.closest("th");
    if (event.button !== 0 || !header) return;
    event.preventDefault();
    handle.focus();
    releaseOrderColumn?.();
    const start = header.getBoundingClientRect().width;
    const initial = orderLayout[side].widths[key];
    const move = (next: PointerEvent) => {
      if (next.pointerId === event.pointerId) {
        orderLayout[side].widths[key] = Math.max(minOrderColumnWidth, Math.round(start + next.clientX - event.clientX));
      }
    };
    const finish = (next: PointerEvent) => {
      if (next.pointerId !== event.pointerId) return;
      releaseOrderColumn?.();
      if (next.type === "pointercancel") orderLayout[side].widths[key] = initial;
      else saveOrderLayout();
    };
    releaseOrderColumn = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      releaseOrderColumn = null;
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
  }
  function fitOrderColumn(side: MarketSide, key: OrderColumn, header: HTMLTableCellElement | null) {
    if (!header) return;
    orderLayout[side].widths[key] = fittedColumnWidth(header, ".order-cell");
    saveOrderLayout();
  }
  function keyOrderColumn(side: MarketSide, key: OrderColumn, event: KeyboardEvent) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const header = (event.currentTarget as HTMLElement).closest("th");
    if (!header) return;
    event.preventDefault();
    const change = event.key === "ArrowLeft" ? -8 : 8;
    orderLayout[side].widths[key] = Math.max(minOrderColumnWidth, Math.round(header.getBoundingClientRect().width + change));
    saveOrderLayout();
  }
  function visibleOrderColumns(side: MarketSide, columns: readonly OrderColumn[]): OrderColumn[] {
    const { hidden, primary } = orderLayout[side];
    const shown = columns.filter(key => !hidden.includes(key));
    if (shown.length === 0) return [columns[0]!];
    return primary && shown.includes(primary) ? [primary, ...shown.filter(key => key !== primary)] : shown;
  }
  function orderHeaderMenu(side: MarketSide, column: OrderColumn, columns: readonly OrderColumn[], x: number, y: number) {
    closeOrderRowMenu();
    const layout = orderLayout[side];
    const label = orderColumnLabel(column);
    const base = side === "buy" ? buyOrderColumns : sellOrderColumns;
    const setLayout = (next: OrderColumnLayout) => { orderLayout[side] = next; saveOrderLayout(); };
    const entries: (ContextEntry | null)[] = [{
      label: qbWord(orderHeaderWords.primary) || "Make primary",
      run: () => {
        const controls = activeOrderControls[side];
        controls.sort = controls.sort?.key === column ? controls.sort : { key: column, up: true };
        setLayout({ ...layout, primary: column });
      },
    }];
    if (!base.includes(column) || base.some(key => key !== column && !layout.hidden.includes(key))) {
      entries.push({
        label: qbWord(orderHeaderWords.hide, { label }) || `Hide ${label}`,
        run: () => setLayout({ ...layout, hidden: [...layout.hidden, column] }),
      });
    }
    const hidden = columns.filter(key => layout.hidden.includes(key));
    if (hidden.length) entries.push(null, ...hidden.map(key => {
      const label = orderColumnLabel(key);
      return {
        label: qbWord(orderHeaderWords.show, { label }) || `Show ${label}`,
        run: () => setLayout({ ...layout, hidden: layout.hidden.filter(value => value !== key) }),
      };
    }));
    orderRowMenu.open(x, y, entries);
  }
  type OrderSort = { key: OrderColumn; up: boolean };
  type OrderListControls = { filter: string; sort: OrderSort | null };
  const orderListControls = $state<Record<"personal" | "corporation", Record<MarketSide, OrderListControls>>>({
    personal: { sell: { filter: "", sort: null }, buy: { filter: "", sort: null } },
    corporation: { sell: { filter: "", sort: null }, buy: { filter: "", sort: null } },
  });
  const activeOrderControls = $derived(orderListControls[corporationOrderPage ? "corporation" : "personal"]);
  function orderColumnLabel(key: OrderColumn): string {
    const [label, fallback] = orderColumns[key];
    return qbWord(label) || fallback;
  }
  function orderRegion(order: MarketOwnOrderRow): string {
    return order.regionID ? resolvedName($names.resolved, "region", order.regionID, "—") : "—";
  }
  function orderIssuer(order: MarketOwnOrderRow): string {
    return order.issuerID ? resolvedName($names.resolved, "owner", order.issuerID, "") : "";
  }
  function orderCell(order: MarketOwnOrderRow, key: OrderColumn): string {
    switch (key) {
      case "type": return typeName(order.typeID);
      case "quantity": return `${order.volumeRemaining.toLocaleString()}/${order.volumeEntered.toLocaleString()}`;
      case "price": return formatIsk(order.price);
      case "station": return stationName(order.stationID);
      case "region": return orderRegion(order);
      case "range": return quoteRange(order);
      case "minimum": return Math.min(order.volumeRemaining, order.minimumVolume).toLocaleString();
      case "expires": return quoteExpires(order);
      case "issuer": return orderIssuer(order);
      case "division": return corporateOrderDivision(order.walletDivision);
    }
  }
  function compareOwnOrders(a: MarketOwnOrderRow, b: MarketOwnOrderRow, key: OrderColumn): number {
    switch (key) {
      case "quantity": return a.volumeRemaining - b.volumeRemaining || a.volumeEntered - b.volumeEntered;
      case "price": {
        const delta = iskDelta(a.price, b.price);
        return Math.sign(Number(delta ?? 0));
      }
      case "range": return a.range - b.range;
      case "minimum": return Math.min(a.volumeRemaining, a.minimumVolume) - Math.min(b.volumeRemaining, b.minimumVolume);
      case "expires": return (Number(a.issuedAt) - Number(b.issuedAt)) + (a.durationDays - b.durationDays) * 864_000_000_000;
      default: return orderCell(a, key).localeCompare(orderCell(b, key), undefined, { sensitivity: "base" });
    }
  }
  function orderList(rows: readonly MarketOwnOrderRow[], filter: string, sort: OrderSort | null) {
    const query = filter.trim().toLowerCase();
    const result = query ? rows.filter(order => typeName(order.typeID).toLowerCase().includes(query)) : [...rows];
    return sort ? result.sort((a, b) => compareOwnOrders(a, b, sort.key) * (sort.up ? 1 : -1)) : result;
  }
  const displayedSellOrders = $derived(displayedOpenOrders.filter(order => order.side === "sell"));
  const displayedBuyOrders = $derived(displayedOpenOrders.filter(order => order.side === "buy"));
  /**
   * What the pilot's own open orders have tied up, totalled from the orders as the client's orders panel totals them
   * (personalMarketOrders.py UpdateOrderTotals, 32 to 49: each open buy order's escrow), and the goods each open sell
   * order still holds, as the server's GetCharEscrow counts them (units). Not the market progression's kept value:
   * that is asked again at most every twelve hours, so straight after an order it disagreed with the orders listed.
   * The ISK goes through iskDelta's exact hundredths (adding is taking away the escrow's negative).
   */
  const tiedUp = $derived.by(() => {
    let isk = "0.00";
    let items = 0;
    for (const order of openOrders) {
      if (order.isCorp) continue;
      if (order.side === "buy") isk = iskDelta(isk, `-${order.escrow}`) ?? isk;
      else items += order.volumeRemaining;
    }
    return { isk, items };
  });

  /**
   * The stacks of the chosen item the player is actually holding at this
   * station. A sell is offered only against one of these: the market moves a
   * real stack into escrow, so offering a sell for goods the player does not
   * have would produce a refusal they could make no sense of.
   */
  const sellableStacks = $derived.by(() =>
    $market.typeID === null
      ? []
      : $inventory.hangar.rows.filter((row) => row.typeID === $market.typeID),
  );

  const chosenStack = $derived.by(
    () => sellableStacks.find((row) => row.itemID === sellItemID) ?? null,
  );

  // --- The order draft, and what it will cost ------------------------------

  const draftPriceCheck = $derived.by(() =>
    draft === null ? null : checkPrice(Number(draft.price)),
  );
  const draftQuantityCheck = $derived.by(() =>
    draft === null ? null : checkQuantity(Number(draft.quantity)),
  );
  /** price x quantity, at the ROUNDED price that will actually be sent. */
  const draftValue = $derived.by(() => {
    if (draft === null || !draftPriceCheck?.ok || !draftQuantityCheck?.ok) {
      return null;
    }
    return (draftPriceCheck.price * Number(draft.quantity)).toFixed(2);
  });
  /**
   * An order filled right now or not at all (duration 0) pays no broker's fee: the client works the fee out only for
   * an order left open, and shows "-" for one that is not (buyThisTypeWindow.py 876 to 912, `if duration > 0`).
   */
  const draftFillsNow = $derived(draft !== null && Number(draft.durationDays) === 0);
  /**
   * The fee at the pilot's own rate where the Market read has one (the BFF works it out as the game does, on the
   * game port). Without one, ⚠ AN ESTIMATE at the standard 3% rate — see bridge/market.ts.
   */
  const draftFee = $derived.by(() => {
    if (draft === null || draftFillsNow || !draftPriceCheck?.ok || !draftQuantityCheck?.ok) {
      return null;
    }
    return estimateBrokerFee(draftPriceCheck.price, Number(draft.quantity), $market.brokersFeeRate);
  });
  const draftFeeWords = $derived(draftFillsNow ? { heading: "Broker's fee", before: "", percent: null } : brokerFeeWords(draftFee));
  // A rate known while docked in a structure is the structure's own, not the pilot's.
  const draftFeeBasis = $derived(brokerFeeBasisWords($market.structureID !== null));
  const draftReady = $derived.by(() => {
    if (draft === null || draftPriceCheck?.ok !== true || draftQuantityCheck?.ok !== true) {
      return false;
    }
    if (draft.side === "buy") {
      return true;
    }
    // A sell must name a stack, and cannot offer more than that stack holds.
    return chosenStack !== null && Number(draft.quantity) <= chosenStack.quantity;
  });

  function startDraft(side: MarketSide, quickBuy = false, quantity?: number): void {
    const stationID = $market.structureID ?? $market.stationID;
    const suggested = quickBuy
      ? bestPrices({ sells: $market.sells.filter(row => row.stationID === stationID), buys: [] }).bestSell
      : side === "buy" ? best.bestBuy : best.bestSell;
    const stack = side === "sell" ? sellableStacks[0] ?? null : null;
    sellItemID = stack ? stack.itemID : null;
    draft = {
      side,
      price: suggested ?? "",
      // A sell defaults to the whole stack; a buy to one unit.
      quantity: stack ? String(stack.quantity) : String(quantity ?? 1),
      durationDays: quickBuy ? 0 : 30,
    };
    confirming = false;
    void bringToTop("draft");
  }

  function placeBuyOrder() {
    if ($market.typeID !== null) {
      startDraft("buy");
      return;
    }
    const note = qbWord("UI/Market/Marketbase/NoTypeToBuy");
    flow.sayDialog("CustomNotify", { type: "dict", entries: [["notify", note]] }, note, "notify");
  }

  /**
   * R84 — TAKE A PRICE OFF THE BOOK.
   *
   * Placing an order meant typing a price and a quantity by hand while the
   * numbers you wanted were sitting on screen a few centimetres away. Clicking
   * a row carries them into the draft.
   *
   * ⚠ IT PRE-FILLS A DRAFT, IT DOES NOT BUY. The wording everywhere is "use this
   * price", never "buy it now", and the existing confirm step is untouched.
   * Placing a buy at a seller's price is not the same act as taking that
   * specific listing — whether it matches immediately is the SERVER's business,
   * and this panel has never been willing to claim an outcome it has not read
   * back. `lastOutcome` still reports what actually happened to the wallet.
   *
   * Clicking a SELL order (someone is selling) drafts a BUY; clicking a BUY
   * order (someone is buying) drafts a SELL.
   */
  function useOrderPrice(order: MarketOrderRow, side: MarketSide): void {
    startDraft(side);
    const current = draft;
    if (current === null) {
      return;
    }
    if (side === "buy") {
      draft = { ...current, price: order.price, quantity: String(order.volumeRemaining) };
      return;
    }
    // Selling: never offer more than the counterparty wants, and never more than
    // the stack actually holds. Both caps are real refusals if ignored.
    const stack = sellableStacks[0] ?? null;
    const most = stack
      ? Math.min(stack.quantity, order.volumeRemaining)
      : order.volumeRemaining;
    draft = { ...current, price: order.price, quantity: String(most) };
  }

  function closeDraft(): void {
    draft = null;
    confirming = false;
    sellItemID = null;
  }

  function placeOrder(): void {
    const current = draft;
    const priceCheck = draftPriceCheck;
    if (current === null || !priceCheck?.ok || $market.typeID === null) {
      return;
    }
    void run(async () => {
      await flow.placeMarketOrder({
        side: current.side,
        typeID: $market.typeID as number,
        price: priceCheck.price,
        quantity: Number(current.quantity),
        durationDays: current.durationDays,
        // Only a sell carries one, and it is required there.
        itemID: current.side === "sell" ? sellItemID ?? 0 : undefined,
      });
      closeDraft();
    }).then(() => bringToTop("head"));
  }

  function cancelOrder(order: MarketOwnOrderRow): void {
    cancellingOrderID = null;
    const corporate = order.isCorp;
    void run(async () => {
      await flow.cancelMarketOrder(order.orderID, corporate);
      if (corporate) corporateOrderRevision++;
    });
  }

  function startModify(order: MarketOwnOrderRow): void {
    modifyingOrderID = order.orderID;
    modifyPrice = order.price;
    confirmingModify = false;
  }

  function closeModify(): void {
    modifyingOrderID = null;
    modifyPrice = "";
    confirmingModify = false;
  }

  const modifyCheck = $derived.by(() =>
    modifyingOrderID === null ? null : checkPrice(Number(modifyPrice)),
  );

  function applyModify(order: MarketOwnOrderRow): void {
    const check = modifyCheck;
    if (!check?.ok) {
      return;
    }
    void run(async () => {
      const corporate = order.isCorp;
      await flow.modifyMarketOrder(order.orderID, check.price, corporate);
      if (corporate) corporateOrderRevision++;
      closeModify();
    });
  }

  /** What the last write ACTUALLY did, in words. Never a prediction. */
  const outcomeText = $derived.by(() => {
    const outcome = $market.lastOutcome;
    if (outcome === null) {
      return null;
    }
    if (outcome.declinedSilently) {
      return "The server did not apply that change, and gave no reason.";
    }
    if (outcome.charged === null) {
      return "That went through. The server did not report a wallet change.";
    }
    const negative = outcome.charged.startsWith("-");
    const magnitude = negative ? outcome.charged.slice(1) : outcome.charged;
    if (magnitude === "0.00" || magnitude === "0") {
      return "That went through. Nothing was taken from your wallet.";
    }
    // A sell that filled is paid for its goods; any other change that leaves the wallet higher returned ISK to it.
    if (negative) {
      return outcome.kind === "sell"
        ? `That went through. ${formatIsk(magnitude)} came into your wallet for what you sold.`
        : `That went through. ${formatIsk(magnitude)} was returned to your wallet.`;
    }
    return `That went through. You were actually charged ${formatIsk(magnitude)}.`;
  });
  /** The side of the order whose take-down is being asked, for the words under it. */
  const cancellingSide = $derived(displayedOpenOrders.find((order) => order.orderID === cancellingOrderID)?.side ?? null);

  // --- R83: BROWSING, not just searching -------------------------------------
  //
  // The only way into this panel was to TYPE an item's name — fine when you know
  // what you want, useless when you do not. "What ammunition fits this?" and
  // "what is even on sale?" are the questions a market is for and neither can be
  // typed. So the market tree is the way in, and the search box narrows it.
  //
  // The tree is STATIC reference data (see space of `/api/market/groups`), which
  // is why it loads before — and independently of — anything the market daemon
  // says. A player can find out what exists even when prices cannot be read.
  interface Crumb {
    readonly marketGroupID: number;
    readonly name: string;
  }
  let crumbs = $state<Crumb[]>([]);
  let groups = $state<readonly MarketGroupNode[]>([]);
  let groupTypes = $state<readonly MarketTypeMatch[]>([]);
  let groupTypesCapped = $state(false);
  let browsing = $state(false);
  let browseRevision = 0;
  let detailLocation = $state.raw<MarketTypeLocation | null>(null);
  $effect(() => {
    const typeID = $market.typeID;
    detailLocation = null;
    if (ordersOnly || !retail || typeID === null) return;
    let active = true;
    void flow.loadMarketTypeLocation(typeID).then(location => {
      if (active) detailLocation = location;
    }).catch(() => {});
    return () => { active = false; };
  });
  let groupAsks = $state.raw<Awaited<ReturnType<AppFlow["marketGroupAsks"]>> | null>(null);
  let groupDistances = $state.raw<ReadonlyMap<number, number>>(new Map());
  const routeSettings = $derived(flow.routeSettings);
  let groupAsksError = $state(false);
  let groupFacts = $state.raw<ReadonlyMap<number, TypeMetaFacts | null> | null>(null);
  let groupExpertStates = $state.raw<Awaited<ReturnType<AppFlow["marketExpertSystemStates"]>>>(new Map());
  const expertSystemsChanged = $derived(flow.expertSystemsChanged);
  let groupSkillNeeds = $state.raw<RequiredSkills | null>(null);
  let groupModuleAttributes = $state.raw<Awaited<ReturnType<AppFlow["typeAttributes"]>> | null>(null);
  const marketSkills = $derived($skills.skills === null ? null : new Map($skills.skills.map(skill => [skill.typeID, skill])));
  const fittingResources = $derived($fitting.resources);
  const skillFrames = {
    missing: ["doNotHaveFrame", "DoNotHave"],
    partial: ["levelPartiallyTrainedFrame", "PartiallyTrained"],
    trained: ["levelTrainedFrame", "Trained"],
    full: ["fullyTrainedFrame", "FullyTrained"],
  } as const;
  const skillHintFallback = {
    missing: "Required skillbooks are missing",
    partial: "Required skills are partially trained",
    trained: "Required skills are trained",
    full: "Required skills are fully trained",
  } as const;
  const POWER = 30;
  const CPU = 50;
  const LEVELS = [1, 2, 3, 4, 5];

  function groupSkillStatus(typeID: number, categoryID: number | null | undefined) {
    if (!marketSkills || !groupSkillNeeds) return null;
    const own = categoryID === 16 ? marketSkills.get(typeID) : undefined;
    if (own) return { own } as const;
    const required = groupSkillNeeds[typeID] ?? [];
    if (!required.length) return null;
    const levels = required.map(([id, need]) => ({ level: marketSkills?.get(id)?.level, need }));
    const status = levels.some(({ level }) => level === undefined) ? "missing"
      : levels.some(({ level, need }) => (level ?? 0) < need) ? "partial"
      : levels.every(({ level }) => level === 5) ? "full" : "trained";
    const [frame, suffix] = skillFrames[status];
    const prefix = categoryID === 6 ? "ShipSkillReq" : categoryID === 16 ? "SkillReq" : "ItemSkillReq";
    return { frame, label: `UI/InfoWindow/${prefix}${suffix}`, fallback: skillHintFallback[status] } as const;
  }

  function groupFittingNeeds(typeID: number) {
    const attrs = groupModuleAttributes?.[typeID];
    if (!attrs) return [];
    return [
      { key: "powergrid", icon: "power", label: "Power", amount: attrs[POWER] ?? 0, reading: fittingResources?.powergrid },
      { key: "cpu", icon: "cpu", label: "Cpu", amount: attrs[CPU] ?? 0, reading: fittingResources?.cpu },
    ].map(({ key, icon, label, amount, reading }) => ({
      key, amount,
      // An unknown ship total cannot establish either state.
      state: reading?.known ? reading.total - reading.used >= amount ? "Met" : "NotMet" : null,
      icon, label,
    }));
  }

  $effect(() => {
    if (tab !== "groups" && (!retail || !anyBrowseRequirement)) return;
    const online = $station.online;
    if (!online) return;
    if ($skills.skills === null && !$skills.error) void flow.loadSkills().catch(() => {});
    const labels = ["ShipSkillReq", "SkillReq", "ItemSkillReq"].flatMap(prefix =>
      Object.values(skillFrames).map(([, suffix]) => `UI/InfoWindow/${prefix}${suffix}`));
    flow.requestWords(labels);
  });

  $effect(() => {
    if (tab !== "groups" || browsing || !groupFacts) return;
    const ids = groupTypes.map(item => item.typeID);
    const modules = ids.filter(id => [7, 66].includes(groupFacts?.get(id)?.categoryID ?? 0));
    let current = true;
    groupSkillNeeds = null;
    groupModuleAttributes = null;
    if (ids.length) void flow.requiredSkillsFor(ids).then(needs => { if (current) groupSkillNeeds = needs; }).catch(() => {});
    if (modules.length) {
      void flow.typeAttributes(modules, [POWER, CPU]).then(attrs => { if (current) groupModuleAttributes = attrs; }).catch(() => {});
      void flow.loadFitting().catch(() => {});
    }
    return () => { current = false; };
  });

  $effect(() => {
    if (tab !== "groups" || browsing || !groupFacts || !marketSkills || !groupSkillNeeds) return;
    const ships = groupTypes.map(item => item.typeID).filter(id =>
      groupFacts?.get(id)?.categoryID === 6 && (groupSkillNeeds?.[id]?.length ?? 0) > 0);
    void $expertSystemsChanged;
    let current = true;
    groupExpertStates = new Map();
    if (ships.length) {
      const trained = new Map([...marketSkills].map(([id, skill]) => [id, skill.level]));
      void flow.marketExpertSystemStates(ships, trained).then(states => {
        if (current) groupExpertStates = states;
      }).catch(() => {});
    }
    return () => { current = false; };
  });
  // svelte-ignore state_referenced_locally
  const flight = store.flight;
  const groupSystemID = $derived($flight.status ? $flight.status.solarSystemID : $station.online?.solarSystemID);
  const groupStationID = $derived($flight.status ? ($flight.status.docked ? $flight.status.stationID : null) : $station.online?.stationID);
  const groupStructureID = $derived($flight.status ? $flight.status.structureID : $station.online?.structureID);
  const groupDocked = $derived(groupStationID != null || groupStructureID != null);
  const scopeLabels: Record<MarketGroupScope, string> = {
    station: "UI/Common/LocationTypes/Station",
    system: "UI/Common/LocationTypes/SolarSystem",
    region: "UI/Common/LocationTypes/Region",
  };
  const groupPreferenceKey = $derived(`evejs.user.${$identity.accountID ?? 0}.market`);
  const groupScopeKey = $derived(`${groupPreferenceKey}.${groupDocked ? "marketRangeFilterStation" : "marketRangeFilterSpace"}`);
  let savedGroupScope = $state<MarketGroupScope>("region");
  let showOnlyAvailable = $state(true);
  const groupScope = $derived(savedGroupScope === "station" && !groupDocked ? "region" : savedGroupScope);
  const browseFilterWords = {
    showonlyskillsfor: "UI/Market/Marketbase/FilterBySkills",
    showhavecpuandpower: "UI/Market/Marketbase/FilterByCPUAndPowergrid",
    shownewskills: "UI/Market/Marketbase/FilterByUntrainedSkills",
  } as const;
  type BrowseFilter = keyof typeof browseFilterWords;
  const browseFilterKeys = Object.keys(browseFilterWords) as BrowseFilter[];
  let browseFilters = $state({ showonlyskillsfor: false, showhavecpuandpower: false, shownewskills: false });
  const anyBrowseRequirement = $derived(browseFilterKeys.some(key => browseFilters[key]));
  const browseSettings = new ContextMenu();
  onDestroy(() => browseSettings.close());

  function browseSettingsHint() {
    if (searchActive) return qbWord("UI/Market/FiltersDontApply");
    const names = browseFilterKeys.filter(key => browseFilters[key]).map(key => qbWord(browseFilterWords[key]));
    if (showOnlyAvailable) names.unshift(qbWord("UI/Market/ShowOnlyAvailable"));
    return [qbWord("UI/Market/Marketbase/BrowseFilters"), ...(names.length ? names : [qbWord("UI/Common/Show all")])].join("\n");
  }

  $effect(() => {
    let value: string | null = null;
    try { value = localStorage.getItem(groupScopeKey); } catch { /* defaults */ }
    savedGroupScope = value === "station" || value === "system" ? value : "region";
  });

  $effect(() => {
    let value: string | null = null;
    try { value = localStorage.getItem(`${groupPreferenceKey}.showonlyavailable`); } catch { /* defaults */ }
    showOnlyAvailable = value !== "0";
    for (const key of browseFilterKeys) {
      try { browseFilters[key] = localStorage.getItem(`${groupPreferenceKey}.${key}`) === "1"; }
      catch { browseFilters[key] = false; }
    }
  });

  function setGroupScope(scope: MarketGroupScope) {
    savedGroupScope = scope;
    try { localStorage.setItem(groupScopeKey, scope); } catch { /* lasts the window */ }
  }

  function setAvailability(available: boolean) {
    showOnlyAvailable = available;
    try { localStorage.setItem(`${groupPreferenceKey}.showonlyavailable`, available ? "1" : "0"); } catch { /* lasts the window */ }
  }

  function setBrowseFilter(key: BrowseFilter, on: boolean) {
    browseFilters[key] = on;
    try { localStorage.setItem(`${groupPreferenceKey}.${key}`, on ? "1" : "0"); } catch { /* lasts the window */ }
  }

  function openBrowseSettings(event: MouseEvent) {
    const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const scopes: MarketGroupScope[] = groupDocked ? ["station", "system", "region"] : ["system", "region"];
    browseSettings.open(bounds.left, bounds.bottom, [
      { label: qbWord("UI/Market/ShowOnlyAvailable"), checked: showOnlyAvailable, checkbox: true,
        run: () => setAvailability(!showOnlyAvailable) },
      null,
      { label: qbWord("UI/Market/RangeFilter"), caption: true },
      ...scopes.map(scope => ({ label: qbWord(scopeLabels[scope]), checked: groupScope === scope, run: () => setGroupScope(scope) })),
      null,
      ...browseFilterKeys.map(key => ({ label: qbWord(browseFilterWords[key]), checked: browseFilters[key], checkbox: true,
        run: () => setBrowseFilter(key, !browseFilters[key]) })),
      null,
      { label: qbWord("UI/Browser/BrowserSettings/ResetCacheLocation"), run: () => {
        for (const key of browseFilterKeys) setBrowseFilter(key, false);
        setAvailability(true);
      } },
    ]);
  }

  let browseIndex = $state.raw<MarketBrowseIndex | null>(null);
  $effect(() => {
    if (retail && !ordersOnly && browseFilters.showhavecpuandpower) void flow.loadFitting().catch(() => {});
  });

  function passesBrowseRequirements([typeID, , skillbook, requirements, fitting]: MarketBrowseIndex["types"][number]) {
    if (browseFilters.shownewskills && skillbook && marketSkills?.has(typeID)) return false;
    if (browseFilters.showonlyskillsfor && marketSkills && requirements?.some(([id, level]) =>
      (marketSkills.get(id)?.level ?? -1) < level)) return false;
    if (!browseFilters.showhavecpuandpower || !fitting) return true;
    const cpu = fittingResources?.cpu;
    const grid = fittingResources?.powergrid;
    const [cpuLoad, gridLoad] = fitting;
    return (!cpu?.known || cpu.total > cpuLoad) && (!grid?.known || grid.total > gridLoad);
  }

  function isOffered(typeID: number) {
    return !showOnlyAvailable || !groupAsks || groupAsks.asks.has(typeID);
  }

  const browseParents = $derived(browseIndex ? new Map(browseIndex.groups) : null);
  const eligibleBrowse = $derived.by(() => {
    if (!browseIndex || !browseParents) return null;
    const types = new Set<number>();
    const branches = new Set<number>();
    for (const entry of browseIndex.types) {
      const [typeID, groupID] = entry;
      if (!isOffered(typeID) || !passesBrowseRequirements(entry)) continue;
      types.add(typeID);
      for (let id = groupID; id && !branches.has(id); id = browseParents.get(id) ?? 0) branches.add(id);
    }
    return { types, branches };
  });
  const browseGroups = $derived(eligibleBrowse ? groups.filter(group => eligibleBrowse.branches.has(group.marketGroupID)) : groups);
  const browseTypes = $derived(groupTypes.filter(item =>
    eligibleBrowse ? eligibleBrowse.types.has(item.typeID) : isOffered(item.typeID)));
  const groupCards = $derived([...browseTypes].sort((a, b) =>
    (a.variantGroup?.metaGroupID ?? 0) - (b.variantGroup?.metaGroupID ?? 0) || a.name.localeCompare(b.name)));

  $effect(() => {
    if (tab !== "groups" || !groupAsks || browsing) return;
    void $routeSettings;
    const locations = new Set<number>();
    for (const item of groupCards) {
      const stationID = groupAsks.asks.get(item.typeID)?.stationID;
      if (stationID != null) locations.add(stationID);
    }
    let current = true;
    groupDistances = new Map();
    if (locations.size) void flow.marketGroupDistances([...locations]).then(distances => {
      if (current) groupDistances = distances;
    }).catch(() => {});
    return () => { current = false; };
  });

  function groupAvailability(quantity: number, stationID: number | null): string {
    const jumps = stationID === null ? undefined : groupDistances.get(stationID);
    if (jumps === undefined) return qbWord("UI/Market/Marketbase/UnitsAvailableGlobal", { quantity });
    const label = jumps === -1 ? "UI/Market/Marketbase/InThisStation"
      : jumps === 0 ? "UI/Market/Marketbase/InThisSystem" : "UI/Market/Marketbase/JumpsAway";
    return qbWord("UI/Market/Marketbase/UnitsAvailable", { quantity, numberOfJumps: qbWord(label, { jumps }) });
  }

  $effect(() => {
    if ((tab !== "groups" && (!retail || leftTab !== "browse" || !showOnlyAvailable)) || !$station.online || groupSystemID == null) return;
    const scope = groupScope;
    // The station-scoped answer also changes when docking at another station in this system.
    void groupStationID;
    void groupStructureID;
    let current = true;
    groupAsks = null;
    groupAsksError = false;
    void flow.marketGroupAsks(scope).then(asks => {
      if (current) groupAsks = asks;
    }).catch(() => {
      if (current) groupAsksError = true;
    });
    return () => { current = false; };
  });

  $effect(() => {
    if (tab !== "groups" || browsing || !groupTypes.length) return;
    let current = true;
    groupFacts = null;
    void flow.typeFacts(groupTypes.map(item => item.typeID)).then(facts => {
      if (!current || facts === null) return;
      groupFacts = facts;
      flow.requestWords([...facts.values()].flatMap(fact => fact?.descriptionID ? [`#${fact.descriptionID}`] : []));
    }).catch(() => {});
    return () => { current = false; };
  });

  $effect(() => {
    if (tab !== "groups" || browsing || !groupCards.length) return;
    const ids = groupCards.map(item => item.typeID);
    for (let at = 0; at < ids.length; at += 50) void flow.requestShipTraits(ids.slice(at, at + 50));
  });

  type VariantFolder = { id: string; metaGroupID: number; name: string; items: MarketTypeMatch[] };
  function marketRows(items: readonly MarketTypeMatch[], searching: boolean): (MarketTypeMatch | VariantFolder)[] {
    const rows: (MarketTypeMatch | VariantFolder)[] = [];
    const folders = new Map<string, VariantFolder>();
    for (const item of items) {
      const group = item.variantGroup;
      if (!retail || !group) { rows.push(item); continue; }
      const id = `${searching ? group.categoryID ?? 0 : 0}:${group.metaGroupID}`;
      let folder = folders.get(id);
      if (!folder) {
        folder = { id, metaGroupID: group.metaGroupID, name: group.name, items: [] };
        folders.set(id, folder);
        rows.push(folder);
      }
      folder.items.push(item);
    }
    return rows;
  }

  /** Where in the tree we are — 0 is the root. */
  const currentGroupID = $derived(crumbs.length === 0 ? 0 : crumbs[crumbs.length - 1]!.marketGroupID);

  async function openGroupID(groupID: number, preferred?: MarketTypeMatch): Promise<void> {
    const revision = ++browseRevision;
    browsing = true;
    try {
      const [branches, items] = await Promise.all([
        flow.loadMarketGroups(groupID),
        groupID === 0 ? null : flow.loadMarketGroupTypes(groupID),
      ]);
      if (revision !== browseRevision) return;
      groups = branches;
      const types = items?.types ?? [];
      groupTypes = preferred && !types.some(item => item.typeID === preferred.typeID)
        ? [...types, preferred]
        : types;
      groupTypesCapped = items?.capped ?? false;
    } catch (cause) {
      // Browsing is reference data; failing it must not blank the prices that
      // are already on screen.
      if (revision === browseRevision) error = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (revision === browseRevision) browsing = false;
    }
  }

  function enterGroup(node: MarketGroupNode): void {
    focusedBrowseType = null;
    crumbs = [...crumbs, { marketGroupID: node.marketGroupID, name: node.name }];
    if (retail && node.hasTypes) tab = "groups";
    void openGroupID(node.marketGroupID);
  }

  /** Jump to a crumb; -1 is "All items". */
  function goToCrumb(index: number): void {
    focusedBrowseType = null;
    crumbs = index < 0 ? [] : crumbs.slice(0, index + 1);
    void openGroupID(index < 0 ? 0 : crumbs[index]!.marketGroupID);
  }

  async function revealMarketGroup(groupsPage: boolean) {
    const location = detailLocation;
    if (!location || location.item.typeID !== $market.typeID) return;
    query = "";
    matches = [];
    searchActive = false;
    leftTab = "browse";
    if (!groupsPage && showOnlyAvailable) setAvailability(false);
    focusedBrowseType = groupsPage ? null : location.item.typeID;
    crumbs = [...location.groups];
    if (groupsPage) tab = "groups";
    await openGroupID(location.groups[location.groups.length - 1]!.marketGroupID, location.item);
    await tick();
    if (focusedBrowseType === location.item.typeID) {
      const row = browseItems?.querySelector('[aria-current="true"]');
      const folder = row?.closest("details");
      if (folder) folder.open = true;
      row?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  onMount(() => {
    if (ordersOnly) {
      flow.requestWords([...orderExportWords, ...Object.values(orderMenuWords).map(([path]) => path), ...Object.values(AVOID_WORDS), ...Object.values(orderHeaderWords)]);
      refreshOrders();
      return;
    }
    // (The market's first read is the marketDetailsRequests effect's: the type asked for from outside the window, or none.)
    // The tree, so the panel opens on something to look AT rather than an empty
    // search box. Independent of the market read: it is static data.
    void openGroupID(0);
    if (retail) void flow.loadMarketBrowseIndex().then(index => { browseIndex = index; }).catch(() => {});
    // The hangar, so a sell can name a real stack. Deliberately NOT part of the
    // market load: it is a different panel's read, and failing it must cost the
    // player only the ability to sell, not the whole market page.
    void flow.loadInventory().catch(() => {});
    // The pilot's escrow kept as the client's market progression keeps it (asked at most each twelve hours), watched
    // while the window is open. The figures the window shows are its open orders' (tiedUp).
    return flow.watchMarketProgression();
  });
  /**
   * The play page's windows (PlayApp's "retailChrome"): the market laid out as marketbase.MarketBase - the browse side
   * (Browse / Quickbar, the search, the tree) at the left, 180 wide, an 8 divider, the rest at the right.
   */
  const retail = getContext("retailChrome") === true;
  /**
   * A market type's icon (ItemIcon / GetIconByType, no copy: the market trades originals alone): a blueprint framed
   * as BP_ORIGINAL, a reaction formula as BP_REACTION (ui/blueprintIconStyle.ts), any other type plain. The type's
   * category and group come from flow.typeFacts, read once per type.
   */
  const iconFacts = new Map<number, { categoryID: number | null; groupID: number | null } | null>();
  let iconFactsRev = $state(0);
  function marketBlueprintStyle(typeID: number | null | undefined): "original" | "copy" | "reaction" | null {
    void iconFactsRev;
    if (typeID == null) return null;
    if (!iconFacts.has(typeID)) {
      iconFacts.set(typeID, null);
      void flow.typeFacts([typeID]).then((m) => { const f = m?.get(typeID); iconFacts.set(typeID, { categoryID: f?.categoryID ?? null, groupID: f?.groupID ?? null }); iconFactsRev += 1; }).catch(() => {});
    }
    const facts = iconFacts.get(typeID);
    return facts ? blueprintIconStyle(facts.categoryID, facts.groupID, false) : null;
  }
</script>

{#snippet marketIcon(typeID: number, name: string, size: "sm" | "md" | "lg" = "sm")}
  {#if marketBlueprintStyle(typeID)}<BlueprintIcon {typeID} {name} {size} style={marketBlueprintStyle(typeID) ?? "original"} />{:else}<TypeIcon {typeID} {name} {size} />{/if}
{/snippet}

<div class="market-layout" class:retail={retail && !ordersOnly} class:orders-only={ordersOnly}>
{#if ordersOnly}
  <nav class="mkt-order-controls" aria-label="Market Orders">
    <button type="button" aria-pressed={orderPage === "orders"} onclick={() => selectOrderPage("orders")}>{qbWord("UI/Market/Orders/MyOrders") || "My Orders"}</button>
    {#if canExportCorpOrders}
      <button type="button" aria-pressed={corporationOrderPage} onclick={() => selectOrderPage("corporation")}>{qbWord("UI/Market/Orders/CorporationOrders") || "Corporation Orders"}</button>
    {/if}
    <button type="button" aria-pressed={orderPage === "history"} onclick={() => selectOrderPage("history")}>{qbWord("UI/Market/Orders/MyOrderHistory") || "My Order History"}</button>
    <button type="button" class="minor" disabled={busy} onclick={refreshOrders}>Refresh</button>
    <button type="button" class="minor" disabled={busy} onclick={() => exportOrders(false)}>{qbWord("Tooltips/Market/MarketMyOrdersExportButton") || "Export Personal Orders"}</button>
    {#if canExportCorpOrders}
      <button type="button" class="minor" disabled={busy} onclick={() => exportOrders(true)}>{qbWord("Tooltips/Market/MarketCorpOrdersExport") || "Export Corporation Orders"}</button>
    {/if}
  </nav>
  {#if exportNote}<p class="note" role="status">{exportNote}</p>{/if}
  {#if error}
    <p class="error">{error}</p>
  {:else if !ordersReady}
    <p class="note" role="status">Reading your market orders…</p>
  {/if}
  {#if $market.actionError && !$market.actionErrorSaid}<p class="error">{$market.actionError}</p>{/if}
{:else}
<section class="panel">
  <header class="panel-head" bind:this={windowHead}>
    <h2 class="panel-title">Market</h2>
    <p class="controls">
      <input
        type="search"
        bind:value={query}
        placeholder="Search for an item to trade"
        oninput={(event) => { if (!event.currentTarget.value.trim()) { searchActive = false; matches = []; } }}
        onkeydown={(event) => event.key === "Enter" && search()}
      />
      {#if retail && leftTab === "browse"}
        <button type="button" class="mkt-browse-settings" data-ui-pointer={MARKET_POINTERS.browseSettings}
          aria-label="Browse settings" title={browseSettingsHint()}
          disabled={searchActive} onclick={openBrowseSettings}>
          <img src="/client-res/ui/texture/eveicon/system_icons/tune_16px.png" alt="" />
        </button>
      {/if}
      <button type="button" class="primary" disabled={busy || query.trim().length < 2} onclick={search}>
        Search
      </button>
      <button type="button" class="minor" disabled={busy} onclick={refresh}>Refresh</button>
    </p>
  </header>
  {#if error}
    <p class="error">{error}</p>
  {/if}
  {#if $market.marketUnavailable}
    <p class="error">{$market.marketUnavailable}</p>
  {/if}
  <!-- (A refusal the client's own dialog said is not said again here: ClientDialogs.svelte.) -->
  {#if $market.actionError && !$market.actionErrorSaid}
    <p class="error">Your last order was not placed: {$market.actionError}</p>
  {/if}
  {#if outcomeText}
    <p class="note">{outcomeText}</p>
  {/if}
  <!--
    R83 — THE WAY IN IS A TREE, and the search box narrows it.

    Before this the only route to an item was typing its name, which answers
    "how much is Veldspar" and nothing else. The market's real questions —
    what ammunition exists, what is worth hauling — are BROWSING questions.

    Groups and items are both plain rows in one list: a group descends, an item
    opens its order books. They are visibly different (a group carries a chevron
    and its own icon; an item carries its picture) but they behave consistently,
    which is what makes the list scannable in a narrow window.
  -->
  {#if namingUp && naming !== null}
    {@const held = naming}
    <NamePopup caption={held.caption} label={held.label} value={held.value} maxLength={held.maxLength}
      refusal={held.refuses ? qbWord("UI/Common/PleaseTypeSomething") : null}
      okWord={qbWord("UI/Common/Buttons/OK")} cancelWord={qbWord("UI/Common/Buttons/Cancel")}
      onok={(text) => held.ok(text)} oncancel={() => (namingUp = false)} />
  {/if}
  {#if questionUp && question !== null}
    {@const asked = question}
    <div class="qb-question" role="alertdialog" aria-label={asked.title}>
      <strong>{asked.title}</strong>
      <p>{asked.body}</p>
      <p class="controls">
        <button type="button" onclick={() => asked.answer(true)}>{qbWord("UI/Common/Buttons/Yes")}</button>
        <button type="button" class="minor" onclick={() => asked.answer(false)}>{qbWord("UI/Common/Buttons/No")}</button>
      </p>
    </div>
  {/if}
  {#if qbMenuUp && qbMenu !== null}
    {@const menuFor = qbMenu}
    <span class="hull-menu" role="menu" use:portal style:left={`${menuFor.x}px`} style:top={`${menuFor.y}px`}>
      {#if menuFor.kind === "folder"}
        {@const folder = menuFor.entry}
        {@const buyDict = typesUnderFolder($quickbar, folder.id)}
        <button type="button" role="menuitem" onclick={() => { qbMenuUp = false; qbOpen[folder.id] = qbOpen[folder.id] !== true; }}>{qbWord(qbOpen[folder.id] === true ? "UI/Common/Collapse" : "UI/Common/Expand")}</button>
        <button type="button" role="menuitem" onclick={() => changeLabel(folder)}>{qbWord("/Carbon/UI/Controls/ScrollEntries/ChangeLabel")}</button>
        <button type="button" role="menuitem" onclick={() => deleteQbFolder(folder)}>{qbWord("/Carbon/UI/Controls/ScrollEntries/DeleteFolder")}</button>
        <button type="button" role="menuitem" onclick={() => newFolder(folder.id)}>{qbWord("UI/Market/NewFolder")}</button>
        {#if buyDict.size > 0}
          <button type="button" role="menuitem" onclick={() => { qbMenuUp = false; void flow.openMultiBuy(buyDict).catch(() => {}); }}>{qbWord("UI/Market/MarketQuote/BuyAll")}</button>
        {/if}
      {:else if menuFor.kind === "type"}
        {@const entry = menuFor.entry}
        {@const typeID = Number(entry.label)}
        {@const offers = typeMenuOffers(typeID)}
        <button type="button" role="menuitem" onclick={() => editExtraText(entry)}>{qbWord(entry.extraText ? "UI/Market/Marketbase/EditAdditionalText" : "UI/Market/Marketbase/AddAdditionalText")}</button>
        <hr />
        <button type="button" role="menuitem" onclick={() => { qbMenuUp = false; changeQuickbar((quickbar) => removeType(quickbar, entry.parent, typeID)); }}>{qbWord("UI/Market/Remove")}</button>
        <hr />
        <button type="button" role="menuitem" onclick={() => { qbMenuUp = false; showInfo({ kind: "type", typeID }); }}>{qbWord("UI/Commands/ShowInfo")}</button>
        {#if offers.market}
          <button type="button" role="menuitem" onclick={() => { qbMenuUp = false; showMarketDetails(typeID); }}>{qbWord("UI/Inventory/ItemActions/ViewTypesMarketDetails")}</button>
        {/if}
        {#if offers.published}
          <button type="button" role="menuitem" onclick={() => { qbMenuUp = false; findInContracts(typeID); }}>{qbWord("UI/Inventory/ItemActions/FindInContracts")}</button>
          <button type="button" role="menuitem" onclick={() => { qbMenuUp = false; findInPersonalAssets(assetSearchTextForType(qbWord("UI/Inventory/AssetSearch/KeywordTypeExact"), typeName(typeID))); }}>{qbWord("UI/Inventory/ItemActions/FindPersonalAssets")}</button>
        {/if}
        {#if offers.compare}
          <button type="button" role="menuitem" onclick={() => { qbMenuUp = false; compareType(typeID); }}>{qbWord("UI/Compare/CompareButton")}</button>
        {/if}
      {:else}
        {@const typeID = menuFor.typeID}
        <button type="button" role="menuitem" onclick={() => void addToQuickbar([typeID])}>{qbWord("UI/Inventory/ItemActions/AddTypeToMarketQuickbar")}</button>
        <button type="button" role="menuitem" onclick={() => { qbMenuUp = false; showInfo({ kind: "type", typeID }); }}>{qbWord("UI/Commands/ShowInfo")}</button>
      {/if}
      {#if menuFor.kind !== "folder" && onOpenIndustry}
        {@const typeID = menuFor.kind === "type" ? Number(menuFor.entry.label) : menuFor.typeID}
        {@const categoryID = qbFacts.get(typeID)?.categoryID ?? groupFacts?.get(typeID)?.categoryID
          ?? (browseMenuCategory?.typeID === typeID ? browseMenuCategory.categoryID : null)}
        {#if isBlueprintCategory(categoryID)}
          <button type="button" role="menuitem" onclick={() => { qbMenuUp = false; viewInIndustry(typeID, categoryID); }}>{qbWord("UI/Industry/ViewInIndustry")}</button>
        {/if}
      {/if}
    </span>
  {/if}
  {#if qbNotice}
    <p class="note">{qbNotice}</p>
  {/if}
  <nav class="tabs qb-tabs">
    <button type="button" class:active={leftTab === "browse"} aria-pressed={leftTab === "browse"} onclick={() => (leftTab = "browse")}>{qbWord("UI/Market/Browse")}</button>
    <button type="button" class:active={leftTab === "quickbar"} aria-pressed={leftTab === "quickbar"} onclick={() => (leftTab = "quickbar")}>{qbWord("UI/Market/QuickBar")}</button>
  </nav>
  {#snippet qbLevel(parent: number, depth: number)}
    {@const kids = qbChildren(parent)}
    {#each kids.folders as folder (folder.id)}
      <details class="qb-folder" style:margin-left={`${depth}rem`} open={qbOpen[folder.id] === true} ontoggle={(event) => qbToggled(folder.id, event)}>
        <summary ondragover={overQuickbar} ondrop={(event) => dropOnQuickbar(event, folder.id)}
          oncontextmenu={(event) => openQbMenu({ kind: "folder", entry: folder }, event)}>{String(folder.label)}</summary>
        {#if qbOpen[folder.id] === true}
          {@render qbLevel(folder.id, 1)}
        {/if}
      </details>
    {/each}
    {#each kids.types as entry (entry.id)}
      {@const typeID = Number(entry.label)}
      <button type="button" class="pick-row qb-type" class:qb-unsold={qbUnsold(typeID)} style:margin-left={`${depth}rem`}
        title={qbUnsold(typeID) ? qbWord("UI/Market/Marketbase/NotAvailableOnMarket") : undefined}
        disabled={busy} onclick={() => qbClick(entry)} oncontextmenu={(event) => openQbMenu({ kind: "type", entry }, event)}
        draggable="true" ondragstart={(event) => dragMarketType(event, typeID, quickbarQuantity(entry.extraText) ?? 1)}>
        {@render marketIcon(typeID, typeName(typeID))}
        <span class="pick-main"><span class="pick-name">{qbTypeLabel(entry)}</span></span>
      </button>
    {/each}
  {/snippet}
  {#if leftTab === "quickbar"}
    <p class="controls qb-buttons">
      <button type="button" class="minor" title={qbWord("Tooltips/Market/MarketQuickbarNewFolder")} onclick={() => newFolder(0)}>{qbWord("UI/Market/NewFolder")}</button>
      <button type="button" class="minor" title={qbWord("Tooltips/Market/MarketQuickbarReset")} aria-label={qbWord("Tooltips/Market/MarketQuickbarReset")} onclick={resetQuickbar}>🗑</button>
    </p>
    <div class="qb-tree" role="group" aria-label={qbWord("UI/Market/QuickBar")}
      ondragover={overQuickbar} ondrop={(event) => dropOnQuickbar(event, 0)}>
      {#if $quickbar.entries.length === 0}
        <p class="empty">{qbWord("UI/Common/NothingFound")}</p>
      {:else}
        {@render qbLevel(0, 0)}
      {/if}
    </div>
  {:else}
  {#snippet marketItem(item: MarketTypeMatch)}
    <li>
      <button type="button" class="pick-row" aria-current={focusedBrowseType === item.typeID ? "true" : undefined}
        disabled={busy} onclick={() => chooseItem(item)} oncontextmenu={(event) => openQbMenu({ kind: "browse", typeID: item.typeID }, event)}
        draggable="true" ondragstart={(event) => dragMarketType(event, item.typeID)}>
        {@render marketIcon(item.typeID, item.name)}
        <span class="pick-main">
          <span class="pick-name">{item.name}</span>
          <span class="pick-meta">{item.groupName}</span>
        </span>
      </button>
    </li>
  {/snippet}
  {#snippet marketItems(items: readonly MarketTypeMatch[], searching: boolean)}
    {#each marketRows(items, searching) as row ("items" in row ? row.id : row.typeID)}
      {#if "items" in row}
        <li>
          <details class="mkt-variant-folder">
            <summary class="pick-row pick-group">
              <img class="mkt-expander" alt="" src="/client-res/ui/texture/shared/expanderdown.png" />
              <span class="pick-name">{row.metaGroupID === 4 ? qbWord("UI/Market/FactionAndStoryline") : row.name}</span>
            </summary>
            <ul class="market-picker">{#each row.items as item (item.typeID)}{@render marketItem(item)}{/each}</ul>
          </details>
        </li>
      {:else}
        {@render marketItem(row)}
      {/if}
    {/each}
  {/snippet}
  <nav class="market-crumbs" aria-label="Where you are in the market">
    <button type="button" class="crumb" disabled={busy || browsing} onclick={() => goToCrumb(-1)}>
      All items
    </button>
    {#each crumbs as crumb, index (crumb.marketGroupID)}
      <span class="crumb-sep" aria-hidden="true">›</span>
      <button
        type="button"
        class="crumb"
        disabled={busy || browsing}
        aria-current={index === crumbs.length - 1 ? "page" : undefined}
        onclick={() => goToCrumb(index)}
      >{crumb.name}</button>
    {/each}
  </nav>

  {#if searchActive}
    <!-- A search is showing: its results replace the branch, and the breadcrumb
         above is still the way back to browsing. -->
    <h3>Search results</h3>
    {#if matches.length}
      <ul class="market-picker">{@render marketItems(matches, true)}</ul>
    {:else}
      <p class="empty">{qbWord("UI/Common/NothingFound")}</p>
    {/if}
  {:else if browsing}
    <p class="note">Opening…</p>
  {:else}
    {#if (retail ? browseGroups : groups).length === 0 && (retail ? browseTypes : groupTypes).length === 0}
      <p class="empty">This part of the market holds nothing.</p>
    {/if}
    <ul class="market-picker" bind:this={browseItems}>
      {#each retail ? browseGroups : groups as node (node.marketGroupID)}
        <li>
          <button type="button" class="pick-row pick-group" disabled={busy} onclick={() => enterGroup(node)}>
            {#if retail}
              <!-- listgroup.ListGroup (a MarketListGroup row): the expander 16 at 4 (Shared/expanderDown.png, turned while
                   closed), the group's icon 16 at 22 (its iconID; eveicon.folder where it has none), the label 4 after -->
              <img class="mkt-expander" alt="" src="/client-res/ui/texture/shared/expanderdown.png" />
              <img class="mkt-group-icon" alt="" src={node.iconFile ? clientTexture(node.iconFile) : "/client-res/ui/texture/eveicon/system_icons/folder_16px.png"} />
            {/if}
            <span class="pick-main">
              <span class="pick-name">{node.name}</span>
            </span>
            <span class="pick-chevron" aria-hidden="true">›</span>
          </button>
        </li>
      {/each}
      {@render marketItems(retail ? browseTypes : groupTypes, false)}
    </ul>
    {#if groupTypesCapped}
      <!-- Never a silent slice: the panel says it capped so a player can narrow
           with the search box instead of believing they have seen everything. -->
      <p class="note">Only the first {groupTypes.length} items here are listed — search to narrow it.</p>
    {/if}
  {/if}
  {/if}
  {#if !$market.loaded}
    <p class="note">Loading the market…</p>
  {:else}
    <p class="note">
      Your ISK: <strong>{formatIsk($market.cashBalance)}</strong>.
      {#if !$market.ownOrdersError}
        {formatIsk(tiedUp.isk)} of it is tied up in buy orders.
      {/if}
    </p>
  {/if}
</section>

{#if retail}
  <!-- MarketBase's tab bar (32 high): the Details tab at the left (sr.tabs, UI/Common/Details); the ghost buttons at the
       right - Market Orders (OpenMarketOrders: our open orders here), and the page's own trades and tied-up views,
       which the client keeps in the wallet; then the window header's WalletBalance (the ISK icon, its button the
       wallet, and the balance, TextColor.SECONDARY). -->
  <section class="mkt-tabbar">
    {#if $market.loaded}<nav class="mkt-tabs">
      <button type="button" class:active={tab === "book"} data-ui-pointer={MARKET_POINTERS.details} title={qbWord("Tooltips/Market/MarketDetailsTab")} onclick={() => (tab = "book")}>{qbWord("UI/Common/Details")}</button>
      <button type="button" class:active={tab === "groups"} aria-pressed={tab === "groups"} title={qbWord("Tooltips/Market/MarketGroupsTab")}
        onclick={() => (tab = "groups")}>{qbWord("UI/Common/Groups")}</button>
    </nav>{/if}
    <span class="mkt-ghosts">
      {#if onToggleStore}
        <button type="button" class="mkt-ghost" title={qbWord("Tooltips/Neocom/Vgs_description")} onclick={onToggleStore}>{qbWord("UI/VirtualGoodsStore/VgsName")}</button>
      {/if}
      {#if $market.loaded}
      <button type="button" class="mkt-ghost" class:active={tab === "orders"} onclick={() => { if (onOpenOrders) onOpenOrders(); else tab = "orders"; }}>{qbWord("Tooltips/StationServices/MarketOrders")}</button>
      <button type="button" class="mkt-ghost" class:active={tab === "trades"} onclick={() => (tab = "trades")}>Your trades</button>
      <button type="button" class="mkt-ghost" class:active={tab === "escrow"} onclick={() => (tab = "escrow")}>What is tied up</button>
      {/if}
      <button type="button" class="mkt-ghost" title={qbWord("UI/Market/Multibuy_description")} onclick={() => openMultibuy()}
        ondragover={overMultibuy} ondrop={dropOnMultibuy}>{qbWord("UI/Market/Multibuy")}</button>
    </span>
    {#if $market.loaded}<span class="mkt-wallet">
      <img alt="ISK" src="/client-res/ui/texture/eveicon/category_icons/isk_16px.png" />
      <span>{$market.cashBalance === null || $market.cashBalance === undefined ? qbWord("UI/Market/WalletBalanceUnavailable") : formatIsk($market.cashBalance)}</span>
    </span>{/if}
</section>
{:else if $market.loaded}
  <section>
    <p class="controls">
      <button type="button" class:active={tab === "book"} onclick={() => (tab = "book")}>
        What is on sale
      </button>
      <button type="button" class:active={tab === "orders"} onclick={() => (tab = "orders")}>
        Your orders
      </button>
      <button type="button" class:active={tab === "trades"} onclick={() => (tab = "trades")}>
        Your trades
      </button>
      <button type="button" class:active={tab === "escrow"} onclick={() => (tab = "escrow")}>
        What is tied up
      </button>
    </p>
  </section>
{/if}

{#if tab === "groups"}
  <section class="mkt-group-page" aria-label={qbWord("UI/Common/Groups")}
    aria-busy={browsing || (currentGroupID !== 0 && groupAsks === null && !groupAsksError)}>
    <div class="mkt-group-filters">
      <label>Market scope
        <select value={groupScope} onchange={(event) => setGroupScope(event.currentTarget.value as MarketGroupScope)}>
          {#if groupDocked}<option value="station">{qbWord(scopeLabels.station)}</option>{/if}
          <option value="system">{qbWord(scopeLabels.system)}</option>
          <option value="region">{qbWord(scopeLabels.region)}</option>
        </select>
      </label>
      <label>
        <input type="checkbox" checked={showOnlyAvailable} onchange={(event) => setAvailability(event.currentTarget.checked)} />
        {qbWord("UI/Market/ShowOnlyAvailable")}
      </label>
    </div>
    {#if browsing}
      <p class="note" role="status">Loading group…</p>
    {:else if currentGroupID === 0}
      <p class="note">{qbWord("UI/Market/Marketbase/SelectGroupToBrowse")}</p>
    {:else if showOnlyAvailable && !groupAsks && !groupAsksError}
      <p class="note" role="status">Reading market availability…</p>
    {:else if !groupCards.length}
      <p class="note">{qbWord("UI/Market/Marketbase/NoItemsAvailable")}</p>
      {#if showOnlyAvailable && groupAsks}
        <p class="note">{qbWord("UI/Market/Marketbase/DisableShowOnlyAvailable")}</p>
      {/if}
    {:else}
      <h2>{crumbs.at(-1)?.name}</h2>
      {#if groupAsksError}<p class="note">Market prices could not be read.</p>{/if}
      {#each groupCards as item (item.typeID)}
        {@const fact = groupFacts?.get(item.typeID)}
        {@const description = fact?.descriptionID ? $words.templates[`#${fact.descriptionID}`] : null}
        {@const cardTraits = $traits.traits.get(item.typeID)}
        {@const ask = groupAsks?.asks.get(item.typeID)}
        {@const scope = groupAsks?.scope ?? groupScope}
        {@const skill = groupSkillStatus(item.typeID, fact?.categoryID)}
        {@const expertSystem = groupExpertStates.get(item.typeID)}
        {@const fittingNeeds = groupFittingNeeds(item.typeID)}
        <article class="mkt-group-card">
          {@render marketIcon(item.typeID, item.name, "lg")}
          <div>
            <h3>{item.name}
              <button type="button" class="mkt-info" aria-label={qbWord("UI/Commands/ShowInfo")}
                onclick={() => showInfo({ kind: "type", typeID: item.typeID })}>i</button>
            </h3>
            {#if item.typeID === 44992 && onBuyPlex}
              <button type="button" class="mkt-primary mkt-buy-plex" onclick={onBuyPlex}>{qbWord("UI/VirtualGoodsStore/Buttons/BuyPlex")}</button>
            {/if}
            {#if skill || fittingNeeds.length}
              <div class="mkt-group-requirements">
                {#if skill?.own}
                  <span class="mkt-group-skill-level" role="img" aria-label={`Skill level ${skill.own.level} of 5`}>
                    {#each LEVELS as level (level)}
                      <span class:trained={level <= skill.own.level} class:training={level === skill.own.level + 1 && skill.own.inTraining}></span>
                    {/each}
                  </span>
                {:else if skill?.frame}
                  {@const hint = qbWord(skill.label) || skill.fallback}
                  <button class="mkt-group-skill-icon" type="button" title={hint} aria-label={hint}
                    onclick={() => showInfo({ kind: "type", typeID: item.typeID }, { selectRequirements: true })}>
                    <img src={clientTexture(`res:/UI/Texture/Classes/Skills/${skill.frame}.png`)} alt="" />
                  </button>
                  {#if expertSystem}
                    {@const active = expertSystem === "active"}
                    {@const expertHint = qbWord(active ? "UI/ExpertSystem/AssociatedSystemActive" : "UI/ExpertSystem/AssociatedSystemAvailable")}
                    <button class="mkt-group-skill-icon mkt-group-expert-system" type="button" data-state={expertSystem}
                      title={expertHint} aria-label={expertHint} onclick={() => showInfo({ kind: "type", typeID: item.typeID }, { selectRequirements: true })}>
                      <img src={clientTexture(`res:/UI/Texture/classes/ExpertSystems/${active ? "badge" : "logo_inactive"}_24.png`)} alt="" />
                    </button>
                  {/if}
                {/if}
                {#each fittingNeeds as need (need.key)}
                  {@const hint = need.state ? qbWord(`UI/Market/Marketbase/${need.label}Requirement${need.state}`) : need.label === "Cpu" ? "CPU" : "Powergrid"}
                  <span class="mkt-group-resource" data-resource={need.key} data-state={need.state} title={hint}>
                    {#if need.state}
                      <img src={clientTexture(`res:/UI/Texture/Classes/Market/${need.icon}Requirement${need.state}.png`)} alt={hint} />
                    {:else}<span>{hint}</span>{/if}
                    <strong>{need.amount.toLocaleString(undefined, { maximumFractionDigits: 6 })}</strong>
                  </span>
                {/each}
              </div>
            {/if}
            {#if cardTraits}
              <ShipTraits {store} {flow} traits={cardTraits} unitNameIDs={$traits.unitNameIDs} />
            {:else if description}
              <p class="mkt-group-description">{plainText(description)}</p>
            {/if}
            {#if groupAsks}
              <p class="mkt-group-ask">
                <span>{qbWord("UI/Market/Marketbase/BestPriceIn", { place: qbWord(scope === "system" ? "UI/Common/LocationTypes/System" : scopeLabels[scope]) })}</span><br />
                <strong>{ask ? formatIsk(ask.price) : qbWord("UI/Market/Marketbase/NoneAvailable")}</strong>
                {#if ask}<br /><span class="mkt-group-availability">{groupAvailability(ask.quantity, ask.stationID)}</span>{/if}
              </p>
            {/if}
            <div class="mkt-group-actions">
              <button type="button" class="mkt-ghost" disabled={busy}
                onclick={() => chooseItem(item)}>{qbWord("UI/Market/Marketbase/CommandViewDetails")}</button>
              {#if fact?.categoryID != null && COMPARE_CATEGORIES.includes(fact.categoryID)}
                <button type="button" class="mkt-ghost" onclick={() => compareType(item.typeID)}>{qbWord("UI/Compare/CompareButton")}</button>
              {/if}
              <button type="button" class="mkt-primary" disabled={busy || (!groupAsks && !groupAsksError)}
                onclick={() => buyMarketType(item.typeID)}>
                {qbWord(ask ? "UI/Market/MarketQuote/CommandBuy" : "UI/Market/Marketbase/CommandPlaceBuyOrder")}
              </button>
              {#if onOpenIndustry && isBlueprintCategory(fact?.categoryID)}
                <button type="button" class="mkt-ghost" onclick={() => viewInIndustry(item.typeID, fact?.categoryID)}>{qbWord("UI/Industry/ViewInIndustry")}</button>
              {/if}
            </div>
          </div>
        </article>
      {/each}
    {/if}
  </section>
{/if}

{#if $market.loaded && tab === "book"}
  <section class={retail ? `mkt-details detail-${detailTab}` : undefined}>
    {#if retail}
      <!-- MarketBase.LoadDetails: the type's icon, group trace, caption and actions above the detail tabs. -->
      <div class="mkt-head">
        {#if $market.typeID !== null}
          <span class="mkt-head-icon">{#if $market.typeID != null}{@render marketIcon($market.typeID, chosenName || typeName($market.typeID), "lg")}{/if}</span>
        {/if}
        <div>
          {#if detailLocation && detailLocation.item.typeID === $market.typeID}
            <button type="button" class="mkt-group-trace" disabled={busy || browsing} onclick={() => void revealMarketGroup(true)}>
              {detailLocation.groups.map(group => group.name).join(" / ")} /
            </button>
          {/if}
          <div class="mkt-head-text">
            <span class="mkt-head-name">{$market.typeID === null ? qbWord("UI/Market/Marketbase/NoTypeSelected") : chosenName || typeName($market.typeID)}</span>
            {#if $market.typeID !== null}
              {@const shownTypeID = $market.typeID}
              <button type="button" class="mkt-info" aria-label={qbWord("UI/Commands/ShowInfo")} title={qbWord("UI/Commands/ShowInfo")} onclick={() => showInfo({ kind: "type", typeID: shownTypeID })}>i</button>
              {#if detailLocation?.item.typeID === shownTypeID}
                {@const hint = qbWord("UI/Market/Marketbase/FindInBrowseTab")}
                <button type="button" class="mkt-find-type" aria-label={hint} title={hint} data-ui-pointer={MARKET_POINTERS.findInBrowse}
                  disabled={busy || browsing} onclick={() => void revealMarketGroup(false)}>
                  <img src="/client-res/ui/texture/classes/mapview/focusicon.png" alt="" />
                </button>
              {/if}
            {/if}
          </div>
        </div>
      </div>
      <nav class="mkt-dtabs">
        <button type="button" class:active={detailTab === "marketdata"} aria-pressed={detailTab === "marketdata"} data-ui-pointer={MARKET_POINTERS.data}
          title={qbWord("Tooltips/Market/MarketDetailsData")} onclick={() => (detailTab = "marketdata")}>{qbWord("UI/Market/MarketData")}</button>
        <button type="button" class:active={detailTab === "pricehistory"} aria-pressed={detailTab === "pricehistory"} data-ui-pointer={MARKET_POINTERS.history}
          title={qbWord("Tooltips/Market/MarketDetailsHistory")} onclick={() => (detailTab = "pricehistory")}>{qbWord("UI/Market/Marketbase/PriceHistory")}</button>
      </nav>
    {/if}
    <h2 bind:this={bookHeading}>
      {#if $market.typeID === null}
        Pick an item
      {:else}
        {chosenName || typeName($market.typeID)}
      {/if}
    </h2>
    {#if $market.typeID === null}
      {#if !retail}<p class="note">Search for an item above to see who is buying and selling it.</p>{/if}
    {:else}
      {#if $market.bookError}
        <p class="error">This item's market could not be read: {$market.bookError}</p>
      {/if}
      <p class="note">
        Cheapest on sale: <strong>{formatIsk(best.bestSell)}</strong> ·
        Best price anyone is paying: <strong>{formatIsk(best.bestBuy)}</strong>.
        These are what is on offer right now — the server works out what a trade
        actually costs when you place an order.
      </p>
      <p class="controls">
        <label>
          Show orders
          <select bind:value={maxJumps}>
            <option value={-1}>Anywhere in the region</option>
            <option value={0}>In this system only</option>
            <option value={1}>Within 1 jump</option>
            <option value={5}>Within 5 jumps</option>
            <option value={10}>Within 10 jumps</option>
          </select>
        </label>
        <button type="button" disabled={busy} onclick={() => startDraft("buy")}>
          Offer to buy…
        </button>
        <button
          type="button"
          disabled={busy || sellableStacks.length === 0}
          onclick={() => startDraft("sell")}
        >
          Offer to sell…
        </button>
      </p>
    {/if}

      <!--
        R84 — THE BOOKS ARE LISTS, AND THE ROWS DO SOMETHING.

        They were six-column tables, so reading them in a market window meant
        scrolling sideways — the same failure the overview had (R82), and the
        same fix: price and quantity are what a trader reads, everything else is
        a muted line underneath that truncates.

        Each row is a button that carries its price into the order draft. The
        numbers you want were already on screen; typing them again by hand was
        the only way to use them.
      -->
      {#if retail}
        <!-- marketbase.MarketData: Sellers over Buyers (EveCaptionMedium heads), each an eveScroll of quote.py's columns -
             sellers Jumps, Quantity, Price, Location, Expires in (by price up); buyers Jumps, Quantity, Price, Location,
             Range, Min Volume, Expires in (by price down); a row's price carried into the order draft as before. -->
        <div class="mkt-quote" class:empty-book={$market.typeID === null}>
          <div data-ui-pointer={MARKET_POINTERS.sellers.list}>
          <h3 class="mkt-quote-cap">{qbWord("UI/Market/Marketbase/Sellers")}</h3>
          <div class="mkt-quote-scroll">
            {#if $market.typeID !== null}
            <table>
              <thead><tr>
                <th class="r" data-ui-pointer={MARKET_POINTERS.sellers.jumps} aria-sort={sellSort.key === "jumps" ? (sellSort.up ? "ascending" : "descending") : undefined}><button type="button" onclick={() => (sellSort = quoteHeader(sellSort, "jumps"))}>{qbWord("UI/Market/Marketbase/Jumps")}{sellSort.key === "jumps" ? (sellSort.up ? " ▲" : " ▼") : ""}</button></th><th class="r" data-ui-pointer={MARKET_POINTERS.sellers.qty} aria-sort={sellSort.key === "qty" ? (sellSort.up ? "ascending" : "descending") : undefined}><button type="button" onclick={() => (sellSort = quoteHeader(sellSort, "qty"))}>{qbWord("UI/Common/Quantity")}{sellSort.key === "qty" ? (sellSort.up ? " ▲" : " ▼") : ""}</button></th>
                <th class="r" data-ui-pointer={MARKET_POINTERS.sellers.price} aria-sort={sellSort.key === "price" ? (sellSort.up ? "ascending" : "descending") : undefined}><button type="button" onclick={() => (sellSort = quoteHeader(sellSort, "price"))}>{qbWord("UI/Market/Marketbase/Price")}{sellSort.key === "price" ? (sellSort.up ? " ▲" : " ▼") : ""}</button></th><th aria-sort={sellSort.key === "location" ? (sellSort.up ? "ascending" : "descending") : undefined}><button type="button" onclick={() => (sellSort = quoteHeader(sellSort, "location"))}>{qbWord("UI/Common/Location")}{sellSort.key === "location" ? (sellSort.up ? " ▲" : " ▼") : ""}</button></th><th aria-sort={sellSort.key === "expires" ? (sellSort.up ? "ascending" : "descending") : undefined}><button type="button" onclick={() => (sellSort = quoteHeader(sellSort, "expires"))}>{qbWord("UI/Market/Marketbase/ExpiresIn")}{sellSort.key === "expires" ? (sellSort.up ? " ▲" : " ▼") : ""}</button></th>
              </tr></thead>
              <tbody>
                {#each quoteSorted(sells, sellSort) as order (order.orderID)}
                  <tr title={`Use ${formatIsk(order.price)} as your buy price`} onclick={() => { if (!busy) useOrderPrice(order, "buy"); }}>
                    <td class="r">{quoteJumps(order)}</td><td class="r">{order.volumeRemaining.toLocaleString()}</td>
                    <td class="r price">{formatIsk(order.price)}</td><td>{stationName(order.stationID)}</td><td>{quoteExpires(order)}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
            {/if}
          </div>
          </div>
          <div data-ui-pointer={MARKET_POINTERS.buyers.list}>
          <h3 class="mkt-quote-cap">{qbWord("UI/Market/Marketbase/Buyers")}</h3>
          <div class="mkt-quote-scroll">
            {#if $market.typeID !== null}
            <table>
              <thead><tr>
                <th class="r" data-ui-pointer={MARKET_POINTERS.buyers.jumps} aria-sort={buySort.key === "jumps" ? (buySort.up ? "ascending" : "descending") : undefined}><button type="button" onclick={() => (buySort = quoteHeader(buySort, "jumps"))}>{qbWord("UI/Market/Marketbase/Jumps")}{buySort.key === "jumps" ? (buySort.up ? " ▲" : " ▼") : ""}</button></th><th class="r" data-ui-pointer={MARKET_POINTERS.buyers.qty} aria-sort={buySort.key === "qty" ? (buySort.up ? "ascending" : "descending") : undefined}><button type="button" onclick={() => (buySort = quoteHeader(buySort, "qty"))}>{qbWord("UI/Common/Quantity")}{buySort.key === "qty" ? (buySort.up ? " ▲" : " ▼") : ""}</button></th>
                <th class="r" data-ui-pointer={MARKET_POINTERS.buyers.price} aria-sort={buySort.key === "price" ? (buySort.up ? "ascending" : "descending") : undefined}><button type="button" onclick={() => (buySort = quoteHeader(buySort, "price"))}>{qbWord("UI/Market/Marketbase/Price")}{buySort.key === "price" ? (buySort.up ? " ▲" : " ▼") : ""}</button></th><th aria-sort={buySort.key === "location" ? (buySort.up ? "ascending" : "descending") : undefined}><button type="button" onclick={() => (buySort = quoteHeader(buySort, "location"))}>{qbWord("UI/Common/Location")}{buySort.key === "location" ? (buySort.up ? " ▲" : " ▼") : ""}</button></th><th aria-sort={buySort.key === "range" ? (buySort.up ? "ascending" : "descending") : undefined}><button type="button" onclick={() => (buySort = quoteHeader(buySort, "range"))}>{qbWord("UI/Common/Range")}{buySort.key === "range" ? (buySort.up ? " ▲" : " ▼") : ""}</button></th>
                <th class="r" aria-sort={buySort.key === "minvol" ? (buySort.up ? "ascending" : "descending") : undefined}><button type="button" onclick={() => (buySort = quoteHeader(buySort, "minvol"))}>{qbWord("UI/Market/MarketQuote/HeaderMinVolumn")}{buySort.key === "minvol" ? (buySort.up ? " ▲" : " ▼") : ""}</button></th><th aria-sort={buySort.key === "expires" ? (buySort.up ? "ascending" : "descending") : undefined}><button type="button" onclick={() => (buySort = quoteHeader(buySort, "expires"))}>{qbWord("UI/Market/Marketbase/ExpiresIn")}{buySort.key === "expires" ? (buySort.up ? " ▲" : " ▼") : ""}</button></th>
              </tr></thead>
              <tbody>
                {#each quoteSorted(buys, buySort) as order (order.orderID)}
                  <tr title={`Use ${formatIsk(order.price)} as your sell price`} onclick={() => { if (!busy) useOrderPrice(order, "sell"); }}>
                    <td class="r">{quoteJumps(order)}</td><td class="r">{order.volumeRemaining.toLocaleString()}</td>
                    <td class="r price">{formatIsk(order.price)}</td><td>{stationName(order.stationID)}</td><td>{quoteRange(order)}</td>
                    <td class="r">{Math.min(order.volumeRemaining, order.minimumVolume).toLocaleString()}</td><td>{quoteExpires(order)}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
            {/if}
          </div>
          </div>
          <!-- The Market Data footer exports the regional book, including rows outside the display filter. -->
            <div class="mkt-quote-buttons">
              <button type="button" class="mkt-primary" disabled={busy} onclick={placeBuyOrder}>
                <img alt="" src="/client-res/ui/texture/eveicon/category_icons/isk_16px.png" />{qbWord("UI/Market/Marketbase/CommandPlaceBuyOrder")}
              </button>
              <button type="button" class="mkt-ghost" onclick={() => findInContracts($market.typeID)}>{qbWord("UI/Inventory/ItemActions/FindInContracts")}</button>
              <button type="button" class="mkt-ghost mkt-export-book" disabled={busy}
                title={qbWord("Tooltips/Market/MarketDetailsExportFile")} onclick={() => { if ($market.typeID !== null) void exportBook($market.typeID); }}>
                {qbWord("UI/Market/Marketbase/ExportToFile")}
              </button>
            </div>
            {#if exportNote}<p class="note" role="status">{exportNote}</p>{/if}
        </div>
      {:else if $market.typeID !== null}
      <h3>On sale (you can buy these)</h3>
      {#if sells.length === 0}
        <p class="empty">Nobody is selling this here right now.</p>
      {:else}
        <ul class="market-book">
          {#each sells as order (order.orderID)}
            <li class="book-line">
              <button
                type="button"
                class="book-row"
                disabled={busy}
                title={`Use ${formatIsk(order.price)} as your buy price`}
                onclick={() => useOrderPrice(order, "buy")}
              >
                <span class="book-price">{formatIsk(order.price)}</span>
                <span class="book-main">
                  <span class="book-where">{stationName(order.stationID)}</span>
                  <span class="book-meta">
                    {systemName(order.solarSystemID)} · {orderDistance(order)}{order.minimumVolume >
                    1
                      ? ` · ${order.minimumVolume} minimum`
                      : ""}
                  </span>
                </span>
                <span class="book-qty">×{order.volumeRemaining}</span>
              </button>
              <!-- The order's Location (entries.py GetMenu, 111 to 123): its station's or structure's route entries. -->
              <PlaceRouteMenu {store} {flow} placeID={order.stationID} />
            </li>
          {/each}
        </ul>
      {/if}

      <h3>Wanted (you can sell to these)</h3>
      {#if buys.length === 0}
        <p class="empty">Nobody is buying this here right now.</p>
      {:else}
        <ul class="market-book">
          {#each buys as order (order.orderID)}
            <li class="book-line">
              <button
                type="button"
                class="book-row"
                disabled={busy}
                title={`Use ${formatIsk(order.price)} as your sell price`}
                onclick={() => useOrderPrice(order, "sell")}
              >
                <span class="book-price">{formatIsk(order.price)}</span>
                <span class="book-main">
                  <span class="book-where">{stationName(order.stationID)}</span>
                  <span class="book-meta">
                    {systemName(order.solarSystemID)} · {orderDistance(order)} · reaches {rangeLabel(
                      order.range,
                    )}
                  </span>
                </span>
                <span class="book-qty">×{order.volumeRemaining}</span>
              </button>
              <PlaceRouteMenu {store} {flow} placeID={order.stationID} />
            </li>
          {/each}
        </ul>
      {/if}

      {/if}

      {#if retail && $market.typeID === null}
        <div class="mkt-history empty-history"></div>
      {:else if $market.typeID !== null && $market.priceHistory.length > 0}
        <div class="mkt-history">
        {#if retail}
          <MarketPriceHistory rows={$market.priceHistory} word={(label, args = {}) => qbWord(label, args)} isk={(v) => formatIsk(v === null ? null : String(v))} />
        {:else}
        <h3>Price history</h3>
        <div class="table-wrap overflow-x-auto">
          <table class="guests reflow">
            <thead>
              <tr><th>Day</th><th class="num">Lowest</th><th class="num">Highest</th><th class="num">Average</th><th class="num">Traded</th></tr>
            </thead>
            <tbody>
              <!-- Keyed by its place: the history the game makes of its two halves can have a day twice. -->
              {#each $market.priceHistory as day, place (place)}
                <tr>
                  <td data-label="Day">{historyDayText(day.day)}</td>
                  <td class="num" data-label="Lowest">{formatIsk(day.low)}</td>
                  <td class="num" data-label="Highest">{formatIsk(day.high)}</td>
                  <td class="num" data-label="Average">{formatIsk(day.average)}</td>
                  <td class="num" data-label="Traded">{day.volume}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
        {/if}
        </div>
      {/if}
  </section>

  {#if draft !== null && $market.typeID !== null}
    <section class="bulk">
      <h2 bind:this={draftHeading}>
        {draft.side === "buy" ? "Offer to buy" : "Offer to sell"}
        {chosenName || typeName($market.typeID)}
      </h2>
      {#if !confirming}
        {#if draft.side === "sell"}
          <p class="controls">
            <label>
              Which of yours to sell
              <select bind:value={sellItemID}>
                {#each sellableStacks as stack (stack.itemID)}
                  <option value={stack.itemID}>
                    {typeName(stack.typeID)} — {stack.quantity} you are holding
                  </option>
                {/each}
              </select>
            </label>
          </p>
          {#if chosenStack === null}
            <p class="note">
              You are not holding any of this here, so there is nothing to sell.
            </p>
          {/if}
        {/if}
        <p class="controls">
          <label>
            Price for each one
            <input type="number" min="0.01" step="0.01" bind:value={draft.price} />
          </label>
          <label>
            How many
            <input type="number" min="1" step="1" bind:value={draft.quantity} />
          </label>
          <label data-ui-pointer={draft.side === "sell" ? MARKET_POINTERS.duration : undefined}>
            How long to leave it open
            <select bind:value={draft.durationDays}>
              {#each DURATION_CHOICES as choice (choice.days)}
                <option value={choice.days}>{choice.label}</option>
              {/each}
            </select>
          </label>
        </p>
        {#if draftPriceCheck && !draftPriceCheck.ok && draft.price !== ""}
          <p class="error">{draftPriceCheck.message}</p>
        {/if}
        {#if draftQuantityCheck && !draftQuantityCheck.ok && draft.quantity !== ""}
          <p class="error">{draftQuantityCheck.message}</p>
        {/if}
        {#if draft.side === "sell" && chosenStack !== null && Number(draft.quantity) > chosenStack.quantity}
          <p class="error">
            You only have {chosenStack.quantity} of these to sell.
          </p>
        {/if}
        <p class="controls">
          <button type="button" disabled={busy || !draftReady} onclick={() => (confirming = true)}>
            Check this order…
          </button>
          <button type="button" class="minor" disabled={busy} onclick={closeDraft}>
            Never mind
          </button>
        </p>
      {:else}
        <div class="table-wrap overflow-x-auto">
          <table class="guests reflow">
            <tbody>
              <tr>
                <th>Item</th>
                <td data-label="Item">
                  <span class="cell-item">
                    {#if $market.typeID != null}{@render marketIcon($market.typeID, chosenName || typeName($market.typeID))}{/if}
                    {chosenName || typeName($market.typeID)}
                  </span>
                </td>
              </tr>
              <tr>
                <th>Price for each one</th>
                <td class="num" data-label="Price for each one">
                  {formatIsk(draftPriceCheck?.price.toFixed(2) ?? null)}
                </td>
              </tr>
              <tr>
                <th>How many</th>
                <td class="num" data-label="How many">{draft.quantity}</td>
              </tr>
              <tr>
                <th>That comes to</th>
                <td class="num" data-label="That comes to">{formatIsk(draftValue)}</td>
              </tr>
              <tr>
                <th>{draftFeeWords.heading}</th>
                <td class="num" data-label={draftFeeWords.heading}>
                  {draftFeeWords.before}{formatIsk(draftFee?.amount ?? null)}
                </td>
              </tr>
              <tr>
                <th>Your ISK right now</th>
                <td class="num" data-label="Your ISK right now">{formatIsk($market.cashBalance)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        {#if draftFillsNow}
          <p class="note">
            An order that is filled right now, or not at all, pays no broker's fee. Once
            it goes through, the amount you were actually charged is shown here.
          </p>
        {:else if draftFee && !draftFee.estimated}
          <p class="note">
            The broker's fee above is worked out at {draftFeeBasis.rate}, {draftFeeWords.percent}%,
            {draftFeeBasis.madeOf}{draftFee.atMinimum ? "; this order is small enough that the smallest fee there is applies" : ""}.{draftFeeBasis.also}
            Once the order goes through, the amount you were actually charged is
            shown here.
          </p>
        {:else}
          <p class="note">
            The broker's fee above is an <strong>estimate</strong> worked out at the
            standard rate. Your trading skills and your standing with this station's
            owner change what you are really charged, and this app cannot see either
            of them. Once the order goes through, the amount you were actually
            charged is shown here.
          </p>
        {/if}
        <p class="controls">
          <button type="button" class="danger" disabled={busy} onclick={placeOrder}>
            {draft.side === "buy" ? "Yes, place this buy order" : "Yes, place this sell order"}
          </button>
          <button type="button" class="minor" disabled={busy} onclick={() => (confirming = false)}>
            Go back and change it
          </button>
        </p>
      {/if}
    </section>
  {/if}
{/if}
{/if}

{#snippet openOrderActions(order: MarketOwnOrderRow)}
  {@const editable = !corporationOrderPage || canEditOpenOrder(order)}
  <div class="row-actions">
    {#if editable && modifyingOrderID === order.orderID}
      <input
        type="number"
        min="0.01"
        step="0.01"
        bind:value={modifyPrice}
        aria-label="New price for each one"
      />
      {#if confirmingModify}
        <button
          type="button"
          class="danger"
          disabled={busy || modifyCheck?.ok !== true}
          onclick={() => applyModify(order)}
        >
          Yes, change the price
        </button>
        <button
          type="button"
          class="minor"
          disabled={busy}
          onclick={() => (confirmingModify = false)}
        >
          Go back
        </button>
      {:else}
        <button
          type="button"
          disabled={busy || modifyCheck?.ok !== true}
          onclick={() => (confirmingModify = true)}
        >
          Check this change…
        </button>
        <button type="button" class="minor" disabled={busy} onclick={closeModify}>
          Never mind
        </button>
      {/if}
    {:else if editable && cancellingOrderID === order.orderID}
      <button
        type="button"
        class="danger"
        disabled={busy}
        onclick={() => cancelOrder(order)}
      >
        Yes, take this order down
      </button>
      <button
        type="button"
        class="minor"
        disabled={busy}
        onclick={() => (cancellingOrderID = null)}
      >
        Leave it up
      </button>
    {:else if editable}
      <button
        type="button"
        class="minor"
        disabled={busy}
        onclick={() => startModify(order)}
      >
        {corporationOrderPage ? qbWord("UI/Market/Orders/ModifyOrder") || "Modify Order" : "Change the price…"}
      </button>
      <button
        type="button"
        class="minor"
        disabled={busy}
        onclick={() => (cancellingOrderID = order.orderID)}
      >
        {corporationOrderPage ? qbWord("UI/Market/Orders/CancelOrder") || "Cancel Order" : "Take it down…"}
      </button>
    {/if}
    {#if corporationOrderPage}
      <button type="button" class="minor" onclick={() => showMarketDetails(order.typeID)}>{qbWord("UI/Inventory/ItemActions/ViewTypesMarketDetails") || "View Market Details"}</button>
      <button type="button" class="minor" onclick={() => showInfo({kind: "type", typeID: order.typeID})}>{qbWord("UI/Commands/ShowInfo") || "Show Info"}</button>
    {/if}
  </div>
{/snippet}

{#snippet activeOrderList(side: MarketSide, rows: readonly MarketOwnOrderRow[], columns: readonly OrderColumn[])}
  {@const controls = activeOrderControls[side]}
  {@const shown = visibleOrderColumns(side, columns)}
  {@const widths = orderLayout[side].widths}
  {@const primary = orderLayout[side].primary}
  {@const sort = controls.sort && shown.includes(controls.sort.key) ? controls.sort : primary && shown.includes(primary) ? { key: primary, up: true } : null}
  {@const visible = orderList(rows, controls.filter, sort)}
  {@const title = side === "sell" ? qbWord("UI/Market/Orders/Selling") || "Selling" : qbWord("UI/Market/Orders/Buying") || "Buying"}
  {@const filterLabel = qbWord("UI/Market/Orders/FilterTypes") || "Filter on Type"}
  <section class="active-order-list" data-order-side={side} aria-label={title}>
    <div class="active-order-tools">
      <h3>{title}</h3>
      <input
        type="search"
        aria-label={`${title} · ${filterLabel}`}
        placeholder={filterLabel}
        bind:value={controls.filter}
      />
    </div>
    <div class="table-wrap">
      <table class="guests active-order-table" class:sized={shown.some(key => widths[key] != null)}>
        <thead>
          <tr>
            {#each shown as key (key)}
              {@const direction = sort?.key === key ? (sort.up ? "ascending" : "descending") : undefined}
              <th scope="col" aria-sort={direction} class:num={key === "price" || key === "quantity" || key === "minimum"}
                class:order-sized={widths[key] != null} style:--order-column-width={widths[key] == null ? null : `${widths[key]}px`}
                oncontextmenu={(event) => {
                  event.preventDefault();
                  orderHeaderMenu(side, key, columns, event.clientX, event.clientY);
                }}>
                <button
                  type="button"
                  class="order-header-label"
                  onclick={() => (controls.sort = { key, up: direction !== "ascending" })}
                  ondblclick={(event) => fitOrderColumn(side, key, event.currentTarget.closest("th"))}
                  onkeydown={(event) => {
                    if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
                    event.preventDefault();
                    const bounds = event.currentTarget.getBoundingClientRect();
                    orderHeaderMenu(side, key, columns, bounds.left, bounds.bottom);
                  }}
                >
                  {orderColumnLabel(key)}{direction ? (direction === "ascending" ? " ▲" : " ▼") : ""}
                </button>
                <button type="button" class="scaler order-column-scaler"
                  aria-label={`Resize ${orderColumnLabel(key)} column`}
                  onpointerdown={(event) => resizeOrderColumn(side, key, event)}
                  onkeydown={(event) => keyOrderColumn(side, key, event)}
                  onclick={(event) => { if (event.detail === 0) fitOrderColumn(side, key, event.currentTarget.closest("th")); }}
                  ondblclick={(event) => fitOrderColumn(side, key, event.currentTarget.closest("th"))}></button>
              </th>
            {/each}
            <th scope="col">Action</th>
          </tr>
        </thead>
        <tbody>
          {#each visible as order (order.orderID)}
            <tr
              data-open-order={order.orderID}
              data-corporation-order={corporationOrderPage ? order.orderID : undefined}
              tabindex="0"
              draggable="true"
              ondragstart={(event) => dragOpenOrder(event, order.typeID)}
              oncontextmenu={(event) => {
                event.preventDefault();
                void openOrderRowMenu(order, event.currentTarget, event.clientX, event.clientY);
              }}
              ondblclick={(event) => {
                if (event.target instanceof Element && !event.target.closest("button, input")) showMarketDetails(order.typeID);
              }}
              onkeydown={(event) => {
                if (event.target !== event.currentTarget) return;
                if (event.key === "Enter") {
                  event.preventDefault();
                  showMarketDetails(order.typeID);
                } else if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
                  event.preventDefault();
                  const bounds = event.currentTarget.getBoundingClientRect();
                  void openOrderRowMenu(order, event.currentTarget, bounds.left, bounds.bottom);
                }
              }}
            >
              {#each shown as key (key)}
                {@const value = orderCell(order, key)}
                <td class:num={key === "price" || key === "quantity" || key === "minimum"}
                  class:order-sized={widths[key] != null} style:--order-column-width={widths[key] == null ? null : `${widths[key]}px`}>
                  <div class="order-cell">
                    {#if key === "type"}
                      <span class="cell-item">{@render marketIcon(order.typeID, value)}{value}</span>
                    {:else}
                      {value}
                      {#if key === "station" && order.stationID}
                        <PlaceRouteMenu {store} {flow} placeID={order.stationID} />
                      {/if}
                    {/if}
                  </div>
                </td>
              {/each}
              <td>{@render openOrderActions(order)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    {#if !visible.length}
      <p class="empty">{rows.length ? qbWord("UI/Market/Marketbase/NoOrdersMatched") || "No Orders Found Matching Your Search Criteria" : qbWord("UI/Market/Orders/NoOrdersFound") || "No orders found"}</p>
    {/if}
  </section>
{/snippet}

{#if ordersOnly ? corporationOrderPage || ordersReady && orderPage === "orders" : $market.loaded && tab === "orders"}
  <section class:active-order-panel={ordersOnly}>
    {#if !ordersOnly}<h2>Orders you have open</h2>{/if}
    {#if openOrdersError}
      <p class="error">{corporationOrderPage ? openOrdersError : `Your orders could not be read: ${openOrdersError}`}</p>
    {/if}
    {#if corporationOrderPage && (corporateOrders === null || readCorporationID !== corporationID)}
      <p role="status">Reading corporation orders…</p>
    {:else if ordersOnly}
      {#if !openOrdersError}
        <div class="active-order-panes" style:grid-template-rows={`minmax(0, ${orderLayout.split}fr) 10px minmax(0, ${1 - orderLayout.split}fr)`}>
          {@render activeOrderList("sell", displayedSellOrders, [...sellOrderColumns, ...corporateOrderColumns])}
          <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (A movable splitter is focusable.) -->
          <div class="active-order-divider" role="separator" tabindex="0" aria-label="Buying and selling divider"
            aria-orientation="horizontal" aria-valuemin="25" aria-valuemax="75" aria-valuenow={Math.round(orderLayout.split * 100)}
            onpointerdown={dragOrderDivider} onkeydown={keyOrderDivider}></div>
          {@render activeOrderList("buy", displayedBuyOrders, [...buyOrderColumns, ...corporateOrderColumns])}
        </div>
      {/if}
    {:else if openOrders.length === 0}
      {#if !openOrdersError}<p class="empty">You have no orders open right now.</p>{/if}
    {:else}
      <div class="table-wrap overflow-x-auto">
        <table class="guests reflow">
          <thead>
            <tr>
              <th>Item</th>
              <th>Buying or selling</th>
              <th class="num">Price each</th>
              <th class="num">Left</th>
              <th>Where</th>
              <th class="num">Tied up</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {#each openOrders as order (order.orderID)}
              <tr>
                <td data-label="Item">
                  <span class="cell-item">
                    {@render marketIcon(order.typeID, typeName(order.typeID))}
                    {typeName(order.typeID)}
                  </span>
                </td>
                <td data-label="Buying or selling">
                  {order.side === "buy" ? "Buying" : "Selling"}
                </td>
                <td class="num" data-label="Price each">{formatIsk(order.price)}</td>
                <td class="num" data-label="Left">{order.volumeRemaining} of {order.volumeEntered}</td>
                <td data-label="Where">{stationName(order.stationID)} <PlaceRouteMenu {store} {flow} placeID={order.stationID} /></td>
                <td class="num" data-label="Tied up">
                  {order.side === "buy" ? formatIsk(order.escrow) : "—"}
                </td>
                <td data-label="Action">{@render openOrderActions(order)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
    {#if modifyingOrderID !== null && confirmingModify}
      <p class="note">
        Changing the price of an order costs a fee, and on a buy order it also
        changes how much ISK is tied up. The exact amount is worked out by the
        server, and what you were actually charged is shown once it goes
        through.
      </p>
    {/if}
    {#if cancellingOrderID !== null}
      <p class="note">
        {cancellingSide === "sell"
          ? corporationOrderPage ? "Taking a sell order down returns the goods it still holds." : "Taking a sell order down puts the goods it still holds back in your hangar at its station."
          : "Taking a buy order down returns the ISK it had tied up."}
        The fee you paid to place it is not returned.
      </p>
    {/if}
  </section>

{/if}

{#if orderBookmark}
  <BookmarkWindow {store} {flow} place={orderBookmark} onDone={() => orderBookmark = null} />
{/if}
{#if orderHomeStationID !== null}
  {#key orderHomeStationID}
    <HomeStationPanel {store} {flow} targetStationID={orderHomeStationID} onClose={() => orderHomeStationID = null} />
  {/key}
{/if}
{#if orderNaming !== null}
  {@const held = orderNaming}
  {#key held.structureID}
    <NamePopup caption={qbWord(orderMenuWords.nameCaption[0]) || orderMenuWords.nameCaption[1]}
      label={qbWord(orderMenuWords.nameLabel[0]) || orderMenuWords.nameLabel[1]}
      value={held.value} prefix={held.prefix} maxLength={32 + held.prefix.length}
      refusal={null} okWord={qbWord("UI/Common/Buttons/OK")} cancelWord={qbWord("UI/Common/Buttons/Cancel")}
      onok={(text) => {
        // _SetStructureName._CheckLen: at least MIN_STRUCTURE_NAME_LEN (3) after the prefix, refused with CharNameTooShort
        if (text.length - held.prefix.length < 3) {
          flow.sayDialog("CharNameTooShort", { type: "dict", entries: [] }, "The name is too short.");
          return;
        }
        const structureID = held.structureID;
        orderNaming = null;
        runOrderLocationAction(async () => { await flow.renameStructure(structureID, text); });
      }}
      oncancel={() => (orderNaming = null)} />
  {/key}
{/if}

{#if ordersOnly ? ordersReady && orderPage === "history" : $market.loaded && tab === "orders" && $market.orderHistory.length > 0}
    <section>
      <h2>Orders that have finished</h2>
      {#if ordersOnly && $market.ownOrdersError}
        <p class="error">Your order history could not be read: {$market.ownOrdersError}</p>
      {:else if $market.orderHistory.length === 0}
        <p class="empty">You have no orders in your history.</p>
      {:else}
      <div class="table-wrap overflow-x-auto">
        <table class="guests reflow">
          <thead>
            <tr>
              <th>Item</th>
              <th>Buying or selling</th>
              <th class="num">Price each</th>
              <th>Where</th>
              <th>What happened</th>
              <th>Placed</th>
            </tr>
          </thead>
          <tbody>
            {#each $market.orderHistory as order (order.orderID)}
              <tr>
                <td data-label="Item">
                  <span class="cell-item">
                    {@render marketIcon(order.typeID, typeName(order.typeID))}
                    {typeName(order.typeID)}
                  </span>
                </td>
                <td data-label="Buying or selling">
                  {order.side === "buy" ? "Buying" : "Selling"}
                </td>
                <td class="num" data-label="Price each">{formatIsk(order.price)}</td>
                <td data-label="Where">{stationName(order.stationID)}</td>
                <td data-label="What happened">{FILL_STATE_LABELS[order.state]}</td>
                <td data-label="Placed">{dateText(order.issuedAt)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      {/if}
    </section>
{/if}

{#if !ordersOnly && $market.loaded && tab === "trades"}
  <section>
    <h2>Trades you have made</h2>
    {#if $trades.error}
      <p class="error">Your trades could not be read: {$trades.error}</p>
    {/if}
    {#if !$trades.loaded}
      <p class="empty">Reading your trades…</p>
    {:else if $trades.transactions.length === 0}
      <p class="empty">You have not traded anything yet.</p>
    {:else}
      <div class="table-wrap overflow-x-auto">
        <table class="guests reflow">
          <thead>
            <tr>
              <th>Item</th>
              <th>Bought or sold</th>
              <th class="num">How many</th>
              <th class="num">Price each</th>
              <th>Where</th>
              <th>When</th>
            </tr>
          </thead>
          <tbody>
            {#each $trades.transactions as trade (trade.transactionID)}
              <tr>
                <td data-label="Item">
                  <span class="cell-item">
                    {@render marketIcon(trade.typeID, typeName(trade.typeID))}
                    {typeName(trade.typeID)}
                  </span>
                </td>
                <td data-label="Bought or sold">
                  {trade.isBuyTransaction ? "You bought" : "You sold"}
                </td>
                <td class="num" data-label="How many">{trade.quantity}</td>
                <td class="num" data-label="Price each">{formatIsk(String(trade.price))}</td>
                <td data-label="Where">{stationName(trade.stationID)}</td>
                <td data-label="When">{dateText(trade.transactionDate)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </section>
{/if}

{#if !ordersOnly && $market.loaded && tab === "escrow"}
  <section>
    <h2>What your orders have tied up</h2>
    {#if $market.ownOrdersError}
      <p class="note">This could not be read right now.</p>
    {:else}
      <div class="table-wrap overflow-x-auto">
        <table class="guests reflow">
          <tbody>
            <tr>
              <th>ISK held for your buy orders</th>
              <td class="num" data-label="ISK held for your buy orders">
                {formatIsk(tiedUp.isk)}
              </td>
            </tr>
            <tr>
              <th>Goods held for your sell orders</th>
              <td class="num" data-label="Goods held for your sell orders">
                {tiedUp.items}
              </td>
            </tr>
            <tr>
              <th>ISK you can still spend</th>
              <td class="num" data-label="ISK you can still spend">{formatIsk($market.cashBalance)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="note">
        When you offer to buy something, the ISK is set aside straight away and
        held until the order is filled or you take it down. Goods you have
        offered for sale are held the same way.
      </p>
    {/if}
  </section>
{/if}

</div>

<style>
  .mkt-group-page { padding: 8px 12px; }
  .mkt-group-filters { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 16px; margin-bottom: 12px; }
  .mkt-group-filters label { display: inline-flex; align-items: center; gap: 6px; }
  .mkt-group-page h2, .mkt-group-card h3 { margin: 0 0 6px; }
  .mkt-group-card { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 12px;
    padding: 12px 0; border-bottom: 1px solid rgba(255, 255, 255, 0.12); }
  .mkt-group-card p { margin: 0 0 8px; white-space: pre-line; }
  .mkt-buy-plex { margin-bottom: 6px; }
  .mkt-group-requirements { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 4px; margin-bottom: 6px; }
  .mkt-group-skill-icon { padding: 0; width: 24px; height: 24px; background: transparent; border: 0; cursor: pointer; }
  .mkt-group-requirements img { display: block; width: 24px; height: 24px; }
  .mkt-group-resource { min-width: 28px; display: grid; justify-items: center; gap: 2px; font-size: 11px; }
  .mkt-group-skill-level { display: inline-flex; align-items: center; gap: 2px; height: 24px; }
  .mkt-group-skill-level span { width: 7px; height: 8px; border: 1px solid #778991; }
  .mkt-group-skill-level span.trained { background: #c3d8de; }
  .mkt-group-skill-level span.training { background: #719da8; }
  .mkt-group-actions { display: flex; flex-wrap: wrap; gap: 6px; }
  .mkt-order-controls { display: flex; flex-wrap: wrap; gap: 4px; padding-bottom: 8px; }
  .mkt-order-controls button[aria-pressed="true"] { box-shadow: inset 0 -2px 0 #b8c0c1; }
  .market-layout.orders-only { display: flex; flex-direction: column; height: 100%; }
  .active-order-panel { flex: 1; display: flex; flex-direction: column; min-height: 0; }
  .active-order-panes { flex: 1; display: grid; min-height: 148px; min-width: 0; }
  .active-order-list { display: flex; flex-direction: column; min-height: 0; min-width: 0; overflow: hidden; }
  .active-order-list .table-wrap { min-height: 0; overflow: auto; }
  .active-order-divider { display: grid; align-items: center; cursor: row-resize; touch-action: none; outline-offset: -1px; }
  .active-order-divider::before { content: ""; display: block; height: 1px; background: var(--color-line); }
  .active-order-divider:hover::before, .active-order-divider:focus-visible::before { background: var(--color-text-muted); }
  .active-order-tools { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .active-order-tools h3 { margin: 0; }
  .active-order-tools input { width: min(150px, 60%); }
  .active-order-table.sized { width: max-content; }
  .active-order-table th { position: relative; white-space: nowrap; }
  .active-order-table .order-header-label { border: 0; background: transparent; padding: 3px 0; font: inherit; color: inherit; }
  .active-order-table .order-sized { width: var(--order-column-width); min-width: var(--order-column-width); max-width: var(--order-column-width); }
  .order-sized .order-header-label, .order-sized .order-cell {
    max-width: max(0px, calc(var(--order-column-width) - 0.7rem));
    overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
  }
  .active-order-table .order-column-scaler {
    position: absolute; top: 0; bottom: 0; right: 0; width: 8px; min-width: 0;
    border: 0; padding: 0; background: transparent; cursor: col-resize; touch-action: none;
  }
  .order-column-scaler::after { content: ""; position: absolute; inset: 4px 3px; border-right: 1px solid var(--color-line); }
  .order-column-scaler:hover::after, .order-column-scaler:focus-visible::after { border-color: var(--color-line-strong); }
  .active-order-table td.num { white-space: nowrap; }
  .mkt-variant-folder summary { cursor: pointer; }
  .mkt-variant-folder > ul { margin-left: 16px; }
  .mkt-variant-folder[open] > summary .mkt-expander { transform: none; }
  /* The quickbar (QuickbarItem.Load fades a type the market does not sell), its question and its folders. */
  .qb-type.qb-unsold { opacity: 0.5; }
  .qb-question { border: 1px solid rgba(255, 255, 255, 0.15); padding: 0.5rem 0.75rem; margin: 0.5rem 0; }
  .qb-folder > summary { cursor: pointer; padding: 0.25rem 0; }
  .qb-tree { display: flex; flex-direction: column; min-height: 1.5rem; }
</style>
