<script lang="ts">
  // CreateContractWnd presents the issuer and availability, item selection, terms and confirmation.
  import { onDestroy } from "svelte";
  import { savedContractValue, saveContractValue } from "./contractPreferences.ts";
  import { CHARACTER_DRAG_MIME, droppedCharacter } from "./characterDrag.ts";
  import { decodeDrag, decodeMarketItemDrag, DRAG_MIME, MARKET_ITEM_DRAG_MIME } from "./dragDrop.ts";
  import { LINK_DRAG_TYPE } from "../bridge/skillPlanLink.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { formatTemplate, LIST_DELIMITER, plainText, type TemplateArguments } from "../bridge/clientWords.ts";
  import { isNpcCorporation } from "../bridge/ownerInfo.ts";
  import { canListContractDeliveries, CONTRACT_DELIVERIES, contractLimit, inContractDivision, managesContracts } from "../bridge/contractOffice.ts";
  import { corpDivisionFlag } from "../bridge/inventoryWrites.ts";
  import { formatNumeric } from "../bridge/pyNumbers.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import { typeIconUrl } from "./typeIcons.ts";
  import { resolvedName } from "../store/names.ts";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import { showInfo } from "./showInfo.ts";
  import type { InfoSubject } from "../bridge/infoWindow.ts";
  import { isCharacterOwner } from "../bridge/ownerInfo.ts";
  import { isCorporationOwner } from "../bridge/mail.ts";
  import { typeCompareTarget } from "./typeCompare.ts";
  import { showMarketDetails } from "./marketDetails.ts";
  import { findInPersonalAssets } from "./assetsSearch.ts";
  import { findInContracts } from "./contractsSearch.ts";
  import { assetSearchTextForType } from "../bridge/assetSearch.ts";
  import { SHIP_TRAIT_FALLBACKS, SHIP_TRAIT_LABELS, shipTraitLines } from "../bridge/shipTraitLines.ts";
  import { COMPARE_CATEGORIES } from "../bridge/dogmaAttributeGroups.ts";
  import { createContractIcon, markCreateWindowOpen, takeContractCopy, takeContractItems, type ContractCopy } from "./contractCopy.ts";
  import { availableShipContracts, shipContractRefusal } from "../bridge/contractShips.ts";

  let { store, flow, onClose, openIndustry, showCreated }: { store: ClientStore; flow: AppFlow; onClose?: () => void; openIndustry?: () => void; showCreated?: () => void } = $props();
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // svelte-ignore state_referenced_locally
  const station = store.station;
  // svelte-ignore state_referenced_locally
  const pilotSkills = store.skills;
  // svelte-ignore state_referenced_locally
  const names = store.names;
  // svelte-ignore state_referenced_locally
  const flight = store.flight;

  const WORD = {
    pageOfTotal: "UI/Contracts/ContractsService/PageOfTotal", selectType: "UI/Contracts/ContractsWindow/SelectContractType",
    pickItems: "UI/Contracts/ContractsWindow/PickItems", selectOptions: "UI/Contracts/ContractsWindow/SelectOptions", confirm: "UI/Common/Confirm",
    contractType: "UI/Contracts/ContractType", auction: "UI/Contracts/Auction", courier: "UI/Contracts/ContractsWindow/Courier",
    itemExchange: "UI/Contracts/ContractsWindow/ItemExchange", availability: "UI/Contracts/ContractsWindow/Availability",
    public: "UI/Generic/Public", private: "UI/Generic/Private", name: "UI/Contracts/ContractsService/IndentedName", searchBy: "UI/Common/SearchBy",
    myCorp: "UI/Contracts/ContractsWindow/MyCorporation", myAlliance: "UI/Contracts/ContractsWindow/MyAlliance",
    onBehalf: "UI/Contracts/ContractsService/OnBehalfOfCorp", none: "UI/Common/None",
    selectDivision: "UI/Contracts/ContractsWindow/SelectDivision", deliveries: "UI/Contracts/ContractsWindow/Deliveries",
    pickDivision: "UI/Contracts/ContractEntry/SelectStationDivision",
    assembled: "UI/Contracts/ContractsWindow/AssembledShips", assembledHint: "UI/Contracts/FittedShipsHint",
    selectShips: "UI/Contracts/ContractsWindow/ItemExchangeSelectShips", noShips: "UI/Contracts/ContractsWindow/NoShipFound",
    shipOptions: "UI/Contracts/ContractsWindow/AssembledShipOptionText", perContract: "UI/Contracts/ContractsWindow/PerContract",
    numContracts: "UI/Contracts/ContractsWindow/NumberOfContracts", contentCount: "UI/Contracts/ContractsWindow/ContainsItemsPostText",
    unknown: "UI/Contracts/ContractsService/OutstandingContractsUnknown", display: "UI/Contracts/ContractsService/OutstandingContractsDisplay",
    cancel: "UI/Common/Cancel", previous: "UI/Common/Previous", next: "/Carbon/UI/Common/Next",
    privateAuction: "UI/Contracts/ContractsService/UserErrorCannotCreatePrivateAuction",
    nameAndState: "UI/Contracts/ContractsService/UserErrorPrivateNameAndStateDontMatch",
    noAlliance: "UI/CapitalNavigation/CapitalNavigationWindow/CorporationNotInAllianceMessage",
    maxReached: "UI/Contracts/ContractsService/UserErrorMaxContractsReached", increaseSkill: "UI/Contracts/ContractsService/IncreaseSkillInfo",
    noneFound: "UI/Search/NoGroupFoundWith", manyFound: "UI/Search/ManyGroupsFoundWith", selection: "UI/Search/GenericSelection",
    owner: "UI/Common/Owner", owners: "UI/Common/Owners",
    selectStation: "UI/Contracts/ContractsWindow/SelectStationToGetItems", itemsInStation: "UI/Contracts/ContractsService/ItemsInStation",
    numberOfWithVolume: "UI/Contracts/ContractsService/NumberOfWithVolume", type: "UI/Common/Type", qty: "UI/Inventory/ItemQuantityShort",
    volume: "UI/Common/Volume", details: "UI/Common/Details", noItems: "UI/Contracts/ContractsWindow/NoItemsFound",
    gettingItems: "UI/Contracts/ContractsWindow/GettingItems", pickStation: "UI/Search/SelectStation",
    selectAll: "UI/Common/SelectAll", deselectAll: "UI/Common/DeselectAll",
    selectStart: "UI/Contracts/ContractsService/UserErrorSelectStartingPointForContract",
    selectItems: "UI/Contracts/ContractsService/UserErrorSelectItemsForContract",
    iWillPay: "UI/Contracts/ContractEntry/IWillPay", iWillReceive: "UI/Contracts/ContractEntry/IWillRecieve",
    expiration: "UI/Contracts/ContractsWindow/Expiration", description: "UI/Contracts/ContractEntry/DescriptionOptional",
    alsoRequest: "UI/Contracts/ContractsWindow/AlsoReqItemsFromBuyer", estPrice: "UI/Contracts/ContractsWindow/EstPrice",
    startingBid: "UI/Contracts/ContractsWindow/StartingBid", buyoutOptional: "UI/Contracts/ContractsWindow/BuyoutPriceOptional",
    auctionTime: "UI/Contracts/ContractsWindow/AuctionTime", quantityDays: "UI/Contracts/ContractsService/QuantityDays",
    quantityWeeks: "UI/Contracts/ContractsService/QuantityWeeks",
    titleTooLong: "UI/Contracts/ContractsService/UserErrorContractTitleTooLong",
    minimumBid: "UI/Contracts/ContractsWindow/ErrorMinimumBidTooLow",
    bidOverBuyout: "UI/Contracts/ContractsService/UserErrorCannotSpecifyBidOverBuyout",
    giveAndReceive: "UI/Contracts/ContractsService/UserErrorCannotGiveAndReceiveISK",
    requestNotMet: "UI/Contracts/ContractsService/UserErrorExchangeContractRequestNotMet",
    oneSided: "UI/Contracts/ContractsService/UserErrorCannotCreateOneSidedExchangeContract",
    finish: "UI/Contracts/ContractsWindow/Finish", descriptionRow: "UI/Contracts/ContractsWindow/Description", noneParen: "UI/Contracts/ContractEntry/NoneParen",
    regionName: "UI/Contracts/ContractsService/RegionName", location: "UI/Contracts/ContractsWindow/Location",
    timeLeft: "UI/Contracts/ContractsService/TimeLeftWithoutCaption", salesTax: "UI/Contracts/ContractsWindow/SalesTax",
    brokersFee: "UI/Contracts/ContractsWindow/BrokersFee", deposit: "UI/Contracts/ContractsWindow/Deposit",
    iskPercent: "UI/Contracts/ContractsService/ISKFollowedByPercent", iskMinimum: "UI/Contracts/ContractsService/ISKMinimumQuantity",
    percentOfSales: "UI/Contracts/ContractsService/PercentOfSalesPriceAtTax", buyoutPrice: "UI/Contracts/ContractsWindow/BuyoutPrice",
    itemsForSale: "UI/Contracts/ContractEntry/ItemsForSale", itemsRequired: "UI/Contracts/ContractEntry/ItemsRequired",
    nameXQuantity: "UI/Contracts/ContractsService/NameXQuantity", nameXQuantityChild: "UI/Contracts/ContractsService/NameXQuantityChild",typeExchange: "UI/Contracts/ContractsWindow/ItemExchange",
    typeAuction: "UI/Contracts/ContractsWindow/Auction", typeCourier: "UI/Contracts/ContractsWindow/Courier",
    thousands: "UI/Contracts/Util/AmountInThousandsDetailed", millions: "UI/Contracts/Util/AmountInMillionDetailed",
    billions: "UI/Contracts/Util/AmountInBillionsDetailed", trillions: "UI/Contracts/Util/AmountInTrillionsDetailed",
    shipTo: "UI/Contracts/ContractsWindow/ShipTo", reward: "UI/Contracts/ContractsWindow/Reward", collateral: "UI/Contracts/ContractsWindow/Collateral",
    daysToComplete: "UI/Contracts/ContractsWindow/DaysToComplete", search: "UI/Common/Search",
    hintNoJumps: "UI/Contracts/ContractsService/CourierHintNoJumps", hintOneJump: "UI/Contracts/ContractsService/CourierHintOneJump",
    hintManyJumps: "UI/Contracts/ContractsService/CourierHintManyJumps", hintIskM3: "UI/Contracts/ContractsService/CourierHintIskM3",
    mustSpecifyDestination: "UI/Contracts/ContractsService/UserErrorMustSpecifyContractDestination",
    minimumReward: "UI/Contracts/ContractsService/UserErrorMinimumRewardNotMet", minimumCollateral: "UI/Contracts/ContractsService/UserErrorMinimumCollateralNotMet",
    destination: "UI/Common/Destination", itemVolume: "UI/Inventory/ItemVolume", numericVolume: "UI/Contracts/ContractsWindow/NumericVolume",
    items: "UI/Contracts/ContractEntry/Items", noResults: "UI/Search/UniversalSearch/NoResultsReturned",
    stationsHeader: "UI/Common/LocationTypes/Stations", structuresHeader: "UI/Common/LocationTypes/Structures",
    itemType: "UI/Contracts/ContractsWindow/ItemType", itemQuantity: "UI/Inventory/ItemQuantity", addItem: "UI/Contracts/ContractEntry/AddItem",
    invItemName: "UI/Inventory/InvItemNameShort", quantityHeader: "UI/Common/Quantity", addItemsAbove: "UI/Contracts/ContractsWindow/AddItemsAbove",
    removeItem: "UI/Generic/RemoveItem", splitStack: "UI/Generic/SplitStack", showInfo: "UI/Commands/ShowInfo", viewInIndustry: "UI/Industry/ViewInIndustry", compareButton: "UI/Compare/CompareButton", importRequested: "UI/Contracts/ContractsWindow/ImportRequestedItemsListOption", itemTypeLine: "UI/Contracts/Util/ItemTypeLine", selectItemType: "UI/Contracts/Util/SelectItemType", importHint: "UI/Market/MarketQuote/ImportShoppingListOptionHint", couldNotRead: "UI/SkillQueue/CouldNotReadLines", howManyItems: "UI/Common/HowManyItems", mustClickAdd: "UI/Contracts/ContractsService/UserErrorMustClickAddItem",
  } as const;
  const MATCH = [["PartialTerms", "Partial Terms"], ["ExactTerms", "Exact Terms"], ["ExactPhrase", "Exact Phrase"]] as const;
  $effect(() => { flow.requestWords([...Object.values(WORD), ...MATCH.map(([name]) => `UI/Search/UniversalSearch/${name}`)]); });
  const word = (key: string, fallback: string, values: TemplateArguments = {}): string =>
    plainText(formatTemplate($words.templates[key] ?? "", values, { nameOf: (kind, id) => resolvedName($names.resolved, kind, id, "") || resolvedName($names.resolved, "evelocation", id, "") })) || fallback;

  // const.conTypeItemExchange 1, conTypeAuction 2, conTypeCourier 3; the options in BuildPage0's order.
  const TYPES = [[2, WORD.auction, "Auction"], [3, WORD.courier, "Courier"], [1, WORD.itemExchange, "Item Exchange"]] as const;
  const TITLES = [[WORD.selectType, "Select Contract Type"], [WORD.pickItems, "Pick Items"], [WORD.selectOptions, "Select Options"], [WORD.confirm, "Confirm"]] as const;
  // GetContractIcon by type (conTypeNothing on the first step).
  const ICONS: Record<number, string> = { 0: "contracts", 1: "contractitemexchange", 2: "contractauction", 3: "contractcourier" };

  let page = $state(0);
  let type = $state(1);
  let avail = $state(0);
  let shipLimit = $state<number | null>(null);
  let assembledShips = $state(false);
  const batch = $derived(type === 1 && assembledShips && (shipLimit ?? 0) > 0);
  let contentCounts = $state.raw<ReadonlyMap<number, number>>(new Map());
  $effect(() => {
    void flow.contractShipLimit().then(value => { shipLimit = value; });
  });
  let name = $state("");
  // settings.char.ui contracts_searchNameBy (MatchBy.partial_terms by default).
  // svelte-ignore state_referenced_locally
  const searchByKey = `companion.char.${$station.online?.characterID ?? 0}.contracts_searchNameBy`;
  let searchBy = $state(Number(savedContractValue(searchByKey) ?? 0) || 0);
  let assignee = $state.raw<{ id: number; name: string } | null>(null);
  let choices = $state.raw<readonly { id: number; name: string }[] | null>(null);
  let busy = $state(false);

  const corpID = $derived($station.online?.corporationID ?? null);
  const allianceID = $derived($station.online?.allianceID ?? null);
  let forCorp = $state(false);
  let division = $state(0);
  let divisionNames = $state.raw<readonly string[]>([]);
  let walletName = $state("");
  const manager = $derived(managesContracts(corpID, $station.online?.corpRole));
  const deliveries = $derived(canListContractDeliveries($station.online?.corpRole));
  const corporationName = $derived(corpID ? resolvedName($names.resolved, "corporation", corpID, String(corpID)) : "");
  const account = $derived(walletName || word(WORD.none, "None"));
  const issuerLabel = $derived(word(WORD.onBehalf, `On behalf of ${corporationName} (${account})`,
    { corpName: corporationName, corpAccountName: account }));

  $effect(() => {
    if (!manager || !corpID) return;
    const key = $station.online?.corpAccountKey;
    let current = true;
    walletName = "";
    flow.requestNames([{ kind: "corporation", id: corpID }]);
    if (key != null) void flow.corpAccountName().then(value => { if (current) walletName = value; }).catch(() => {});
    return () => { current = false; };
  });
  const title = $derived(word(WORD.pageOfTotal, `${word(TITLES[page][0], TITLES[page][1])} (${page + 1} of 4)`,
    { pageTitle: word(TITLES[page][0], TITLES[page][1]), pageNum: page + 1, numPages: 4 }));
  // GotoPage's SetMainIcon(GetContractIcon(...)) sets the window's icon, which the window header (carbonui
  // window/header/default.py: the caption icon, on_icon_changed) draws beside the caption - not in the window's body.
  $effect(() => { createContractIcon.set(`res:/ui/Texture/WindowIcons/${ICONS[page === 0 ? 0 : type]}.png`); });
  onDestroy(() => createContractIcon.set("res:/ui/Texture/WindowIcons/contracts.png"));

  const level = (typeID: number) => $pilotSkills.skills?.find((skill) => skill.typeID === typeID)?.level ?? 0;
  let outstanding = $state.raw<Awaited<ReturnType<AppFlow["numOutstandingContracts"]>> | null>(null);
  $effect(() => {
    if ($pilotSkills.skills === null && !$pilotSkills.error) void flow.loadSkills().catch(() => {});
    void flow.numOutstandingContracts().then((counts) => { outstanding = counts; }).catch(() => {});
  });
  // createContractWnd.OnDeleteContracts sets numOutstandingContracts to None: a contract deleted while the window is open
  // is counted again (here, when the outstanding list the contracts window holds gets shorter).
  $effect(() => {
    let last = store.contracts.get().outstanding.length;
    return store.contracts.subscribe((state) => {
      const now = state.outstanding.length;
      if (now < last) void flow.numOutstandingContracts().then((counts) => { outstanding = counts; }).catch(() => {});
      last = now;
    });
  });
  /**
   * GetNumContractsAndLimits' innerCorp (createContractWnd.py 1203 to 1211): a corporation assignee that is the pilot's
   * own corporation (an NPC one too), or a character whose corporation (corpmgr.GetCorporationIDForCharacter) is the
   * pilot's own where that is no NPC corporation; its maximum is MAX_NUM_CONTRACTS (500).
   */
  let characterCorps = $state.raw<ReadonlyMap<number, number | null>>(new Map());
  async function assigneeCorporation(characterID: number): Promise<number | null> {
    if (characterCorps.has(characterID)) return characterCorps.get(characterID) ?? null;
    const corp = await flow.npcCharacterCorporation(characterID).catch(() => null);
    characterCorps = new Map([...characterCorps, [characterID, corp]]);
    return corp;
  }
  $effect(() => { const id = assignee?.id; if (id && isCharacterOwner(id)) void assigneeCorporation(id); });
  function isInnerCorp(assigneeID: number | null): boolean {
    if (assigneeID === null || !(assigneeID > 0) || corpID === null) return false;
    if (isCorporationOwner(assigneeID)) return assigneeID === corpID;
    if (isCharacterOwner(assigneeID)) return characterCorps.get(assigneeID) === corpID && !isNpcCorporation(corpID);
    return false;
  }
  function limits(assigneeID: number | null): { n: number; max: number } | null {
    return outstanding && contractLimit(outstanding, forCorp, isInnerCorp(assigneeID), level);
  }
  // _OnAvailChange (createContractWnd.py 830 to 850): My Corporation (key 2) counts against session.corpid, Private
  // (key 1) against data.assigneeID, any other choice against 0.
  const allowance = $derived(limits(avail === 2 ? corpID : avail === 1 ? assignee?.id ?? null : null));
  const maxItems = $derived(batch ? availableShipContracts(shipLimit ?? 0, allowance) : 500);
  const limitText = $derived.by(() => {
    const l = allowance;
    return l ? word(WORD.display, `Outstanding contracts: ${l.n} / ${l.max}`, { numContracts: l.n, maxContracts: l.max })
      : word(WORD.unknown, "Outstanding contracts: unknown");
  });

  // WriteSelectItems uses counts for personal stations, and a separate division picker for office stock.
  type PickItem = Awaited<ReturnType<AppFlow["contractItemsAt"]>>[number];
  let stations = $state.raw<readonly { stationID: number; itemCount: number }[] | null>(null);
  // svelte-ignore state_referenced_locally
  let startStation = $state<number>($flight.status?.stationID ?? $flight.status?.structureID ?? 0);
  let items = $state.raw<readonly PickItem[] | null>(null);
  let chosen = $state.raw<ReadonlySet<number>>(new Set());
  let itemsError = $state("");
  const here = $derived($flight.status?.stationID ?? $flight.status?.structureID ?? null);
  const shipID = $derived($flight.status?.shipID ?? null);
  const nameOf = (kind: "evelocation" | "type", id: number, own: string) => resolvedName($names.resolved, kind, id, own);
  let stationsError = $state("");
  function clearOfferedItems(): void {
    chosen = new Set();
    childItems = new Map();
    contentCounts = new Map();
    lastPicked = null;
    items = null;
    itemsError = "";
  }
  function changeIssuer(corporate: boolean): void {
    forCorp = corporate;
    division = 0;
    startStation = here ?? 0;
    stations = null;
    divisionNames = [];
    clearOfferedItems();
  }
  $effect(() => {
    if (page !== 1) return;
    const corporate = forCorp;
    let current = true;
    stationsError = "";
    void (async () => {
      const sources = corporate ? await flow.contractOfficeSources() : null;
      const rows = sources ? sources.stations.map(stationID => ({ stationID, itemCount: 0 })) : await flow.contractStations();
      if (!current) return;
      stations = rows;
      divisionNames = sources?.divisionNames ?? [];
      if (corporate && !rows.some(row => row.stationID === startStation)) {
        startStation = 0;
        clearOfferedItems();
      }
      flow.requestNames(rows.map((row) => ({ kind: "evelocation" as const, id: row.stationID })));
    })().catch((cause) => {
      if (!current) return;
      stations = [];
      stationsError = cause instanceof Error ? cause.message : String(cause);
    });
    return () => { current = false; };
  });
  $effect(() => {
    if (page !== 1) return;
    void itemsReload;
    const station = startStation, corporate = forCorp, flag = division;
    items = null;
    itemsError = "";
    if (!station || (corporate && !flag)) return;
    let current = true;
    void flow.contractItemsAt(station, corporate).then((stock) => {
      if (!current) return;
      const rows = corporate ? stock.filter(row => inContractDivision(row.flagID, flag)) : stock;
      items = rows;
      flow.requestNames([...new Set(rows.map((row) => row.typeID))].map((id) => ({ kind: "type" as const, id })));
      flow.requestNames(rows.filter((row) => row.singleton && (row.categoryID === 6 || [12, 340, 448, 649].includes(row.groupID))).map((row) => ({ kind: "evelocation" as const, id: row.itemID })));
    }).catch((cause) => { if (current) itemsError = cause instanceof Error ? cause.message : String(cause); });
    return () => { current = false; };
  });
  const stationOptions = $derived(([...(stations ?? [])]
    .map((row) => ({ id: row.stationID, name: nameOf("evelocation", row.stationID, String(row.stationID)), count: !forCorp && row.stationID === here ? row.itemCount - 1 : row.itemCount }))
    // SortListOfTuples (sortUtil: sorted by the key, stable): stationName.lower() compared by code point, not by locale.
    .sort((a, b) => { const x = a.name.toLowerCase(), y = b.name.toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; })));
  /**
   * The items scroll's order (scroll id 'itemsScroll', settings.user.ui scrollsortby): unsorted until a header is
   * clicked, then by that column's text (Type the name, Qty the stack size, Volume, Details) lowercased, read as a
   * number where it is one; the same header again reverses it. GetItemNodeSortValue (createContractWnd.py 1723 to
   * 1728) keys a checked row (sortDirection, value) and the others (not sortDirection, value), so the checked rows
   * come first either way.
   */
  const ITEM_SORT_KEY = `companion.user.${store.session.get().accountID ?? 0}.scrollsortby.itemsScroll`;
  const ITEM_COLUMNS = [WORD.type, WORD.qty, WORD.volume, WORD.details] as const;
  const ITEM_HEADERS: readonly (readonly [string, string])[] = [[WORD.type, "Type"], [WORD.qty, "Qty"], [WORD.volume, "Volume"], [WORD.details, "Details"]];
  let itemSort = $state<{ by: string; reversed: boolean } | null>((() => {
    try { const v = JSON.parse(localStorage.getItem(ITEM_SORT_KEY) ?? "null"); return v && typeof v.by === "string" ? { by: v.by, reversed: v.reversed === true } : null; } catch { return null; }
  })());
  function sortItemsBy(column: string): void {
    itemSort = { by: column, reversed: itemSort?.by === column ? !itemSort.reversed : false };
    try { localStorage.setItem(ITEM_SORT_KEY, JSON.stringify(itemSort)); } catch { /* kept for the window */ }
  }
  function itemSortValue(item: PickItem, column: string): string | number {
    if (column === WORD.qty) return item.stacksize;
    if (column === WORD.volume) return item.volume ?? 0;
    if (column === WORD.details) return itemDetails(item).toLowerCase();
    return nameOf("type", item.typeID, String(item.typeID)).toLowerCase();
  }
  const unsortedItems = $derived((items ?? []).filter((item) => item.itemID !== shipID && (!batch || item.categoryID === 6)));
  const shownItems = $derived.by(() => {
    const sort = itemSort;
    if (!sort || !ITEM_COLUMNS.includes(sort.by as (typeof ITEM_COLUMNS)[number])) return unsortedItems;
    const cmp = (a: string | number, b: string | number) => typeof a === typeof b ? (a < b ? -1 : a > b ? 1 : 0) : typeof a === "number" ? -1 : 1;
    const ordered = [...unsortedItems].sort((a, b) => cmp(itemSortValue(a, sort.by), itemSortValue(b, sort.by)) * (sort.reversed ? -1 : 1));
    return [...ordered.filter((item) => chosen.has(item.itemID)), ...ordered.filter((item) => !chosen.has(item.itemID))];
  });
  const chosenItems = $derived(shownItems.filter((item) => chosen.has(item.itemID)));
  const chosenVolume = $derived(chosenItems.reduce((sum, item) => sum + (item.volume ?? 0), 0));
  /**
   * WriteSelectItems' row label '%s<t>%s<t>%s<t>%s' % (name, stacksize, volume, itemName): the stack size as a bare
   * integer and GetItemVolume's float as Python 2 str() gives it ('%.12g', '.0' added to a whole number).
   */
  function pyFloatText(value: number): string {
    if (!Number.isFinite(value)) return Number.isNaN(value) ? "nan" : value > 0 ? "inf" : "-inf";
    if (value === 0) return "0.0";
    const exp = Number(value.toExponential(11).split("e")[1]);
    let text: string;
    if (exp < -4 || exp >= 12) {
      const [mantissa, power] = value.toExponential(11).split("e") as [string, string];
      const n = Number(power);
      text = `${mantissa.replace(/\.?0+$/, "")}e${n < 0 ? "-" : "+"}${String(Math.abs(n)).padStart(2, "0")}`;
    } else {
      text = value.toFixed(Math.max(0, 11 - exp)).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
    }
    return /[.e]/.test(text) ? text : `${text}.0`;
  }
  function itemDetails(item: PickItem): string {
    const isContainer = [12, 340, 448, 649].includes(item.groupID) && item.singleton;
    return item.categoryID === 6 || isContainer ? nameOf("evelocation", item.itemID, "") : "";
  }
  function toggleItem(itemID: number, on: boolean): void {
    const next = new Set(chosen);
    if (on) next.add(itemID); else next.delete(itemID);
    chosen = next;
  }
  /**
   * ContractItemSelect.OnClick (contractentry.py 395 to 414): a click anywhere on the row toggles its checkbox; with
   * Shift, and a row clicked before, every row after the lower of the two up to the higher takes the new state.
   */
  let lastPicked: number | null = null;
  function clickItemRow(event: MouseEvent, index: number, item: PickItem): void {
    const on = !chosen.has(item.itemID);
    const next = new Set(chosen);
    if (on) next.add(item.itemID); else next.delete(item.itemID);
    if (event.shiftKey && lastPicked !== null) {
      const [low, high] = [lastPicked, index].sort((a, b) => a - b);
      shownItems.forEach((row, i) => { if (i > low! && i <= high!) { if (on) next.add(row.itemID); else next.delete(row.itemID); } });
    }
    chosen = next;
    lastPicked = index;
  }
  /**
   * ContractItemSelect.GetMenu (422 to 427): Split Stack (UI/Generic/SplitStack) for a stack of more than one - QtyPopup
   * HowManyItems from 1, then contracts.SplitStack(stationID, itemID, qty, forCorp, flag); a true answer takes qty off
   * the selected stack (OnItemSplit, gone at nought) and lists the items again - then the item's menu
   * (GetMenuFromItemIDTypeID(itemID, typeID), menusvc.py 2285 to 2355, with no invItem and no market details: Show Info,
   * View in Industry for a blueprint category (industryCommon.IsBlueprintCategory: 9 and 34; Industry.OpenOrShowBlueprint),
   * Compare for a compare category (CompareType); not here: the GM / WM Extras submenu it puts first for a GM role).
   */
  const itemRowMenu = new ContextMenu();
  let itemsReload = $state(0);
  function openItemRowMenu(event: MouseEvent, item: PickItem): void {
    event.preventDefault();
    const entries: ContextEntry[] = [];
    if (item.stacksize > 1) entries.push({ label: word("UI/Generic/SplitStack", "Split Stack"), run: () => void splitItem(item) });
    entries.push({ label: word("UI/Commands/ShowInfo", "Show Info"), info: true, run: () => showItemInfo(item) });
    if ((item.categoryID === 9 || item.categoryID === 34) && openIndustry) entries.push({ label: word("UI/Industry/ViewInIndustry", "View in Industry"), run: () => { flow.requestItemIndustryBlueprint(item.itemID, item.typeID); openIndustry?.(); } });
    if (COMPARE_CATEGORIES.includes(item.categoryID)) entries.push({ label: word("UI/Compare/CompareButton", "Compare"), run: () => typeCompareTarget.ask([{ typeID: item.typeID, itemID: null }]) });
    itemRowMenu.open(event.clientX, event.clientY, entries);
  }
  /**
   * listentry.Item isDragObject (GetDragData: the row's node): a ContractItemSelect node dropped on an edit field is
   * evelink.type_link(typeID, itemID) (eveEditPlainText OnDropData), the type name its text. Not here: the drag on to
   * the fitting window's simulation (tryFit FAKE_ITEM_GUID). A double-click only selects the node (Generic OnDblClick,
   * no OnDblClick on the node), its two clicks toggling the checkbox twice.
   */
  /**
   * listentry.Item.Load: an entry with a typeID shows its InfoIcon (infoIcon.py Icons/38_16_208.png, 2 in from the
   * right, CENTERRIGHT), whose click is Item.ShowInfo - the info window of the item (typeID, itemID). Not here: the
   * tooltip (Item.LoadTooltipPanel: a hull's traits, a mutated item's dynamic attributes).
   */
  const ITEM_INFO_ICON = clientTexture("res:/ui/Texture/Icons/38_16_208.png");
  /**
   * Item.LoadTooltipPanel: a type with traits (HasTraits) shows its TraitsContainer - here the hull's traits as the
   * fitting window's hull browser writes them (bridge/shipTraitLines.ts), asked as the row is pointed at. Not here: a
   * mutated item's dynamic attributes (AddDynamicItemAttributes).
   */
  // svelte-ignore state_referenced_locally
  const shipTraits = flow.shipTraits;
  $effect(() => { flow.requestWords([...SHIP_TRAIT_LABELS]); });
  function rowTooltip(item: PickItem): string | undefined {
    const traits = item.categoryID === 6 ? $shipTraits.traits.get(item.typeID) : null;
    if (!traits) return undefined;
    return shipTraitLines(traits, $shipTraits, {
      template: (label) => { const template = $words.templates[label]; return typeof template === "string" ? template : undefined; },
      fallback: (label) => SHIP_TRAIT_FALLBACKS[label] ?? "",
      nameOf: (kind, id) => resolvedName($names.resolved, kind as Parameters<typeof resolvedName>[1], id, String(id)),
      typeName: (typeID) => nameOf("type", typeID, ""),
    }).join("\n");
  }
  function showItemInfo(item: PickItem): void {
    showInfo(item.categoryID === 6 ? { kind: "ship", itemID: item.itemID, typeID: item.typeID } : { kind: "type", typeID: item.typeID, itemID: item.itemID });
  }
  function dragItemRow(event: DragEvent, item: PickItem): void {
    if (!event.dataTransfer) return;
    const text = nameOf("type", item.typeID, String(item.typeID));
    event.dataTransfer.setData(LINK_DRAG_TYPE, JSON.stringify({ url: `showinfo:${item.typeID}//${item.itemID}`, text }));
    event.dataTransfer.setData("text/plain", text);
    event.dataTransfer.effectAllowed = "copy";
  }
  async function splitItem(item: PickItem): Promise<void> {
    const qty = await flow.askSplitQuantity(item.stacksize);
    if (!qty) return;
    if (await flow.splitContractStack(startStation, item.itemID, qty, forCorp, item.flagID).catch(() => false)) {
      if (qty >= item.stacksize) { const next = new Set(chosen); next.delete(item.itemID); chosen = next; }
      itemsReload += 1;
    }
  }

  /**
   * The third step (BuildPage2) for an item exchange (I Will Pay - reward, I Will Receive - price with the Est. Price
   * button, Expiration, Description (Optional) at most 50 letters, the Also Request Items From Buyer checkbox) and an
   * auction (Starting Bid - price with Est. Price, Buyout Price (Optional) - collateral, Auction Time without the longest
   * choice, Description (Optional)), each edit floatonly 0 to MAX_AMOUNT; the expirations EXPIRE_TIMES (1, 3, 7, 14, 28 days)
   * as QuantityDays, a week or more as QuantityWeeks, the first choice settings.char.ui contracts_expiretime_<type> (a day).
   * Est. Price: CalcEstPrice, ConNoEstPrice where it comes to 0, else ConEstPrice (price FmtISK) YESNO with Yes
   * suppressible and the price set on Yes. Not here: the courier's options, the requested items list and FinishStep2
   * (Next stays disabled on this step).
   */
  const EXPIRE_TIMES = [1440, 3 * 1440, 7 * 1440, 14 * 1440, 28 * 1440];
  // svelte-ignore state_referenced_locally
  const settingPrefix = `companion.char.${$station.online?.characterID ?? 0}.contracts_`;
  let reward = $state("0");
  let price = $state("0");
  let collateral = $state("0");
  let description = $state("");
  let requestItems = $state(false);
  let expireTime = $state(1440);
  $effect(() => {
    if (page !== 2) return;
    // The Expiration / Auction Time combo (an auction's without the last option); a value it does not list - a copied
    // contract's whole days (0 for one ended within a day), a kept setting - selects its first option, as
    // Combo._SelectEntry does.
    const options = type === 2 ? EXPIRE_TIMES.slice(0, -1) : EXPIRE_TIMES;
    const wanted = copiedExpire ?? Number(savedContractValue(`${settingPrefix}expiretime_${type}`) ?? 1440);
    expireTime = options.includes(wanted) ? wanted : options[0]!;
  });
  const expireOptions = $derived((type === 2 ? EXPIRE_TIMES.slice(0, -1) : EXPIRE_TIMES).map((t) => {
    const weeks = Math.floor(t / 10080), days = Math.floor(t / 1440);
    return { value: t, text: weeks >= 1 ? word(WORD.quantityWeeks, `${weeks} Week${weeks === 1 ? "" : "s"}`, { numWeeks: weeks }) : word(WORD.quantityDays, `${days} Day${days === 1 ? "" : "s"}`, { numDays: days }) };
  }));
  const amount = (text: string) => Math.min(10_000_000_000_000, Math.max(0, Number(text.replace(/,/g, "")) || 0));
  async function estPrice(set: (value: string) => void): Promise<void> {
    const est = await flow.contractEstPrice(chosenItems.map((item) => ({ typeID: item.typeID, quantity: item.stacksize })));
    if (!est) { flow.sayDialog("ConNoEstPrice", null, "No estimated price could be found for these items."); return; }
    const shown = Math.round(est).toLocaleString("en-US") + " ISK";
    if (await flow.askClientDialogWith("ConEstPrice", { price: shown }, `The estimated price is ${shown}. Use it?`, true).catch(() => false)) set(String(est));
  }

  function info(text: string): void {
    flow.sayDialog("CustomInfo", { type: "dict", entries: [["info", text]] }, text);
  }

  /**
   * FinishPage0: a private contract looks its name up (searchOld.Search for pilots and corporations with hideNPC, the
   * Search By choice as its match) - no name or none found stops; a private auction to a pilot or another corporation is
   * refused (UserErrorCannotCreatePrivateAuction); a name with another availability is refused
   * (UserErrorPrivateNameAndStateDontMatch); My Corporation assigns the corporation, My Alliance the alliance (refused
   * without one); then the limit (UserErrorMaxContractsReached with IncreaseSkillInfo of Contracting).
   */
  async function finishPage0(): Promise<boolean> {
    let ownerID: number | null = null;
    if (avail === 1) {
      if (assignee && assignee.name === name.trim()) {
        ownerID = assignee.id;
      } else if (name.trim().length >= 3) {
        const found = await flow.searchPlayerOwners(name.trim().toLowerCase(), searchBy);
        if (found.length === 0) {
          info(word(WORD.noneFound, `No owner found with "${name.trim()}".`, { groupName: word(WORD.owner, "Owner"), searchTerm: name.trim() }));
          return false;
        }
        if (found.length > 1) { choices = found; return false; }
        assignee = found[0];
        name = found[0].name;
        ownerID = found[0].id;
      }
      if (!ownerID) return false;
      if (type === 2 && ownerID !== corpID) {
        info(word(WORD.privateAuction, "A private auction can only be made for your own corporation."));
        return false;
      }
    } else if (name.trim() !== "") {
      info(word(WORD.nameAndState, "A name was given, but the contract is not private."));
      return false;
    } else if (avail === 2) {
      ownerID = corpID;
    } else if (avail === 3) {
      ownerID = allianceID;
      if (!ownerID) { info(word(WORD.noAlliance, "Your corporation is not in an alliance.")); return false; }
    }
    assignee = ownerID !== null && avail !== 1 ? { id: ownerID, name: "" } : assignee;
    if (ownerID && isCharacterOwner(ownerID)) await assigneeCorporation(ownerID);
    const l = limits(ownerID);
    if (l && l.n >= l.max && l.max >= 0) {
      const skillInfo = word(WORD.increaseSkill, "", { skillType: forCorp ? 25233 : 25235 });
      info(word(WORD.maxReached, `You have reached the maximum of ${l.max} contracts.`, { numContracts: l.max, skillInfo }));
      return false;
    }
    return true;
  }

  /**
   * FinishStep1: a capsule refuses (ConIllegalType); the active ship
   * refuses (ConCannotTradeCurrentShip); a ship or container with things in it (contracts.GetItemsInContainer)
   * asks ConNonEmptyShip or ConNonEmptyContainer2 (container its type, items their names joined by ', ', volume theirs) -
   * YESNO, Yes suppressible, stopping on No; a courier over const_conCourierMaxVolume 1200000 m³ refuses
   * (ConExceedsMaxVolume max, vol) and over const_conCourierWarningVolume 20000 m³ asks ConNeedFreighter (vol); no start
   * station says UserErrorSelectStartingPointForContract, a courier or auction with no items
   * UserErrorSelectItemsForContract; an insured ship ConInsuredShip / ConInsuredShipCorp. Not here: LockItems.
   */
  async function checkBatch(picked: readonly PickItem[]): Promise<boolean> {
    const refusal = shipContractRefusal(picked, maxItems, shipID);
    if (refusal) {
      flow.sayDialog(refusal, null, "Select assembled ships within the available contract limit.");
      return false;
    }
    try {
      const counts = await flow.contractShipCounts(startStation, picked.map(row => row.itemID), forCorp ? division : undefined);
      const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
      if (total && !(await flow.askClientDialogWith("ConMultiContractConfirmShipNumAndContent",
        { numShips: counts.size, numItems: total }, `These ${counts.size} ships contain ${total} items. Include them in the contracts?`, true))) return false;
      contentCounts = counts;
      return true;
    } catch (cause) {
      info(cause instanceof Error ? cause.message : String(cause));
      return false;
    }
  }

  async function finishStep1(): Promise<boolean> {
    if (stationsError || itemsError) { info(stationsError || itemsError); return false; }
    if (forCorp && (type !== 1 || batch) && startStation && !division) { info(word(WORD.pickDivision, "Select a station division")); return false; }
    const picked = chosenItems;
    // FinishStep1 starts data.childItems afresh and keeps each container's things [itemID, typeID, stacksize] as it reads them.
    const children = new Map<number, readonly { readonly typeID: number; readonly stacksize: number }[]>();
    childItems = children;
    if (batch && !(await checkBatch(picked))) return false;
    if (!batch) for (const item of picked) {
      if (item.groupID === 29) { flow.sayDialog("ConIllegalType", null, "That item cannot be put in a contract."); return false; }
      if (item.itemID === shipID) { flow.sayDialog("ConCannotTradeCurrentShip", null, "You cannot trade the ship you are flying."); return false; }
      const isContainer = item.categoryID === 6 || [12, 340, 448, 649].includes(item.groupID);
      if (isContainer) {
        let inside;
        try { inside = await flow.contractItemsInContainer(startStation, item.itemID, forCorp ? division : undefined); }
        catch (cause) { info(cause instanceof Error ? cause.message : String(cause)); return false; }
        if (inside.length) {
          children.set(item.itemID, inside.map((row) => ({ typeID: row.typeID, stacksize: row.stacksize })));
          const itemsText = inside.map((row) => nameOf("type", row.typeID, String(row.typeID))).join(", ");
          const volume = inside.reduce((sum, row) => sum + (row.volume ?? 0), 0);
          const dialog = item.categoryID === 6 ? "ConNonEmptyShip" : "ConNonEmptyContainer2";
          if (!(await flow.askClientDialogWith(dialog, { container: item.typeID, items: itemsText, volume }, `It still holds ${itemsText}. Go on?`, true).catch(() => false))) return false;
        }
      }
    }
    if (type === 3) {
      const volume = picked.reduce((sum, item) => sum + (item.volume ?? 0), 0);
      if (volume > 1_200_000) {
        flow.sayDialog("ConExceedsMaxVolume", { type: "dict", entries: [["max", 1_200_000], ["vol", volume]] }, "The package is too large for a courier contract.");
        return false;
      }
      if (volume > 20_000 && !(await flow.askClientDialogWith("ConNeedFreighter", { vol: volume }, "This package needs a freighter. Go on?", true).catch(() => false))) return false;
    }
    if (!startStation) { info(word(WORD.selectStart, "Select a starting point for the contract.")); return false; }
    if ((type === 3 || type === 2) && picked.length === 0) { info(word(WORD.selectItems, "Select the items for the contract.")); return false; }
    // FinishStep1 for an auction or an item exchange: each assembled ship's insurance (insurance.GetContractForShip);
    // one the corporation's (or for the corporation) on a contract that is not public asks ConInsuredShipCorp, any other
    // ConInsuredShip (example the ship's type; YESNO), stopping on No
    if (type === 1 || type === 2) {
      for (const item of picked) {
        if (item.categoryID !== 6 || !item.singleton) continue;
        const owner = await flow.shipInsuranceOwner(item.itemID).catch(() => null);
        if (owner === null) continue;
        const dialog = (owner === corpID || forCorp) && avail !== 0 ? "ConInsuredShipCorp" : "ConInsuredShip";
        if (!(await flow.askClientDialogWith(dialog, { example: item.typeID }, "This ship is insured; the insurance ends with the contract. Go on?").catch(() => false))) return false;
      }
    }
    return true;
  }

  /**
   * FinishStep2 for an item exchange and an auction: the amounts made whole numbers; a description over MAX_TITLE_LENGTH 50
   * refuses (UserErrorContractTitleTooLong); an auction's starting bid under const_conBidMinimum 1,000,000 when public
   * (ErrorMinimumBidTooLow) or over a buyout it has (UserErrorCannotSpecifyBidOverBuyout); an item exchange giving and
   * receiving ISK both (UserErrorCannotGiveAndReceiveISK), one for nobody in particular asking under MIN_CONTRACT_MONEY
   * 1,000 with no items asked (UserErrorExchangeContractRequestNotMet), or asking something for nothing
   * (UserErrorCannotCreateOneSidedExchangeContract). Then the confirmation step, and BuildPage3 keeps the expiration
   * (settings.char.ui contracts_expiretime_<type>). Not here: bannedwords.check_words_allowed on the description, the
   * requested items (none can be added yet: reqItems is always empty) and the courier's checks.
   */
  /**
   * The courier's third step (BuildPage2_AddCourierOptions): Ship To (endStationName, 80 letters, with Search -
   * SearchStation: the text of at least 3 letters looked up by flow.searchDockables, one result taken, several listed for
   * a choice standing in for the client's ListWindow, none NoResultsReturned), Reward, Collateral with Est. Price
   * (SetCollateralToEstPrice), Expiration, Days To Complete (intonly 1 to 365, settings.char.ui contracts_duration_3, one
   * at first) and Description (Optional); a line; the courier hint (UpdateCourierHint, each second): the autopilot jumps
   * from the start to the end (CourierHintNoJumps / OneJump / ManyJumps with the reward per jump, none where
   * unreachable), CourierHintIskM3 (the reward per m³ of the items' volume) and GetRouteSecurityWarning (routeWarning);
   * a dragged location (dropShipTo) and a plastic wrap's end station (GetEndStationIDForCourierWrapID).
   */
  let shipToText = $state("");
  let endStation = $state.raw<{ id: number; name: string; solarSystemID: number | null } | null>(null);
  let shipToChoices = $state.raw<readonly { id: number; name: string; kind: "station" | "structure"; solarSystemID: number | null }[] | null>(null);
  let shipToNone = $state("");
  let duration = $state("1");
  let startSystem = $state<number | null>(null);
  $effect(() => {
    if (page !== 2 || type !== 3) return;
    duration = String(Number(savedContractValue(`${settingPrefix}duration_3`) ?? 1) || 1);
    const station = startStation;
    void flow.dockableSolarSystem(station).then((id) => { if (station === startStation) startSystem = id; });
  });
  /**
   * BuildPage2_AddCourierOptions (504 to 510): no end station yet and one item picked that is a plastic wrap
   * (typePlasticWrap 3468) - a courier package taken on - its contract's end station (GetEndStationIDForCourierWrapID)
   * becomes the end, then SearchStation(endStation) shows it in Ship To.
   */
  $effect(() => {
    if (page !== 2 || type !== 3 || endStation || chosenItems.length !== 1 || chosenItems[0]!.typeID !== 3468) return;
    const wrapID = chosenItems[0]!.itemID;
    void flow.courierWrapEndStation(wrapID).then(async (stationID) => {
      if (!stationID || endStation || page !== 2 || chosenItems[0]?.itemID !== wrapID) return;
      await flow.resolveNamesNow([{ kind: "evelocation", id: stationID }]).catch(() => {});
      const solarSystemID = await flow.dockableSolarSystem(stationID).catch(() => null);
      if (endStation) return;
      pickShipTo({ id: stationID, name: nameOf("evelocation", stationID, String(stationID)), solarSystemID });
    }).catch(() => {});
  });
  async function searchShipTo(): Promise<boolean> {
    const text = shipToText.trim();
    shipToNone = "";
    if (text.length < 3) return false;
    const found = await flow.searchDockables(text).catch(() => []);
    if (found.length === 1) { pickShipTo(found[0]!); return true; }
    if (!found.length) shipToNone = word(WORD.noResults, `No results for "${text}".`, { searchStr: text });
    shipToChoices = found.length ? found : null;
    return false;
  }
  /**
   * EndStationSetValueAfterDragging (createContractWnd.py 534 to 538) and IsDockableLocation (1141 to 1146): a dragged
   * location - here a dropped Show Info link - is taken as Ship To's text, the end left to be searched, where it is a
   * station or a structure that is no NPC's and no flex structure (Ansiblex, Pharolux, Tenebrex); anything else refused.
   */
  async function dropShipTo(event: DragEvent): Promise<void> {
    const raw = event.dataTransfer?.getData(LINK_DRAG_TYPE);
    if (!raw) return;
    event.preventDefault();
    let link: unknown;
    try { link = JSON.parse(raw); } catch { return; }
    const one = Array.isArray(link) ? (link.length === 1 ? link[0] : null) : link;
    const url = one && typeof (one as { url?: unknown }).url === "string" ? (one as { url: string }).url : "";
    const name = one && typeof (one as { text?: unknown }).text === "string" ? (one as { text: string }).text : "";
    const m = /^showinfo:\d+\/\/(\d+)/.exec(url);
    const itemID = m ? Number(m[1]) : 0;
    if (!(itemID > 0) || !name) return;
    let dockable = itemID >= 60_000_000 && itemID < 64_000_000;
    if (!dockable) {
      const info = await flow.structureInfo(itemID).catch(() => null);
      dockable = info !== null && info.ownerID !== null && !isNpcCorporation(info.ownerID) && ![35841, 35840, 37534].includes(info.typeID ?? 0);
    }
    if (!dockable) return;
    shipToText = plainText(name);
    endStation = null;
    shipToChoices = null;
    shipToNone = "";
  }
  function pickShipTo(place: { id: number; name: string; solarSystemID: number | null }): void {
    endStation = { id: place.id, name: place.name, solarSystemID: place.solarSystemID };
    shipToText = place.name;
    shipToChoices = null;
    flow.requestNames([{ kind: "evelocation", id: place.id }]);
  }
  $effect(() => {
    const end = endStation?.solarSystemID, start = startSystem;
    if (page === 2 && type === 3 && end && start && start !== end) flow.requestAutopilotJumps(start, [end]);
  });
  const courierHint = $derived.by((): string[] => {
    if (page !== 2 || type !== 3 || !endStation || !startSystem) return [];
    const end = endStation.solarSystemID;
    const jumps = !end ? undefined : end === startSystem ? 0 : $names.autopilotJumps[`${startSystem}:${end}`];
    const r = Math.trunc(amount(reward)), lines: string[] = [];
    if (typeof jumps === "number") {
      const perJump = fmtIskFractions(r / (jumps || 1));
      lines.push("- " + (jumps === 0 ? word(WORD.hintNoJumps, `${perJump} (no jumps)`, { numISK: perJump })
        : jumps === 1 ? word(WORD.hintOneJump, `${perJump} per jump (1 jump)`, { numISK: perJump })
          : word(WORD.hintManyJumps, `${perJump} per jump (${jumps} jumps)`, { numJumps: jumps, numISK: perJump })));
    }
    if (chosenVolume) {
      // FmtAmt(totalVolume, showFraction=1) and FmtISK(perM3): FormatNumeric writes the float to one place, FmtISK to two.
      const v = formatNumeric(chosenVolume, { useGrouping: true, decimalPlaces: 1 });
      lines.push("- " + word(WORD.hintIskM3, `${fmtIskFractions(r / chosenVolume)} per m³ (${v} m³)`, { volume: v, numISK: fmtIskFractions(r / chosenVolume) }));
    }
    return lines;
  });
  /**
   * UpdateCourierHint's last line, contracts.GetRouteSecurityWarning(start, end): with no autopilot path the end's
   * no-route words upper-cased; else RouteWillTakeYouThrough with the path's security classes other than the current
   * system's (GetSecurityClassText: NullSec, LowSec, HighSec, SafeSec, UnknownSystem otherwise) joined as
   * FormatGenericList joins them (ListGenericDelimiter); nothing where there are none. Each class in its colour
   * (<color=0xffbb0000> null, 0xffbbbb00 low, 0xff00bb00 high, 0xff0000bb safe; UnknownSystem none) and the no-route
   * words in 0xffbb0000, as the hint's label draws them. Not here: the server's modified security levels.
   */
  type HintPart = { readonly text: string; readonly color?: string };
  let routeWarning = $state.raw<readonly HintPart[]>([]);
  const CLASS_COLOURS: Readonly<Record<number, string>> = { 0: "#bb0000", 1: "#bbbb00", 2: "#00bb00", 3: "#0000bb" };
  $effect(() => {
    const end = endStation?.solarSystemID ?? null, start = startSystem;
    routeWarning = [];
    if (page !== 2 || type !== 3 || !end || !start) return;
    void flow.courierRouteSecurity(start, end).then((found) => {
      if (!found || endStation?.solarSystemID !== end || startSystem !== start) return;
      if (found.noRoute) { routeWarning = [{ text: word(found.noRoute, found.noRoute === "UI/Generic/Unreachable" ? "Unreachable" : "No gate-to-gate route").toUpperCase(), color: "#bb0000" }]; return; }
      if (!found.classes.length) return;
      const classText = (c: number) => c === 0 ? word("UI/Common/NullSec", "Null Sec") : c === 1 ? word("UI/Common/LowSec", "Low Sec") : c === 2 ? word("UI/Common/HighSec", "High Sec")
        : c === 3 ? word("UI/Common/SafeSec", "Safe Sec") : word("UI/Contracts/ContractsWindow/UnknownSystem", "Unknown");
      const delimiter = $words.templates[LIST_DELIMITER];
      const joiner = typeof delimiter === "string" && delimiter !== "" ? plainText(delimiter) : ", ";
      // The sentence worded around a stand-in for the list, which is then put back as its coloured class names.
      const MARK = "\u0001";
      const [before = "", after = ""] = word("UI/Contracts/ContractsService/RouteWillTakeYouThrough", `This route will take you through ${MARK} space`, { listOfSecurityRatings: MARK }).split(MARK);
      const parts: HintPart[] = [{ text: before }];
      found.classes.forEach((c, index) => {
        if (index > 0) parts.push({ text: joiner });
        parts.push(CLASS_COLOURS[c] ? { text: classText(c), color: CLASS_COLOURS[c] } : { text: classText(c) });
      });
      parts.push({ text: after });
      routeWarning = parts;
    }).catch(() => {});
  });
  $effect(() => { flow.requestWords(["UI/Contracts/ContractsService/RouteWillTakeYouThrough", "UI/Common/NullSec", "UI/Common/LowSec", "UI/Common/HighSec", "UI/Common/SafeSec",
    "UI/Contracts/ContractsWindow/UnknownSystem", "UI/Generic/NoGateToGateRoute", "UI/Generic/Unreachable", LIST_DELIMITER]); });

  /**
   * FinishStep2_CourierContract: Ship To typed but not looked up is looked up first and stops where it finds no one
   * place; no destination says UserErrorMustSpecifyContractDestination; a public courier's reward under MIN_CONTRACT_MONEY
   * 1,000 says UserErrorMinimumRewardNotMet, its collateral under 1,000 UserErrorMinimumCollateralNotMet.
   */
  async function finishCourier(): Promise<boolean> {
    if (!endStation && shipToText.trim().length > 0 && !(await searchShipTo())) return false;
    if (!endStation) { info(word(WORD.mustSpecifyDestination, "Specify the contract's destination.")); return false; }
    const assigneeID = avail === 0 ? null : assignee?.id ?? null;
    if (!assigneeID) {
      if (Math.trunc(amount(reward)) < 1000) { info(word(WORD.minimumReward, "The reward is too low.", { minimum: 1000 })); return false; }
      if (Math.trunc(amount(collateral)) < 1000) { info(word(WORD.minimumCollateral, "The collateral is too low.", { minimum: 1000 })); return false; }
    }
    return true;
  }

  /**
   * The requested items (ConstructReqItems, shown by Also Request Items From Buyer; unticking clears them -
   * OnRequestItemsChange): the Item Type field (ParseItemType on Enter and on leaving it: the market types whose name
   * matches - flow.marketTypeMatches - that CanRequestType allows, not of groupLivestock 283, groupMiscellaneous 314,
   * groupCommodities 526, groupGeneral 280 or groupFrozen 281; one taken, several listed for SelectItemTypeDlg's choice),
   * Quantity (1 at first) and Add Item (AddRequestItem: the type and its quantity put in reqItems, the fields reset); the
   * list (PopulateReqItemScroll: Name / Quantity, AddItemsAbove while empty) whose right-click menu has Remove Item
   * (GetReqItemMenu, RemoveRequestItem). ImportRequestedList is below. Not here: the type's own menu entries in the
   * item menu.
   */
  let reqItems = $state.raw<ReadonlyMap<number, number>>(new Map());
  /** data.childItems: the things inside each picked container or ship, as FinishStep1 read them (contracts.GetItemsInContainer). */
  let childItems = $state.raw<ReadonlyMap<number, readonly { readonly typeID: number; readonly stacksize: number }[]>>(new Map());
  let reqTypeText = $state("");
  let reqQty = $state("1");
  let parsedReqType = $state<number | null>(null);
  let reqTypeChoices = $state.raw<readonly { typeID: number; name: string; category?: string }[] | null>(null);
  $effect(() => { if (!requestItems && reqItems.size) reqItems = new Map(); });
  async function parseItemType(): Promise<number | null> {
    const text = reqTypeText.trim();
    if (text.length < 3) return null;
    const { matches } = await flow.marketTypeMatches(text).catch(() => ({ exact: null, matches: [] }));
    const facts = matches.length ? await flow.typeFacts(matches.map((m) => m.typeID)).catch(() => null) : null;
    const allowed = matches.filter((m) => ![283, 314, 526, 280, 281].includes(facts?.get(m.typeID)?.groupID ?? -1));
    if (allowed.length === 1) { pickReqType(allowed[0]!); return allowed[0]!.typeID; }
    // contractutils.SelectItemTypeDlg (123 to 139): none found says ConNoItemsFound; several are listed to choose from.
    if (!allowed.length) flow.sayDialog("ConNoItemsFound", null, "No items were found.");
    else flow.requestNames(allowed.map((m) => ({ kind: "type" as const, id: m.typeID })));
    reqTypeChoices = allowed.length ? allowed : null;
    return null;
  }
  function pickReqType(type: { typeID: number; name: string }): void {
    parsedReqType = type.typeID;
    reqTypeText = type.name;
    reqTypeChoices = null;
  }
  async function addRequestItem(): Promise<void> {
    const typeID = parsedReqType ?? await parseItemType();
    parsedReqType = null;
    if (!typeID) return;
    const qty = Math.trunc(Number(reqQty));
    if (!(qty >= 1)) return;
    reqItems = new Map([...reqItems, [typeID, qty]]);
    flow.requestNames([{ kind: "type", id: typeID }]);
    reqTypeText = "";
    reqQty = "1";
  }
  const reqItemMenu = new ContextMenu();
  /**
   * ImportRequestedList (createContractWnd.py): the clipboard read as a multibuy list by the contract type finder
   * (contracts.GetContractTypeIDFinder: the market types CanRequestType allows); each type found added to reqItems
   * (summed onto one already there), then the lines not read said (ShowFailedLines, CouldNotReadLines).
   */
  async function importRequestedList(): Promise<void> {
    const text = await navigator.clipboard?.readText().catch(() => null) ?? null;
    const found = await flow.importContractRequestList(text).catch(() => []);
    if (!found.length) return;
    const next = new Map(reqItems);
    for (const [typeID, qty] of found) next.set(typeID, (next.get(typeID) ?? 0) + qty);
    flow.requestNames(found.map(([typeID]) => ({ kind: "type" as const, id: typeID })));
    reqItems = next;
  }
  /**
   * The Item Type field is an isTypeField (baseSingleLineEdit.py OnDropType 1016 to 1027): a dragged inventory item's or
   * market item's published type sets the field to the type's name (SetValueAfterDragging), then it is parsed as typed
   * (ParseItemType, which keeps the market types CanRequestType allows).
   */
  async function dropReqType(event: DragEvent): Promise<void> {
    const transfer = event.dataTransfer;
    if (!transfer) return;
    const payload = decodeDrag(transfer.getData(DRAG_MIME));
    const market = decodeMarketItemDrag(transfer.getData(MARKET_ITEM_DRAG_MIME)).keys().next().value;
    const typeID = payload?.kind === "inventoryItem" ? payload.typeID : market;
    if (!typeID) return;
    event.preventDefault();
    const facts = (await flow.typeFacts([typeID]).catch(() => null))?.get(typeID) ?? null;
    if (facts && facts.published === false) return;
    flow.requestNames([{ kind: "type", id: typeID }]);
    for (let wait = 0; wait < 20 && !nameOf("type", typeID, ""); wait++) await new Promise((done) => setTimeout(done, 100));
    reqTypeText = nameOf("type", typeID, "");
    parsedReqType = null;
    reqTypeChoices = null;
    if (reqTypeText.trim()) await parseItemType();
  }
  /**
   * The Name field is an isCharCorpOrAllianceField (baseSingleLineEdit.py OndDropCharCorpOrAlliance, SetValueAfterDragging):
   * a dragged character, corporation or alliance sets the field to its name - the name change ticks Private
   * (OnChangePrivateName) - and Next searches that name as typed (FinishPage0 does not use the dragged value). Here a
   * dragged pilot (CHARACTER_DRAG_MIME) or a dropped Show Info link of a character, corporation (type 2) or alliance
   * (16159).
   */
  async function dropOwnerName(event: DragEvent): Promise<void> {
    const characterID = droppedCharacter(event);
    let ownerID = characterID ?? 0, ownerName = "";
    if (!ownerID) {
      const raw = event.dataTransfer?.getData(LINK_DRAG_TYPE);
      if (!raw) return;
      let link: unknown;
      try { link = JSON.parse(raw); } catch { return; }
      const one = Array.isArray(link) ? (link.length === 1 ? link[0] : null) : link;
      const url = one && typeof (one as { url?: unknown }).url === "string" ? (one as { url: string }).url : "";
      const m = /^showinfo:(\d+)\/\/(\d+)/.exec(url);
      if (!m) return;
      const typeID = Number(m[1]), itemID = Number(m[2]);
      if (!(typeID === 2 || typeID === 16159 || isCharacterOwner(itemID))) return;
      ownerID = itemID;
      ownerName = plainText(String((one as { text?: unknown }).text ?? ""));
    }
    event.preventDefault();
    if (!ownerName) {
      flow.requestNames([{ kind: "owner", id: ownerID }]);
      for (let wait = 0; wait < 20 && !resolvedName($names.resolved, "owner", ownerID, ""); wait++) await new Promise((done) => setTimeout(done, 100));
      ownerName = resolvedName($names.resolved, "owner", ownerID, "");
    }
    if (!ownerName) return;
    name = ownerName;
    choices = null;
    avail = 1;
  }
  /**
   * PopulateReqItemScroll's rows are listentry.Item (label '%s<t>%s' % (name, qty) - the quantity a bare integer, the
   * type's icon, no InfoIcon: showinfo False; ignoreRightClick so the right click does not click). A click selects the
   * row (Generic: Ctrl adds or takes one, Shift a range). GetReqItemMenu: GetSelectedNodes (the row selected first
   * where it is not) each give Remove Item - RemoveRequestItem of every selected row - and, one row alone,
   * GetMenuFromItemIDTypeID(None, typeID, includeMarketDetails=True): Show Info, View in Industry for a blueprint
   * category, View Market Details where it has a market group, Find in Contracts and Find Personal Assets where it is
   * published, Compare for compareCategories.
   */
  $effect(() => { flow.requestWords(["UI/Generic/SplitStack", "UI/Commands/ShowInfo", "UI/Industry/ViewInIndustry", "UI/Compare/CompareButton",
    "UI/Inventory/ItemActions/ViewTypesMarketDetails", "UI/Inventory/ItemActions/FindInContracts", "UI/Inventory/ItemActions/FindPersonalAssets", "UI/Inventory/AssetSearch/KeywordTypeExact"]); });
  let reqSelected = $state.raw<ReadonlySet<number>>(new Set());
  let reqLastIndex: number | null = null;
  function clickReqRow(event: MouseEvent, index: number, typeID: number): void {
    const order = [...reqItems.keys()];
    if (event.shiftKey && reqLastIndex !== null) {
      const [from, to] = reqLastIndex < index ? [reqLastIndex, index] : [index, reqLastIndex];
      reqSelected = new Set(order.slice(from, to + 1));
      return;
    }
    if (event.ctrlKey || event.metaKey) {
      const next = new Set(reqSelected);
      if (next.has(typeID)) next.delete(typeID); else next.add(typeID);
      reqSelected = next;
    } else {
      reqSelected = new Set([typeID]);
    }
    reqLastIndex = index;
  }
  async function openReqItemMenu(event: MouseEvent, index: number, typeID: number): Promise<void> {
    event.preventDefault();
    const x = event.clientX, y = event.clientY;
    if (!reqSelected.has(typeID)) { reqSelected = new Set([typeID]); reqLastIndex = index; }
    const selected = [...reqSelected].filter((id) => reqItems.has(id));
    const entries: ContextEntry[] = [{ label: word(WORD.removeItem, "Remove Item"), run: () => {
      const next = new Map(reqItems);
      for (const id of selected) next.delete(id);
      reqItems = next;
      reqSelected = new Set();
    } }];
    if (selected.length === 1) {
      const facts = (await flow.typeFacts([typeID]).catch(() => null))?.get(typeID) ?? null;
      entries.push({ label: word("UI/Commands/ShowInfo", "Show Info"), info: true, run: () => showInfo({ kind: "type", typeID }) });
      if ((facts?.categoryID === 9 || facts?.categoryID === 34) && openIndustry) entries.push({ label: word("UI/Industry/ViewInIndustry", "View in Industry"), run: () => { flow.requestIndustryBlueprintPreview(typeID, true); openIndustry?.(); } });
      if (facts?.marketGroupID != null) entries.push({ label: word("UI/Inventory/ItemActions/ViewTypesMarketDetails", "View Market Details"), run: () => showMarketDetails(typeID) });
      if (facts?.published === true) {
        entries.push({ label: word("UI/Inventory/ItemActions/FindInContracts", "Find in Contracts"), run: () => findInContracts(typeID) });
        entries.push({ label: word("UI/Inventory/ItemActions/FindPersonalAssets", "Find Personal Assets"),
          run: () => findInPersonalAssets(assetSearchTextForType(word("UI/Inventory/AssetSearch/KeywordTypeExact", ""), nameOf("type", typeID, String(typeID)))) });
      }
      if (facts?.categoryID != null && COMPARE_CATEGORIES.includes(facts.categoryID)) entries.push({ label: word("UI/Compare/CompareButton", "Compare"), run: () => typeCompareTarget.ask([{ typeID, itemID: null }]) });
    }
    reqItemMenu.open(x, y, entries);
  }

  function finishStep2(): boolean {
    const p = Math.trunc(amount(price)), r = Math.trunc(amount(reward)), c = Math.trunc(amount(collateral));
    price = String(p); reward = String(r); collateral = String(c);
    if (description.length > 50) {
      info(word(WORD.titleTooLong, `The description is ${description.length} letters long; the most is 50.`, { length: description.length, maxLength: 50 }));
      return false;
    }
    const assigneeID = avail === 0 ? null : assignee?.id ?? null;
    if (type === 2) {
      if (p < 1_000_000 && avail === 0) { info(word(WORD.minimumBid, "The starting bid is too low.", { minimumBid: 1_000_000 })); return false; }
      if (p > c && c > 0) { info(word(WORD.bidOverBuyout, "The starting bid cannot be over the buyout price.")); return false; }
    } else if (batch) {
      if (r) { flow.sayDialog("ConMultiContracCannotOfferIsk", null, "You cannot offer ISK on an assembled ship contract."); return false; }
      if (reqItems.size) { flow.sayDialog("ConMultiContractCannotAskForItems", null, "You cannot request items on an assembled ship contract."); return false; }
      if (!assigneeID && p < 1000) { info(word(WORD.requestNotMet, "Ask for at least 1,000 ISK.", { minimum: 1000 })); return false; }
      if (!chosenItems.length) { flow.sayDialog("ConMultiContractSelectShip", null, "Select at least one ship."); return false; }
    } else if (type === 1) {
      if (p !== 0 && r !== 0) { info(word(WORD.giveAndReceive, "You cannot both give and receive ISK.")); return false; }
      if (!assigneeID && reqItems.size === 0 && p < 1000) { info(word(WORD.requestNotMet, "Ask for at least 1,000 ISK.", { minimum: 1000 })); return false; }
      if (reqTypeText.trim() !== "") { info(word(WORD.mustClickAdd, "Press Add Item to add the item you typed.")); return false; }
      if (!assigneeID && (reqItems.size > 0 || p > 0) && chosenItems.length === 0 && r === 0) { info(word(WORD.oneSided, "You cannot ask for something for nothing.")); return false; }
    } else if (type !== 3) {
      return false;
    }
    saveContractValue(`${settingPrefix}expiretime_${type}`, String(expireTime));
    if (type === 3) saveContractValue(`${settingPrefix}duration_3`, String(Math.min(365, Math.max(1, Math.trunc(Number(duration)) || 1))));
    return true;
  }

  /**
   * The fourth step (BuildPage3 / WriteConfirm): the table of Contract Type, Description (or NoneParen), Availability
   * (Public with RegionName of the start, or Private and the assignee), Location, Expiration (TimeLeftWithoutCaption),
   * then GetPaymentRows' Sales Tax, Broker's Fee and Deposit, a line, and an item exchange's I Will Pay, I Will Receive,
   * Items For Sale (NameXQuantity each) and Items Required, or an auction's Starting Bid, Buyout Price and Items For
   * Sale; Next reads Finish. The fees are contractscommon.CalcContractFees with the pilot's Broker Relations (3446) and
   * Accounting (16622) levels: sales tax const_conSalesTax 1% less 0.1% an Accounting level times the cost multiplier
   * (courier 0.1), at least 10,000 and at most 1,000,000,000 x (1 - 0.1 x Accounting); broker's fee 0.4% less 0.02% a
   * Broker Relations level, plus 0.05% a day past the first, at least 10,000, at most 100,000,000 x (1 - 0.05 x Broker
   * Relations), times 1 + 0.05 a day past the first; the deposit 1% x the multiplier, at least 100,000 (10,000 for a
   * courier), at most 100,000,000, for a public contract only; a private one pays the minimum broker's fee and no tax or
   * deposit. A picked container's or ship's things follow it in the item lists (data.childItems, NameXQuantityChild).
   * Not here: the faction warfare fee adjustment (GetAdjustedFeePercentage).
   */
  const confirmTime = $derived(page === 3 ? Date.now() : 0);
  let startRegion = $state.raw<{ id: number; name: string } | null>(null);
  $effect(() => {
    startRegion = null;
    if (page !== 3 || avail !== 0 || !startStation) return;
    const station = startStation;
    let current = true;
    // The station table already identifies NPC systems. Only player structures
    // need a directory lookup. Discard a late reply if the pilot goes back.
    void flow.dockableSolarSystem(station).then(async (systemID) => {
      if (!systemID || !current) return;
      const info = await flow.mapLocationShowInfo(systemID);
      const region = info?.parents.find((p) => p.typeID === 3);
      if (!region || !current) return;
      await flow.resolveNamesNow([{ kind: "evelocation", id: region.itemID }]);
      if (current) startRegion = { id: region.itemID, name: region.name };
    }).catch(() => {});
    return () => { current = false; };
  });
  function fmtIsk(value: number): string { return `${Math.round(value).toLocaleString("en-US")} ISK`; }
  /** FmtISK(value) with its default showFractionsAlways=1: two places always. */
  function fmtIskFractions(value: number): string { return `${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ISK`; }
  function iskWithDescription(value: number): string {
    const whole = fmtIsk(value), abs = Math.abs(value);
    const step: [number, number, string, string] | null = abs >= 1e12 ? [1e10, 1e12, WORD.trillions, "trillion"] : abs >= 1e9 ? [1e7, 1e9, WORD.billions, "billion"]
      : abs >= 1e6 ? [1e4, 1e6, WORD.millions, "million"] : abs >= 1e4 ? [10, 1e3, WORD.thousands, "thousand"] : null;
    if (!step) return whole;
    const amount = Math.trunc(value / step[0]) / 100;
    return word(step[2], `${whole} (${amount.toFixed(2)} ${step[3]})`, { iskAmount: whole, amount });
  }
  function contractFees(p: number, r: number, days: number) {
    const base = Math.max(p, r), extraDays = Math.trunc(days) - 1, mult = type === 3 ? 0.1 : 1;
    const accounting = level(16622), broker = level(3446);
    const tax = (0.01 - accounting * 0.001) * mult;
    const taxAmt = Math.trunc(Math.min(Math.max(base * tax, 10000), 1_000_000_000 * (1 - accounting * 0.1)));
    let fee = (0.004 - broker * 0.0002) * mult;
    const feeAmt = Math.trunc(Math.min(Math.max(base * fee, 10000), 100_000_000 * (1 - broker * 0.05))) * (1 + extraDays * 0.05);
    fee += extraDays * 0.0005;
    const depositPct = 0.01 * mult, minDeposit = type === 3 ? 10000 : 100000;
    const depositAmt = avail === 0 ? Math.trunc(Math.min(Math.max(base * depositPct, minDeposit), 100_000_000)) : 0;
    return { tax, taxAmt, fee, feeAmt, depositPct: avail === 0 ? depositPct : 0, depositAmt, minDeposit, accounting };
  }
  // The fees' percentages are Python floats (ret.salesTax * 100.0 and the like): [numeric] with no places writes a float to two.
  const percent = (fraction: number) => (fraction * 100).toFixed(2);
  const asFloat = (value: number) => ({ type: "float", value });
  /** A row's value with a Show Info link in it (BuildPage3: the private assignee's showinfo link, Location by GetShowInfoLink). */
  type ConfirmRow = readonly [string, string, { readonly text: string; readonly subject: InfoSubject }?];
  const confirmRows = $derived.by((): (ConfirmRow | null)[] => {
    if (page !== 3) return [];
    const p = Math.trunc(amount(price)), r = Math.trunc(amount(reward)), c = Math.trunc(amount(collateral));
    let typeText = type === 1 ? word(WORD.typeExchange, "Item Exchange") : type === 2 ? word(WORD.typeAuction, "Auction") : word(WORD.typeCourier, "Courier");
    if (batch) typeText += " / " + word(WORD.assembled, "Assembled Ships");
    const count = batch ? chosenItems.length : 1;
    const perContract = (amountText: string, value: number, totalColor = "red"): string => {
      if (count <= 1) return amountText;
      const totalText = fmtIsk(count * value);
      return word(WORD.perContract, `${amountText} per contract (${totalText} total)`, { amountText, totalText, totalColor });
    };
    const availText = avail > 0 ? `${word(WORD.private, "Private")} (${assignee?.name || resolvedName($names.resolved, "owner", assignee?.id ?? 0, "")})`
      : word(WORD.public, "Public") + (startRegion ? word(WORD.regionName, ` (${startRegion.name})`, { region: startRegion.id }) : "");
    const expireAt = new Date(confirmTime + expireTime * 60000), pad = (n: number) => String(n).padStart(2, "0");
    const at = `${expireAt.getUTCFullYear()}.${pad(expireAt.getUTCMonth() + 1)}.${pad(expireAt.getUTCDate())} ${pad(expireAt.getUTCHours())}:${pad(expireAt.getUTCMinutes())}`;
    const span = expireOptions.find((o) => o.value === expireTime)?.text ?? "";
    const assigneeName = assignee?.name || resolvedName($names.resolved, "owner", assignee?.id ?? 0, "");
    const assigneeSubject: InfoSubject | null = avail > 0 && assignee?.id ? (avail === 2 ? { kind: "corporation", corporationID: assignee.id } : avail === 3 ? { kind: "alliance", allianceID: assignee.id }
      : isCharacterOwner(assignee.id) ? { kind: "character", characterID: assignee.id } : { kind: "corporation", corporationID: assignee.id }) : null;
    const stationName = nameOf("evelocation", startStation, String(startStation));
    const rows: (ConfirmRow | null)[] = [
      [word(WORD.contractType, "Contract Type"), typeText],
      [word(WORD.descriptionRow, "Description"), description || word(WORD.noneParen, "(None)")],
      assigneeSubject && assigneeName ? [word(WORD.availability, "Availability"), availText, { text: assigneeName, subject: assigneeSubject }] : [word(WORD.availability, "Availability"), availText],
      startStation ? [word(WORD.location, "Location"), stationName, { text: stationName, subject: { kind: "spaceObject", itemID: startStation, typeID: null } }] : [word(WORD.location, "Location"), word(WORD.noneParen, "(None)")],
      [word(WORD.expiration, "Expiration"), word(WORD.timeLeft, `${span} (${at})`, { timeLeft: at, expireTime: span })],
    ];
    const fees = contractFees(p, r, expireTime / 1440);
    if (avail > 0) {
      rows.push([word(WORD.salesTax, "Sales Tax"), perContract(word(WORD.noneParen, "(None)"), 0)],
        [word(WORD.brokersFee, "Broker's Fee"), perContract(fmtIsk(10000), 10000)],
        [word(WORD.deposit, "Deposit"), perContract(fmtIsk(0), 0)]);
    } else {
      let taxText = word(WORD.iskPercent, `${fmtIsk(fees.taxAmt)} (${percent(fees.tax)}%)`, { numISK: fmtIsk(fees.taxAmt), percentage: asFloat(fees.tax * 100) });
      // GetFeeTextAndAmounts: a courier pays no sales tax (NoneParen).
      if (type === 3) taxText = word(WORD.noneParen, "(None)");
      if (type === 2) {
        const top = contractFees(c < p ? 10_000_000_000_000 : c, r, expireTime / 1440);
        taxText = word(WORD.percentOfSales, `${percent(0.01 - fees.accounting * 0.001)}% of the sales price, at most ${iskWithDescription(top.taxAmt)}`, { percent: asFloat(100 * (0.01 - fees.accounting * 0.001)), formattedISKWithUnits: iskWithDescription(top.taxAmt) });
      }
      const feeText = fees.feeAmt === 10000 ? word(WORD.iskMinimum, `${fmtIsk(fees.feeAmt)} (minimum)`, { numISK: fmtIsk(fees.feeAmt) })
        : word(WORD.iskPercent, `${fmtIsk(fees.feeAmt)} (${percent(fees.fee)}%)`, { numISK: fmtIsk(fees.feeAmt), percentage: asFloat(fees.fee * 100) });
      const depositText = fees.depositAmt === fees.minDeposit ? word(WORD.iskMinimum, `${fmtIsk(fees.depositAmt)} (minimum)`, { numISK: fmtIsk(fees.depositAmt) })
        : word(WORD.iskPercent, `${fmtIsk(fees.depositAmt)} (${percent(fees.depositPct)}%)`, { numISK: fmtIsk(fees.depositAmt), percentage: asFloat(fees.depositPct * 100) });
      rows.push([word(WORD.salesTax, "Sales Tax"), perContract(taxText, fees.taxAmt)],
        [word(WORD.brokersFee, "Broker's Fee"), perContract(feeText, fees.feeAmt)],
        [word(WORD.deposit, "Deposit"), perContract(depositText, fees.depositAmt)]);
    }
    if (batch) {
      const ships = chosenItems.map((ship, index) => {
        const name = itemDetails(ship), numItems = contentCounts.get(ship.itemID) ?? 0;
        const label = nameOf("type", ship.typeID, String(ship.typeID)) + (name ? ` (${name})` : "");
        const contents = numItems ? "\n    " + word(WORD.contentCount, `Contains ${numItems} items`, { numItems }) : "";
        return `${index + 1}. ${label}${contents}`;
      });
      rows.push([word(WORD.iWillReceive, "I will receive"), perContract(iskWithDescription(p), p, "green")], null,
        [word(WORD.numContracts, "Number of contracts"), String(count)], [word(WORD.itemsForSale, "Items for sale"), ships.join("\n")]);
      return rows;
    }
    rows.push(null);
    // BuildPage3's item lists: each item NameXQuantity, then the things in it (data.childItems) NameXQuantityChild, quantity as read.
    const forSale = chosenItems.flatMap((item) => [
      word(WORD.nameXQuantity, `${nameOf("type", item.typeID, "")} x ${item.stacksize.toLocaleString("en-US")}`, { typeID: item.typeID, quantity: item.stacksize.toLocaleString("en-US") }),
      ...(childItems.get(item.itemID) ?? []).map((child) => word(WORD.nameXQuantityChild, `    ${nameOf("type", child.typeID, "")} x ${child.stacksize}`, { typeID: child.typeID, quantity: child.stacksize })),
    ]).join("\n");
    if (type === 1) {
      rows.push([word(WORD.iWillPay, "I will pay"), iskWithDescription(r)], [word(WORD.iWillReceive, "I will receive"), iskWithDescription(p)],
        [word(WORD.itemsForSale, "Items For Sale"), forSale],
        [word(WORD.itemsRequired, "Items Required"), [...reqItems].map(([typeID, qty]) => word(WORD.nameXQuantity, `${nameOf("type", typeID, "")} x ${qty.toLocaleString("en-US")}`, { typeID, quantity: qty.toLocaleString("en-US") })).join("\n")]);
    } else if (type === 2) {
      rows.push([word(WORD.startingBid, "Starting Bid"), iskWithDescription(p)], [word(WORD.buyoutPrice, "Buyout Price"), c > 0 ? iskWithDescription(c) : word(WORD.noneParen, "(None)")],
        [word(WORD.itemsForSale, "Items For Sale"), forSale]);
    } else {
      // BuildPage3_AddCourierOptions: Reward, Collateral, Destination, Days To Complete, Volume (NumericVolume), Items.
      // FmtAmt(volume, showFraction=decimalPlaces): two places, or under 1 m³ enough for two significant digits, the float written to them.
      const places = chosenVolume > 0 && chosenVolume < 1 ? Math.trunc(-Math.ceil(Math.log10(chosenVolume)) + 2) : 2;
      const v = chosenVolume === 0 ? "0" : formatNumeric(chosenVolume, { useGrouping: true, decimalPlaces: places });
      rows.push([word(WORD.reward, "Reward"), iskWithDescription(r)], [word(WORD.collateral, "Collateral"), iskWithDescription(c)],
        endStation ? [word(WORD.destination, "Destination"), endStation.name, { text: endStation.name, subject: { kind: "spaceObject", itemID: endStation.id, typeID: null } }] : [word(WORD.destination, "Destination"), ""], [word(WORD.daysToComplete, "Days To Complete"), String(Math.min(365, Math.max(1, Math.trunc(Number(duration)) || 1)))],
        [word(WORD.itemVolume, "Volume"), word(WORD.numericVolume, `${v} m³`, { volume: v })], [word(WORD.items, "Items"), forSale]);
    }
    return rows;
  });

  // ShowCreatedContracts opens the first new contract after the server accepts the confirmed terms.
  async function finish(): Promise<void> {
    if (!(await flow.askClientDialogWith("ConConfirmCreateContract", {}, "Create this contract?", true).catch(() => false))) return;
    const ids = await flow.createContract({
      contractType: type, assignedToID: avail === 0 ? 0 : assignee?.id ?? 0, minutesExpire: expireTime,
      numDays: type === 3 ? Math.min(365, Math.max(1, Math.trunc(Number(duration)) || 1)) : 0,
      startStationID: startStation, destinationID: type === 3 ? endStation?.id ?? 0 : 0, price: Math.trunc(amount(price)), reward: Math.trunc(amount(reward)),
      collateral: Math.trunc(amount(collateral)), title: description, description: "",
      corporateDivision: forCorp ? division : undefined, multiContract: batch,
      itemList: chosenItems.map((item) => [item.itemID, item.stacksize] as const), requestItemTypeList: type === 1 && !batch ? [...reqItems].map(([typeID, qty]) => [typeID, qty] as const) : [],
    });
    if (ids.length > 1 && batch && showCreated) showCreated();
    else if (ids.length) await flow.openContract(ids[0]!).catch(() => {});
    if (batch && ids.length < chosenItems.length) {
      // Refresh from inventory after a refusal or partial result. Never resubmit an escrowed hull.
      page = 1;
      contentCounts = new Map();
      outstanding = await flow.numOutstandingContracts().catch(() => null);
    } else if (ids.length) onClose?.();
  }

  /**
   * FinishStep (createContractWnd.py 1230 to 1248) on the first step: a type other than the last pass's - not on the
   * window's first pass (its 'first' flag), so a copy or items it opened with stay - runs ResetWizard (1526 to 1534):
   * the items, requested items, start and end stations and every later field cleared; the first step's own fields
   * (type, availability, name) are set again from the form.
   */
  let lastPassType: number | null = null;
  let lastBatch = false;
  function resetWizard(): void {
    chosen = new Set();
    reqItems = new Map();
    childItems = new Map();
    contentCounts = new Map();
    requestItems = false;
    startStation = here ?? 0;
    division = 0;
    endStation = null;
    shipToText = "";
    shipToChoices = null;
    shipToNone = "";
    price = "0";
    reward = "0";
    collateral = "0";
    description = "";
    duration = "1";
    copiedExpire = null;
  }
  /** OnCancel (1520 to 1523): ConAreYouSureYouWantToCancel (YESNO, Yes suppressible), then the window closed. */
  async function cancel(): Promise<void> {
    if (await flow.askClientDialogWith("ConAreYouSureYouWantToCancel", {}, "Are you sure you want to cancel?", true).catch(() => false)) onClose?.();
  }
  async function next(): Promise<void> {
    if (busy) return;
    if (forCorp && !manager) { info("The Contract Manager role is required."); return; }
    if (page === 0) {
      if (lastPassType !== null && (type !== lastPassType || batch !== lastBatch)) resetWizard();
      lastPassType = type;
      if (batch) {
        reward = "0";
        reqItems = new Map();
        requestItems = false;
      }
      lastBatch = batch;
    }
    if (page === 3) {
      busy = true;
      try { await finish(); } catch (cause) { info(cause instanceof Error ? cause.message : String(cause)); } finally { busy = false; }
      return;
    }
    if (page > 2) return;
    busy = true;
    try {
      if (page === 0 ? await finishPage0() : page === 1 ? await finishStep1() : (type !== 3 || await finishCourier()) && finishStep2()) {
        page += 1;
        if (page === 2) savedOptions = { price, reward, collateral, description, expireTime, duration };
      }
    } finally {
      busy = false;
    }
  }

  /**
   * OnStepChange(-1): GotoPage(currPage - 1) without FinishStep, so the Select Options form (price, reward, collateral,
   * expiration, days, description) is not processed into self.data - BuildPage2 shows data's values again when it is
   * next built, and what was typed there since its last Next is gone. The picked items (ChangeItemSelection) and the
   * requested items are written as they change and stay; the first step hides Previous (BuildPage0).
   */
  let savedOptions: { price: string; reward: string; collateral: string; description: string; expireTime: number; duration: string } | null = null;
  function previous(): void {
    if (busy || page === 0) return;
    if (page === 2 && savedOptions) ({ price, reward, collateral, description, expireTime, duration } = savedOptions);
    page -= 1;
  }

  /**
   * CreateContractWnd.CopyContract (createContractWnd.py 160 to 221) of a contract the details window's Copy Contract
   * gives (contractCopy.ts): the type, the start station, the expiration 1440 x the whole days between issued and
   * expired, the days, the description the title, the availability (public 0; the corporation 2 and the alliance 3
   * without an assignee; else private with the assignee's name), the price, reward and collateral and the requested
   * items; a courier keeps its end station (shown in Ship To at step 2) and says ConCopyContractCourier. The sold items
   * are looked for in the start station's hangar (copyContracts.CopyContractObject, flagHangar, not the ship): a stack
   * of the same type and quantity for an item; blueprints by copy or original, smallest stacks first up to the
   * quantity; any not found said as ConCopyContractMissingItems (types: '  •' NameXQuantity lines joined by <br>),
   * any blueprint as ConCopyContractBlueprint.
   */
  let copiedExpire: number | null = null;
  let copiedAssignee: number | null = null;
  const contractCopy = takeContractCopy();
  if (contractCopy) {
    busy = true;
    void applyCopy(contractCopy).catch(cause => info(cause instanceof Error ? cause.message : String(cause)))
      .finally(() => { busy = false; });
  }
  // CreateContractWnd ApplyAttributes contractItems / _SetStartVariablesInData (140 to 160): the first item's station the
  // start (where items may be contracted from), the items picked; the window still opens on its first step.
  const startItems = takeContractItems();
  markCreateWindowOpen(true);
  onDestroy(() => markCreateWindowOpen(false));
  if (startItems?.length) {
    const source = startItems[0]!;
    startStation = source.stationID;
    forCorp = source.corporateDivision !== undefined;
    division = source.corporateDivision ?? 0;
    chosen = new Set(startItems.filter(item => item.stationID === source.stationID &&
      item.corporateDivision === source.corporateDivision).map(item => item.itemID));
  }
  $effect(() => {
    if (copiedAssignee === null || name !== "") return;
    const resolved = resolvedName($names.resolved, "owner", copiedAssignee, "");
    if (resolved) { name = resolved; assignee = { id: copiedAssignee, name: resolved }; }
  });
  async function applyCopy({ contract: c, items: rows, corporateDivision }: ContractCopy): Promise<void> {
    type = c.type;
    startStation = c.startStationID;
    forCorp = c.forCorp;
    division = forCorp ? corporateDivision ?? 115 : 0;
    const DAY = 864_000_000_000n;
    copiedExpire = 1440 * Number(((c.dateExpired ?? 0n) - (c.dateIssued ?? 0n)) / DAY);
    expireTime = copiedExpire;
    duration = String(c.numDays);
    description = c.title;
    let assigneeID = c.assigneeID;
    if (c.availability === 0) avail = 0;
    else if (assigneeID === corpID) { avail = 2; assigneeID = null; }
    else if (allianceID && assigneeID === allianceID) { avail = 3; assigneeID = null; }
    else avail = 1;
    if (assigneeID) {
      copiedAssignee = assigneeID;
      assignee = { id: assigneeID, name: "" };
      flow.requestNames([{ kind: "owner", id: assigneeID }]);
    }
    price = String(Number(c.price ?? 0));
    reward = String(Number(c.reward ?? 0));
    collateral = String(Number(c.collateral ?? 0));
    // data.endStation = c.endStationID (166): BuildPage2_AddCourierOptions then shows it in Ship To (SearchStation).
    if (c.type === 3 && c.endStationID > 0) {
      const stationID = c.endStationID, solarSystemID = c.endSolarSystemID > 0 ? c.endSolarSystemID : null;
      void flow.resolveNamesNow([{ kind: "evelocation", id: stationID }]).catch(() => {}).then(() => {
        if (!endStation) pickShipTo({ id: stationID, name: nameOf("evelocation", stationID, String(stationID)), solarSystemID });
      });
    }
    const asked = new Map<number, number>();
    for (const row of rows) if (!row.inCrate) asked.set(row.typeID, (asked.get(row.typeID) ?? 0) + row.quantity);
    reqItems = asked;
    requestItems = asked.size > 0;
    if (c.type === 3) flow.sayDialog("ConCopyContractCourier", null, "The courier contract was copied.");
    const sold = rows.filter((row) => row.inCrate);
    if (!sold.length) return;
    const facts = await flow.typeFacts([...new Set(sold.map((row) => row.typeID))]).catch(() => null);
    const isBlueprint = (typeID: number) => facts?.get(typeID)?.categoryID === 9;
    const sellItems = new Map<number, number>(), sellCopies = new Map<number, number>(), sellOriginals = new Map<number, number>();
    for (const row of sold) {
      const into = isBlueprint(row.typeID) ? (row.copy ? sellCopies : sellOriginals) : sellItems;
      into.set(row.typeID, (into.get(row.typeID) ?? 0) + row.quantity);
    }
    const inHangar = (await flow.contractItemsAt(c.startStationID, forCorp)).filter(item =>
      item.itemID !== shipID && (forCorp ? inContractDivision(item.flagID, division) : item.flagID === 4));
    const found: number[] = [];
    const missing: [number, number][] = [];
    for (const [typeID, qty] of sellItems) {
      const hit = inHangar.find((item) => item.typeID === typeID && item.stacksize === qty);
      if (hit) found.push(hit.itemID); else missing.push([typeID, qty]);
    }
    for (const [wanted, findCopies] of [[sellCopies, true], [sellOriginals, false]] as const) {
      for (const [typeID, qty] of wanted) {
        let got = 0;
        const picked: number[] = [];
        for (const item of inHangar.filter((one) => one.typeID === typeID).sort((a, b) => a.stacksize - b.stacksize)) {
          if (picked.length >= qty) break;
          if ((item.singleton === 2) !== findCopies) continue;
          if (got + item.stacksize > qty) break;
          picked.push(item.itemID);
          got += item.stacksize;
        }
        found.push(...picked);
        if (got !== qty) missing.push([typeID, qty]);
      }
    }
    if (missing.length) {
      flow.requestNames(missing.map(([typeID]) => ({ kind: "type" as const, id: typeID })));
      const types = missing.map(([typeID, quantity]) => "  •" + word("UI/Contracts/ContractsService/NameXQuantity", `${nameOf("type", typeID, String(typeID))} x ${quantity}`, { typeID, quantity })).join("<br>");
      flow.sayDialog("ConCopyContractMissingItems", { type: "dict", entries: [["types", types]] }, "Some items of the copied contract were not found.");
    }
    chosen = new Set(found);
    if (sellCopies.size || sellOriginals.size) flow.sayDialog("ConCopyContractBlueprint", null, "The contract holds blueprints.");
  }
</script>

<div class="cc" data-create-contract>
  <header class="cc-top"><h2 data-create-contract-title>{title}</h2></header>
  {#if page === 0}
    <form class="cc-form" onsubmit={(event) => { event.preventDefault(); void next(); }}>
      <h3>{word(WORD.contractType, "Contract Type")}</h3>
      {#each TYPES as [value, label, own] (value)}
        <label><input type="radio" name="cc-type" data-create-contract-type={value} checked={type === value} onchange={() => { type = value; }} />{word(label, own)}</label>
      {/each}
      {#if shipLimit}
        <label class="cc-assembled" title={word(WORD.assembledHint, "Create a separate item exchange for each assembled ship.")}>
          <input type="checkbox" data-create-contract-batch disabled={busy || type !== 1} bind:checked={assembledShips} />
          {word(WORD.assembled, "Assembled Ships")}
        </label>
      {/if}
      <hr />
      <h3>{word(WORD.availability, "Availability")}</h3>
      <label><input type="radio" name="cc-avail" data-create-contract-avail="0" checked={avail === 0} onchange={() => { avail = 0; }} />{word(WORD.public, "Public")}</label>
      <label><input type="radio" name="cc-avail" data-create-contract-avail="1" checked={avail === 1} onchange={() => { avail = 1; }} />{word(WORD.private, "Private")}</label>
      <label class="cc-indent">{word(WORD.name, "Name")}
        <input type="text" data-create-contract-name style="width: 120px" value={name}
          oninput={(event) => { name = event.currentTarget.value; choices = null; if (name.trim()) avail = 1; }}
          ondragover={(event) => { if (event.dataTransfer?.types.some((t) => t === CHARACTER_DRAG_MIME || t === LINK_DRAG_TYPE)) event.preventDefault(); }}
          ondrop={(event) => void dropOwnerName(event)} /></label>
      <label class="cc-indent">{word(WORD.searchBy, "Search By")}
        <select style="width: 120px" value={searchBy} onchange={(event) => { searchBy = Number(event.currentTarget.value); saveContractValue(searchByKey, String(searchBy)); }}>
          {#each MATCH as [m, own], value (m)}<option {value}>{word(`UI/Search/UniversalSearch/${m}`, own)}</option>{/each}
        </select></label>
      {#if choices}
        <div data-create-contract-choices>
          <p>{word(WORD.manyFound, `${choices.length} found`, { itemCount: choices.length, groupNames: word(WORD.owners, "Owners"), searchTerm: name.trim() })}</p>
          <p>{word(WORD.selection, "Select one", { groupName: word(WORD.owner, "Owner") })}</p>
          {#each choices as owner (owner.id)}
            <button type="button" data-create-contract-choice={owner.id} onclick={() => { assignee = owner; name = owner.name; choices = null; }}>{owner.name}</button>
          {/each}
        </div>
      {/if}
      {#if corpID !== null && !isNpcCorporation(corpID)}
        <label><input type="radio" name="cc-avail" data-create-contract-avail="2" checked={avail === 2} onchange={() => { avail = 2; }} />{word(WORD.myCorp, "My Corporation")}</label>
      {/if}
      {#if allianceID}
        <label><input type="radio" name="cc-avail" data-create-contract-avail="3" checked={avail === 3} onchange={() => { avail = 3; }} />{word(WORD.myAlliance, "My Alliance")}</label>
      {/if}
      {#if manager}
        <hr />
        <label><input type="checkbox" data-create-contract-corporation checked={forCorp} disabled={busy}
          onchange={(event) => changeIssuer(event.currentTarget.checked)} />{issuerLabel}</label>
      {/if}
      <p class="cc-limits" data-create-contract-limits>{limitText}</p>
    </form>
  {:else if page === 1}
    <div class="cc-form" data-create-contract-pick>
      {#if batch}
        <p data-create-contract-capacity>{word(WORD.selectShips, `Select up to ${maxItems} assembled ships.`, { numShips: maxItems })}</p>
      {/if}
      <div class="cc-source">
        <select data-create-contract-station aria-label={word(WORD.selectStation, "Select station to get items from")}
          title={stationOptions.find(option => option.id === startStation)?.name}
          value={startStation} disabled={busy} onchange={(event) => { startStation = Number(event.currentTarget.value); clearOfferedItems(); }}>
          <option value={0}>{word(WORD.selectStation, "Select station to get items from")}</option>
          {#each stationOptions as option (option.id)}
            <option value={option.id}>{forCorp ? option.name : word(WORD.itemsInStation, `${option.name} (${option.count})`, { station: option.id, numItems: option.count })}</option>
          {/each}
        </select>
        {#if forCorp}
          <select data-create-contract-division aria-label={word(WORD.selectDivision, "Select division")}
            value={division} disabled={busy} onchange={(event) => { division = Number(event.currentTarget.value); clearOfferedItems(); }}>
            <option value={0}>{word(WORD.selectDivision, "Select division")}</option>
            {#each divisionNames as divisionName, index}
              <option value={corpDivisionFlag(index + 1)}>{divisionName || `Division ${index + 1}`}</option>
            {/each}
            {#if deliveries}<option value={CONTRACT_DELIVERIES}>{word(WORD.deliveries, "Deliveries")}</option>{/if}
          </select>
        {/if}
      </div>
      <table class="cc-items" data-create-contract-items>
        <thead><tr>
          <th>{#if shownItems.length}<input type="checkbox" data-create-contract-select-all checked={shownItems.length > 0 && chosenItems.length === shownItems.length}
            title={chosenItems.length === shownItems.length ? word(WORD.deselectAll, "Deselect All") : word(WORD.selectAll, "Select All")}
            onchange={(event) => { chosen = event.currentTarget.checked ? new Set(shownItems.map((item) => item.itemID)) : new Set(); }} />{/if}</th>
          {#each ITEM_HEADERS as [column, own] (column)}
            <th data-create-contract-sort={column} style="cursor: pointer" onclick={() => sortItemsBy(column)}>{word(column, own)}{itemSort?.by === column ? (itemSort?.reversed ? " ▲" : " ▼") : ""}</th>
          {/each}
        </tr></thead>
        <tbody>
          {#each shownItems as item, index (item.itemID)}
            <tr data-create-contract-item={item.itemID} draggable="true" title={rowTooltip(item)}
              onpointerenter={() => { if (item.categoryID === 6) void flow.requestShipTraits([item.typeID]).catch(() => {}); }}
              ondragstart={(event) => dragItemRow(event, item)} onclick={(event) => { if (!(event.target as HTMLElement).closest("input")) clickItemRow(event, index, item); }} oncontextmenu={(event) => openItemRowMenu(event, item)}>
              <td><input type="checkbox" checked={chosen.has(item.itemID)} onchange={(event) => toggleItem(item.itemID, event.currentTarget.checked)} /></td>
              <td>{#if typeIconUrl(item.typeID)}<img src={typeIconUrl(item.typeID)} width="16" height="16" alt="" />{/if}{nameOf("type", item.typeID, String(item.typeID))}</td>
              <td class="num">{String(item.stacksize)}</td>
              <td class="num">{item.volume === null ? "" : pyFloatText(item.volume)}</td>
              <td class="cc-details">{itemDetails(item)}<img class="cc-info" src={ITEM_INFO_ICON} width="16" height="16" alt="" data-create-contract-info={item.itemID}
                onclick={(event) => { event.stopPropagation(); showItemInfo(item); }} /></td>
            </tr>
          {/each}
        </tbody>
      </table>
      {#if stationsError}
        <p class="cc-hint">{stationsError}</p>
      {:else if !startStation}
        <p class="cc-hint">{word(WORD.pickStation, "Select a station")}</p>
      {:else if forCorp && !division}
        <p class="cc-hint">{word(WORD.pickDivision, "Select a station division")}</p>
      {:else if itemsError}
        <p class="cc-hint">{itemsError}</p>
      {:else if items === null}
        <p class="cc-hint">{word(WORD.gettingItems, "Getting items...")}</p>
      {:else if !shownItems.length}
        <p class="cc-hint">{batch ? word(WORD.noShips, "No ships found") : word(WORD.noItems, "No items found")}</p>
      {/if}
      <p class="cc-volume" data-create-contract-volume style={chosenItems.length > maxItems ? "color: red" : undefined}>
        {word(WORD.numberOfWithVolume, `${chosenItems.length} items, ${chosenVolume} m³`, { number: chosenItems.length, volume: chosenVolume.toLocaleString("en-US", { maximumFractionDigits: 2 }) })}</p>
    </div>
  {:else if page === 3}
    <div class="cc-form" data-create-contract-confirm>
      <table class="cc-confirm">
        <tbody>
          {#each confirmRows as row, index (index)}
            {#if row === null}
              <tr><td colspan="2"><hr /></td></tr>
            {:else}
              <tr data-create-contract-row><th>{row[0]}</th><td style="white-space: pre-line">{#if row[2] && row[1].includes(row[2].text)}{row[1].slice(0, row[1].indexOf(row[2].text))}<button type="button" class="evelink showInfo" data-create-contract-link onclick={() => showInfo(row[2]!.subject)}>{row[2].text}</button>{row[1].slice(row[1].indexOf(row[2].text) + row[2].text.length)}{:else}{row[1]}{/if}</td></tr>
            {/if}
          {/each}
        </tbody>
      </table>
    </div>
  {:else if page === 2 && type === 3}
    <div class="cc-form cc-options" data-create-contract-options>
      <label><span>{word(WORD.shipTo, "Ship To")}</span><input type="text" data-create-contract-field="endStationName" maxlength="80" style="width: 120px" value={shipToText}
        oninput={(event) => { shipToText = event.currentTarget.value; endStation = null; shipToChoices = null; shipToNone = ""; }}
        onblur={() => { if (!endStation && shipToText.trim()) void searchShipTo(); }}
        ondragover={(event) => { if (event.dataTransfer?.types.includes(LINK_DRAG_TYPE)) event.preventDefault(); }}
        ondrop={(event) => void dropShipTo(event)} />
        <button type="button" data-create-contract-search="endStation" onclick={() => void searchShipTo()}>{word(WORD.search, "Search")}</button></label>
      {#if shipToChoices}
        <div data-create-contract-ship-to-choices>
          {#each shipToChoices as place (place.id)}<button type="button" data-create-contract-ship-to={place.id} onclick={() => pickShipTo(place)}>{place.name}</button>{/each}
        </div>
      {:else if shipToNone}<p class="cc-hint">{shipToNone}</p>{/if}
      <label><span>{word(WORD.reward, "Reward")}</span><input type="text" data-create-contract-field="reward" style="width: 120px" bind:value={reward} onblur={() => { reward = String(amount(reward)); }} /></label>
      <label><span>{word(WORD.collateral, "Collateral")}</span><input type="text" data-create-contract-field="collateral" style="width: 120px" bind:value={collateral} onblur={() => { collateral = String(amount(collateral)); }} />
        <button type="button" data-create-contract-est="collateral" onclick={() => void estPrice((value) => { collateral = value; })}>{word(WORD.estPrice, "Est. Price")}</button></label>
      <label><span>{word(WORD.expiration, "Expiration")}</span><select data-create-contract-field="expiretime" style="width: 120px" bind:value={expireTime}>{#each expireOptions as option (option.value)}<option value={option.value}>{option.text}</option>{/each}</select></label>
      <label><span>{word(WORD.daysToComplete, "Days To Complete")}</span><input type="number" min="1" max="365" data-create-contract-field="duration" style="width: 60px" bind:value={duration} /></label>
      <label><span>{word(WORD.description, "Description (Optional)")}</span><input type="text" data-create-contract-field="description" style="width: 220px" bind:value={description} /></label>
      <hr />
      <p class="cc-courier-hint" data-create-contract-courier-hint style="white-space: pre-line; font-size: 10px">{courierHint.join("\n")}{#if routeWarning.length}{courierHint.length ? "\n" : ""}- {#each routeWarning as part, index (index)}{#if part.color}<span style:color={part.color} data-create-contract-route-class>{part.text}</span>{:else}{part.text}{/if}{/each}{/if}</p>
    </div>
  {:else if page === 2 && (type === 1 || type === 2)}
    <div class="cc-form cc-options" data-create-contract-options>
      {#if type === 1}
        {#if batch}
          <p data-create-contract-ship-options>{word(WORD.shipOptions, `The price applies to each of the ${chosenItems.length} contracts.`, { numShips: chosenItems.length })}</p>
        {:else}
          <label><span>{word(WORD.iWillPay, "I will pay")}</span><input type="text" data-create-contract-field="reward" style="width: 120px" bind:value={reward} onblur={() => { reward = String(amount(reward)); }} /></label>
        {/if}
        <label><span>{word(WORD.iWillReceive, "I will receive")}</span><input type="text" data-create-contract-field="price" style="width: 120px" bind:value={price} onblur={() => { price = String(amount(price)); }} />
          {#if !batch}<button type="button" data-create-contract-est="price" onclick={() => void estPrice((value) => { price = value; })}>{word(WORD.estPrice, "Est. Price")}</button>{/if}
        </label>
        <label><span>{word(WORD.expiration, "Expiration")}</span><select data-create-contract-field="expiretime" style="width: 120px" bind:value={expireTime}>{#each expireOptions as option (option.value)}<option value={option.value}>{option.text}</option>{/each}</select></label>
        <label><span>{word(WORD.description, "Description (Optional)")}</span><input type="text" data-create-contract-field="description" maxlength="50" style="width: 220px" bind:value={description} /></label>
        {#if !batch}<label class="cc-check"><input type="checkbox" data-create-contract-field="requestitems" bind:checked={requestItems} />{word(WORD.alsoRequest, "Also request items from buyer")}</label>{/if}
        {#if !batch && requestItems}
          <div class="cc-req" data-create-contract-request>
            <div class="cc-req-top">
              <button type="button" data-create-contract-req-import style="width: 32px; height: 32px; padding: 0; border: 0; background: none; cursor: pointer"
                title={`${plainText(word("UI/Contracts/ContractsWindow/ImportRequestedItemsListOption", "Import a list of requested items from the clipboard"))}

${plainText(word("UI/Market/MarketQuote/ImportShoppingListOptionHint", "One type to a line, with how many before or after its name.", { type1: 1230, type2: 34 }))}`}
                onclick={() => void importRequestedList()}><img src={clientTexture("res:/UI/Texture/Shared/pasteFrom.png")} width="28" height="28" alt="" /></button>
              <label><span>{word(WORD.itemType, "Item type")}</span><input type="text" data-create-contract-req-type value={reqTypeText}
                oninput={(event) => { reqTypeText = event.currentTarget.value; parsedReqType = null; reqTypeChoices = null; }}
                onkeydown={(event) => { if (event.key === "Enter") { event.preventDefault(); void parseItemType(); } }}
                onblur={() => { if (!parsedReqType && reqTypeText.trim()) void parseItemType(); }}
                ondragover={(event) => { if (event.dataTransfer?.types.some((t) => t === DRAG_MIME || t === MARKET_ITEM_DRAG_MIME)) event.preventDefault(); }}
                ondrop={(event) => void dropReqType(event)} /></label>
              <label><span>{word(WORD.itemQuantity, "Quantity")}</span><input type="number" min="1" data-create-contract-req-qty style="width: 50px" bind:value={reqQty} /></label>
              <button type="button" data-create-contract-req-add onclick={() => void addRequestItem()}>{word(WORD.addItem, "Add Item")}</button>
            </div>
            {#if reqTypeChoices}
              <!-- SelectItemTypeDlg's ListWnd: captioned SelectItemType, each row ItemTypeLine (item, categoryName). -->
              <div data-create-contract-req-choices role="listbox" aria-label={word(WORD.selectItemType, "Select Item Type")}>
                <p><b>{word(WORD.selectItemType, "Select Item Type")}</b></p>
                {#each reqTypeChoices as choice (choice.typeID)}<button type="button" data-create-contract-req-choice={choice.typeID} onclick={() => pickReqType(choice)}>{word(WORD.itemTypeLine, `${choice.name}${choice.category ? ` (${choice.category})` : ""}`, { item: choice.typeID, categoryName: choice.category ?? "" })}</button>{/each}
              </div>
            {/if}
            <table class="cc-items" data-create-contract-req-list>
              <thead><tr><th>{word(WORD.invItemName, "Name")}</th><th>{word(WORD.quantityHeader, "Quantity")}</th></tr></thead>
              <tbody>
                {#each [...reqItems] as [typeID, qty], index (typeID)}
                  <tr data-create-contract-req-item={typeID} class:selected={reqSelected.has(typeID)} onclick={(event) => clickReqRow(event, index, typeID)} oncontextmenu={(event) => void openReqItemMenu(event, index, typeID)}>
                    <td>{#if typeIconUrl(typeID)}<img src={typeIconUrl(typeID)} width="16" height="16" alt="" />{/if}{nameOf("type", typeID, String(typeID))}</td>
                    <td class="num">{String(qty)}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
            {#if !reqItems.size}<p class="cc-hint">{word(WORD.addItemsAbove, "Add items above")}</p>{/if}
          </div>
        {/if}
      {:else}
        <label><span>{word(WORD.startingBid, "Starting Bid")}</span><input type="text" data-create-contract-field="price" style="width: 120px" bind:value={price} onblur={() => { price = String(amount(price)); }} />
          <button type="button" data-create-contract-est="price" onclick={() => void estPrice((value) => { price = value; })}>{word(WORD.estPrice, "Est. Price")}</button></label>
        <label><span>{word(WORD.buyoutOptional, "Buyout Price (Optional)")}</span><input type="text" data-create-contract-field="collateral" style="width: 120px" bind:value={collateral} onblur={() => { collateral = String(amount(collateral)); }} /></label>
        <label><span>{word(WORD.auctionTime, "Auction Time")}</span><select data-create-contract-field="expiretime" style="width: 120px" bind:value={expireTime}>{#each expireOptions as option (option.value)}<option value={option.value}>{option.text}</option>{/each}</select></label>
        <label><span>{word(WORD.description, "Description (Optional)")}</span><input type="text" data-create-contract-field="description" style="width: 220px" bind:value={description} /></label>
      {/if}
    </div>
  {/if}
  <footer class="cc-buttons">
    <button type="button" data-create-contract-button="cancel" disabled={busy} onclick={() => void cancel()}>{word(WORD.cancel, "Cancel")}</button>
    {#if page > 0}
      <button type="button" data-create-contract-button="previous" disabled={busy} onclick={previous}>{word(WORD.previous, "Previous")}</button>
    {/if}
    <button type="button" data-create-contract-button="next" disabled={busy || (page === 1 && (stations === null || (!!startStation && (!forCorp || !!division) && items === null && !itemsError)))}
      onclick={() => void next()}>{page === 3 ? word(WORD.finish, "Finish") : word(WORD.next, "Next")}</button>
  </footer>
</div>

<style>
  .cc { display: flex; flex-direction: column; height: 100%; box-sizing: border-box; padding: 0 6px; }
  .cc-top { display: flex; align-items: center; gap: 6px; height: 42px; overflow: visible; }
  .cc-top h2 { font-size: 16px; margin: 0; }
  .cc-form { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 2px; }
  .cc-form h3 { font-size: 12px; margin: 6px 0 2px; }
  .cc-form label { display: flex; align-items: center; gap: 6px; margin: 0; min-height: 20px; }
  form.cc-form label input { margin: 0; }
  .cc-form input:is([type="checkbox"], [type="radio"]) {
    flex: none;
    width: 15px;
    height: 15px;
    min-height: 0;
    padding: 0;
    margin: 0;
    vertical-align: middle;
  }
  .cc-assembled { padding-left: 16px; }
  .cc-indent { padding-left: 16px; justify-content: space-between; max-width: 260px; }
  .cc-form hr { border: 0; border-top: 1px solid rgba(255, 255, 255, 0.15); width: 100%; }
  .cc-limits { margin-top: auto; padding: 0 6px 8px; font-size: 10px; color: #999999; }
  .cc-source { display: flex; gap: 4px; }
  .cc-source select { flex: 2; min-width: 0; }
  .cc-source select + select { flex: 1; }
  .cc-buttons { display: flex; justify-content: center; gap: 6px; padding: 6px 0; }
  .cc-items { width: 100%; border-collapse: collapse; font-size: 12px; }
  .cc-items th { text-align: left; font-weight: normal; opacity: 0.7; }
  .cc-items td img { display: inline-block; vertical-align: middle; margin-right: 4px; }
  .cc-items .num { text-align: right; }
  .cc-items .cc-details { position: relative; padding-right: 20px; }
  .cc-items tr.selected td { background: rgba(255, 255, 255, 0.12); }
  .cc-items td img.cc-info { position: absolute; right: 2px; top: 50%; transform: translateY(-50%); margin: 0; cursor: pointer; }
  .cc-hint { opacity: 0.6; text-align: center; }
  .cc-volume { margin-top: auto; text-align: right; padding: 0 6px; }
  .cc-options { gap: 8px; padding-top: 8px; }
  .cc-confirm { width: 98%; border-collapse: collapse; }
  .cc-confirm th { width: 100px; text-align: left; vertical-align: top; font-weight: bold; padding: 1px 4px 1px 0; }
  .cc-confirm hr { border: 0; border-top: 1px solid rgba(255, 255, 255, 0.15); }
  .cc-options label > span { display: inline-block; width: 150px; }
  .cc-options .cc-check { padding-top: 10px; }
  .cc-req { display: flex; flex-direction: column; gap: 4px; padding-top: 6px; }
  .cc-req-top { display: flex; align-items: center; gap: 8px; }
  .cc-req-top label > span { width: auto; margin-right: 4px; }
  .cc-buttons button { min-width: 84px; }
</style>
