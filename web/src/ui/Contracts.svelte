<script lang="ts">
  // Contracts page (goal R17, Slice B): the public delivery-job board, the
  // player's own contracts, and one contract in full.
  //
  // A pure reader of the store's contracts slice. Every identifier is
  // translated to a name in bridge/contracts.ts or resolved through the shared
  // name cache before it reaches this file. Nothing here shows a contractID, a
  // stationID, a systemID or a characterID (R7d) — a contract is identified by
  // who issued it, where it runs from and to, and what it pays. ISK is
  // formatted from decimal strings by `formatIsk`, never JS numbers, because it
  // exceeds 2^53 in ordinary play.
  //
  // ⚠ THE BOARD IS EXPECTED TO BE EMPTY, AND THE PANEL SAYS SO. EveJS has no
  // NPC/seed contract generator, so nothing exists to find until a player
  // creates a contract. That is a fact about this world, not a failure, and it
  // is stated plainly — and only when the browse actually SUCCEEDED and
  // returned nothing, never when it failed.
  //
  // ⚠ "OFFERED TO YOU" IS A LIST THE OTHER THREE CANNOT HOLD. A contract
  // someone reserved for you is not on the public board (it is not public), not
  // in "waiting" (that is what YOU issued) and not in "taken on" (nobody has
  // taken it yet). It used to be counted in the summary line and shown nowhere,
  // which read as a broken page. Its own tab is the whole fix.
  //
  // The one WRITE here is taking a contract on. It moves ISK and items and
  // cannot be undone, so it asks first, on a screen that says what changes
  // hands, and the button is dead while the write is in flight.
  import { getContext, onDestroy, onMount, untrack } from "svelte";
  import {
    CONTRACT_STATUS_OUTSTANDING,
    CONTRACT_TYPE_COURIER,
    CONTRACT_TYPE_ITEM_EXCHANGE,
    CONTRACT_AVAILABILITY,
    contractStatusLabel,
    contractTypeLabel,
    formatIsk,
    formatVolume,
    contractTitle,
    CONTRACT_TITLE_LABELS,
    type ContractSearchEntry,
  } from "../bridge/contracts.ts";
  import { contractsSearchTarget, type RelatedSearch } from "./contractsSearch.ts";
  import { CHARACTER_DRAG_MIME, dragCharacter, droppedCharacter } from "./characterDrag.ts";
  import MemberUserActions from "./MemberUserActions.svelte";
  import { isCharacterOwner } from "../bridge/ownerInfo.ts";
  import { isCorporationOwner } from "../bridge/mail.ts";
  import TypeIcon from "./TypeIcon.svelte";
  import BlueprintIcon from "./BlueprintIcon.svelte";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import { typeIconUrl } from "./typeIcons.ts";
  import { playUiEvent } from "../play/uiAudio.ts";
  import { celestialRouteEntries, isPlayerItemID, isWaypointPlace } from "../nav/waypoints.ts";
  import { showInfo } from "./showInfo.ts";
  import { askContractCopy } from "./contractCopy.ts";
  import { contractLinkUrl, startItemLinksDrag } from "./linkFollowers.ts";
  import { showMarketDetails } from "./marketDetails.ts";
  import { ROLE_GML, sessionHasRole } from "../bridge/gmWrites.ts";
  import { findInPersonalAssets } from "./assetsSearch.ts";
  import { findInContracts } from "./contractsSearch.ts";
  import { assetSearchTextForType } from "../bridge/assetSearch.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import { containerFlagLabel } from "../bridge/containerContents.ts";
  import { securityStatusColor, shownSecurity } from "../bridge/systemSecurity.ts";
  import { blueprintIconStyle } from "./blueprintIconStyle.ts";
  import type { JsonValue } from "../bridge/wire.ts";
  import { isSessionLost } from "../app/flow.ts";
  import { CONTRACT_POINTERS } from "../play/uiPointer.ts";
  import { DATE_LABELS, formatTemplate, plainText } from "../bridge/clientWords.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow } from "../app/flow.ts";
  import type { ContractItemRow, ContractRow } from "../store/types.ts";
  import { resolvedName } from "../store/names.ts";
  import { SECURITY_CLASS } from "../bridge/systemSecurity.ts";
  import { isNpcCorporation } from "../bridge/ownerInfo.ts";
  import { decodeDrag, decodeMarketItemDrag, DRAG_MIME, MARKET_ITEM_DRAG_MIME } from "./dragDrop.ts";
  import PlaceRouteMenu from "./PlaceRouteMenu.svelte";
  import { CONTRACT_BUTTON_LABELS, contractDetailsButtons, wallclockFiletime, type ContractButton } from "./contractDetailsButtons.ts";
  import OwnerPicture from "./OwnerPicture.svelte";
  import { portraitDefaultPath, portraitUrl, remoteImageUrl } from "./ownerImages.ts";

  // openCreateContract: contracts.OpenCreateContract, the start page's and My Contracts' Create Contract button (contractPanels.py 63, 208).
  // detailsOnly: the play page's ContractDetailsWindow standing alone (contracts.ShowContract opens it without the
  // contracts window) - only the open contract's details, no tab, search or list read.
  let { store, flow, openCreateContract, detailsOnly = false }: { store: ClientStore; flow: AppFlow; openCreateContract?: () => void; detailsOnly?: boolean } = $props();

  // svelte-ignore state_referenced_locally
  const contracts = store.contracts;
  // svelte-ignore state_referenced_locally
  const names = store.names;
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // svelte-ignore state_referenced_locally
  const flight = store.flight;
  const station = $derived(store.station);

  // A search's row says how far away the contract is and, for a courier, how long its route is, both by the
  // autopilot's route with the pilot's settings (contractsearch.py 1402 to 1419: GetAutopilotJumpCount; the words,
  // contractentry.py 476 to 487 and 740 to 748).
  const JUMP_WORDS = {
    currentStation: "UI/Generic/CurrentStation",
    currentSystem: "UI/Generic/CurrentSystem",
    oneJumpAway: "UI/Contracts/OneJumpAway",
    jumpsAway: "UI/Contracts/ContractEntry/NumJumpsAway",
    noRoute: "UI/Generic/NoGateToGateRoute",
    sameSystem: "UI/Contracts/ContractEntry/SameSystem",
    nextSystem: "UI/Contracts/ContractEntry/NextSystem",
    jumps: "UI/Contracts/ContractEntry/NumJumps",
  } as const;
  function jumpWords(label: string, own: string, args: Record<string, number> = {}): string {
    const template = $words.templates[label];
    return typeof template === "string" ? plainText(formatTemplate(template, args, { nameOf: () => "" })) : own;
  }
  const hereSystem = $derived($flight.status?.solarSystemID ?? null);
  const hereStation = $derived($flight.status?.stationID ?? $flight.status?.structureID ?? null);
  type JumpLine = { readonly text: string; readonly unreachable: boolean };
  const noRouteLine = (): JumpLine => ({ text: jumpWords(JUMP_WORDS.noRoute, "No route").toUpperCase(), unreachable: true });
  /** numJumpsTxt: from where the pilot is to where the contract starts; null where nothing is said, or not known yet. */
  function jumpsAway(row: ContractRow): JumpLine | null {
    if (hereStation !== null && row.startStationID === hereStation) return { text: jumpWords(JUMP_WORDS.currentStation, "Here"), unreachable: false };
    if (hereSystem !== null && row.startSolarSystemID === hereSystem) return { text: jumpWords(JUMP_WORDS.currentSystem, "In this system"), unreachable: false };
    if (hereSystem === null) return null;
    const count = $names.autopilotJumps[`${hereSystem}:${row.startSolarSystemID}`];
    if (count === undefined || count === 0) return null;
    if (count === null) return noRouteLine();
    return count === 1
      ? { text: jumpWords(JUMP_WORDS.oneJumpAway, "1 jump off"), unreachable: false }
      : { text: jumpWords(JUMP_WORDS.jumpsAway, `${count} jumps off`, { numJumps: count }), unreachable: false };
  }
  /** A courier's route length, from where it starts to where it ends; null for any other contract, or not known yet. */
  function routeLength(row: ContractRow): JumpLine | null {
    if (row.type !== CONTRACT_TYPE_COURIER || row.startSolarSystemID <= 0 || row.endSolarSystemID <= 0) return null;
    const count = row.startSolarSystemID === row.endSolarSystemID ? 0 : $names.autopilotJumps[`${row.startSolarSystemID}:${row.endSolarSystemID}`];
    if (count === undefined) return null;
    if (count === null) return noRouteLine();
    if (count === 0) return { text: jumpWords(JUMP_WORDS.sameSystem, "Same system"), unreachable: false };
    return count === 1
      ? { text: jumpWords(JUMP_WORDS.nextSystem, "Next system"), unreachable: false }
      : { text: jumpWords(JUMP_WORDS.jumps, `${count} jumps`, { numJumps: count }), unreachable: false };
  }
  $effect(() => {
    flow.requestWords([...Object.values(JUMP_WORDS), ...Object.values(SEARCH_WORDS), ...CONTRACT_TITLE_LABELS,
      ...RETAIL_TAB_WORDS, ...SECURITY_FILTERS.flatMap(({ label, hint }) => [label, hint]),
      ...LOCATION_SCOPES.map(({ label }) => label), ...Object.values(LOCATION_KINDS).map(({ label }) => label),
      ...AVAILABILITY_OPTIONS.map(({ label }) => label)]);
  });
  // The counts are asked for again when the autopilot's settings change, which lets them go.
  $effect(() => {
    void $names.autopilotJumps;
    const rows = [...$contracts.browse, ...(searchFound?.entries.map(entry => entry.contract) ?? [])];
    if (hereSystem !== null) {
      const starts = [...new Set(rows.map((row) => row.startSolarSystemID).filter((id) => id > 0 && id !== hereSystem))];
      if (starts.length > 0) flow.requestAutopilotJumps(hereSystem, starts);
    }
    for (const row of rows) {
      if (row.type === CONTRACT_TYPE_COURIER && row.startSolarSystemID > 0 && row.endSolarSystemID > 0 && row.startSolarSystemID !== row.endSolarSystemID) {
        flow.requestAutopilotJumps(row.startSolarSystemID, [row.endSolarSystemID]);
      }
    }
  });

  let busy = $state(false);
  let error = $state("");
  // ⚠ THE PANEL OPENS ON WHAT IS WAITING FOR THE PLAYER. A contract somebody
  // reserved for you needs a decision; the public board, in a world with no
  // contract generator, is usually empty. So the DEFAULT tab follows the
  // contracts offered to you — but only until the player picks a tab
  // themselves, after which their choice wins and stops moving under them.
  // contractsWnd.SelectTab (106 to 115): the first opening in a session shows the start page (hasContractWindowBeenOpened);
  // later ones the tab last chosen (tabGroup.AutoSelect over 'contractsTabs').
  // svelte-ignore state_referenced_locally
  const CONTRACT_TABS_KEY = `companion.user.${store.session.get().accountID ?? 0}.contractsTabs`;
  function firstContractsTab(): "board" | "mine" | "search" | null {
    if (getContext("retailChrome") !== true || detailsOnly) return null;
    try {
      if (sessionStorage.getItem("companion.contracts.hasContractWindowBeenOpened") !== "1") {
        sessionStorage.setItem("companion.contracts.hasContractWindowBeenOpened", "1");
        return "board";
      }
      const kept = localStorage.getItem(CONTRACT_TABS_KEY);
      return kept === "mine" || kept === "search" || kept === "board" ? kept : "board";
    } catch {
      return "board";
    }
  }
  let chosenTab = $state<"board" | "mine" | "search" | null>(firstContractsTab());
  $effect(() => {
    const kept = chosenTab;
    if (kept !== null && retail) try { localStorage.setItem(CONTRACT_TABS_KEY, kept); } catch { /* kept for the window */ }
  });
  /**
   * The play page's windows (PlayApp's "retailChrome"): the window's tabs as contractsWnd.ContractsWindow.LoadTabs
   * has them in its header - the start page (its caption, Tooltips/Neocom/Contracts: here the summary and the jobs
   * on offer), My Contracts, Contract Search, in that order.
   */
  const retail = getContext("retailChrome") === true;
  // In the play window the details are their own window (ContractDetailsWindow): the section is moved into the body
  // PlayApp draws for it, and taken out with it.
  function detailsWindowBody(node: HTMLElement) {
    if (!retail) return;
    let frame = 0;
    const place = () => {
      const host = document.querySelector("[data-contract-details-host]");
      if (host) host.appendChild(node);
      else frame = requestAnimationFrame(place);
    };
    place();
    return { destroy() { cancelAnimationFrame(frame); node.remove(); } };
  }
  $effect(() => { if (retail) flow.requestWords(["UI/Common/Contract"]); });
  const RETAIL_TAB_WORDS = ["Tooltips/Neocom/Contracts", "UI/Contracts/ContractsWindow/MyContracts",
    // StartPagePanel's (contractPanels.py): its caption and the entries the page's counts can fill
    "UI/Contracts/ContractEntry/MyStartPage", "UI/Contracts/ContractsService/RequireAttention", "UI/Contracts/ContractsService/RequiresAttentionDesc",
    "UI/Contracts/ContractsService/AssignedPersonal", "UI/Contracts/ContractsService/InProgress", "UI/Contracts/ContractsService/InProgressDesc",
    // ContractSearchPanel's (contractsearch.py)
    "UI/Contracts/ContractsSearch/tabBuyAndSell", "UI/Contracts/ContractsSearch/tabCourier", "UI/Contracts/ContractsSearch/buttonSearch",
    "UI/Wallet/WalletWindow/ItemType", "UI/Contracts/ContractsSearch/NoSearch", "UI/Contracts/ContractsSearch/labelNumberContractsFound",
    "UI/Contracts/ContractsSearch/labelNoContractsFound", "UI/Contracts/ContractsSearch/columnJumps", "UI/Contracts/ContractsSearch/columnTimeLeft",
    "UI/Contracts/ContractsSearch/columnCreated",
    // MyContractsPanel's
    "UI/Contracts/ContractsWindow/ContractType", "UI/Contracts/ContractsWindow/Action", "UI/Contracts/ContractsWindow/Status",
    "UI/Contracts/ContractsWindow/GetContracts", "UI/Contracts/ContractsWindow/IssuedToBy", "UI/Contracts/ContractsWindow/IssuedBy",
    "UI/Contracts/ContractsWindow/IssuedTo", "UI/Contracts/ContractEntry/Outstanding", "UI/Contracts/ContractsWindow/InProgress",
    "UI/Contracts/ContractsWindow/Finished", "UI/Contracts/Auction", "UI/Contracts/ContractsWindow/ItemExchange",
    "UI/Contracts/ContractsWindow/Courier", "UI/Common/All", "UI/Common/Contract", "UI/Common/Type", "UI/Common/From", "UI/Common/To",
    "UI/Contracts/ContractsWindow/DateIssued", "UI/Contracts/ContractsWindow/TimeLeft", "UI/Contracts/ContractsWindow/DateAccepted",
    "UI/Contracts/ContractsWindow/DateCompleted", "UI/Contracts/ContractEntry/NoContractsFound", "UI/Contracts/ContractsWindow/FetchingData", "UI/Contracts/ContractsWindow/InfoByIssuer",
    "UI/Journal/JournalWindow/Contracts/RequiresAttentionFilter", "UI/Journal/JournalWindow/Contracts/Overdue", "UI/Contracts/Util/ContractExpired",
    "UI/Contracts/ContractEntry/NoneParen", "UI/Journal/JournalWindow/Contracts/BidOnByFilter", "UI/Contracts/ContractsWindow/Owner", "UI/Common/Previous", "UI/Common/ViewMore", "UI/Contracts/ContractsSearch/comboAll", "UI/Contracts/ContractsSearch/comboSellContracts",
    "UI/Contracts/ContractsSearch/comboWantToBuy", "UI/Contracts/ContractsSearch/combo", "UI/Contracts/ContractsSearch/comboExcluedWantToBuy",
    "UI/Contracts/ContractsSearch/columnCurrentBid", "UI/Contracts/ContractsSearch/columnBuyOut", "UI/Contracts/ContractsSearch/columnBids",
    "UI/Contracts/ContractsSearch/labelExcludeMultipleItems", "UI/Common/Details", "UI/Inventory/List", "UI/Contracts/ContractEntry/NoBuyoutPrice", "UI/Generic/Items", "UI/Contracts/ContractEntry/WantToBuy", "UI/Contracts/ContractsSearch/CourierRewardInMillions", "UI/Contracts/ContractsSearch/CourierCollateralInMillions"];
  /**
   * MyContractsPanel on the play page (contractPanels.py): its filter row - Contract Type (All, Auction, Item
   * Exchange, Courier), Action (Issued To/By, Issued By, Issued To), Status (Outstanding, In Progress, Finished) -
   * and Get Contracts; the list's columns Contract, Type, From, To, then by the status: Date Issued and Time Left,
   * Date Accepted and Time Left, or Status and Date Completed. The page's own lists stand behind it: offered to you
   * (issued to, outstanding), waiting (issued by, outstanding), taken on (in progress), expired (finished). The Owner
   * field (me / my corporation) is not built.
   */
  // MyContractsPanel._OnClose (contractPanels.py 183 to 190) keeps the filters in settings.user.ui - mycontracts_filter_type,
  // _tofrom and _status - and ConstructFilters selects them again (an unset one the combo's first option).
  const MY_FILTER_KEY = (name: string) => `companion.user.${store.session.get().accountID ?? 0}.mycontracts_filter_${name}`;
  function keptMyFilter<T>(name: string, allowed: readonly T[], fallback: T): T {
    try {
      const raw = localStorage.getItem(MY_FILTER_KEY(name));
      if (raw === null) return fallback;
      const value = JSON.parse(raw) as T;
      return allowed.includes(value) ? value : fallback;
    } catch { return fallback; }
  }
  let myType = $state<number | null>(keptMyFilter<number | null>("type", [null, 1, 2, 3], null));
  let myAction = $state<"both" | "by" | "to">(keptMyFilter<"both" | "by" | "to">("tofrom", ["both", "by", "to"], "both"));
  onDestroy(() => {
    try {
      localStorage.setItem(MY_FILTER_KEY("type"), JSON.stringify(myType));
      localStorage.setItem(MY_FILTER_KEY("tofrom"), JSON.stringify(myAction));
      localStorage.setItem(MY_FILTER_KEY("status"), JSON.stringify(myStatus));
    } catch { /* storage refused */ }
  });
  // The Status combo's options (contractPanels.py 246 to 257): Outstanding, In Progress, Finished (GetContractListForOwner with
  // conStatusFinished) and Requires Attention (conStatusRequiresAttention -1: contracts.GetMyExpiredContractList's mySelf);
  // and Bid On By (conStatusBidOnBy 10: contracts.GetMyBids(forCorp).list, read when chosen and on Get Contracts; its columns
  // _GetListEntry's last branch, Status and Date Completed).
  let myStatus = $state<"outstanding" | "inProgress" | "finished" | "attention" | "bidOnBy">(
    keptMyFilter<"outstanding" | "inProgress" | "finished" | "attention" | "bidOnBy">("status", ["outstanding", "inProgress", "finished", "attention", "bidOnBy"], "outstanding"));
  let myBids = $state.raw<readonly ContractRow[]>([]);
  let myBidsAsked = $state(0);
  $effect(() => {
    void myBidsAsked;
    if (myStatus !== "bidOnBy") return;
    void flow.contractMyBids(false).then((rows) => { myBids = rows; }).catch(() => { myBids = []; });
  });
  /**
   * The Owner field (contractPanels.py 236 to 245; GetOwnerID 440 to 452): a text field, settings.char.ui
   * 'mycontracts_filter_owner' (the pilot's name at first), whose combo offers the pilot's name and the corporation's; the
   * pilot's name is the pilot, the corporation's the corporation, any other name an exact owner search (searchOld.Search
   * categoryOwner, hideNPC, exact - here flow.searchPlayerOwners with exact matching, the first owner it finds). For an owner
   * other than the pilot the lists are read for that owner: GetContractListForOwner(ownerID, status) for Outstanding, In
   * Progress and Finished; Requires Attention GetMyExpiredContractList(True)'s list (myCorp); Bid On By GetMyBids(True).
   */
  const OWNER_KEY = `companion.char.${$station.online?.characterID ?? 0}.mycontracts_filter_owner`;
  let ownerText = $state((() => { try { return localStorage.getItem(OWNER_KEY) ?? ""; } catch { return ""; } })());
  let ownerID = $state<number | null>(null);
  let ownerError = $state("");
  const meID = $derived($station.online?.characterID ?? null);
  const myCorpID = $derived($station.online?.corporationID ?? null);
  const meName = $derived(meID ? ownerName(meID) : "");
  const corpName = $derived(myCorpID ? ownerName(myCorpID) : "");
  $effect(() => { const ids = [meID, myCorpID].filter((id): id is number => !!id); if (ids.length) flow.requestNames(ids.map((id) => ({ kind: "owner" as const, id }))); });
  async function resolveOwner(text: string): Promise<number | null> {
    const name = text.trim();
    if (name === "" || name === meName) return meID;
    if (name === corpName) return myCorpID;
    if (name.length < 3) return null;
    const found = await flow.searchPlayerOwners(name, 1).catch(() => []);
    return found.find((owner) => owner.name.toLowerCase() === name.toLowerCase())?.id ?? found[0]?.id ?? null;
  }
  function setOwnerText(text: string): void {
    ownerText = text;
    try { localStorage.setItem(OWNER_KEY, text); } catch { /* storage refused */ }
    ownerAsked += 1;
  }
  let ownerAsked = $state(0);
  let ownerRows = $state.raw<readonly ContractRow[]>([]);
  const ownerIsMe = $derived(ownerID === null || ownerID === meID);
  $effect(() => {
    void ownerAsked;
    const text = ownerText;
    void resolveOwner(text).then((id) => { ownerID = id; ownerError = id === null && text.trim() !== "" ? (titleWord("UI/Contracts/ContractEntry/NoContractsFound") || "No contracts found") : ""; }).catch(() => {});
  });
  /**
   * The panel's paging (contractPanels.py 259 to 272, UpdatePagination 340 to 348; RESULTS_PER_PAGE 100): pages maps a page
   * to the startContractID it is read from (page 0 none); after each read the page keeps its first contract's ID and the
   * next its last; the back caret (eveicon.caret_left, hint UI/Common/Previous) is disabled on page 0, the forward caret
   * (caret_right, UI/Common/ViewMore) under a full page or in Requires Attention; Get Contracts reads page 0 again
   * (FetchContracts) and is disabled 3 seconds (EnableButtonTimer). A page past the first is read for its owner by
   * GetContractListForOwner(..., startContractID).
   */
  let myPage = $state(0);
  let myPages = new Map<number, number | null>([[0, null]]);
  let getContractsResting = $state(false);
  function notePages(rows: readonly ContractRow[]): void {
    if (rows.length >= 2) { myPages.set(myPage, rows[0]!.contractID); myPages.set(myPage + 1, rows[rows.length - 1]!.contractID); }
  }
  function browseMyContracts(direction: number): void { myPage = Math.max(0, myPage + direction); }
  function fetchMyContracts(): void {
    if (getContractsResting) return;
    getContractsResting = true;
    setTimeout(() => { getContractsResting = false; }, 3000);
    myPage = 0;
    myPages = new Map([[0, null]]);
    myBidsAsked += 1;
    void run(() => flow.loadContracts(0));
  }
  $effect(() => {
    void ownerAsked; void myBidsAsked;
    const id = ownerID ?? meID, status = myStatus, page = myPage;
    if (id === null || (id === meID && page === 0)) return;
    const forCorp = id === myCorpID;
    const read = status === "attention" ? flow.contractExpiredList(id !== meID) : status === "bidOnBy" ? flow.contractMyBids(forCorp)
      : flow.contractListForOwner(id, status === "outstanding" ? 0 : status === "inProgress" ? 1 : 4, myPages.get(page) ?? null);
    void read.then((rows) => { ownerRows = rows; notePages(rows); }).catch(() => { ownerRows = []; });
  });
  const myRows = $derived.by(() => {
    if (!ownerIsMe || myPage > 0) return myType === null ? ownerRows : ownerRows.filter((r) => r.type === myType);
    const rows = myStatus === "outstanding"
      ? [...(myAction !== "by" ? $contracts.assigned : []), ...(myAction !== "to" ? $contracts.outstanding : [])]
      : myStatus === "inProgress" ? $contracts.accepted : myStatus === "attention" ? $contracts.expired : myStatus === "bidOnBy" ? myBids : $contracts.finished;
    return myType === null ? rows : rows.filter((r) => r.type === myType);
  });
  // Page 0 of the pilot's own lists is the route's read; its first and last contracts mark the pages as any read does.
  $effect(() => { if (ownerIsMe && myPage === 0) notePages(myRows); });
  /**
   * _GetListEntry's Requires Attention columns (contractPanels.py 374 to 384): the coloured status, then in red Overdue for
   * a contract the pilot accepted, else the time left of an unexpired auction, else UI/Contracts/Util/ContractExpired.
   */
  function attentionTimeLeft(row: ContractRow): string {
    const me = $station.online?.characterID ?? -1;
    if (row.acceptorID === me) return titleWord("UI/Journal/JournalWindow/Contracts/Overdue") || "Overdue";
    const left = row.dateExpired === null ? 0 : Number(row.dateExpired / 10000n - 11644473600000n) - Date.now();
    if (row.type === 2 && left > 0) return timeLeft(row.dateExpired);
    return titleWord("UI/Contracts/Util/ContractExpired") || "Expired";
  }
  /**
   * GetContractLabel's From and To (contractutils.py 196 to 217): From the issuer, the issuer's corporation for a
   * corporation's contract; To the acceptor, else the assignee, UI/Contracts/ContractEntry/NoneParen where there is
   * neither; each by cfg.eveowners - a character's or a corporation's name - primed before the list is drawn
   * (PrimeOwnerIDs: issuer, issuer's corporation, acceptor and assignee).
   */
  $effect(() => {
    const ids = new Set<number>();
    for (const row of myRows) for (const id of [row.issuerID, row.issuerCorpID, row.acceptorID, row.assigneeID]) if (id) ids.add(id);
    if (ids.size) flow.requestNames([...ids].map((id) => ({ kind: "owner" as const, id })));
    // GetContractTitle's type names and a courier's systems (CourierContractTitleWIthVolume).
    const types = new Set<number>(), systems = new Set<number>();
    for (const row of myRows) {
      for (const item of row.items ?? []) types.add(item.typeID);
      if (row.type === CONTRACT_TYPE_COURIER) { if (row.startSolarSystemID) systems.add(row.startSolarSystemID); if (row.endSolarSystemID) systems.add(row.endSolarSystemID); }
    }
    if (types.size) flow.requestNames([...types].map((id) => ({ kind: "type" as const, id })));
    if (systems.size) flow.requestNames([...systems].map((id) => ({ kind: "system" as const, id })));
  });
  /** The time left to a date as the scroll's Time Left column has it (days and hours; hours and minutes under a day). */
  function timeLeft(filetime: bigint | null): string {
    if (filetime === null) return "—";
    const ms = Number(filetime / 10000n - 11644473600000n) - Date.now();
    if (!(ms > 0)) return titleWord("UI/Contracts/ContractsSearch/labelExpired") || "Expired";
    const h = Math.floor(ms / 3_600_000), d = Math.floor(h / 24);
    return d > 0 ? `${d}d ${h % 24}h` : `${h}h ${Math.floor((ms % 3_600_000) / 60_000)}m`;
  }
  /**
   * StartPagePanel.Init's entries (ContractStartPageEntry: a 32 icon at 4, an EveLabelLarge header and an
   * EveLabelMedium text 50 in, 8 above and below), for the counts the page reads: those needing attention
   * (WindowIcons/warning.png), assigned to you and in progress (info.png); each header the link the client's is
   * (ShowContracts / OpenAssignedToMe), here to My Contracts' view. What you can still create, bids and the ignore
   * list are not read and not shown.
   */
  /**
   * StartPagePanel.Init (contractPanels.py 72 to 157) from contracts.CollectMyPageInfo, in its order: RequireAttention
   * and RequireAttentionCorp (warning.png, ShowContracts status -1); AssignedPersonal and AssignedCorp (info.png, no link:
   * the outstanding contracts assigned to the pilot or the corporation, their ignored issuers left out) with their
   * links - AuctionItemExchange / AssignedCourier, AssignedCorpAuctionItemExchange / AssignedCorpCourier - each
   * OpenAssignedToMe (the Contract Search for that type, available to Me or My Corporation); BiddingOn (icon 64_16,
   * ShowContracts status 10); InProgress (info.png, status 1); BiddingOnCorp; InProgressCorp; then the ignore list's.
   * ShowContracts is My Contracts with that status, for the pilot or the corporation.
   */
  type StartEntry = { key: string; icon: string; header: string; text: string; run: (() => void) | null; links: { label: string; run: () => void }[] };
  let pageInfo = $state.raw<Awaited<ReturnType<AppFlow["contractMyPageInfo"]>> | null>(null);
  // contractsWnd.Load (118 to 127): the start page is read again (startPageParent.Init) each time its tab is selected.
  $effect(() => {
    void $contracts.summary;
    if (!retail || tab !== "board") return;
    void flow.contractMyPageInfo().then((info) => { pageInfo = info; }).catch(() => { pageInfo = null; });
  });
  const START_WORDS = ["UI/Contracts/ContractsService/RequireAttentionCorp", "UI/Contracts/ContractsService/RequireAttentionCorpDesc",
    "UI/Contracts/ContractsService/AuctionItemExchange", "UI/Contracts/ContractsService/AssignedCourier", "UI/Contracts/ContractsService/AssignedCorp",
    "UI/Contracts/ContractsService/AssignedCorpAuctionItemExchange", "UI/Contracts/ContractsService/AssignedCorpCourier",
    "UI/Contracts/ContractsService/BiddingOn", "UI/Contracts/ContractsService/BiddingOnDesc", "UI/Contracts/ContractsService/BiddingOnCorp",
    "UI/Contracts/ContractsService/BiddingOnCorpDesc", "UI/Contracts/ContractsService/InProgressCorp", "UI/Contracts/ContractsService/InProgressCorpDesc"];
  $effect(() => { flow.requestWords(START_WORDS); });
  function showContracts(status: "outstanding" | "attention" | "bidOnBy" | "inProgress", forCorp: boolean): void {
    chosenTab = "mine";
    myStatus = status;
    const name = forCorp ? corpName : meName;
    if (name && (ownerText || meName) !== name) setOwnerText(name);
  }
  function openAssignedToMe(courier: boolean, forCorp: boolean): void {
    chosenTab = "search";
    setCourier(courier);
    setAvailability(forCorp ? CONTRACT_AVAILABILITY.corporation : CONTRACT_AVAILABILITY.personal);
    search(null);
  }
  const startEntries = $derived.by((): StartEntry[] => {
    const p = pageInfo;
    if (!retail || !p) return [];
    const ignored = new Set(ignoreList);
    let meOther = 0, meCourier = 0, corpOther = 0, corpCourier = 0;
    for (const [issuerID, issuerCorpID, assigneeID, type] of p.outstandingContracts ?? []) {
      if (ignored.has(issuerID) || ignored.has(issuerCorpID)) continue;
      if (assigneeID === meID) { if (type === 3) meCourier++; else meOther++; }
      else if (type === 3) corpCourier++; else corpOther++;
    }
    const w = (label: string, args: Record<string, number>, own: string) => titleWord(label, args) || own;
    const out: StartEntry[] = [];
    // StartPagePanel.Init's first entry (contractPanels.py 61 to 71) from contracts.CollectMyPageInfo (contracts.py 726 to
    // 744): numContractsLeft = Contracting's and Advanced Contracting's allowance less the outstanding non-corporation
    // contracts; YouCanCreate (a link to the create window) and YouCanCreateNew with the allowance, YouCanCreateForCorp
    // with MAX_NUM_CONTRACTS 500 less the corporation's outstanding for a player corporation, YouCanCreateOnBehalfOfCorp
    // with Corporation Contracting's allowance less those for the corporation for a contract manager.
    const total = NUM_CONTRACTS_BY_SKILL[Math.min(5, skillLevel(25235))]! + NUM_CONTRACTS_BY_ADVSKILL[Math.min(5, skillLevel(73912))]!;
    const left = Math.max(total - p.numOutstandingContractsNonCorp, 0);
    const descLines = [w("UI/Contracts/ContractsService/YouCanCreateNew", { numContracts: total }, `You can have ${total} outstanding contracts.`)];
    if (myCorpID !== null && !isNpcCorporation(myCorpID)) descLines.push(w("UI/Contracts/ContractsService/YouCanCreateForCorp", { numContracts: Math.max(500 - p.numOutstandingContracts, 0) }, ""));
    if ((BigInt($station.online?.corpRole ?? "0") & 72057594037927936n) === 72057594037927936n) {
      const forCorp = Math.max(NUM_CONTRACTS_BY_SKILL_CORP[Math.min(5, skillLevel(25233))]! - p.numOutstandingContractsForCorp, 0);
      descLines.push(w("UI/Contracts/ContractsService/YouCanCreateOnBehalfOfCorp", { numContracts: forCorp }, ""));
    }
    out.push({ key: "create", icon: "contracts", run: openCreateContract ? () => openCreateContract?.() : null, links: [],
      header: w("UI/Contracts/ContractsService/YouCanCreate", { numContracts: left }, `You can create ${left} more contracts`), text: descLines.filter(Boolean).join("\n") });
    if (p.numRequiresAttention > 0) out.push({ key: "attention", icon: "warning", run: () => showContracts("attention", false),
      header: w("UI/Contracts/ContractsService/RequireAttention", { numContracts: p.numRequiresAttention }, `${p.numRequiresAttention} contracts require attention`),
      text: titleWord("UI/Contracts/ContractsService/RequiresAttentionDesc"), links: [] });
    if (p.numRequiresAttentionCorp > 0) out.push({ key: "attentionCorp", icon: "warning", run: () => showContracts("attention", true),
      header: w("UI/Contracts/ContractsService/RequireAttentionCorp", { numContracts: p.numRequiresAttentionCorp }, `${p.numRequiresAttentionCorp} corporation contracts require attention`),
      text: titleWord("UI/Contracts/ContractsService/RequireAttentionCorpDesc"), links: [] });
    if (meOther + meCourier > 0) {
      const links: StartEntry["links"] = [];
      if (meOther > 0) links.push({ label: w("UI/Contracts/ContractsService/AuctionItemExchange", { numContracts: meOther }, `${meOther} auction / item exchange`), run: () => openAssignedToMe(false, false) });
      if (meCourier > 0) links.push({ label: w("UI/Contracts/ContractsService/AssignedCourier", { numContracts: meCourier }, `${meCourier} courier`), run: () => openAssignedToMe(true, false) });
      out.push({ key: "assigned", icon: "info", run: null, text: "", links,
        header: w("UI/Contracts/ContractsService/AssignedPersonal", { numContracts: meOther + meCourier }, `${meOther + meCourier} contracts assigned to you`) });
    }
    if (corpOther + corpCourier > 0) {
      const links: StartEntry["links"] = [];
      if (corpOther > 0) links.push({ label: w("UI/Contracts/ContractsService/AssignedCorpAuctionItemExchange", { numContracts: corpOther }, `${corpOther} auction / item exchange`), run: () => openAssignedToMe(false, true) });
      if (corpCourier > 0) links.push({ label: w("UI/Contracts/ContractsService/AssignedCorpCourier", { numContracts: corpCourier }, `${corpCourier} courier`), run: () => openAssignedToMe(true, true) });
      out.push({ key: "assignedCorp", icon: "info", run: null, text: "", links,
        header: w("UI/Contracts/ContractsService/AssignedCorp", { numContracts: corpOther + corpCourier }, `${corpOther + corpCourier} contracts assigned to your corporation`) });
    }
    if (p.numBiddingOn > 0) out.push({ key: "bidding", icon: "64_16", run: () => showContracts("bidOnBy", false),
      header: w("UI/Contracts/ContractsService/BiddingOn", { numAuctions: p.numBiddingOn }, `Bidding on ${p.numBiddingOn} auctions`), text: titleWord("UI/Contracts/ContractsService/BiddingOnDesc"), links: [] });
    if (p.numInProgress > 0) out.push({ key: "inProgress", icon: "info", run: () => showContracts("inProgress", false),
      header: w("UI/Contracts/ContractsService/InProgress", { numContracts: p.numInProgress }, `${p.numInProgress} contracts in progress`), text: titleWord("UI/Contracts/ContractsService/InProgressDesc"), links: [] });
    if (p.numBiddingOnCorp > 0) out.push({ key: "biddingCorp", icon: "64_16", run: () => showContracts("bidOnBy", true),
      header: w("UI/Contracts/ContractsService/BiddingOnCorp", { numAuctions: p.numBiddingOnCorp }, `Corporation bidding on ${p.numBiddingOnCorp} auctions`), text: titleWord("UI/Contracts/ContractsService/BiddingOnCorpDesc"), links: [] });
    if (p.numInProgressCorp > 0) out.push({ key: "inProgressCorp", icon: "info", run: () => showContracts("inProgress", true),
      header: w("UI/Contracts/ContractsService/InProgressCorp", { numContracts: p.numInProgressCorp }, `${p.numInProgressCorp} corporation contracts in progress`), text: titleWord("UI/Contracts/ContractsService/InProgressCorpDesc"), links: [] });
    return out;
  });
  // contractscommon.py 29 to 32: the contracts one may have outstanding by Contracting (25235), Advanced Contracting (73912) and Corporation Contracting (25233) level.
  const NUM_CONTRACTS_BY_SKILL = [1, 5, 9, 13, 17, 21], NUM_CONTRACTS_BY_ADVSKILL = [0, 4, 8, 12, 16, 20], NUM_CONTRACTS_BY_SKILL_CORP = [10, 20, 30, 40, 50, 60];
  // svelte-ignore state_referenced_locally
  const pilotSkills = store.skills;
  const skillLevel = (typeID: number) => $pilotSkills.skills?.find((skill) => skill.typeID === typeID)?.level ?? 0;
  $effect(() => { if (retail && $pilotSkills.skills === null && !$pilotSkills.error) void flow.loadSkills().catch(() => {}); });
  $effect(() => { flow.requestWords(["UI/Contracts/ContractsService/YouCanCreate", "UI/Contracts/ContractsService/YouCanCreateNew", "UI/Contracts/ContractsService/YouCanCreateForCorp", "UI/Contracts/ContractsService/YouCanCreateOnBehalfOfCorp"]); });
  /**
   * The start page's last entries (contractPanels.py 155 to 157): the service's messages, each a small entry
   * (ui_38_16_208) of its label with timeStamp FmtDate(now, 'ls') and contractLink the contract's title as a link to it.
   */
  // svelte-ignore state_referenced_locally
  const contractMessages = flow.contractMessages;
  $effect(() => { flow.requestWords([DATE_LABELS.ls!]); });
  function messageParts(m: { label: string; atMs: number; contract: ContractRow; items: readonly ContractItemRow[] }): { before: string; title: string; after: string } {
    const filetime = (BigInt(Math.round(m.atMs)) + 11644473600000n) * 10000n;
    const stamp = titleWord(DATE_LABELS.ls!, { datetime: { type: "long", value: filetime.toString() } }) || dateText(filetime);
    const MARK = "\u0001";
    const [before = "", after = ""] = (titleWord(m.label, { timeStamp: stamp, contractLink: MARK }) || `${stamp} ${MARK}`).split(MARK);
    return { before, title: plainText(contractTitle(m.contract, m.items, titleWord)), after };
  }
  const startIconUrl = (icon: string) => icon === "64_16" ? clientTexture("res:/ui/Texture/Icons/64_64_16.png") : `/client-res/ui/texture/windowicons/${icon}.png`;
  const SEARCH_WORDS = {
    tab: "UI/Contracts/ContractsSearch/ContractSearch",
    contract: "UI/Contracts/ContractsSearch/columnContract",
    location: "UI/Contracts/ContractsSearch/columnLocation",
    price: "UI/Contracts/ContractsSearch/columnPrice",
    issuer: "UI/Contracts/ContractsSearch/columnIssuer",
    nothingFound: "UI/Common/NothingFound",
    auction: "UI/Contracts/Auction",
    more: "UI/Contracts/ContractsSearch/buttonShowMoreOptions",
    less: "UI/Contracts/ContractsSearch/buttonShowLessOptions",
    priceMillions: "UI/Contracts/ContractsSearch/labelPriceMillions",
    min: "UI/Contracts/ContractsSearch/hintMin",
    max: "UI/Contracts/ContractsSearch/hintMax",
    to: "UI/Common/ToNumber",
    security: "UI/Contracts/ContractsSearch/SecurityFilters",
    pickup: "UI/Contracts/ContractsSearch/columPickup",
    dropoff: "UI/Contracts/ContractsSearch/columnDropOff",
    volume: "UI/Contracts/ContractsSearch/columnVolume",
    reward: "UI/Contracts/ContractsSearch/columnReward",
    collateral: "UI/Contracts/ContractsSearch/columnCollateral",
    route: "UI/Contracts/ContractsSearch/columnRoute",
    locationFilter: "UI/Common/Location",
    dropoffFilter: "UI/Contracts/ContractsSearch/DropOffLocation",
    enterLocation: "UI/Contracts/ContractsSearch/labelEnterLocationName",
    selectLocation: "UI/Contracts/ContractsSearch/SelectLocation",
    category: "UI/Contracts/ContractsSearch/ContractCategory",
    group: "UI/Contracts/ContractsSearch/contractroup",
    all: "UI/Contracts/ContractsSearch/comboAll",
    originals: "UI/Contracts/ContractsSearch/BlueprintCategoryOriginal",
    copies: "UI/Contracts/ContractsSearch/BlueprintCategoryCopy",
    exactType: "UI/Contracts/ContractsSearch/labelExactTypeMatch",
    availability: "UI/Contracts/ContractsSearch/Availability",
  } as const;
  const AVAILABILITY_OPTIONS = [
    { id: CONTRACT_AVAILABILITY.public, label: "UI/Generic/Public", fallback: "Public" },
    { id: CONTRACT_AVAILABILITY.personal, label: "UI/Contracts/ContractsWindow/Me", fallback: "Me" },
    { id: CONTRACT_AVAILABILITY.corporation, label: "UI/Generic/MyCorp", fallback: "My Corporation" },
    { id: CONTRACT_AVAILABILITY.alliance, label: "UI/Generic/MyAlliance", fallback: "My Alliance" },
  ] as const;
  const PRINCIPAL_CATEGORIES = [9, 7, 66, 6];
  type CategoryChoice = { readonly id: number; readonly hint: 0 | 1 | 2 };
  function parseCategory(value: string): CategoryChoice | null {
    const match = /^([1-9]\d*):([012])$/.exec(value);
    if (!match) return null;
    const id = Number(match[1]);
    if (!Number.isSafeInteger(id) || (id !== 9 && match[2] !== "0")) return null;
    return { id, hint: match[2] === "1" ? 1 : match[2] === "2" ? 2 : 0 };
  }
  const LOCATION_SCOPES = [
    { id: 0, label: "UI/Generic/CurrentStation", fallback: "Current Station" },
    { id: 1, label: "UI/Generic/CurrentSystem", fallback: "Current System" },
    { id: 3, label: "UI/Generic/CurrentConstellation", fallback: "Current Constellation" },
    { id: 2, label: "UI/Corporations/Assets/CurrentRegion", fallback: "Current Region" },
    { id: 7, label: "UI/Corporations/Assets/AllRegions", fallback: "All Regions" },
    { id: 10, label: "UI/Contracts/ContractsSearch/PickLocation", fallback: "Pick Location" },
  ] as const;
  const LOCATION_KINDS = {
    system: { label: "UI/Common/LocationTypes/SolarSystem", fallback: "Solar System" },
    constellation: { label: "UI/Common/LocationTypes/Constellation", fallback: "Constellation" },
    region: { label: "UI/Common/LocationTypes/Region", fallback: "Region" },
  } as const;
  const SECURITY_FILTERS = [
    { key: "high", label: "UI/Common/HighSecurityShort", hint: "UI/Common/HighSec", fallback: "High", classes: [SECURITY_CLASS.high, SECURITY_CLASS.safe] },
    { key: "low", label: "UI/Common/LowSecurityShort", hint: "UI/Common/LowSec", fallback: "Low", classes: [SECURITY_CLASS.low] },
    { key: "null", label: "UI/Common/NullSecurityShort", hint: "UI/Common/NullSec", fallback: "Null", classes: [SECURITY_CLASS.zero] },
  ] as const;
  // svelte-ignore state_referenced_locally
  const searchPref = `companion.user.${store.session.get().accountID ?? 0}.contracts.`;
  const maxPriceMillions = Math.floor(Number.MAX_SAFE_INTEGER / 1_000_000);
  function savedPrice(key: string): number | undefined {
    const value = Number(localStorage.getItem(searchPref + key));
    return value > 0 && value <= maxPriceMillions && Number.isSafeInteger(value) ? value : undefined;
  }
  let advanced = $state(localStorage.getItem(searchPref + "advanced") === "true");
  let courier = $state(localStorage.getItem(searchPref + "courier") === "true");
  let availabilityChoice = $state(Number(localStorage.getItem(searchPref + "availability") ?? CONTRACT_AVAILABILITY.public));
  const corporationID = $derived($station.online?.corporationID ?? null);
  const allianceID = $derived($station.online?.allianceID ?? null);
  const availabilityOptions = $derived(AVAILABILITY_OPTIONS.filter(({ id }) =>
    id === CONTRACT_AVAILABILITY.corporation ? corporationID !== null && corporationID > 0 && !isNpcCorporation(corporationID)
      : id === CONTRACT_AVAILABILITY.alliance ? allianceID !== null && allianceID > 0 : true));
  const availability = $derived(availabilityOptions.find(option => option.id === availabilityChoice)?.id ?? CONTRACT_AVAILABILITY.public);
  function setAvailability(value: number) {
    availabilityChoice = value;
    localStorage.setItem(searchPref + "availability", String(value));
  }
  let securityChecked = $state({
    high: localStorage.getItem(searchPref + "security.high") !== "false",
    low: localStorage.getItem(searchPref + "security.low") !== "false",
    null: localStorage.getItem(searchPref + "security.null") !== "false",
  });
  let priceEnabled = $state(localStorage.getItem(searchPref + "priceEnabled") !== "false");
  /**
   * The advanced options' Contract Type combo (contractsearch.py ConstructContractTypeCombo 515 to 517, CONTRACT_TYPE_OPTIONS
   * 49 to 59; settings.user.ui 'contracts_search_contractOptions'): All, Sell Contracts 2, Want To Buy 3, Auctions 1 and
   * Exclude Want To Buy 4. The search (1349 to 1368) asks an auction search for 1; an item exchange with a minimum
   * price of 1 and excludeTrade for 2; an item exchange with a maximum price of 0 for 3; both kinds with a minimum of 1
   * and excludeTrade for 4. RenderPage (1494 to 1497) draws an auction search's rows by ContractEntrySearchAuction.
   */
  const CONTRACT_TYPE_OPTIONS = [
    { value: 0, label: "UI/Contracts/ContractsSearch/comboAll", own: "All" },
    { value: 2, label: "UI/Contracts/ContractsSearch/comboSellContracts", own: "Sell Contracts" },
    { value: 3, label: "UI/Contracts/ContractsSearch/comboWantToBuy", own: "Want To Buy" },
    { value: 1, label: "UI/Contracts/ContractsSearch/combo", own: "Auctions" },
    { value: 4, label: "UI/Contracts/ContractsSearch/comboExcluedWantToBuy", own: "Exclude Want To Buy" },
  ] as const;
  let contractOption = $state(Number(localStorage.getItem(searchPref + "contractOptions") ?? 0) || 0);
  /**
   * ConstructBuySellFilterCheckboxes' Exclude Multiple Items ('contracts_search_excludemultiple', default 0), sent as
   * excludeMultiple for an item search; a courier search's Reward and Collateral (in millions, at most MAX_NUM_MILLIONS) and
   * Volume (m³) ranges (ConstructFromToEditCont 408 to 441: a min and a max input and a checkbox that enables them,
   * 'contracterSearch_<fltReward|fltCollateral|fltVolume>_cbChecked' default on; the inputs' 'contracts_search_min*' /
   * 'max*' settings), read only while the advanced options are shown.
   */
  let excludeMultiple = $state(localStorage.getItem(searchPref + "excludemultiple") === "1");
  /**
   * The view mode buttons (contractsearch.py ConstructViewModeButtons 124 to 138, ChangeViewModeList / ChangeViewModeDetails
   * 212 to 228; prefs 'contractsSimpleView', default 0): Details (Icons/38_16_157, hint UI/Common/Details) and List
   * (Icons/38_16_158, UI/Inventory/List), the chosen one selected; in Details a search row has its icon
   * (ContractEntrySearch.Load 455 to 474: the type's icon for an item exchange or auction of one item, else GetContractIcon
   * of the contract's type) and two lines' height (GetDynamicHeight 628 to 633), in List neither. The page keeps the pref
   * outside any user's settings, as prefs is.
   */
  const SIMPLE_VIEW_KEY = "companion.prefs.contractsSimpleView";
  let simpleView = $state((() => { try { return localStorage.getItem(SIMPLE_VIEW_KEY) === "1"; } catch { return false; } })());
  function setSimpleView(on: boolean): void { simpleView = on; try { localStorage.setItem(SIMPLE_VIEW_KEY, on ? "1" : "0"); } catch { /* kept for the window */ } }
  const SEARCH_CONTRACT_ICONS: Readonly<Record<number, string>> = { 1: "contractitemexchange", 2: "contractauction", 3: "contractcourier" };
  function searchRowIcon(entry: ContractSearchEntry): string {
    const c = entry.contract;
    if ((c.type === 1 || c.type === 2) && entry.items.length === 1) return typeIconUrl(entry.items[0]!.typeID) ?? "";
    return `/client-res/ui/texture/windowicons/${SEARCH_CONTRACT_ICONS[c.type] ?? "contracts"}.png`;
  }
  /**
   * The Sort Page By combo (contractsearch.py ConstructSortCombo 140 to 143, PopulateSortCombo 230 to 268, ComboChange 570
   * to 573): Date Created oldest / newest first (SORT_ID 0), Time Left shortest / longest first (SORT_EXPIRED 2), then for a
   * courier search Reward (8), Collateral (9) and Volume (10) lowest / highest first, else Price (1); its (sortBy, sortDir)
   * kept per search type in 'contracts_search_sort_<type>' (10 or 3), at first (SORT_PRICE, 0) for buy & sell and the first
   * option for a courier; read when a search is made.
   */
  const SORT_WORDS = ["UI/Contracts/ContractsSearch/SortPageBy", "UI/Contracts/ContractsSearch/OldestFirst", "UI/Contracts/ContractsSearch/NewestFirst",
    "UI/Contracts/ContractsSearch/ShortestFirst", "UI/Contracts/ContractsSearch/LongestFirst", "UI/Contracts/ContractsSearch/LowerstFirst",
    "UI/Contracts/ContractsSearch/HighestFirst", "UI/Contracts/ContractsSearch/DateCreatedOption", "UI/Contracts/ContractsSearch/TimeLeftOption",
    "UI/Contracts/ContractsSearch/RewardOption", "UI/Contracts/ContractsSearch/CollateralOption", "UI/Contracts/ContractsSearch/VolumnOptions",
    "UI/Contracts/ContractsSearch/PriceOption"];
  $effect(() => { flow.requestWords(SORT_WORDS); });
  const sortOptions = $derived.by(() => {
    const w = (label: string, own: string) => titleWord(label) || own;
    const oldest = w("UI/Contracts/ContractsSearch/OldestFirst", "oldest first"), newest = w("UI/Contracts/ContractsSearch/NewestFirst", "newest first");
    const shortest = w("UI/Contracts/ContractsSearch/ShortestFirst", "shortest first"), longest = w("UI/Contracts/ContractsSearch/LongestFirst", "longest first");
    const low = w("UI/Contracts/ContractsSearch/LowerstFirst", "lowest first"), high = w("UI/Contracts/ContractsSearch/HighestFirst", "highest first");
    const o = (label: string, own: string, text: string, by: number, dir: number) => ({ text: titleWord(label, { text }) || `${own} (${text})`, value: `${by}:${dir}` });
    const out = [o("UI/Contracts/ContractsSearch/DateCreatedOption", "Date Created", oldest, 0, 0), o("UI/Contracts/ContractsSearch/DateCreatedOption", "Date Created", newest, 0, 1),
      o("UI/Contracts/ContractsSearch/TimeLeftOption", "Time Left", shortest, 2, 0), o("UI/Contracts/ContractsSearch/TimeLeftOption", "Time Left", longest, 2, 1)];
    if (courier) out.push(o("UI/Contracts/ContractsSearch/RewardOption", "Reward", low, 8, 0), o("UI/Contracts/ContractsSearch/RewardOption", "Reward", high, 8, 1),
      o("UI/Contracts/ContractsSearch/CollateralOption", "Collateral", low, 9, 0), o("UI/Contracts/ContractsSearch/CollateralOption", "Collateral", high, 9, 1),
      o("UI/Contracts/ContractsSearch/VolumnOptions", "Volume", low, 10, 0), o("UI/Contracts/ContractsSearch/VolumnOptions", "Volume", high, 10, 1));
    else out.push(o("UI/Contracts/ContractsSearch/PriceOption", "Price", low, 1, 0), o("UI/Contracts/ContractsSearch/PriceOption", "Price", high, 1, 1));
    return out;
  });
  let sortChoiceRev = $state(0);
  const sortChoice = $derived.by(() => {
    void sortChoiceRev;
    const stored = localStorage.getItem(searchPref + `sort_${courier ? 3 : 10}`);
    return stored && sortOptions.some((o) => o.value === stored) ? stored : courier ? "0:0" : "1:0";
  });
  // ComboChange 584 to 589: the scroll's sort is set to the chosen column (CONTRACT_SEARCH_MAPPINGS, columnCreated for any
  // other) in its direction, and a search already drawn is made again.
  const SORT_COLUMN: Readonly<Record<number, string>> = { 0: "UI/Contracts/ContractsSearch/columnCreated", 2: "UI/Contracts/ContractsSearch/columnTimeLeft",
    1: "UI/Contracts/ContractsSearch/columnPrice", 8: "UI/Contracts/ContractsSearch/columnReward", 9: "UI/Contracts/ContractsSearch/columnCollateral" };
  function setSortChoice(value: string): void {
    localStorage.setItem(searchPref + `sort_${courier ? 3 : 10}`, value);
    sortChoiceRev += 1;
    const [by, dir] = value.split(":").map(Number);
    searchSort = { by: SORT_COLUMN[by ?? 0] ?? "UI/Contracts/ContractsSearch/columnCreated", reversed: dir === 1 };
    try { localStorage.setItem(SEARCH_SORT_KEY, JSON.stringify(searchSort)); } catch { /* kept for the window */ }
    if (searchFound !== null) search(searchedType);
  }
  type CourierRange = { on: boolean; min: string; max: string };
  const readRange = (name: string): CourierRange => ({ on: localStorage.getItem(searchPref + `flt${name}_cbChecked`) !== "0",
    min: localStorage.getItem(searchPref + `min${name.toLowerCase()}`) ?? "", max: localStorage.getItem(searchPref + `max${name.toLowerCase()}`) ?? "" });
  let courierRanges = $state<Record<"Reward" | "Collateral" | "Volume", CourierRange>>({ Reward: readRange("Reward"), Collateral: readRange("Collateral"), Volume: readRange("Volume") });
  function setRange(name: "Reward" | "Collateral" | "Volume", part: "on" | "min" | "max", value: boolean | string): void {
    courierRanges = { ...courierRanges, [name]: { ...courierRanges[name], [part]: value } };
    const key = part === "on" ? `flt${name}_cbChecked` : `${part}${name.toLowerCase()}`;
    localStorage.setItem(searchPref + key, part === "on" ? (value ? "1" : "0") : String(value));
  }
  const COURIER_RANGES = [
    { name: "Reward" as const, label: "UI/Contracts/ContractsSearch/CourierRewardInMillions", own: "Reward (millions)", millions: true },
    { name: "Collateral" as const, label: "UI/Contracts/ContractsSearch/CourierCollateralInMillions", own: "Collateral (millions)", millions: true },
    { name: "Volume" as const, label: "UI/Contracts/ContractsSearch/columnVolume", own: "Volume", millions: false },
  ];
  function rangeValue(range: CourierRange, part: "min" | "max", millions: boolean): number | null {
    const n = Math.trunc(Number(range[part]));
    return range.on && range[part] !== "" && Number.isFinite(n) && n ? (millions ? n * 1_000_000 : n) : null;
  }
  let searchedAuction = $state(false);
  // svelte-ignore state_referenced_locally
  const SEARCH_RESIZER_KEY = `companion.user.${store.session.get().accountID ?? 0}.contractSearch_resizer`;
  let searchLeftWidth = $state((() => { try { const v = Number(localStorage.getItem(SEARCH_RESIZER_KEY)); return v >= 180 && v <= 280 ? v : 200; } catch { return 200; } })());
  // The mode the drawn results were searched in: OnButtonSelected (561 to 566) rebuilds the filters and the sort combo
  // only - the scroll keeps its rows, each drawn by its own entry class, until the next search.
  // svelte-ignore state_referenced_locally
  let searchedCourier = $state(courier);
  let minimum = $state<number | undefined>(savedPrice("minPrice"));
  let maximum = $state<number | undefined>(savedPrice("maxPrice"));
  let categoryChoice = $state(localStorage.getItem(searchPref + "category") ?? "");
  let groupID = $state(Number(localStorage.getItem(searchPref + "group") ?? 0));
  const category = $derived(parseCategory(categoryChoice));
  const categoryID = $derived(category?.id ?? null);
  let categories = $state.raw<Awaited<ReturnType<AppFlow["corporationAssetCategories"]>> | null>(null);
  let groups = $state.raw<Awaited<ReturnType<AppFlow["corporationAssetGroups"]>>>([]);
  let categoryError = $state(false);
  let groupError = $state(false);
  const principalCategories = $derived(PRINCIPAL_CATEGORIES.flatMap(id => categories?.find(row => row.id === id) ?? []));
  const moreCategories = $derived((categories ?? []).filter(row => row.id > 0 && !PRINCIPAL_CATEGORIES.includes(row.id)));
  $effect(() => {
    if (!retail || !advanced || courier || categories !== null) return;
    let current = true;
    categoryError = false;
    void flow.corporationAssetCategories().then(rows => {
      if (current) {
        categories = rows;
        categoryError = rows.length === 0;
      }
    }).catch(() => {
      if (current) categoryError = true;
    });
    return () => { current = false; };
  });
  $effect(() => {
    groups = [];
    groupError = false;
    if (!retail || !advanced || courier || categoryID === null) return;
    let current = true;
    void flow.corporationAssetGroups(categoryID).then(rows => {
      if (current) groups = [...rows].sort((a, b) => {
        const left = a.name.toLowerCase();
        const right = b.name.toLowerCase();
        return left < right ? -1 : left > right ? 1 : a.id - b.id;
      });
    }).catch(() => {
      if (current) groupError = true;
    });
    return () => { current = false; };
  });
  /**
   * The search's Issuer field (contractsearch ConstructIssuerEdit: settings.user.ui contracts_search_issuer_id, the owner's
   * name shown; OnIssuerChange forgets the ID once the text is edited). Set by Find Related; ParseIssuers (a typed name
   * looked up on Enter) is not ported, so a typed name without an ID is not sent.
   */
  // svelte-ignore state_referenced_locally
  let issuerID = $state<number | null>(Number(localStorage.getItem(searchPref + "issuerID") ?? 0) || null);
  let issuerText = $state("");
  function setIssuer(issuer: { readonly id: number; readonly name: string } | null): void {
    issuerID = issuer?.id ?? null;
    issuerText = issuer?.name ?? "";
    issuerChoices = null;
    // contracts_search_issuer_id is set by a search that sends the issuer (DoSearch 1151 to 1153) and cleared by an edit
    // (OnIssuerChange); a pick alone keeps it as it was.
    if (issuerID === null) localStorage.setItem(searchPref + "issuerID", "");
  }
  /**
   * contractsearch.ParseIssuers (on Enter, and from SearchContracts while the field has text and no ID): searchOld.Search
   * of the lowered text for pilots and corporations with hideNPC - none found says CustomInfo NoGroupFoundWith (groupName
   * UI/Common/Owner); one is taken, its name put in the field; several are listed (ListWindow: ManyGroupsFoundWith with
   * the count and UI/Common/Owners, GenericSelection) for one to be chosen. True once the field holds an owner.
   */
  let issuerChoices = $state.raw<readonly { readonly id: number; readonly name: string }[] | null>(null);
  const ISSUER_WORDS = ["UI/Search/NoGroupFoundWith", "UI/Search/ManyGroupsFoundWith", "UI/Search/GenericSelection", "UI/Common/Owner", "UI/Common/Owners"];
  $effect(() => { flow.requestWords(ISSUER_WORDS); });
  /**
   * contractsearch.OnDropIssuer: a dragged user entry (a pilot's row from chat, contacts, mail or the notepad: the page's
   * character drag) whose ID is a character or a corporation puts its name in the field and keeps its ID.
   */
  function dropIssuer(event: DragEvent): void {
    const id = droppedCharacter(event);
    if (id === null || !(isCharacterOwner(id) || isCorporationOwner(id))) return;
    event.preventDefault();
    const name = event.dataTransfer?.getData("text/plain")?.trim() || ownerName(id);
    setIssuer({ id, name });
  }
  async function parseIssuers(): Promise<boolean> {
    const name = issuerText.trim();
    if (!name) return false;
    const found = await flow.searchPlayerOwners(name.toLowerCase());
    if (found.length === 0) {
      const info = listWord("UI/Search/NoGroupFoundWith", `No ${name} found.`, { groupName: listWord("UI/Common/Owner", "Owner"), searchTerm: name });
      flow.sayDialog("CustomInfo", { type: "dict", entries: [["info", info]] }, info);
      return false;
    }
    if (found.length === 1) {
      setIssuer(found[0]);
      return true;
    }
    issuerChoices = found;
    return false;
  }
  function setGroup(value: number) {
    groupID = value;
    resetItemLookup();
    localStorage.setItem(searchPref + "group", String(value));
  }
  function setCategory(value: string) {
    categoryChoice = value;
    localStorage.setItem(searchPref + "category", value);
    setGroup(0);
  }
  type PlaceMatch = Awaited<ReturnType<AppFlow["goalLocationMatches"]>>[number];
  type SearchPlace = Pick<PlaceMatch, "id" | "name">;
  function storedPlaces(key: string): SearchPlace[] {
    try {
      const values: unknown = JSON.parse(localStorage.getItem(searchPref + key) ?? "[]");
      if (Array.isArray(values)) return values.filter(place => place && Number.isSafeInteger(place.id) && place.id > 100 && typeof place.name === "string");
    } catch { /* An unreadable preference falls back to the default. */ }
    return [];
  }
  let recentPlaces = $state(storedPlaces("recentLocations").slice(0, 5));
  function savedScope(): number {
    const scope = Number(localStorage.getItem(searchPref + "locationScope") ?? 2);
    return LOCATION_SCOPES.some(option => option.id === scope && scope !== 10) || recentPlaces.some(place => place.id === scope) ? scope : 2;
  }
  let locationScope = $state(savedScope());
  const savedDropoff = storedPlaces("dropoff")[0] ?? null;
  let dropoff = $state<SearchPlace | null>(savedDropoff);
  let dropoffText = $state(savedDropoff?.name ?? "");
  let startPicker = $state(false);
  let startText = $state("");
  let placeChoices = $state.raw<{ endpoint: "start" | "end"; places: readonly PlaceMatch[]; submit: boolean } | null>(null);
  let placeBusy = $state(false);
  let placeError = $state("");
  let placeSequence = 0;
  function clearPlaceLookup() {
    ++placeSequence;
    placeChoices = null;
    placeBusy = false;
    placeError = "";
  }
  function setLocationScope(value: number) {
    clearPlaceLookup();
    startPicker = value === 10;
    if (startPicker) {
      startText = "";
    } else {
      locationScope = value;
      localStorage.setItem(searchPref + "locationScope", String(value));
    }
  }
  function choosePlace(endpoint: "start" | "end", place: SearchPlace, submit: boolean) {
    clearPlaceLookup();
    if (endpoint === "start") {
      recentPlaces = [place, ...recentPlaces.filter(recent => recent.id !== place.id)].slice(0, 5);
      localStorage.setItem(searchPref + "recentLocations", JSON.stringify(recentPlaces));
      setLocationScope(place.id);
    } else {
      dropoff = place;
      dropoffText = place.name;
      if (submit) search(searchedType);
    }
  }
  async function lookupPlace(endpoint: "start" | "end", submit = false) {
    const text = (endpoint === "start" ? startText : dropoffText).trim();
    clearPlaceLookup();
    if (!text) return;
    const sequence = placeSequence;
    placeBusy = true;
    try {
      const places = await flow.goalLocationMatches(text, true);
      if (sequence !== placeSequence) return;
      if (places.length === 1) choosePlace(endpoint, places[0]!, submit);
      else if (places.length > 1) placeChoices = { endpoint, places, submit };
      // SearchLocation (1014 to 1015): nothing found raises UserError NoLocationFound with the typed name.
      else flow.sayDialog("NoLocationFound", { type: "dict", entries: [["name", text]] }, `No location named "${text}" was found.`);
    } catch (cause) {
      if (sequence === placeSequence) placeError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (sequence === placeSequence) placeBusy = false;
    }
  }
  async function searchStartID(scope: number, stationID: number | null, systemID: number | null): Promise<number | null> {
    if (scope > 100) return scope;
    if (scope === 7) return null;
    if (scope === 0 && stationID !== null) return stationID;
    if (scope === 1 && systemID !== null) return systemID;
    if ((scope === 2 || scope === 3) && systemID !== null) {
      const system = await flow.mapLocationShowInfo(systemID);
      const parent = system?.parents.find(place => place.typeID === (scope === 2 ? 3 : 4));
      if (parent) return parent.itemID;
    }
    throw new Error(scope === 0 ? "Dock to search the current station." : "The current search location is unavailable.");
  }
  function setAdvanced(value: boolean) {
    advanced = value;
    if (!value && !startPicker) clearPlaceLookup();
    localStorage.setItem(searchPref + "advanced", String(value));
  }
  function asPrice(value: number | undefined): number | null {
    return value !== undefined && value > 0 && value <= maxPriceMillions && Number.isSafeInteger(value)
      ? value * 1_000_000
      : null;
  }
  let searchedType = $state<number | null>(null);
  let itemText = $state(localStorage.getItem(searchPref + "itemType") ?? "");
  let exactType = $state(localStorage.getItem(searchPref + "exactType") === "true");
  type ItemChoice = Awaited<ReturnType<AppFlow["marketTypeMatches"]>>["matches"][number];
  let itemChoices = $state.raw<readonly ItemChoice[] | null>(null);
  let itemLookupBusy = $state(false);
  let submitItemChoice = $state(false);
  let itemLookupSequence = 0;
  function resetItemLookup() {
    ++itemLookupSequence;
    itemLookupBusy = false;
    itemChoices = null;
    submitItemChoice = false;
  }
  function setExactType(value: boolean) {
    exactType = value;
    localStorage.setItem(searchPref + "exactType", String(value));
  }
  function chooseItem(typeID: number, name = "") {
    const submit = submitItemChoice;
    resetItemLookup();
    itemText = name;
    searchedType = typeID;
    flow.requestNames([{ kind: "type", id: typeID }]);
    setExactType(true);
    setAdvanced(true);
    if (submit) search(typeID);
  }

  // A dropped type whose name is not read yet: the field takes it as it arrives.
  let droppedType = $state<number | null>(null);
  $effect(() => {
    if (droppedType === null) return;
    const name = itemName(droppedType);
    if (name) { itemText = name; droppedType = null; }
  });
  function dropItem(event: DragEvent) {
    const transfer = event.dataTransfer;
    if (!transfer) return;
    const payload = decodeDrag(transfer.getData(DRAG_MIME));
    const market = decodeMarketItemDrag(transfer.getData(MARKET_ITEM_DRAG_MIME)).keys().next().value;
    const typeID = payload?.kind === "inventoryItem" ? payload.typeID : market;
    if (typeID) {
      event.preventDefault();
      // BaseSingleLineEdit.OnDropType (isTypeField, 1016 to 1029): the dropped type's name is set as the field's text
      // (SetValueAfterDragging) - Exact Type, the advanced options and the type the search uses stay as they are.
      resetItemLookup();
      searchedType = null;
      flow.requestNames([{ kind: "type", id: typeID }]);
      const named = transfer.getData("text/plain").trim();
      itemText = named || itemName(typeID);
      droppedType = itemText ? null : typeID;
    }
  }
  let searching = $state(false);
  let searchFound = $state.raw<{ readonly entries: readonly ContractSearchEntry[]; readonly numFound: number; readonly maxResults?: number } | null>(null);
  /**
   * The search's paging (contractsearch.py SearchContracts 1366 and 1375 to 1382, DoPage / GoToPage 910 to 945, UpdatePaging
   * 654 to 683; CONTRACTS_PER_PAGE 100, PAGINGRANGE 10): numPages = ceil(numFound / 100), at least 1; a page is read with
   * startNum page x 100 and kept (pageData) until the next search; the back and forward icons (Icons/38_16_223, 38_16_224)
   * hidden on the first and last page and both with one page; up to ten page links from (currentPage - 1) // 10 x 10, the
   * current one selected; the found line says '<maxResults>+' where numFound has reached maxResults.
   */
  let lastSearchArgs: Parameters<typeof flow.searchContracts>[0] | null = null;
  let searchPage = $state(0);
  let searchPageCache = new Map<number, NonNullable<typeof searchFound>>();
  const searchNumPages = $derived(searchFound ? Math.max(1, Math.ceil(searchFound.numFound / 100)) : 0);
  const searchPageLinks = $derived.by(() => {
    const from = Math.floor(searchPage / 10) * 10;
    const out: number[] = [];
    for (let p = from; p < from + 10 && p < searchNumPages; p++) out.push(p);
    return out;
  });
  const searchFoundCount = $derived(searchFound ? (searchFound.maxResults && searchFound.numFound >= searchFound.maxResults ? `${searchFound.maxResults}+` : searchFound.numFound) : 0);
  async function goToSearchPage(page: number): Promise<void> {
    if (!lastSearchArgs || page < 0 || page >= searchNumPages || page === searchPage) return;
    searchPage = page;
    selectedSearch = new Set();
    const kept = searchPageCache.get(page);
    if (kept) { searchFound = kept; return; }
    const args = lastSearchArgs;
    searching = true;
    try {
      const result = await flow.searchContracts({ ...args, startNum: page * 100 });
      searchPageCache.set(page, result);
      if (searchPage === page) searchFound = result;
    } finally { searching = false; }
  }
  let searchSequence = 0;
  function setCourier(value: boolean) {
    clearPlaceLookup();
    resetItemLookup();
    startPicker = false;
    courier = value;
    localStorage.setItem(searchPref + "courier", String(value));
  }
  function setSecurity(key: keyof typeof securityChecked, checked: boolean) {
    securityChecked[key] = checked;
    localStorage.setItem(searchPref + "security." + key, String(checked));
  }
  function search(typeID: number | null, fromItemMenu = false): void {
    resetItemLookup();
    selectedSearch = new Set();
    const sequence = ++searchSequence;
    const scope = locationScope;
    const stationID = hereStation;
    const systemID = hereSystem;
    // DoSearch 1166 to 1174: fltDropOffID is kept while the name is edited (only a reset clears it), and sent while the
    // field has a name.
    const endLocationID = courier && advanced && dropoffText.trim() ? dropoff?.id ?? null : null;
    const searchAvailability = advanced ? availability : CONTRACT_AVAILABILITY.public;
    const usedCategory = advanced && !courier ? category : null;
    const itemGroupID = usedCategory && Number.isSafeInteger(groupID) && groupID > 0 ? groupID : null;
    const useExact = advanced && exactType && !courier;
    const typedItem = retail && !courier ? (itemText || (typeID === null ? "" : itemName(typeID))).trim() : "";
    if (courier && advanced) localStorage.setItem(searchPref + "dropoff", JSON.stringify(dropoff ? [dropoff] : []));
    const usePrice = retail && advanced && !courier && priceEnabled;
    let minPrice = usePrice ? asPrice(minimum) : null;
    let maxPrice = usePrice ? asPrice(maximum) : null;
    // DoSearch 1244 to 1366: the contract type option and Exclude Multiple Items are read under contractType != courier
    // alone - the collapsed advanced controls keep their values and still apply.
    const option = !courier ? contractOption : 0;
    let searchContractType: number | null = null;
    let excludeTrade: boolean | null = null;
    if (option === 1) searchContractType = 2;
    else if (option === 2) { searchContractType = 1; if (!minPrice) minPrice = 1; excludeTrade = true; }
    else if (option === 3) { searchContractType = 1; if (!maxPrice) maxPrice = 0; }
    else if (option === 4) { searchContractType = 10; if (!minPrice) minPrice = 1; excludeTrade = true; }
    searchedAuction = searchContractType === 2;
    searchedCourier = courier;
    const selectedSecurity = SECURITY_FILTERS.filter(filter => securityChecked[filter.key]);
    const securityClasses = advanced && selectedSecurity.length > 0 && selectedSecurity.length < SECURITY_FILTERS.length
      ? selectedSecurity.reverse().flatMap(filter => [...filter.classes])
      : null;
    if (usePrice) {
      localStorage.setItem(searchPref + "minPrice", String(minimum ?? ""));
      localStorage.setItem(searchPref + "maxPrice", String(maximum ?? ""));
    }
    searchFound = null;
    searchPage = 0;
    searching = true;
    void run(async () => {
      try {
        if (advanced && issuerID === null && issuerText.trim()) {
          await parseIssuers();
          if (sequence !== searchSequence) return;
        }
        if (fromItemMenu && typeID !== null) {
          const result = await flow.findContractsOfType(typeID);
          // its own first page (findContractsOfType asks no other): no paging args are kept for it
          if (sequence === searchSequence) { lastSearchArgs = null; searchPage = 0; searchPageCache = new Map([[0, result]]); searchFound = result; }
          return;
        }
        let selected = useExact && typeID !== null ? typeID : null;
        let itemTypeName = selected === null ? typedItem || null : itemText.trim() || null;
        let itemTypeIDs: readonly number[] | null = null;
        let syntaxCategoryID: number | null = usedCategory?.id ?? null, syntaxGroupID: number | null = itemGroupID;
        if (typedItem && (selected === null || usedCategory !== null)) {
          // DoSearch 1253 to 1344: the '|' meta levels and the 'group:' / 'category:' prefix are read off the name first; the
          // prefix's group or category replaces the combos'; the matches are then kept to those meta groups (else tech levels).
          const syntax = await flow.contractTypeSyntax(typedItem);
          if (sequence !== searchSequence) return;
          if (syntax.badLevel) {
            flow.sayDialog("ConMetalevelNotFound", { type: "dict", entries: [["level", syntax.badLevel.level], ["legal", syntax.badLevel.legal]] },
              `Unknown meta level “${syntax.badLevel.level}”: use ${syntax.badLevel.legal}.`);
            return;
          }
          if (syntax.prefix) { syntaxCategoryID = syntax.categoryID; syntaxGroupID = syntax.groupID; }
          const lookup = syntax.name.trim();
          if (lookup) {
            let { exact, matches } = await flow.marketTypeMatches(lookup, { categoryID: syntaxCategoryID, groupID: syntaxGroupID });
            if (sequence !== searchSequence) return;
            if (syntax.metaLevels.length && matches.length) {
              const meta = await flow.contractTypeMeta(matches.map(match => match.typeID));
              if (sequence !== searchSequence) return;
              const kept = (id: number) => {
                const facts = meta.get(id);
                if (!facts) return false;
                return facts.metaGroupID ? syntax.metaLevels.includes(facts.metaGroupID) : syntax.metaLevels.includes(facts.techLevel);
              };
              matches = matches.filter(match => kept(match.typeID));
              if (exact && !kept(exact.typeID)) exact = null;
            }
            if (!matches.length) {
              flow.sayDialog("ConNoTypeMatchFound", { type: "dict", entries: [["name", lookup]] }, `No item type matches “${lookup}”.`);
              return;
            }
            if (useExact) {
              const match = selected === null
                ? exact ?? matches.find(option => option.name.toLowerCase() === lookup.toLowerCase()) ?? (matches.length === 1 ? matches[0] : null)
                : matches.find(option => option.typeID === selected);
              if (!match) {
                if (selected !== null) throw new Error(`No matching item types for “${typedItem}” in the selected category or group.`);
                itemChoices = matches;
                submitItemChoice = true;
                return;
              }
              selected = match.typeID;
              // the prefix is kept in the shown name ('%s:%s' % (groupOrCategory, name))
              itemTypeName = syntax.prefix ? `${syntax.prefix}:${match.name}` : match.name;
              itemText = itemTypeName;
              searchedType = match.typeID;
            } else {
              itemTypeIDs = matches.map(match => match.typeID);
            }
          }
        }
        if (!courier) localStorage.setItem(searchPref + "itemType", itemTypeName ?? typedItem);
        if (advanced && issuerID !== null) localStorage.setItem(searchPref + "issuerID", String(issuerID));
        const searchArgs: Parameters<typeof flow.searchContracts>[0] = { typeID: selected, itemTypeIDs, itemTypeName, courier, minPrice, maxPrice, securityClasses,
          locationID: await searchStartID(scope, stationID, systemID), endLocationID, availability: searchAvailability, itemCategoryID: syntaxCategoryID,
          itemGroupID: syntaxGroupID, searchHint: usedCategory?.hint ?? null, issuerID: advanced ? issuerID : null, contractType: searchContractType, excludeTrade,
          excludeMultiple: !courier ? excludeMultiple : false,
          sortBy: Number(sortChoice.split(":")[0]), sortDir: Number(sortChoice.split(":")[1]),
          minReward: advanced && courier ? rangeValue(courierRanges.Reward, "min", true) : null, maxReward: advanced && courier ? rangeValue(courierRanges.Reward, "max", true) : null,
          minCollateral: advanced && courier ? rangeValue(courierRanges.Collateral, "min", true) : null, maxCollateral: advanced && courier ? rangeValue(courierRanges.Collateral, "max", true) : null,
          minVolume: advanced && courier ? rangeValue(courierRanges.Volume, "min", false) : null, maxVolume: advanced && courier ? rangeValue(courierRanges.Volume, "max", false) : null };
        const result = await flow.searchContracts(searchArgs);
        if (sequence === searchSequence) { lastSearchArgs = searchArgs; searchPage = 0; searchPageCache = new Map([[0, result]]); searchFound = result; }
      } catch (cause) {
        if (sequence === searchSequence) throw cause;
      } finally {
        if (sequence === searchSequence) searching = false;
      }
    });
  }
  /**
   * contractsearch.ResetFields (1033 to 1058), which FindRelated runs with reset (1076 to 1088; the service's FindRelated
   * and OpenAvailableTab both reset): the price, volume, collateral and reward fields emptied, the drop-off and the
   * issuer cleared. The client has no Reset button, and ResetCheckboxes (1060 to 1070) is never called, so the security
   * and exclude boxes stay as they are; ResetTypeFilters runs only for a contract type other than courier.
   */
  function resetSearchFields(): void {
    minimum = maximum = undefined;
    for (const r of COURIER_RANGES) { setRange(r.name, "min", ""); setRange(r.name, "max", ""); }
    dropoff = null;
    dropoffText = "";
    setIssuer(null);
  }
  // A search asked for from outside (contractsSearch.ts): the Contract Search tab, searching the type.
  // svelte-ignore state_referenced_locally
  const contractsSearchRequests = contractsSearchTarget.requests;
  $effect(() => {
    void $contractsSearchRequests;
    if (detailsOnly) return;
    const wanted = contractsSearchTarget.take();
    if (wanted?.showContractID) {
      const contractID = wanted.showContractID;
      untrack(() => open(contractID));
    } else if (wanted?.assignedToMe) {
      untrack(() => openAssignedToMe(false, false));
    } else if (wanted?.myContracts) {
      const { status, forCorp } = wanted.myContracts;
      untrack(() => showContracts(status, forCorp));
    } else if (wanted !== null && (wanted.groupID || wanted.categoryID || wanted.issuer || wanted.location || wanted.endLocation || wanted.courier)) {
      // contractsearch.FindRelated with more than a type: advanced shown, public, the type filters reset and the location
      // All Regions, then the issuer, the type or category or group, the start place and the drop-off set, and searched.
      chosenTab = "search";
      searchedType = wanted.typeID;
      untrack(() => {
        setCourier(wanted.courier === true);
        setAdvanced(true);
        setAvailability(CONTRACT_AVAILABILITY.public);
        if (wanted.courier !== true) {
          itemText = "";
          setExactType(false);
          setCategory("");
        }
        resetSearchFields();
        setLocationScope(7);
        setIssuer(wanted.issuer ?? null);
        if (wanted.typeID) {
          itemText = itemName(wanted.typeID);
          setExactType(true);
        } else if (wanted.categoryID) {
          setCategory(`${wanted.categoryID}:0`);
          if (wanted.groupID) setGroup(wanted.groupID);
        }
        if (wanted.location) choosePlace("start", wanted.location, false);
        if (wanted.endLocation) choosePlace("end", wanted.endLocation, false);
        search(wanted.typeID);
      });
    } else if (wanted !== null) {
      chosenTab = "search";
      searchedType = wanted.typeID;
      untrack(() => {
        if (retail) {
          setCourier(false);
          itemText = "";
          setExactType(true);
          setAvailability(CONTRACT_AVAILABILITY.public);
          locationScope = 7;
          resetSearchFields();
          setCategory("");
          setAdvanced(true);
        }
        search(wanted.typeID, true);
      });
    }
  });
  /** A label of the client's filled, for a contract's title (GetContractTitle); the page's own words where it has none. */
  function titleWord(label: string, args: Readonly<Record<string, JsonValue>> = {}): string {
    const template = $words.templates[label];
    if (typeof template === "string" && template !== "") {
      return plainText(formatTemplate(template, args, { nameOf: (kind, id) => resolvedName($names.resolved, kind, id, "") }));
    }
    const typeID = Number(args.typeID ?? 0);
    if (label.endsWith("/TypeNameWithQuantity")) return `${itemName(typeID)} x ${String(args.quantity ?? "")}`;
    if (label.endsWith("/TypeName")) return itemName(typeID);
    if (label === "UI/Common/MoreTrail") return "...";
    if (label === "UI/Common/Unknown") return "unknown";
    return "";
  }
  /** ContractEntrySearch.GetContractLabel (499 to 512): the title, and "(auction)" after an auction's. */
  /**
   * ContractEntrySearch.GetContractLabel (contractentry.py 492 to 506): GetContractTitle, drawn in 0xFFFFA600; for one
   * blueprint ' (' Copy / Original lower-cased ')', for an auction ' (' Auction lower-cased ')'. The tooltip's bold label is it too.
   */
  function searchLabel(entry: ContractSearchEntry): string {
    let label = plainText(contractTitle(entry.contract, entry.items, titleWord));
    const one = entry.items.length === 1 ? entry.items[0]! : null;
    if (one && contractItemStyle(one.typeID, !!one.copy) !== null) {
      label += ` (${(one.copy ? listWord("UI/Generic/Copy", "Copy") : listWord("UI/Generic/Original", "Original")).toLowerCase()})`;
    }
    if (entry.contract.type === 2) label += ` (${(titleWord(SEARCH_WORDS.auction) || "auction").toLowerCase()})`;
    return label;
  }
  /**
   * contractutils.GetContractTimeLeftText (102 to 111) and ConFmtDate (74 to 99): an outstanding contract's time left -
   * ContractExpired once past; for an auction in words (WrittenDateTimeQuantity/Day of the whole days, else LessThanADay,
   * else LessThanAnHour); else DayToHour (days and hours), Day where no hours are over, Hour under a day, LessThanAnHour
   * under an hour - and nothing for a contract that is not outstanding.
   */
  const TIME_LEFT_WORDS = ["UI/Contracts/Util/ContractExpired", "UI/Contracts/Util/ContractExpiredEmphasized", "/Carbon/UI/Common/WrittenDateTimeQuantity/Day",
    "/Carbon/UI/Common/WrittenDateTimeQuantity/Hour", "UI/Contracts/Util/LessThanADay", "UI/Contracts/Util/LessThanAnHour", "UI/Contracts/Util/DayToHour"];
  $effect(() => { flow.requestWords(TIME_LEFT_WORDS); });
  function conFmtDate(ms: number, isText: boolean): string {
    if (ms < 0) return listWord("UI/Contracts/Util/ContractExpiredEmphasized", "Expired");
    const d = Math.floor(ms / 86_400_000), h = Math.floor((ms - d * 86_400_000) / 3_600_000);
    const day = (units: number) => listWord("/Carbon/UI/Common/WrittenDateTimeQuantity/Day", `${units} day${units === 1 ? "" : "s"}`, { units });
    if (isText) {
      if (d >= 1) return day(d);
      if (h >= 1) return listWord("UI/Contracts/Util/LessThanADay", "Less than a day");
      return listWord("UI/Contracts/Util/LessThanAnHour", "Less than an hour");
    }
    let res = "";
    if (d >= 1) res = h > 0 ? listWord("UI/Contracts/Util/DayToHour", `${d}d ${h}h`, { days: d, hours: h }) : day(d);
    else if (h >= 1) res = listWord("/Carbon/UI/Common/WrittenDateTimeQuantity/Hour", `${h} hours`, { units: h });
    if (Math.floor(ms / 3_600_000) === 0) res = listWord("UI/Contracts/Util/LessThanAnHour", "Less than an hour");
    return res;
  }
  /**
   * The search rows' last two cells (contractentry.py 680 to 681, 709 to 710, 751 to 752): Created
   * FmtDate(dateIssued, 'ss') - DateLongShort - and Info By Issuer the contract's title as it stands.
   */
  const CREATED_WORDS = [DATE_LABELS.ss!, "UI/Contracts/ContractsWindow/InfoByIssuer"];
  $effect(() => { flow.requestWords(CREATED_WORDS); });
  function createdText(c: ContractRow): string {
    if (c.dateIssued === null) return "";
    return titleWord(DATE_LABELS.ss!, { datetime: { type: "long", value: c.dateIssued.toString() } }) || dateText(c.dateIssued);
  }
  function contractTimeLeftText(c: ContractRow): string {
    if (c.status !== 0) return "";
    const left = c.dateExpired === null ? -1 : Number(c.dateExpired / 10000n - 11644473600000n) - Date.now();
    if (left < 0) return listWord("UI/Contracts/Util/ContractExpired", "Expired");
    return conFmtDate(left, c.type === 2);
  }
  let chosenMineView = $state<"assigned" | "outstanding" | "accepted" | "expired" | null>(
    null,
  );
  /**
   * Is there anything to SAY on the offered-to-you tab? A row, obviously — but
   * a failed read and a summary count with no rows behind it both belong there
   * too, and landing on the board would hide either one completely.
   */
  const somethingOffered = $derived(
    $contracts.assigned.length > 0 ||
      $contracts.assignedError !== null ||
      ($contracts.summary?.assignedToMe ?? 0) > 0,
  );
  const tab = $derived(chosenTab ?? (somethingOffered ? "mine" : "board"));
  const mineView = $derived(chosenMineView ?? (somethingOffered ? "assigned" : "outstanding"));
  /** True once the player has asked to see the take-it-on confirmation step. */
  let confirmingAccept = $state(false);

  /** Always a NAME, never an id — and never an id-shaped fallback either. */
  function stationName(stationID: number): string {
    return resolvedName($names.resolved, "station", stationID, "an unnamed station");
  }

  function systemName(systemID: number): string {
    return resolvedName($names.resolved, "system", systemID, "an unnamed system");
  }

  function personName(characterID: number): string {
    return resolvedName($names.resolved, "character", characterID, "someone");
  }

  function ownerName(ownerID: number): string {
    return resolvedName($names.resolved, "owner", ownerID, "someone");
  }

  /**
   * contractsDetailsWnd.py's item list: each Item entry getIcon with isBlueprint (categoryBlueprint) and isCopy
   * (item.copy == 1), so a blueprint is framed BP_ORIGINAL / BP_COPY / BP_REACTION (ui/blueprintIconStyle.ts); the type's
   * category and group read once by flow.typeFacts.
   */
  const contractIconFacts = new Map<number, { categoryID: number | null; groupID: number | null } | null>();
  let contractIconRev = $state(0);
  function contractItemStyle(typeID: number, copy: boolean): "original" | "copy" | "reaction" | null {
    void contractIconRev;
    if (!contractIconFacts.has(typeID)) {
      contractIconFacts.set(typeID, null);
      void flow.typeFacts([typeID]).then((m) => { const f = m?.get(typeID); contractIconFacts.set(typeID, { categoryID: f?.categoryID ?? null, groupID: f?.groupID ?? null }); contractIconRev += 1; }).catch(() => {});
    }
    const facts = contractIconFacts.get(typeID);
    return facts ? blueprintIconStyle(facts.categoryID, facts.groupID, copy) : null;
  }
  /**
   * contractsDetailsWnd.ContractDetailsWindow.InsertItemList: for an item exchange the items handed over under
   * UI/Contracts/ContractsWindow/YouWillGet (BuyerWillGet for the issuer) in COL_GET 0xff00bb00, then those asked for
   * under YouWillPay (BuyerWillPay) in COL_PAY 0xffcc2222; an auction's handed-over items alone under YouWillGet; a loan's
   * under BorrowedItems; a courier's none. A list of one item that is not the asked-for one (forceList) is drawn alone: the
   * 64 px icon, NameXQuantity, CategoryAndGroup and its details; else a scroll of Name, Qty (ItemQuantityShort), Type
   * (the group), Category, Details - the asked-for list only Name, Qty and Type. A blueprint's details are
   * UI/VirtualGoodsStore/BlueprintCopy (runs, ME, TE) or OriginalBlueprint (ME, TE), or ContractsService/BlueprintCopy /
   * BlueprintOriginal once the contract is finished (conStatusFinished 4, conStatusFinishedContractor 3).
   */
  const ITEM_LIST_WORDS = ["UI/Contracts/ContractsWindow/YouWillGet", "UI/Contracts/ContractsWindow/BuyerWillGet",
    "UI/Contracts/ContractsWindow/YouWillPay", "UI/Contracts/ContractsWindow/BuyerWillPay", "UI/Contracts/ContractsWindow/BorrowedItems",
    "UI/Contracts/ContractsWindow/Name", "UI/Inventory/ItemQuantityShort", "UI/Common/Type", "UI/Common/Category", "UI/Common/Details",
    "UI/VirtualGoodsStore/BlueprintCopy", "UI/VirtualGoodsStore/OriginalBlueprint", "UI/Contracts/ContractsService/BlueprintCopy",
    "UI/Contracts/ContractsService/BlueprintOriginal", "UI/Contracts/ContractsService/NameXQuantity", "UI/Contracts/ContractEntry/CategoryAndGroup"];
  $effect(() => { flow.requestWords(ITEM_LIST_WORDS); });
  function listWord(label: string, own: string, args: Record<string, string | number> = {}): string {
    const template = $words.templates[label];
    return typeof template === "string"
      ? plainText(formatTemplate(template, args, { nameOf: (kind, id) => kind === "type" ? itemName(id) : resolvedName($names.resolved, kind, id, "") || resolvedName($names.resolved, "evelocation", id, "") }))
      : own;
  }
  // (The names cache keys typeGroup and typeCategory by the TYPE: the name of that type's group or category.)
  function groupNameOf(typeID: number): string {
    return resolvedName($names.resolved, "typeGroup", typeID, "");
  }
  function categoryNameOf(typeID: number): string {
    return resolvedName($names.resolved, "typeCategory", typeID, "");
  }
  $effect(() => {
    const typeIDs = [...new Set(($contracts.detail?.items ?? []).map((item) => item.typeID))];
    if (typeIDs.length) flow.requestNames(typeIDs.flatMap((id) => [{ kind: "typeGroup" as const, id }, { kind: "typeCategory" as const, id }]));
  });
  function itemDetails(item: ContractItemRow, finished: boolean): string {
    void contractIconRev;
    if (contractIconFacts.get(item.typeID)?.categoryID !== 9) {
      // elif item.flagID: eveCfg.GetShipFlagLocationName - where a fitted item sits.
      const flag = item.flagID ? containerFlagLabel(item.flagID) : undefined;
      return flag ? listWord(flag[0], flag[1]) : "";
    }
    const me = item.materialLevel ?? 0, te = item.productivityLevel ?? 0;
    if (item.copy) {
      return finished ? listWord("UI/Contracts/ContractsService/BlueprintCopy", "Blueprint Copy")
        : listWord("UI/VirtualGoodsStore/BlueprintCopy", `Blueprint Copy (${item.licensedProductionRunsRemaining ?? 0} runs, ME ${me}, TE ${te})`,
          { runs: item.licensedProductionRunsRemaining ?? 0, materialLevel: me, productivityLevel: te });
    }
    return finished ? listWord("UI/Contracts/ContractsService/BlueprintOriginal", "Original")
      : listWord("UI/VirtualGoodsStore/OriginalBlueprint", `Original (ME ${me}, TE ${te})`, { materialLevel: me, productivityLevel: te });
  }
  const itemLists = $derived.by(() => {
    const detail = $contracts.detail;
    if (!detail) return [];
    const c = detail.contract;
    const mine = c.issuerID === ($station.online?.characterID ?? -1);
    const get = { label: mine ? "UI/Contracts/ContractsWindow/BuyerWillGet" : "UI/Contracts/ContractsWindow/YouWillGet", own: mine ? "Buyer will get" : "You will get", color: "#00bb00" };
    const pay = { label: mine ? "UI/Contracts/ContractsWindow/BuyerWillPay" : "UI/Contracts/ContractsWindow/YouWillPay", own: mine ? "Buyer will pay" : "You will pay", color: "#cc2222" };
    // Init's courier branch (253 to 330) inserts no item list - BorrowedItems is the loan's (364, conTypeLoan 4).
    const lists = c.type === 3 ? []
      : c.type === 4
      ? [{ title: listWord("UI/Contracts/ContractsWindow/BorrowedItems", "Borrowed items"), color: null, inCrate: true, forceList: false, fixedSize: true }]
      : c.type === 2
        ? [{ title: listWord(get.label, get.own), color: get.color, inCrate: true, forceList: false, fixedSize: false }]
        // An exchange asking for items draws its get list in a 100 px scroll (fixedSize, 235 to 240).
        : [{ title: listWord(get.label, get.own), color: get.color, inCrate: true, forceList: false, fixedSize: detail.items.some((item) => !item.inCrate) },
          { title: listWord(pay.label, pay.own), color: pay.color, inCrate: false, forceList: true, fixedSize: false }];
    // InsertItemList's order: each item with no parent, then the items whose parentID is its itemID; then any child
    // whose parent is not in the list. A child row is at sublevel 1 (Item entry: 16 px in, its label after a space).
    const ordered = (items: readonly ContractItemRow[]): { item: ContractItemRow; sublevel: number }[] => {
      const parents = items.filter((item) => !item.parentID), children = items.filter((item) => item.parentID);
      const out: { item: ContractItemRow; sublevel: number }[] = [];
      for (const parent of parents) {
        out.push({ item: parent, sublevel: 0 });
        for (const child of children) if (parent.itemID !== undefined && child.parentID === parent.itemID) out.push({ item: child, sublevel: 1 });
      }
      for (const child of children) if (!out.some((row) => row.item === child)) out.push({ item: child, sublevel: 1 });
      return out;
    };
    return lists.map((list) => ({ ...list, items: detail.items.filter((item) => item.inCrate === list.inCrate) }))
      .map((list) => ({ ...list, rows: ordered(list.items) }))
      .filter((list) => list.items.length > 0);
  });
  /**
   * contractsDetailsWnd.GetContractItemMenu: for a ship Simulate Ship Fitting (SimulateShipFromContract with its fitted
   * children - not here: the page's simulation takes the active ship alone), then GetMenuFromItemIDTypeID(itemID, typeID,
   * includeMarketDetails=True) - Show Info, View Market Details where the type has a market group, Find in Contracts and
   * Find Personal Assets where it is published. The single item's InfoIcon (infoIcon.py: Icons/38_16_208.png, 8 right
   * of the caption) opens its Show Info.
   */
  const ITEM_MENU_WORDS = ["UI/Commands/ShowInfo", "UI/Inventory/ItemActions/ViewTypesMarketDetails",
    "UI/Inventory/ItemActions/FindInContracts", "UI/Inventory/ItemActions/FindPersonalAssets", "UI/Inventory/AssetSearch/KeywordTypeExact"];
  $effect(() => { flow.requestWords(ITEM_MENU_WORDS); });
  const CONTRACT_INFO_ICON = clientTexture("res:/ui/Texture/Icons/38_16_208.png");
  const itemMenu = new ContextMenu();
  onDestroy(() => itemMenu.close());
  /**
   * contractentry.ContractEntry.GetMenu, one row: View Contract; Place Bid for another's outstanding, unexpired auction;
   * Show Info and View Market Details of the row's one type where it has one and is no courier; a line; Delete for the
   * pilot's own; for a session with ROLE_GML 'GM - contractID: <id>', 'GM - issuerID: <id>' (each copied to the
   * clipboard) and 'GM - Expire now' (contractProxy.GM_ExpireContract). After View Contract, Pick-up Station where the
   * contract has a start station and Drop-off Station where its end station is another (contractentry.py 76 to 81), each
   * the station's CelestialMenu as a submenu - here its route entries, as the Industry window's Facility submenu has
   * them (nav/waypoints celestialRouteEntries: Set Destination, Add Waypoint or Remove Waypoint); not the rest of the
   * station's celestial menu. Ignore From This Issuer for another's contract (addIgnore). Forget Contract where
   * offerForgetAuction allows it. Dismiss / Get Items / Get Money (contractentry.py 84 to 89) are offered only where the
   * entry's node has canDismiss / canGetItems / canGetMoney, and no code in this client build sets them - so never.
   * Several rows' menu is contextMine's.
   */
  const rowMenu = new ContextMenu();
  const ROW_MENU_WORDS = ["UI/Contracts/ContractEntry/ViewContract", "UI/Contracts/ContractEntry/ForgetContract", "UI/Contracts/ContractEntry/PlaceBid", "UI/Contracts/ContractEntry/Delete",
    "UI/Commands/ShowInfo", "UI/Inventory/ItemActions/ViewTypesMarketDetails", "UI/Contracts/ContractEntry/PickupStation",
    "UI/Contracts/ContractEntry/DropOffStation", "UI/Inflight/SetDestination", "UI/Inflight/AddWaypoint", "UI/Inflight/RemoveWaypoint",
    "UI/Contracts/ContractEntry/IgnoreFromThisIssuer", "UI/Contracts/ContractsSearch/ContractsFilteredOut"];
  function stationRouteMenu(placeID: number): ContextEntry[] {
    const route = celestialRouteEntries(placeID, isWaypointPlace(placeID) || isPlayerItemID(placeID),
      hereSystem ?? $station.online?.solarSystemID ?? null, flow.waypoints.get());
    const sub: ContextEntry[] = [];
    if (route.setDestination) sub.push({ label: listWord("UI/Inflight/SetDestination", "Set Destination"), run: () => flow.setDestination(placeID) });
    if (route.addWaypoint) sub.push({ label: listWord("UI/Inflight/AddWaypoint", "Add Waypoint"), run: () => flow.addWaypoint(placeID) });
    else if (route.removeWaypoint) sub.push({ label: listWord("UI/Inflight/RemoveWaypoint", "Remove Waypoint"), run: () => flow.clearWaypoints(placeID) });
    return sub;
  }
  $effect(() => { flow.requestWords(ROW_MENU_WORDS); });
  /**
   * ContractEntry is a drag object (isDragObject 64; GetDragData 227 to 230 the scroll's selected nodes, the dragged row
   * where it is not selected); Load (264 to 278, 458 to 462) gives each node its contractID, solarSystemID the start and
   * name GetContractTitle, which an edit field (eveEditPlainText 85 to 87) makes a link at format_contract_url.
   */
  function dragContracts(event: DragEvent, contractID: number, rows: readonly { readonly contract: ContractRow; readonly items: readonly ContractItemRow[] }[], selected: ReadonlySet<number>): void {
    const picked = rows.filter((r) => selected.has(contractID) ? selected.has(r.contract.contractID) : r.contract.contractID === contractID);
    startItemLinksDrag(event, picked.map((r) => ({ url: contractLinkUrl(r.contract.startSolarSystemID, r.contract.contractID),
      text: plainText(contractTitle(r.contract, r.items, titleWord)).replaceAll("&gt;", ">") })));
  }
  /** ContractEntry.OnDblClick (222 to 225): PlaySound(SOUND_BUTTON_CLICK), then ViewContract. */
  function viewByDoubleClick(contractID: number): void {
    void playUiEvent("ui_button_soft4_play");
    open(contractID);
  }
  /**
   * A search row's menu (ContractEntrySearch.GetMenu 525 to 528) is ContractEntry's with Find Related -
   * contracts.GetRelatedMenu(contract, typeID) - last; `searchItems` is the row's items, null for any other list.
   */
  /**
   * contractentry._OfferForgetAuctionContract (110 to 137): a row of the Requires Attention list that is an expired auction,
   * outstanding or finished for one side, not issued by the pilot (for the corporation's list: a contract manager, not
   * issued by the corporation), with bids, where the pilot (corporation) is not the high bidder still to claim - then
   * ForgetContract runs contracts.ForgetAuctionContract (DeleteContractNotification(contractID, forCorp)).
   */
  async function offerForgetAuction(c: ContractRow, forCorp: boolean): Promise<boolean> {
    if (c.type !== 2 || ![0, 2, 3].includes(c.status) || (c.dateExpired ?? 0n) > wallclockFiletime()) return false;
    const online = $station.online;
    if (forCorp) {
      if ((BigInt(online?.corpRole ?? "0") & 72057594037927936n) !== 72057594037927936n) return false;
      if (c.issuerID === online?.corporationID) return false;
    } else if (c.issuerID === online?.characterID) return false;
    const bidders = await flow.contractBidders(c.contractID).catch(() => null);
    if (!bidders?.length) return false;
    const claimed = c.status === 3;
    if (bidders[0] === (forCorp ? online?.corporationID : online?.characterID) && !claimed) return false;
    return true;
  }
  async function openContractMenu(event: MouseEvent, c: ContractRow, typeID: number | null = null, searchItems: readonly { readonly typeID: number }[] | null = null, attention: { forCorp: boolean } | null = null): Promise<void> {
    event.preventDefault();
    const x = event.clientX, y = event.clientY;
    if (searchItems) await primeRelated(c, searchItems);
    const me = $station.online?.characterID ?? -1;
    const say = (label: string, own: string) => listWord(label, own);
    const entries: (ContextEntry | null)[] = [{ label: say("UI/Contracts/ContractEntry/ViewContract", "View Contract"), run: () => open(c.contractID) }];
    if (c.startStationID) entries.push({ label: say("UI/Contracts/ContractEntry/PickupStation", "Pick-up Station"), sub: stationRouteMenu(c.startStationID) });
    if (c.endStationID && c.endStationID !== c.startStationID) {
      entries.push({ label: say("UI/Contracts/ContractEntry/DropOffStation", "Drop-off Station"), sub: stationRouteMenu(c.endStationID) });
    }
    if (c.type === 2 && c.issuerID !== me && c.status === 0 && (c.dateExpired ?? 0n) > wallclockFiletime()) {
      entries.push({ label: say("UI/Contracts/ContractEntry/PlaceBid", "Place Bid"), run: () => void (async () => { await flow.openContract(c.contractID); if (await checkEndpointAccess(c.startStationID)) openBidForm(); })() });
    }
    // canIgnore is True for every row the page lists (only the ignore list window's own rows say otherwise).
    if (c.issuerID !== me) entries.push({ label: say("UI/Contracts/ContractEntry/IgnoreFromThisIssuer", "Ignore From This Issuer"), run: () => addIgnore(c) });
    if (attention && (await offerForgetAuction(c, attention.forCorp))) {
      entries.push({ label: say("UI/Contracts/ContractEntry/ForgetContract", "Forget Contract"), run: () => void run(() => flow.forgetAuctionContract(c.contractID, attention.forCorp)) });
    }
    if (typeID && c.type !== 3) {
      const facts = (await flow.typeFacts([typeID]).catch(() => null))?.get(typeID) ?? null;
      entries.push(null, { label: say("UI/Commands/ShowInfo", "Show Info"), info: true, run: () => showInfo({ kind: "type", typeID }) });
      if (facts?.marketGroupID != null) entries.push({ label: say("UI/Inventory/ItemActions/ViewTypesMarketDetails", "View Market Details"), run: () => showMarketDetails(typeID) });
    }
    entries.push(null);
    if (c.issuerID === me) {
      entries.push({ label: say("UI/Contracts/ContractEntry/Delete", "Delete"), run: () => void (async () => { await flow.openContract(c.contractID); await deleteAsTheClientAsks(); })() });
    }
    if (sessionHasRole($station.online?.role, ROLE_GML)) {
      entries.push({ label: `GM - contractID: ${c.contractID}`, run: () => void navigator.clipboard?.writeText(String(c.contractID)).catch(() => {}) });
      entries.push({ label: `GM - issuerID: ${c.issuerID}`, run: () => void navigator.clipboard?.writeText(String(c.issuerID)).catch(() => {}) });
      entries.push({ label: "GM - Expire now", run: () => void run(async () => { await flow.gmExpireContract(c.contractID); }) });
    }
    if (searchItems) entries.push({ label: say("UI/Contracts/ContractEntry/FindRelated", "Find Related"), sub: relatedEntries({ contract: c, items: searchItems }) });
    while (entries.length && entries[entries.length - 1] === null) entries.pop();
    rowMenu.open(x, y, entries);
  }
  /**
   * The list's selection (the scroll's: a click selects one row, Ctrl toggles a row, Shift selects from the last clicked)
   * and contractentry.GetMenuForMultipleNodes (139 to 156) for a right-click on one of several selected rows: of them the
   * pilot's own (issuerID; a corporation's forCorp contract for a contract manager, session.corprole);
   * none - Delete disabled with the hint ContractsNotIssuedByCharacter; some - message_player
   * NoAllContractsNotIssuedByCharacter and only the pilot's left selected; one - Delete; several - DeleteMultipleContracts
   * (numToDelete): contracts.DeleteMultipleContracts asks ConfirmDeleteMultipleContracts (numContracts), then
   * contractProxy.DeleteMultipleContracts, and says MultipleContractsDeleted / ...DeletedAndFailed / ...FailedToDelete.
   * A double-click is ViewContract (ContractEntry.OnDblClick, after PlaySound(SOUND_BUTTON_CLICK)).
   */
  let selectedMine = $state.raw<ReadonlySet<number>>(new Set());
  let lastClickedMine: number | null = null;
  const MULTI_WORDS = ["UI/Contracts/ContractEntry/ContractsNotIssuedByCharacter", "UI/Contracts/ContractEntry/NoAllContractsNotIssuedByCharacter",
    "UI/Contracts/ContractEntry/DeleteMultipleContracts", "UI/Contracts/ContractsService/MultipleContractsDeleted",
    "UI/Contracts/ContractsService/MultipleContractsDeletedAndFailed", "UI/Contracts/ContractsService/MultipleContractsFailedToDelete"];
  $effect(() => { flow.requestWords(MULTI_WORDS); });
  /** The scroll's SelectNode for a click on `id`: Shift from the last clicked, Ctrl toggles, else that row alone. */
  function nextSelection(event: MouseEvent, id: number, ids: readonly number[], current: ReadonlySet<number>, last: number | null): Set<number> {
    const next = new Set(current);
    if (event.shiftKey && last !== null) {
      const from = ids.indexOf(last), to = ids.indexOf(id);
      if (from >= 0 && to >= 0) for (const one of ids.slice(Math.min(from, to), Math.max(from, to) + 1)) next.add(one);
    } else if (event.ctrlKey || event.metaKey) {
      if (next.has(id)) next.delete(id); else next.add(id);
    } else {
      next.clear();
      next.add(id);
    }
    return next;
  }
  function clickMine(event: MouseEvent, row: ContractRow, rows: readonly ContractRow[]): void {
    selectedMine = nextSelection(event, row.contractID, rows.map((r) => r.contractID), selectedMine, lastClickedMine);
    lastClickedMine = row.contractID;
  }
  /**
   * The search list is the same kind of scroll (ContractEntrySearch is a ContractEntry: OnClick 241 to 244 SelectNode,
   * GetMenu 67 to 72 GetMenuForMultipleNodes for a right-click on one of several selected rows); a new search or page
   * loads new content and so no selection.
   */
  let selectedSearch = $state.raw<ReadonlySet<number>>(new Set());
  let lastClickedSearch: number | null = null;
  function clickSearch(event: MouseEvent, entry: ContractSearchEntry, entries: readonly ContractSearchEntry[]): void {
    selectedSearch = nextSelection(event, entry.contract.contractID, entries.map((e) => e.contract.contractID), selectedSearch, lastClickedSearch);
    lastClickedSearch = entry.contract.contractID;
  }
  async function contextSearch(event: MouseEvent, entry: ContractSearchEntry, entries: readonly ContractSearchEntry[]): Promise<void> {
    const id = entry.contract.contractID;
    if (!(selectedSearch.size > 1 && selectedSearch.has(id))) {
      selectedSearch = new Set([id]);
      lastClickedSearch = id;
      await openContractMenu(event, entry.contract, entry.items.length === 1 ? entry.items[0]!.typeID : null, entry.items);
      return;
    }
    openMultipleMenu(event, entries.map((e) => e.contract).filter((c) => selectedSearch.has(c.contractID)), (ids) => { selectedSearch = new Set(ids); });
  }
  function sayInfo(text: string): void {
    flow.sayDialog("CustomInfo", { type: "dict", entries: [["info", text]] }, text);
  }
  async function contextMine(event: MouseEvent, row: ContractRow, rows: readonly ContractRow[]): Promise<void> {
    if (!(selectedMine.size > 1 && selectedMine.has(row.contractID))) {
      selectedMine = new Set([row.contractID]);
      lastClickedMine = row.contractID;
      await openContractMenu(event, row, null, null, myStatus === "attention" ? { forCorp: ownerID !== null && ownerID !== meID } : null);
      return;
    }
    openMultipleMenu(event, rows.filter((r) => selectedMine.has(r.contractID)), (ids) => { selectedMine = new Set(ids); });
  }
  /** GetMenuForMultipleNodes (139 to 156) for the selected rows `nodes`; `keep` leaves only the given rows selected. */
  function openMultipleMenu(event: MouseEvent, nodes: readonly ContractRow[], keep: (ids: readonly number[]) => void): void {
    event.preventDefault();
    const x = event.clientX, y = event.clientY;
    const me = $station.online?.characterID ?? -1, myCorp = $station.online?.corporationID ?? -1;
    // mySelectedNodes (142): the pilot's own, or the corporation's forCorp ones for a contract manager (corpRoleContractManager).
    const isContractMgr = (BigInt($station.online?.corpRole ?? "0") & 72057594037927936n) === 72057594037927936n;
    const mine = nodes.filter((r) => r.issuerID === me || (r.issuerCorpID === myCorp && r.forCorp && isContractMgr));
    if (!mine.length) {
      rowMenu.open(x, y, [{ label: listWord("UI/Contracts/ContractEntry/Delete", "Delete"), disabled: listWord("UI/Contracts/ContractEntry/ContractsNotIssuedByCharacter", "None of these contracts were issued by you.") }]);
      return;
    }
    if (mine.length !== nodes.length) {
      sayInfo(listWord("UI/Contracts/ContractEntry/NoAllContractsNotIssuedByCharacter", "Not all of these contracts were issued by you."));
      keep(mine.map((r) => r.contractID));
    }
    if (mine.length === 1) {
      rowMenu.open(x, y, [{ label: listWord("UI/Contracts/ContractEntry/Delete", "Delete"), run: () => void (async () => { await flow.openContract(mine[0]!.contractID); await deleteAsTheClientAsks(); })() }]);
      return;
    }
    rowMenu.open(x, y, [{ label: listWord("UI/Contracts/ContractEntry/DeleteMultipleContracts", `Delete ${mine.length} contracts`, { numToDelete: mine.length }), run: () => void deleteSeveral(mine.map((r) => r.contractID)) }]);
  }
  async function deleteSeveral(contractIDs: readonly number[]): Promise<void> {
    if (!contractIDs.length) return;
    if (!(await flow.askClientDialogWith("ConfirmDeleteMultipleContracts", { numContracts: contractIDs.length }, `Delete ${contractIDs.length} contracts?`).catch(() => false))) return;
    await run(async () => {
      const { deleted, failed } = await flow.deleteMultipleContracts(contractIDs);
      sayInfo(deleted.length
        ? failed.length
          ? listWord("UI/Contracts/ContractsService/MultipleContractsDeletedAndFailed", `${deleted.length} deleted, ${failed.length} failed`, { numDeleted: deleted.length, numFailed: failed.length })
          : listWord("UI/Contracts/ContractsService/MultipleContractsDeleted", `${deleted.length} deleted`, { numDeleted: deleted.length })
        : listWord("UI/Contracts/ContractsService/MultipleContractsFailedToDelete", `${failed.length} failed to delete`, { numFailed: failed.length }));
      selectedMine = new Set();
      selectedSearch = new Set();
    });
  }
  /**
   * The list's order (carbonui scroll.py GetSortValue / _GetSortValue 709 to 755, ChangeSortBy): unsorted until a header
   * is clicked, then by that header - its sort_<header> where _GetListEntry gives one (contractPanels.py 386 to 393: the
   * Contract column the row's whole label lowercased, Date Completed -dateCompleted, Time Left timeLeftValue), else the
   * column's text lowercased, read as a number where it is one (without ISK, commas, spaces); the same header again
   * reverses it; kept per scroll id 'mycontractlist' (settings.user.ui scrollsortby), the header's label being the key.
   */
  const myHeaders = $derived.by(() => {
    const tail: [string, string][] = myStatus === "outstanding" ? [["UI/Contracts/ContractsWindow/DateIssued", "Date Issued"], ["UI/Contracts/ContractsWindow/TimeLeft", "Time Left"]]
      : myStatus === "inProgress" ? [["UI/Contracts/ContractsWindow/DateAccepted", "Date Accepted"], ["UI/Contracts/ContractsWindow/TimeLeft", "Time Left"]]
      : myStatus === "attention" ? [["UI/Contracts/ContractsWindow/Status", "Status"], ["UI/Contracts/ContractsWindow/TimeLeft", "Time Left"]]
      : [["UI/Contracts/ContractsWindow/Status", "Status"], ["UI/Contracts/ContractsWindow/DateCompleted", "Date Completed"]];
    // _GetScrollHeaders ends with InfoByIssuer: _GetListEntry's last column is the contract's title.
    return ([["UI/Common/Contract", "Contract"], ["UI/Common/Type", "Type"], ["UI/Common/From", "From"], ["UI/Common/To", "To"], ...tail,
      ["UI/Contracts/ContractsWindow/InfoByIssuer", "Info by Issuer"]] as [string, string][])
      .map(([label, own]) => ({ label, text: titleWord(label) || own }));
  });
  /** _GetListEntry's outstanding Date Issued: '-' for an auction another pilot issued, else FmtDate 'ss'. */
  function myIssuedText(row: ContractRow): string {
    return row.type === 2 && row.issuerID !== ($station.online?.characterID ?? -1) ? "-" : dateText(row.dateIssued);
  }
  /** _GetListEntry's in-progress Time Left: dateAccepted + DAY x numDays, not the expiry. */
  const myInProgressDue = (row: ContractRow): bigint | null => row.dateAccepted == null ? null : row.dateAccepted + 864000000000n * BigInt(row.numDays ?? 0);
  function myCellTexts(row: ContractRow): string[] {
    const to = (row.acceptorID || row.assigneeID) ? ownerName((row.acceptorID || row.assigneeID)!) : titleWord("UI/Contracts/ContractEntry/NoneParen") || "(None)";
    const head = [plainText(contractTitle(row, row.items ?? [], titleWord)), contractTypeLabel(row.type), ownerName(row.forCorp ? row.issuerCorpID : row.issuerID), to];
    const tail = myStatus === "outstanding" ? [myIssuedText(row), timeLeft(row.dateExpired)]
      : myStatus === "inProgress" ? [dateText(row.dateAccepted), timeLeft(myInProgressDue(row))]
      : myStatus === "attention" ? [contractStatusLabel(row.status), attentionTimeLeft(row)]
      : [contractStatusLabel(row.status), dateText(row.dateCompleted)];
    return [...head, ...tail, row.title ?? ""];
  }
  function myTimeLeftValue(row: ContractRow): number {
    const now = BigInt(Math.round(Date.now() + 11644473600000)) * 10000n;
    if (myStatus === "inProgress") return Number((row.dateAccepted ?? 0n) + 864000000000n * BigInt(row.numDays ?? 0) - now);
    if (myStatus === "attention" && row.acceptorID === ($station.online?.characterID ?? -1)) return 0;
    return Number((row.dateExpired ?? 0n) - now);
  }
  function mySortValue(row: ContractRow, label: string, idx: number): string | number {
    const texts = myCellTexts(row);
    if (label === "UI/Common/Contract") return texts.join(" ").toLowerCase();
    if (label === "UI/Contracts/ContractsWindow/DateCompleted") return -Number(row.dateCompleted ?? 0n);
    if (label === "UI/Contracts/ContractsWindow/TimeLeft") return myTimeLeftValue(row);
    const text = (texts[idx] ?? "").toLowerCase();
    const number = Number(text.replace(/isk|,| /g, ""));
    return text !== "" && Number.isFinite(number) ? number : text;
  }
  const MY_SORT_KEY = `companion.user.${store.session.get().accountID ?? 0}.scrollsortby.mycontractlist`;
  let mySort = $state<{ by: string; reversed: boolean } | null>((() => {
    try { const v = JSON.parse(localStorage.getItem(MY_SORT_KEY) ?? "null"); return v && typeof v.by === "string" ? { by: v.by, reversed: v.reversed === true } : null; } catch { return null; }
  })());
  function sortMyBy(label: string): void {
    mySort = { by: label, reversed: mySort?.by === label ? !mySort.reversed : false };
    try { localStorage.setItem(MY_SORT_KEY, JSON.stringify(mySort)); } catch { /* kept for the window */ }
  }
  const shownMyRows = $derived.by(() => {
    const sort = mySort;
    const idx = sort ? myHeaders.findIndex((h) => h.label === sort.by) : -1;
    if (!sort || idx < 0) return myRows;
    const keyed = myRows.map((row) => ({ row, key: mySortValue(row, sort.by, idx) }));
    keyed.sort((a, b) => (typeof a.key === typeof b.key ? (a.key < b.key ? -1 : a.key > b.key ? 1 : 0) : typeof a.key === "number" ? -1 : 1));
    const rows = keyed.map((k) => k.row);
    return sort.reversed ? rows.reverse() : rows;
  });
  /**
   * The search scroll's order (scroll id 'contractlist'; contractsearch.py 1451 to 1473): each column's sort_ value,
   * a (value, contractID) pair compared item by item - Contract the title, Location and Pickup the start system's name,
   * Drop-off the end system's, Price int(price) or -reward, Volume, Reward, Collateral, Route routeLength, Jumps numJumps,
   * Time Left dateExpired; Issuer the issuer's name lowercased, Created dateIssued alone, Info By Issuer the title lowercased alone (1451 to 1479). A click sorts, the same header
   * again reverses; kept by the header's label as My Contracts' is.
   */
  /** The scroll's minColumnWidth (contractsearch.py 1570 to 1571): Contract 100, Buy Out 200. */
  const SEARCH_MIN_WIDTHS: Readonly<Record<string, string>> = { [SEARCH_WORDS.contract]: "100px", "UI/Contracts/ContractsSearch/columnBuyOut": "200px" };
  type SearchSortValue = string | number | readonly (string | number)[];
  const searchHeaders = $derived(searchedCourier
    ? [SEARCH_WORDS.pickup, SEARCH_WORDS.dropoff, SEARCH_WORDS.volume, SEARCH_WORDS.reward, SEARCH_WORDS.collateral, SEARCH_WORDS.route]
    : searchedAuction ? [SEARCH_WORDS.contract, SEARCH_WORDS.location, "UI/Contracts/ContractsSearch/columnCurrentBid", "UI/Contracts/ContractsSearch/columnBuyOut", "UI/Contracts/ContractsSearch/columnBids"]
    : [SEARCH_WORDS.contract, SEARCH_WORDS.location, SEARCH_WORDS.price]);
  /** GetCurrentBid (contractscommon.py 164 to 168): the highest bid, else the starting price. */
  const currentBid = (entry: ContractSearchEntry): number => Number(entry.bids[0]?.amount ?? entry.contract.price ?? 0);
  function searchSortValue(entry: ContractSearchEntry, label: string): SearchSortValue {
    const c = entry.contract, id = c.contractID;
    switch (label) {
      case SEARCH_WORDS.contract: return [plainText(contractTitle(c, entry.items, titleWord)), id];
      case SEARCH_WORDS.location: case SEARCH_WORDS.pickup: return [systemName(c.startSolarSystemID), id];
      case SEARCH_WORDS.dropoff: return [systemName(c.endSolarSystemID), id];
      case SEARCH_WORDS.price: return [Math.trunc(Number(c.price ?? 0)) || -Math.trunc(Number(c.reward ?? 0)), id];
      case SEARCH_WORDS.volume: return [c.volume ?? 0, id];
      case SEARCH_WORDS.reward: return [Number(c.reward ?? 0), id];
      case SEARCH_WORDS.collateral: return [Number(c.collateral ?? 0), id];
      case SEARCH_WORDS.route: return [searchRoute(c) ?? -1, id];
      case "UI/Contracts/ContractsSearch/columnJumps": return [searchJumps(c) ?? -1, id];
      case "UI/Contracts/ContractsSearch/columnCurrentBid": return [currentBid(entry), id];
      case "UI/Contracts/ContractsSearch/columnBuyOut": return Number(c.collateral ?? 0);
      case "UI/Contracts/ContractsSearch/columnBids": return entry.numBids;
      case "UI/Contracts/ContractsSearch/columnTimeLeft": return [Number(c.dateExpired ?? 0n), id];
      case SEARCH_WORDS.issuer: return (c.forCorp ? ownerName(c.issuerCorpID) : personName(c.issuerID)).toLowerCase();
      // Info By Issuer's sort_ value (contractsearch.py 1479) is c.title.lower() alone
      case "UI/Contracts/ContractsWindow/InfoByIssuer": return (c.title ?? "").toLowerCase();
      default: return Number(c.dateIssued ?? 0n);
    }
  }
  function compareSearchValues(a: SearchSortValue, b: SearchSortValue): number {
    if (Array.isArray(a) && Array.isArray(b)) {
      for (let i = 0; i < Math.min(a.length, b.length); i++) { const c = compareSearchValues(a[i]!, b[i]!); if (c) return c; }
      return a.length - b.length;
    }
    return a < b ? -1 : a > b ? 1 : 0;
  }
  const SEARCH_SORT_KEY = `companion.user.${store.session.get().accountID ?? 0}.scrollsortby.contractlist`;
  let searchSort = $state<{ by: string; reversed: boolean } | null>((() => {
    try { const v = JSON.parse(localStorage.getItem(SEARCH_SORT_KEY) ?? "null"); return v && typeof v.by === "string" ? { by: v.by, reversed: v.reversed === true } : null; } catch { return null; }
  })());
  function sortSearchBy(label: string): void {
    searchSort = { by: label, reversed: searchSort?.by === label ? !searchSort.reversed : false };
    try { localStorage.setItem(SEARCH_SORT_KEY, JSON.stringify(searchSort)); } catch { /* kept for the window */ }
  }
  const sortedSearchEntries = $derived.by(() => {
    const sort = searchSort;
    if (!sort) return shownSearchEntries;
    const keyed = shownSearchEntries.map((entry) => ({ entry, key: searchSortValue(entry, sort.by) }));
    keyed.sort((a, b) => compareSearchValues(a.key, b.key));
    const rows = keyed.map((k) => k.entry);
    return sort.reversed ? rows.reverse() : rows;
  });
  /**
   * ContractEntrySearch.LoadTooltipPanel (contractentry.py 530 to 615; its label GetContractLabel 492 to 506): a 250-wide
   * tooltip of the bold label (the title, ' (copy)' / ' (original)' for one blueprint, ' (auction)'), ContractTypeWithType,
   * ContractLocation (the start system and the jumps, NoGateToGateRoute past NUMJUMPS_UNREACHABLE) with PrivateProperty
   * for a structure, a courier's DropOffStation with it for a structure, IssuerWithName, IssuerDescriptionWithDescription
   * where it has one, then for an item exchange or auction ItemsWithItemList (or NoneParen) and its items, a trailing
   * MoreWithTrailing at two or more, ItemsRequiredWithItemList and its items, and OpenForItems where either list has two.
   * Not here: the one item's dynamic attributes and blueprint info (AddDynamicItemAttributes / AddBlueprintInfo).
   */
  // ItemTypeLine formats {item} as the type's name: the listed types' names are asked for as the list opens.
  $effect(() => { if (itemChoices?.length) flow.requestNames(itemChoices.map((choice) => ({ kind: "type" as const, id: choice.typeID }))); });
  const SEARCH_TIP_WORDS = ["UI/Contracts/Util/SelectItemType", "UI/Contracts/Util/ItemTypeLine", "UI/Contracts/ContractsService/BoldGenericLabel", "UI/Contracts/ContractEntry/ContractTypeWithType",
    "UI/Contracts/ContractEntry/ContractLocation", "UI/Contracts/ContractEntry/PrivateProperty", "UI/Contracts/ContractEntry/DropOffStation",
    "UI/Contracts/ContractEntry/IssuerWithName", "UI/Contracts/ContractEntry/IssuerDescriptionWithDescription", "UI/Contracts/ContractEntry/ItemsWithItemList",
    "UI/Contracts/ContractEntry/ItemsRequiredWithItemList", "UI/Common/MoreWithTrailing", "UI/Contracts/ContractEntry/OpenForItems",
    "UI/Generic/Copy", "UI/Generic/Original", "UI/Generic/NoGateToGateRoute"];
  $effect(() => { flow.requestWords(SEARCH_TIP_WORDS); });
  let searchTip = $state<{ entry: ContractSearchEntry; x: number; y: number } | null>(null);
  const isStationID = (id: number) => id >= 60_000_000 && id < 64_000_000;
  // A line's parts: PrivateProperty is '<font size=10 color=red> ...</font>', NoGateToGateRoute (upper case) 0xffff6666.
  type TipPart = { text: string; color?: string; small?: boolean };
  function searchTipLines(entry: ContractSearchEntry): { text: string; bold?: boolean; indent?: boolean; parts?: TipPart[] }[] {
    const c = entry.contract;
    const label = searchLabel(entry);
    const jumps = searchJumps(c);
    const noRoute = jumps === Infinity ? listWord("UI/Generic/NoGateToGateRoute", "No route").toUpperCase() : null;
    const jumpsInfo = jumps === undefined ? "?" : noRoute ?? jumps;
    const priv: TipPart = { text: ` ${listWord("UI/Contracts/ContractEntry/PrivateProperty", "Private property")}`, color: "#ff0000", small: true };
    const where = titleWord("UI/Contracts/ContractEntry/ContractLocation", { location: c.startSolarSystemID, numJumpsInfo: jumpsInfo }) || `Location: ${systemName(c.startSolarSystemID)} (${jumpsInfo} jumps)`;
    const whereParts: TipPart[] = noRoute && where.includes(noRoute)
      ? [{ text: where.slice(0, where.indexOf(noRoute)) }, { text: noRoute, color: "#ff6666" }, { text: where.slice(where.indexOf(noRoute) + noRoute.length) }]
      : [{ text: where }];
    if (c.startStationID && !isStationID(c.startStationID)) whereParts.push(priv);
    const lines: { text: string; bold?: boolean; indent?: boolean; parts?: TipPart[] }[] = [
      { text: label, bold: true },
      { text: titleWord("UI/Contracts/ContractEntry/ContractTypeWithType", { contractType: clientTypeText(c.type) }) || `Contract Type: ${clientTypeText(c.type)}` },
      { text: where, parts: whereParts },
    ];
    if (c.type === 3 && c.endStationID && !isStationID(c.endStationID)) {
      const drop = listWord("UI/Contracts/ContractEntry/DropOffStation", "Drop-off Station");
      lines.push({ text: drop, parts: [{ text: drop }, priv] });
    }
    const issuer = ownerName(c.forCorp ? c.issuerCorpID : c.issuerID);
    lines.push({ text: titleWord("UI/Contracts/ContractEntry/IssuerWithName", { issuerName: issuer }) || `Issuer: ${issuer}` });
    if (c.title) lines.push({ text: titleWord("UI/Contracts/ContractEntry/IssuerDescriptionWithDescription", { description: c.title }) || `Description: ${c.title}` });
    if (c.type === 1 || c.type === 2) {
      const named = (i: ContractItemRow) => `${itemName(i.typeID)} x ${Math.max(1, i.quantity).toLocaleString("en-US")}`;
      const given = entry.items.filter((i) => i.inCrate).map(named), asked = entry.items.filter((i) => !i.inCrate).map(named);
      const more = listWord("UI/Common/MoreWithTrailing", "More...");
      if (given.length >= 2) given.push(more);
      if (asked.length >= 2) asked.push(more);
      if (given.length) { lines.push({ text: titleWord("UI/Contracts/ContractEntry/ItemsWithItemList", { itemsString: "" }) || "Items:" }); for (const t of given) lines.push({ text: t, indent: true }); }
      else lines.push({ text: titleWord("UI/Contracts/ContractEntry/ItemsWithItemList", { itemsString: listWord("UI/Contracts/ContractEntry/NoneParen", "(None)") }) || "Items: (None)" });
      if (asked.length) { lines.push({ text: titleWord("UI/Contracts/ContractEntry/ItemsRequiredWithItemList", { reqItemsString: "" }) || "Items required:" }); for (const t of asked) lines.push({ text: t, indent: true }); }
      if (given.length >= 2 || asked.length >= 2) lines.push({ text: listWord("UI/Contracts/ContractEntry/OpenForItems", "Open the contract for the full list of items.") });
    }
    return lines;
  }
  /**
   * ContractEntrySmall.LoadTooltipPanel (contractentry.py 282 to 355), My Contracts' rows: ContractTypeWithType; the
   * title as IssuerDescriptionWithDescription where it has one; ContractLocation of the start system with CurrentStation,
   * CurrentSystem, OneJumpAway, NumJumpsAway or NoGateToGateRoute (none known, MenuLocation in bold); PrivateContract in
   * bold where it has an assignee; then for an item exchange or auction its items as the search rows' tooltip lists them.
   */
  const MINE_TIP_WORDS = ["UI/Generic/CurrentStation", "UI/Generic/CurrentSystem", "UI/Contracts/OneJumpAway", "UI/Contracts/ContractEntry/NumJumpsAway",
    "UI/Contracts/ContractEntry/MenuLocation", "UI/Contracts/ContractEntry/PrivateContract"];
  $effect(() => { flow.requestWords(MINE_TIP_WORDS); });
  let mineTip = $state<{ row: ContractRow; x: number; y: number } | null>(null);
  function showMineTip(e: MouseEvent, row: ContractRow): void {
    if (hereSystem !== null && row.startSolarSystemID > 0 && row.startSolarSystemID !== hereSystem) flow.requestAutopilotJumps(hereSystem, [row.startSolarSystemID]);
    mineTip = { row, x: e.clientX, y: e.clientY };
  }
  function mineTipLines(c: ContractRow): { text: string; bold?: boolean; indent?: boolean }[] {
    const lines: { text: string; bold?: boolean; indent?: boolean }[] = [
      { text: titleWord("UI/Contracts/ContractEntry/ContractTypeWithType", { contractType: clientTypeText(c.type) }) || `Contract Type: ${clientTypeText(c.type)}` },
    ];
    if (c.title) lines.push({ text: titleWord("UI/Contracts/ContractEntry/IssuerDescriptionWithDescription", { description: c.title }) || `Description: ${c.title}` });
    let jumps: string | null = null;
    if (c.startSolarSystemID > 0) {
      const n = hereSystem === null ? undefined : c.startSolarSystemID === hereSystem ? 0 : $names.autopilotJumps[`${hereSystem}:${c.startSolarSystemID}`];
      if (hereStation !== null && c.startStationID === hereStation) jumps = listWord("UI/Generic/CurrentStation", "Current Station");
      else if (c.startSolarSystemID === hereSystem) jumps = listWord("UI/Generic/CurrentSystem", "Current System");
      else if (n === 1) jumps = listWord("UI/Contracts/OneJumpAway", "1 jump away");
      else if (typeof n === "number") jumps = titleWord("UI/Contracts/ContractEntry/NumJumpsAway", { numJumps: n }) || `${n} jumps away`;
      else if (n === null) jumps = listWord("UI/Generic/NoGateToGateRoute", "No gate-to-gate route");
    }
    lines.push(jumps ? { text: titleWord("UI/Contracts/ContractEntry/ContractLocation", { location: c.startSolarSystemID, numJumpsInfo: jumps }) || `Location: ${systemName(c.startSolarSystemID)} (${jumps})` }
      : { text: listWord("UI/Contracts/ContractEntry/MenuLocation", "Location"), bold: true });
    if ((c.assigneeID ?? 0) > 0) lines.push({ text: listWord("UI/Contracts/ContractEntry/PrivateContract", "Private Contract"), bold: true });
    const items = c.items ?? [];
    if ((c.type === 1 || c.type === 2) && items.length > 0) {
      const named = (i: ContractItemRow) => `${itemName(i.typeID)} x ${Math.max(1, i.quantity).toLocaleString("en-US")}`;
      const given = items.filter((i) => i.inCrate).map(named), asked = items.filter((i) => !i.inCrate).map(named);
      const more = listWord("UI/Common/MoreWithTrailing", "More...");
      if (given.length >= 2) given.push(more);
      if (asked.length >= 2) asked.push(more);
      if (given.length) { lines.push({ text: titleWord("UI/Contracts/ContractEntry/ItemsWithItemList", { itemsString: "" }) || "Items:" }); for (const t of given) lines.push({ text: t, indent: true }); }
      else lines.push({ text: titleWord("UI/Contracts/ContractEntry/ItemsWithItemList", { itemsString: listWord("UI/Contracts/ContractEntry/NoneParen", "(None)") }) || "Items: (None)" });
      if (asked.length) { lines.push({ text: titleWord("UI/Contracts/ContractEntry/ItemsRequiredWithItemList", { reqItemsString: "" }) || "Items required:" }); for (const t of asked) lines.push({ text: t, indent: true }); }
      if (given.length >= 2 || asked.length >= 2) lines.push({ text: listWord("UI/Contracts/ContractEntry/OpenForItems", "Open the contract for the full list of items.") });
    }
    return lines;
  }
  /**
   * ContractEntrySearch.GetLocationText (contractentry.py 515 to 523): the start system's security dot
   * (contracts.GetSystemSecurityDot: a bullet in get_security_status_color of the system's status) and its name, a red
   * ' <!> ' after a structure's (not a station's) start, and where the contract starts in another region than the
   * pilot's that region's name in red on a second line. The Jumps cell (Load 476 to 487) says NoGateToGateRoute upper-case
   * in red past NUMJUMPS_UNREACHABLE.
   */
  $effect(() => {
    const systems = new Set<number>(), regions = new Set<number>();
    for (const entry of searchFound?.entries ?? []) {
      if (entry.contract.startSolarSystemID) systems.add(entry.contract.startSolarSystemID);
      if (entry.contract.endSolarSystemID) systems.add(entry.contract.endSolarSystemID);
      if (entry.contract.startRegionID) regions.add(entry.contract.startRegionID);
    }
    if (systems.size) flow.requestSystemSecurity([...systems]);
    if (regions.size) flow.requestNames([...regions].map((id) => ({ kind: "evelocation" as const, id })));
  });
  function searchLocation(entry: ContractSearchEntry): { dot: string | null; name: string; structure: boolean; region: string | null } {
    const c = entry.contract;
    return locationText(c.startSolarSystemID, c.startRegionID ?? null, c.startStationID);
  }
  /** GetLocationText(solarSystemID, regionID, stationID) for any system: the courier's drop-off passes no region. */
  function locationText(systemID: number, regionID: number | null, stationID: number | null): { dot: string | null; name: string; structure: boolean; region: string | null } {
    const level = $names.systemSecurity?.[systemID];
    const hereRegion = hereSystem !== null ? flow.systemRegion(hereSystem) : null;
    const region = regionID && regionID !== hereRegion ? resolvedName($names.resolved, "evelocation", regionID, "") || null : null;
    return { dot: typeof level === "number" ? securityStatusColor(level) : null, name: systemName(systemID),
      structure: !!stationID && !(stationID >= 60_000_000 && stationID < 64_000_000), region };
  }
  /**
   * ContractEntrySearchCourier.Load (contractentry.py 731 to 750): Pickup GetLocationText of the start and Drop-off of the
   * end (no region), both in 0xFFFFA600; Volume UI/Contracts/ContractsWindow/NumericVolume; Reward and Collateral in white,
   * FmtISKWithDescription or NoneParen where 0; Route SameSystem / NextSystem / NumJumps, NoGateToGateRoute in red past
   * NUMJUMPS_UNREACHABLE.
   */
  const COURIER_CELL_WORDS = ["UI/Contracts/ContractsWindow/NumericVolume"];
  $effect(() => { flow.requestWords(COURIER_CELL_WORDS); });
  function courierAmount(value: string | null | undefined): string {
    return Number(value ?? 0) > 0 ? iskWithDescription(String(value)) : listWord("UI/Contracts/ContractEntry/NoneParen", "(None)");
  }
  function courierVolume(volume: number | null | undefined): string {
    const v = Number(volume ?? 0);
    const shown = v.toLocaleString("en-US", { maximumFractionDigits: 2 });
    return listWord("UI/Contracts/ContractsWindow/NumericVolume", `${shown} m³`, { volume: shown });
  }
  /**
   * ContractEntrySearchItemExchange.Load's Price cell (contractentry.py 660 to 678): where the price is 0 and a reward is
   * given, '-' and the reward in grey (FmtISKWithDescription), else the price in white; unless the label is a Want To Buy,
   * '[' UI/Generic/Items ']' on a second line where the contract asks for items; an auction (in a both-kinds search) its
   * current bid (GetCurrentBid) in white and below it '(' the buyout ')' or '(' NoBuyoutPrice ')'.
   */
  function searchPrice(entry: ContractSearchEntry): { text: string; grey: boolean; second: string | null } {
    const c = entry.contract;
    if (c.type === 2) {
      const buyout = Number(c.collateral ?? 0) > 0 ? iskWithDescription(String(c.collateral)) : listWord("UI/Contracts/ContractEntry/NoBuyoutPrice", "no buyout price");
      return { text: iskWithDescription(String(currentBid(entry))), grey: false, second: `(${buyout})` };
    }
    const price = Number(c.price ?? 0), reward = Number(c.reward ?? 0);
    const grey = price === 0 && reward > 0;
    const text = grey ? `-${iskWithDescription(String(reward))}` : iskWithDescription(String(price));
    const wantToBuy = plainText(contractTitle(c, entry.items, titleWord)).includes(listWord("UI/Contracts/ContractEntry/WantToBuy", "[Want To Buy]"));
    const asks = entry.items.some((i) => !i.inCrate);
    return { text, grey, second: !wantToBuy && asks ? `[${listWord("UI/Generic/Items", "Items")}]` : null };
  }
  async function openItemMenu(event: MouseEvent, item: ContractItemRow): Promise<void> {
    event.preventDefault();
    const x = event.clientX, y = event.clientY, typeID = item.typeID;
    const facts = (await flow.typeFacts([typeID]).catch(() => null))?.get(typeID) ?? null;
    const say = (label: string, own: string) => listWord(label, own);
    const entries: (ContextEntry | null)[] = [
      { label: say("UI/Commands/ShowInfo", "Show Info"), info: true, run: () => showInfo(item.copy ? { kind: "type", typeID, blueprintCopy: true } : { kind: "type", typeID }) },
    ];
    if (facts?.marketGroupID != null) {
      entries.push({ label: say("UI/Inventory/ItemActions/ViewTypesMarketDetails", "View Market Details"), path: "UI/Inventory/ItemActions/ViewTypesMarketDetails", run: () => showMarketDetails(typeID) });
    }
    if (facts?.published === true) {
      entries.push({ label: say("UI/Inventory/ItemActions/FindInContracts", "Find in Contracts"), run: () => findInContracts(typeID) });
      entries.push({ label: say("UI/Inventory/ItemActions/FindPersonalAssets", "Find Personal Assets"),
        run: () => findInPersonalAssets(assetSearchTextForType(listWord("UI/Inventory/AssetSearch/KeywordTypeExact", ""), itemName(typeID))) });
    }
    itemMenu.open(x, y, entries);
  }
  /**
   * contractsDetailsWnd.GetItemDamageText: where the row has damage, int(damage / the type's attributeHp (9) x 100); above
   * nought ' <color=0xffff4444>' UI/Contracts/ContractsService/PercentDamaged - after the details in a list row, before
   * them in red in the single item's last line.
   */
  $effect(() => { flow.requestWords(["UI/Contracts/ContractsService/PercentDamaged"]); });
  let damageHp = $state.raw<ReadonlyMap<number, number | null>>(new Map());
  $effect(() => {
    const wanted = [...new Set(($contracts.detail?.items ?? []).filter((item) => item.damage).map((item) => item.typeID))]
      .filter((typeID) => !damageHp.has(typeID));
    if (!wanted.length) return;
    void flow.typeAttributes(wanted, [9]).then((attrs) => {
      damageHp = new Map([...damageHp, ...wanted.map((typeID) => [typeID, attrs[typeID]?.[9] ?? null] as const)]);
    }).catch(() => {});
  });
  function damageText(item: ContractItemRow): string {
    const hp = item.damage ? damageHp.get(item.typeID) ?? null : null;
    const percent = hp ? Math.trunc((item.damage! / hp) * 100) : 0;
    return percent > 0 ? listWord("UI/Contracts/ContractsService/PercentDamaged", `${percent}% damaged`, { percent }) : "";
  }
  /**
   * contractutils.GetCorpseName: a groupBiomass (14) item's name is its item's cfg.evelocations name; the single item
   * draws it under the caption (corpseNameLabel), a list row in its tooltip (LoadItemTooltipPanel, one text line).
   */
  function corpseName(item: ContractItemRow): string {
    void contractIconRev;
    if (!item.itemID || contractIconFacts.get(item.typeID)?.groupID !== 14) return "";
    return resolvedName($names.resolved, "evelocation", item.itemID, "");
  }
  $effect(() => {
    void contractIconRev;
    const corpses = ($contracts.detail?.items ?? []).filter((item) => item.itemID && contractIconFacts.get(item.typeID)?.groupID === 14);
    if (corpses.length) flow.requestNames(corpses.map((item) => ({ kind: "evelocation" as const, id: item.itemID! })));
  });
  /**
   * contractsDetailsWnd.GetBasicInfoText (AddBasicInfoRow label / value): UI/Contracts/ContractsWindow/InfoByIssuer - the
   * title as ContractDescription in 0xff999999, else ContractEntry/NoneParen; UI/Common/Type; IssuedBy - the issuer, the
   * corporation for a corporation contract, a Show Info link; Availability - PrivateWithLink of the assignee, or
   * ContractsService/RegionInfo (Common/LocationTypes/Region, the start region; the CurrentRegion / OtherRegion mark is
   * not drawn - the page keeps no session region); Contractor - the acceptor where there is one and the contract is not
   * in progress, or the pilot or the corporation is a party; Status in bold, red where failed (conStatusFailed 7);
   * Location - StationLinkWithDot (the start system's security dot), then CurrentStation, or CurrentSystem, and
   * NumJumpsAway; DateIssued (FmtDate 'ss') unless an outstanding auction someone else issued; then CompleteBefore
   * (dateAccepted + numDays days; red within an hour: Overdue or TimeLeftWithoutLabelVerbose) for one in progress,
   * DateCompleted for one done, or ExpirationDate (ExpirationDate: expiredOn and the time to it) for an outstanding one
   * that is no auction.
   */
  const BASIC_INFO_WORDS = ["UI/Contracts/ContractsWindow/InfoByIssuer", "UI/Contracts/ContractsWindow/ContractDescription",
    "UI/Contracts/ContractEntry/NoneParen", "UI/Common/Type", "UI/Contracts/ContractsWindow/IssuedBy", "UI/Contracts/ContractsWindow/Availability",
    "UI/Contracts/ContractsWindow/PrivateWithLink", "UI/Contracts/ContractsService/RegionInfo", "UI/Common/LocationTypes/Region",
    "UI/Contracts/ContractsWindow/Contractor", "UI/Contracts/ContractsWindow/Status", "UI/Contracts/ContractsWindow/Location",
    "UI/Generic/CurrentStation", "UI/Generic/CurrentSystem", "UI/Common/NumJumpsAway", "UI/Contracts/ContractsWindow/DateIssued",
    "UI/Contracts/ContractsWindow/CompleteBefore", "UI/Contracts/ContractEntry/Overdue", "UI/Contracts/ContractsWindow/DateCompleted",
    "UI/Contracts/ContractsWindow/ExpirationDate", "UI/Contracts/ContractsWindow/CurrentRegion", "UI/Contracts/ContractEntry/OtherRegion",
    "UI/Contracts/ContractEntry/MightBeInaccessible", "UI/Contracts/ContractsService/RouteWillTakeYouThrough", "UI/Common/NullSec", "UI/Common/LowSec",
    "UI/Common/HighSec", "UI/Common/SafeSec", "UI/Generic/NoGateToGateRoute", "UI/Generic/Unreachable"];
  $effect(() => { flow.requestWords(BASIC_INFO_WORDS); });
  let detailRouteWarning = $state.raw<{ systemID: number; text: string } | null>(null);
  $effect(() => {
    const start = $contracts.detail?.contract.startSolarSystemID ?? 0, here = hereSystem;
    if (!start || here === null || detailRouteWarning?.systemID === start) return;
    void flow.courierRouteSecurity(here, start).then((found) => {
      if (!found) return;
      let text = "";
      if (found.noRoute) text = listWord(found.noRoute, "No route").toUpperCase();
      else if (found.classes.length) {
        const name = (k: number) => k === 0 ? listWord("UI/Common/NullSec", "Null Sec") : k === 1 ? listWord("UI/Common/LowSec", "Low Sec") : k === 2 ? listWord("UI/Common/HighSec", "High Sec") : listWord("UI/Common/SafeSec", "Safe Sec");
        const list = found.classes.map(name).join(", ");
        text = listWord("UI/Contracts/ContractsService/RouteWillTakeYouThrough", `Route will take you through: ${list}`, { listOfSecurityRatings: list });
      }
      detailRouteWarning = { systemID: start, text };
    }).catch(() => {});
  });
  $effect(() => {
    const region = $contracts.detail?.contract.startRegionID;
    if (region) flow.requestNames([{ kind: "evelocation", id: region }]);
  });
  function shortDateTime(filetime: bigint | null): string {
    if (filetime === null) return "";
    const ms = Number(filetime / 10000n - 11644473600000n);
    if (!Number.isFinite(ms) || ms <= 0) return "";
    const d = new Date(ms), p = (n: number) => String(n).padStart(2, "0");
    return `${d.getUTCFullYear()}.${p(d.getUTCMonth() + 1)}.${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
  }
  function spanText(ms: number): string {
    const m = Math.max(0, Math.floor(ms / 60000)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
    return [d ? `${d}d` : "", h ? `${h}h` : "", `${mm}m`].filter(Boolean).join(" ");
  }
  const basicInfo = $derived.by(() => {
    const detail = $contracts.detail;
    if (!detail) return [];
    const c = detail.contract;
    const me = $station.online?.characterID ?? -1, myCorp = $station.online?.corporationID ?? -1;
    const rows: { key: string; label: string; value: string; color?: string; bold?: boolean; link?: () => void; lines?: (string | { text: string; color?: string; tail?: { text: string; color: string } })[]; dot?: { text: string; color: string } }[] = [];
    rows.push({ key: "info", label: listWord("UI/Contracts/ContractsWindow/InfoByIssuer", "Info by Issuer"),
      value: c.title ? listWord("UI/Contracts/ContractsWindow/ContractDescription", c.title, { description: c.title }) : listWord("UI/Contracts/ContractEntry/NoneParen", "(None)"), color: "#999999" });
    rows.push({ key: "type", label: listWord("UI/Common/Type", "Type"), value: clientTypeText(c.type) });
    const issuerID = c.forCorp ? c.issuerCorpID : c.issuerID;
    rows.push({ key: "issuer", label: listWord("UI/Contracts/ContractsWindow/IssuedBy", "Issued By"), value: ownerName(issuerID),
      link: () => showInfo(c.forCorp ? { kind: "corporation", corporationID: issuerID } : { kind: "character", characterID: issuerID }) });
    if (c.availability) {
      const assignee = c.assigneeID ?? 0;
      rows.push({ key: "availability", label: listWord("UI/Contracts/ContractsWindow/Availability", "Availability"),
        value: listWord("UI/Contracts/ContractsWindow/PrivateWithLink", `Private (${ownerName(assignee)})`, { showInfoName: ownerName(assignee) }) });
    } else {
      const regionName = c.startRegionID ? resolvedName($names.resolved, "evelocation", c.startRegionID, "") : "";
      // RegionInfo: the start region and CurrentRegion where it is the session's region, else OtherRegion.
      const hereRegion = hereSystem !== null ? flow.systemRegion(hereSystem) : null;
      const currentOrOther = c.startRegionID && c.startRegionID === hereRegion ? listWord("UI/Contracts/ContractsWindow/CurrentRegion", "Current Region") : listWord("UI/Contracts/ContractEntry/OtherRegion", "Other Region");
      rows.push({ key: "availability", label: listWord("UI/Contracts/ContractsWindow/Availability", "Availability"),
        value: listWord("UI/Contracts/ContractsService/RegionInfo", `${listWord("UI/Common/LocationTypes/Region", "Region")}: ${regionName} (${currentOrOther})`,
          { regionHeader: listWord("UI/Common/LocationTypes/Region", "Region"), region: c.startRegionID ?? 0, currentOrOther }) });
    }
    if (c.acceptorID && (c.status !== 1 || c.issuerID === me || (c.forCorp && c.issuerCorpID === myCorp) || c.acceptorID === me || c.acceptorID === myCorp)) {
      const acceptor = c.acceptorID;
      rows.push({ key: "contractor", label: listWord("UI/Contracts/ContractsWindow/Contractor", "Contractor"), value: ownerName(acceptor),
        link: () => showInfo(acceptor === myCorp ? { kind: "corporation", corporationID: acceptor } : { kind: "character", characterID: acceptor }) });
    }
    rows.push({ key: "status", label: listWord("UI/Contracts/ContractsWindow/Status", "Status"), value: clientStatusText(c.status),
      bold: c.status === 7, color: c.status === 7 ? "#ff0000" : undefined });
    const lines: NonNullable<(typeof rows)[number]["lines"]> = [];
    // A structure start (not a station) MightBeInaccessible in 0xffbb0000: after CurrentSystem, else a line of its own.
    const structureStart = !!c.startStationID && !(c.startStationID >= 60_000_000 && c.startStationID < 64_000_000);
    const inaccessible = { text: listWord("UI/Contracts/ContractEntry/MightBeInaccessible", "Might be inaccessible"), color: "#bb0000" };
    if (c.startStationID && hereStation !== null && c.startStationID === hereStation) lines.push(listWord("UI/Generic/CurrentStation", "Current Station"));
    else if (c.startSolarSystemID && hereSystem !== null && c.startSolarSystemID === hereSystem) lines.push(structureStart ? { text: listWord("UI/Generic/CurrentSystem", "Current System"), tail: inaccessible } : listWord("UI/Generic/CurrentSystem", "Current System"));
    else if (structureStart) lines.push(inaccessible);
    const jumps = hereSystem !== null ? $names.autopilotJumps[`${hereSystem}:${c.startSolarSystemID}`] : undefined;
    if (typeof jumps === "number") lines.push(listWord("UI/Common/NumJumpsAway", `${jumps} jumps away`, { numJumps: jumps }));
    // GetRouteSecurityWarning(here, start): its words as a line of their own.
    if (detailRouteWarning && detailRouteWarning.systemID === c.startSolarSystemID && detailRouteWarning.text) lines.push(detailRouteWarning.text);
    const sec = c.startSolarSystemID ? flow.systemSecurity(c.startSolarSystemID) : null;
    rows.push({ key: "location", label: listWord("UI/Contracts/ContractsWindow/Location", "Location"),
      value: c.startStationID ? stationName(c.startStationID) : listWord("UI/Contracts/ContractEntry/NoneParen", "(None)"),
      dot: c.startStationID && sec !== null ? { text: shownSecurity(sec).toFixed(1), color: securityStatusColor(shownSecurity(sec)) } : undefined, lines });
    if (c.type !== 2 || c.status !== 0 || me === c.issuerID) {
      rows.push({ key: "issued", label: listWord("UI/Contracts/ContractsWindow/DateIssued", "Date Issued"), value: shortDateTime(c.dateIssued) });
    }
    const nowMs = Date.now();
    if (c.status === 1 && c.dateAccepted !== null) {
      const before = Number(c.dateAccepted / 10000n - 11644473600000n) + c.numDays * 86400000;
      const soon = before < nowMs + 3600000;
      const beforeFt = BigInt(Math.round(before + 11644473600000)) * 10000n;
      rows.push({ key: "before", label: listWord("UI/Contracts/ContractsWindow/CompleteBefore", "Complete Before"),
        value: !soon ? shortDateTime(beforeFt) : before < nowMs ? listWord("UI/Contracts/ContractEntry/Overdue", "Overdue") : `${shortDateTime(beforeFt)} (${spanText(before - nowMs)})`,
        color: soon ? "#ff0000" : undefined });
    } else if (c.status !== 0) {
      rows.push({ key: "completed", label: listWord("UI/Contracts/ContractsWindow/DateCompleted", "Date Completed"), value: shortDateTime(c.dateCompleted) });
    } else if (c.type !== 2 && c.dateExpired !== null) {
      const ms = Number(c.dateExpired / 10000n - 11644473600000n);
      rows.push({ key: "expires", label: listWord("UI/Contracts/ContractsWindow/ExpirationDate", "Expiration Date"),
        value: `${shortDateTime(c.dateExpired)} (${spanText(ms - nowMs)})` });
    }
    return rows;
  });
  /**
   * contractutils.FmtISKWithDescription: FmtISK without fractions, and from ten thousand up the amount cut to two
   * places of its unit in UI/Contracts/Util/AmountIn{Thousands,Millions,Billions,Trillions}Detailed (iskAmount, amount).
   */
  const ISK_DESCRIPTION_WORDS = ["UI/Contracts/Util/AmountInThousandsDetailed", "UI/Contracts/Util/AmountInMillionDetailed",
    "UI/Contracts/Util/AmountInBillionsDetailed", "UI/Contracts/Util/AmountInTrillionsDetailed"];
  $effect(() => { flow.requestWords(ISK_DESCRIPTION_WORDS); });
  function iskWithDescription(amount: string | null): string {
    const isk = Number(amount ?? 0);
    const whole = `${Math.round(isk).toLocaleString("en-US")} ISK`;
    const abs = Math.abs(isk);
    const step: [number, number, string, string] | null = abs >= 1e12 ? [1e10, 1e12, ISK_DESCRIPTION_WORDS[3]!, "trillion"]
      : abs >= 1e9 ? [1e7, 1e9, ISK_DESCRIPTION_WORDS[2]!, "billion"]
        : abs >= 1e6 ? [1e4, 1e6, ISK_DESCRIPTION_WORDS[1]!, "million"]
          : abs >= 1e4 ? [10, 1e3, ISK_DESCRIPTION_WORDS[0]!, "thousand"] : null;
    if (!step) return whole;
    const value = Math.trunc(isk / step[0]) / 100;
    return listWord(step[2], `${whole} (${value.toFixed(2)} ${step[3]})`, { iskAmount: whole, amount: value });
  }
  /**
   * contractsDetailsWnd.py, an item exchange's own rows: where price > 0, YouWillPay (BuyerWillPay for the issuer) - the
   * price bold in COL_PAY; where reward > 0 or price is nought, YouWillGet (BuyerWillGet) - the reward bold in COL_GET.
   */
  const exchangeMoney = $derived.by(() => {
    const c = $contracts.detail?.contract;
    if (!c || c.type !== 1) return [];
    const mine = c.issuerID === ($station.online?.characterID ?? -1);
    const rows: { key: string; label: string; value: string; color: string }[] = [];
    if (Number(c.price ?? 0) > 0) rows.push({ key: "pay", label: mine ? listWord("UI/Contracts/ContractsWindow/BuyerWillPay", "Buyer will pay") : listWord("UI/Contracts/ContractsWindow/YouWillPay", "You will pay"), value: iskWithDescription(c.price), color: "#cc2222" });
    if (Number(c.reward ?? 0) > 0 || Number(c.price ?? 0) === 0) rows.push({ key: "get", label: mine ? listWord("UI/Contracts/ContractsWindow/BuyerWillGet", "Buyer will get") : listWord("UI/Contracts/ContractsWindow/YouWillGet", "You will get"), value: iskWithDescription(c.reward), color: "#00bb00" });
    return rows;
  });
  /**
   * contractsDetailsWnd.py, conTypeCourier: TimeLeft (in progress: TimeLeftWithoutCaption of the time to dateAccepted +
   * numDays days and that time, or Overdue in red), or CompleteIn (outstanding: QuantityDays); ContractsSearch/columnVolume
   * NumericVolume; Reward - FmtISKWithDescription bold in COL_GET, or NoneParen - then ISKPerJump (the reward over the
   * jumps from the end to the start, FmtISKWithDescription justDesc) and ISKPerM3 (FmtISK with fractions of reward /
   * volume); Collateral bold in COL_PAY or NoneParen; Destination - StationLinkWithDot of the end station, RouteInfo (the
   * jumps from here to the end) and, away from the start system, ShowRouteFromStart; a structure end adds
   * MightBeInaccessible in 0xffbb0000 after the station, and GetRouteSecurityWarning(start, end) closes the cell.
   */
  const COURIER_WORDS = ["UI/Contracts/ContractsWindow/TimeLeft", "UI/Contracts/ContractsService/TimeLeftWithoutCaption",
    "UI/Contracts/ContractsService/Overdue", "UI/Contracts/ContractsWindow/CompleteIn", "UI/Contracts/ContractsService/QuantityDays",
    "UI/Contracts/ContractsSearch/columnVolume", "UI/Contracts/ContractsWindow/NumericVolume", "UI/Contracts/ContractsWindow/Reward",
    "UI/Contracts/ContractsService/ISKPerJump", "UI/Contracts/ContractsService/ISKPerM3", "UI/Contracts/ContractsWindow/Collateral",
    "UI/Common/Destination", "UI/Contracts/ContractsService/RouteInfo", "UI/Contracts/ContractsService/ShowRouteFromStart",
    "UI/Contracts/Util/AmountInThousands", "UI/Contracts/Util/AmountInMillions", "UI/Contracts/Util/AmountInBillions", "UI/Contracts/Util/AmountInTrillions"];
  $effect(() => { flow.requestWords(COURIER_WORDS); });
  $effect(() => {
    const c = $contracts.detail?.contract;
    if (!c || c.type !== 3) return;
    if (c.endSolarSystemID && c.startSolarSystemID && c.endSolarSystemID !== c.startSolarSystemID) flow.requestAutopilotJumps(c.endSolarSystemID, [c.startSolarSystemID]);
    if (hereSystem !== null && c.endSolarSystemID) flow.requestAutopilotJumps(hereSystem, [c.endSolarSystemID]);
  });
  function iskJustDescription(isk: number): string {
    const abs = Math.abs(isk);
    const step: [number, number, string, string] | null = abs >= 1e12 ? [1e10, 1e12, "UI/Contracts/Util/AmountInTrillions", "trillion"]
      : abs >= 1e9 ? [1e7, 1e9, "UI/Contracts/Util/AmountInBillions", "billion"]
        : abs >= 1e6 ? [1e4, 1e6, "UI/Contracts/Util/AmountInMillions", "million"]
          : abs >= 1e4 ? [10, 1e3, "UI/Contracts/Util/AmountInThousands", "thousand"] : null;
    if (!step) return `${Math.round(isk).toLocaleString("en-US")} ISK`;
    const value = Math.trunc(isk / step[0]) / 100;
    return listWord(step[2], `${value.toFixed(2)} ${step[3]}`, { amount: value });
  }
  let courierRouteWarning = $state.raw<{ key: string; text: string } | null>(null);
  $effect(() => {
    const c = $contracts.detail?.contract;
    if (!c || c.type !== 3 || !c.startSolarSystemID || !c.endSolarSystemID) return;
    const key = `${c.startSolarSystemID}:${c.endSolarSystemID}`;
    if (courierRouteWarning?.key === key) return;
    void flow.courierRouteSecurity(c.startSolarSystemID, c.endSolarSystemID).then((found) => {
      if (!found) return;
      let text = "";
      if (found.noRoute) text = listWord(found.noRoute, "No route").toUpperCase();
      else if (found.classes.length) {
        const name = (k: number) => k === 0 ? listWord("UI/Common/NullSec", "Null Sec") : k === 1 ? listWord("UI/Common/LowSec", "Low Sec") : k === 2 ? listWord("UI/Common/HighSec", "High Sec") : listWord("UI/Common/SafeSec", "Safe Sec");
        const list = found.classes.map(name).join(", ");
        text = listWord("UI/Contracts/ContractsService/RouteWillTakeYouThrough", `Route will take you through: ${list}`, { listOfSecurityRatings: list });
      }
      courierRouteWarning = { key, text };
    }).catch(() => {});
  });
  const courierRows = $derived.by(() => {
    const c = $contracts.detail?.contract;
    if (!c || c.type !== 3) return [];
    const rows: { key: string; label: string; value: string; color?: string; bold?: boolean; dot?: { text: string; color: string }; lines?: (string | { text: string; color: string })[] }[] = [];
    const nowMs = Date.now();
    if (c.status === 1 && c.dateAccepted !== null) {
      const due = Number(c.dateAccepted / 10000n - 11644473600000n) + c.numDays * 86400000;
      const dueFt = BigInt(Math.round(due + 11644473600000)) * 10000n;
      rows.push(due > nowMs
        ? { key: "timeleft", label: listWord("UI/Contracts/ContractsWindow/TimeLeft", "Time Left"), value: listWord("UI/Contracts/ContractsService/TimeLeftWithoutCaption", `${spanText(due - nowMs)} (${shortDateTime(dueFt)})`, { timeLeft: spanText(due - nowMs), expireTime: shortDateTime(dueFt) }) }
        : { key: "timeleft", label: listWord("UI/Contracts/ContractsWindow/TimeLeft", "Time Left"), value: listWord("UI/Contracts/ContractsService/Overdue", `Overdue (${spanText(nowMs - due)})`, { time: spanText(nowMs - due) }), color: "#ff0000" });
    } else if (c.status === 0) {
      rows.push({ key: "completein", label: listWord("UI/Contracts/ContractsWindow/CompleteIn", "Complete In"), value: listWord("UI/Contracts/ContractsService/QuantityDays", `${c.numDays} Days`, { numDays: c.numDays }) });
    }
    rows.push({ key: "volume", label: listWord("UI/Contracts/ContractsSearch/columnVolume", "Volume"), value: listWord("UI/Contracts/ContractsWindow/NumericVolume", `${c.volume.toLocaleString("en-US")} m³`, { volume: c.volume.toLocaleString("en-US") }) });
    const reward = Number(c.reward ?? 0), collateral = Number(c.collateral ?? 0);
    const jumps = c.startSolarSystemID === c.endSolarSystemID ? 0 : $names.autopilotJumps[`${c.endSolarSystemID}:${c.startSolarSystemID}`];
    rows.push(reward > 0
      ? { key: "reward", label: listWord("UI/Contracts/ContractsWindow/Reward", "Reward"), value: iskWithDescription(c.reward), color: "#00bb00", bold: true }
      : { key: "reward", label: listWord("UI/Contracts/ContractsWindow/Reward", "Reward"), value: listWord("UI/Contracts/ContractEntry/NoneParen", "(None)") });
    if (reward > 0) {
      if (typeof jumps === "number" && jumps > 0) rows.push({ key: "perjump", label: "", value: listWord("UI/Contracts/ContractsService/ISKPerJump", `${iskJustDescription(Math.trunc(reward / jumps))} / jump`, { costPerJump: iskJustDescription(Math.trunc(reward / jumps)) }) });
      if (c.volume) {
        const perM3 = `${(reward / c.volume).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ISK`;
        rows.push({ key: "perm3", label: "", value: listWord("UI/Contracts/ContractsService/ISKPerM3", `${perM3} / m³`, { costPerM3: perM3 }) });
      }
    }
    rows.push(collateral > 0
      ? { key: "collateral", label: listWord("UI/Contracts/ContractsWindow/Collateral", "Collateral"), value: iskWithDescription(c.collateral), color: "#cc2222", bold: true }
      : { key: "collateral", label: listWord("UI/Contracts/ContractsWindow/Collateral", "Collateral"), value: listWord("UI/Contracts/ContractEntry/NoneParen", "(None)") });
    const lines: (string | { text: string; color: string })[] = [];
    if (c.endStationID && !isStationID(c.endStationID)) lines.push({ text: listWord("UI/Contracts/ContractEntry/MightBeInaccessible", "Might be inaccessible"), color: "#bb0000" });
    const toEnd = hereSystem !== null ? (hereSystem === c.endSolarSystemID ? 0 : $names.autopilotJumps[`${hereSystem}:${c.endSolarSystemID}`]) : undefined;
    if (typeof toEnd === "number") lines.push(listWord("UI/Contracts/ContractsService/RouteInfo", `Route: ${toEnd} jumps`, { numJumps: toEnd }));
    if (c.startSolarSystemID !== hereSystem && typeof jumps === "number") lines.push(listWord("UI/Contracts/ContractsService/ShowRouteFromStart", `${jumps} jumps from the start`, { numJumps: jumps }));
    const warn = courierRouteWarning?.key === `${c.startSolarSystemID}:${c.endSolarSystemID}` ? courierRouteWarning.text : "";
    if (warn) lines.push(warn);
    const sec = c.endSolarSystemID ? flow.systemSecurity(c.endSolarSystemID) : null;
    rows.push({ key: "destination", label: listWord("UI/Common/Destination", "Destination"), value: c.endStationID ? stationName(c.endStationID) : "",
      dot: sec !== null ? { text: shownSecurity(sec).toFixed(1), color: securityStatusColor(shownSecurity(sec)) } : undefined, lines });
    return rows;
  });
  /**
   * contractsDetailsWnd.py, conTypeLoan (330 to 380): in progress, TimeLeft - Overdue in red, or TimeLeftWithoutCaption
   * while time is left; Price (columnPrice) and Collateral bold in COL_PAY, or NoneParen; ISKBorrowed in COL_GET when there
   * is a reward. In progress, a read-only note: ContractTypeNotSupported in 0xffff4444 (h4), LoanContractNotSupported,
   * ClickFail, NoCollateralISK (the reward) or NoCollateral, WeApologize.
   */
  const LOAN_WORDS = ["UI/Contracts/ContractsWindow/TimeLeft", "UI/Contracts/ContractsService/TimeLeftWithoutCaption", "UI/Contracts/ContractsService/Overdue",
    "UI/Contracts/ContractsSearch/columnPrice", "UI/Contracts/ContractsWindow/Collateral", "UI/Contracts/ContractEntry/ISKBorrowed",
    "UI/Contracts/ContractsService/ContractTypeNotSupported", "UI/Contracts/ContractsService/LoanContractNotSupported", "UI/Contracts/ContractsService/ClickFail",
    "UI/Contracts/ContractsService/NoCollateralISK", "UI/Contracts/ContractsService/NoCollateral", "UI/Contracts/ContractsService/WeApologize"];
  $effect(() => { flow.requestWords(LOAN_WORDS); });
  const loanRows = $derived.by(() => {
    const c = $contracts.detail?.contract;
    if (!c || c.type !== 4) return [];
    const rows: { key: string; label: string; value: string; color?: string; bold?: boolean }[] = [];
    if (c.status === 1 && c.dateAccepted !== null) {
      const nowMs = Date.now();
      const due = Number(c.dateAccepted / 10000n - 11644473600000n) + c.numDays * 86400000;
      const dueFt = BigInt(Math.round(due + 11644473600000)) * 10000n;
      rows.push(due > nowMs
        ? { key: "timeleft", label: listWord("UI/Contracts/ContractsWindow/TimeLeft", "Time Left"), value: listWord("UI/Contracts/ContractsService/TimeLeftWithoutCaption", `${spanText(due - nowMs)} (${shortDateTime(dueFt)})`, { timeLeft: spanText(due - nowMs), expireTime: shortDateTime(dueFt) }) }
        : { key: "timeleft", label: listWord("UI/Contracts/ContractsWindow/TimeLeft", "Time Left"), value: listWord("UI/Contracts/ContractsService/Overdue", `Overdue (${spanText(nowMs - due)})`, { time: spanText(nowMs - due) }), color: "#ff0000" });
    }
    const none = listWord("UI/Contracts/ContractEntry/NoneParen", "(None)");
    rows.push(Number(c.price ?? 0) > 0
      ? { key: "price", label: listWord("UI/Contracts/ContractsSearch/columnPrice", "Price"), value: iskWithDescription(c.price), color: "#cc2222", bold: true }
      : { key: "price", label: listWord("UI/Contracts/ContractsSearch/columnPrice", "Price"), value: none });
    rows.push(Number(c.collateral ?? 0) > 0
      ? { key: "collateral", label: listWord("UI/Contracts/ContractsWindow/Collateral", "Collateral"), value: iskWithDescription(c.collateral), color: "#cc2222", bold: true }
      : { key: "collateral", label: listWord("UI/Contracts/ContractsWindow/Collateral", "Collateral"), value: none });
    if (Number(c.reward ?? 0) > 0) rows.push({ key: "borrowed", label: listWord("UI/Contracts/ContractEntry/ISKBorrowed", "ISK Borrowed"), value: iskWithDescription(c.reward), color: "#00bb00" });
    return rows;
  });
  const loanNote = $derived.by(() => {
    const c = $contracts.detail?.contract;
    if (!c || c.type !== 4 || c.status !== 1) return null;
    const reward = Number(c.reward ?? 0);
    return {
      head: listWord("UI/Contracts/ContractsService/ContractTypeNotSupported", "Contract type not supported"),
      lines: [listWord("UI/Contracts/ContractsService/LoanContractNotSupported", "Loan contracts are no longer supported."),
        listWord("UI/Contracts/ContractsService/ClickFail", "Click Fail to end the contract."),
        Number(c.collateral ?? 0) ? listWord("UI/Contracts/ContractsService/NoCollateral", "No collateral will be lost.")
          : listWord("UI/Contracts/ContractsService/NoCollateralISK", `No collateral; ${reward} ISK`, { reward }),
        listWord("UI/Contracts/ContractsService/WeApologize", "We apologize for the inconvenience.")],
    };
  });
  /**
   * contractsDetailsWnd.py, conTypeAuction: StartingBid (FmtISKWithDescription of the price), BuyoutPrice (of the
   * collateral, or NoneParen), CurrentBid (BidsSoFar - the highest bid and how many - or ContractEntry/NoBids), TimeLeft
   * (ConFmtDate to dateExpired while outstanding, else ContractsWindow/Finished); then, unless cancelled (5), a blank
   * label row: the pilot the high bidder - YouWon / YouAreHighBidder, the corporation - YourCorpWon / YourCorpHighBidder,
   * bold in COL_GET; else the first lower bid that is the pilot's or the corporation's - YouLost / YouHaveBeenOutBid,
   * YourCorpLost / YourCorpWasOutBid, bold in COL_PAY; and, expired with bids, the winner (ShowInfoLinkWithMore,
   * WonThisAuction).
   */
  const AUCTION_WORDS = ["UI/Contracts/ContractsWindow/StartingBid", "UI/Contracts/ContractsWindow/BuyoutPrice",
    "UI/Contracts/ContractsWindow/CurrentBid", "UI/Contracts/ContractsWindow/BidsSoFar", "UI/Contracts/ContractEntry/NoBids",
    "UI/Contracts/ContractsWindow/Finished", "UI/Contracts/ContractsWindow/YouWon", "UI/Contracts/ContractsWindow/YouAreHighBidder",
    "UI/Contracts/ContractsWindow/YourCorpWon", "UI/Contracts/ContractsWindow/YourCorpHighBidder", "UI/Contracts/ContractsWindow/YouLost",
    "UI/Contracts/ContractsWindow/YouHaveBeenOutBid", "UI/Contracts/ContractsWindow/YourCorpLost", "UI/Contracts/ContractsWindow/YourCorpWasOutBid",
    "UI/Contracts/ContractsWindow/WonThisAuction"];
  $effect(() => { flow.requestWords(AUCTION_WORDS); });
  $effect(() => {
    const bidders = [...new Set(($contracts.detail?.bids ?? []).map((bid) => bid.bidderID))];
    if (bidders.length) flow.requestNames(bidders.map((id) => ({ kind: "owner" as const, id })));
  });
  const auctionRows = $derived.by(() => {
    const detail = $contracts.detail;
    const c = detail?.contract;
    if (!detail || !c || c.type !== 2) return [];
    const bids = detail.bids ?? [];
    const me = $station.online?.characterID ?? -1, myCorp = $station.online?.corporationID ?? -1;
    const rows: { key: string; label: string; value: string; color?: string; bold?: boolean; link?: () => void; tail?: string }[] = [];
    rows.push({ key: "starting", label: listWord("UI/Contracts/ContractsWindow/StartingBid", "Starting Bid"), value: iskWithDescription(c.price) });
    rows.push({ key: "buyout", label: listWord("UI/Contracts/ContractsWindow/BuyoutPrice", "Buyout Price"),
      value: Number(c.collateral ?? 0) > 0 ? iskWithDescription(c.collateral) : listWord("UI/Contracts/ContractEntry/NoneParen", "(None)") });
    rows.push({ key: "current", label: listWord("UI/Contracts/ContractsWindow/CurrentBid", "Current Bid"),
      value: bids.length ? listWord("UI/Contracts/ContractsWindow/BidsSoFar", `${iskWithDescription(bids[0]!.amount)} (${bids.length} bids so far)`, { numISK: iskWithDescription(bids[0]!.amount), numBids: bids.length }) : listWord("UI/Contracts/ContractEntry/NoBids", "No bids") });
    const nowMs = Date.now();
    const expiresMs = c.dateExpired !== null ? Number(c.dateExpired / 10000n - 11644473600000n) : 0;
    rows.push({ key: "timeleft", label: listWord("UI/Contracts/ContractsWindow/TimeLeft", "Time Left"),
      value: c.status === 0 && expiresMs > nowMs ? spanText(expiresMs - nowMs) : listWord("UI/Contracts/ContractsWindow/Finished", "Finished") });
    const expired = expiresMs < nowMs;
    if (c.status !== 5) {
      const high = bids[0]?.bidderID ?? null;
      if (high !== null && high === me) {
        rows.push({ key: "standing", label: "", value: expired ? listWord("UI/Contracts/ContractsWindow/YouWon", "You won") : listWord("UI/Contracts/ContractsWindow/YouAreHighBidder", "You are the highest bidder"), color: "#00bb00", bold: true });
      } else if (high !== null && high === myCorp) {
        rows.push({ key: "standing", label: "", value: expired ? listWord("UI/Contracts/ContractsWindow/YourCorpWon", "Your corporation won") : listWord("UI/Contracts/ContractsWindow/YourCorpHighBidder", "Your corporation is the highest bidder"), color: "#00bb00", bold: true });
      } else {
        // (The client's loop breaks at the first lower bid, whoever made it: only the second bid is ever looked at.)
        const second = bids[1];
        if (second && second.bidderID === me) {
          rows.push({ key: "standing", label: "", value: expired ? listWord("UI/Contracts/ContractsWindow/YouLost", "You lost") : listWord("UI/Contracts/ContractsWindow/YouHaveBeenOutBid", "You have been outbid"), color: "#cc2222", bold: true });
        } else if (second && second.bidderID === myCorp) {
          rows.push({ key: "standing", label: "", value: expired ? listWord("UI/Contracts/ContractsWindow/YourCorpLost", "Your corporation lost") : listWord("UI/Contracts/ContractsWindow/YourCorpWasOutBid", "Your corporation was outbid"), color: "#cc2222", bold: true });
        }
        if (expired && high !== null) {
          const winner = high;
          // ShowInfoLinkWithMore: the winner's name is the showinfo link, WonThisAuction follows it as plain text.
          rows.push({ key: "winner", label: "", value: ownerName(winner), tail: listWord("UI/Contracts/ContractsWindow/WonThisAuction", "won this auction"),
            link: () => showInfo({ kind: "character", characterID: winner }) });
        }
      }
    }
    return rows;
  });
  /**
   * contractsDetailsWnd.ContractDetailsWindow.Init's top: ContractDraggableIcon (64 x 64 at 0, 11) of GetContractIcon(type)
   * (res:/ui/Texture/WindowIcons/contracts, contractItemExchange, contractAuction, contractCourier) and an EveLabelLarge
   * 70 in of UI/Contracts/ContractsService/ContractTitleAndType (contractscommon.GetContractTitle, GetContractTypeText).
   */
  /** contractscommon.GetContractTypeText and GetContractStatusText: the client's words for a kind and a status (the page's own where unread). */
  const TYPE_WORDS: Readonly<Record<number, string>> = { 1: "UI/Contracts/ContractsWindow/ItemExchange", 2: "UI/Contracts/ContractsWindow/Auction", 3: "UI/Contracts/ContractsWindow/Courier", 4: "UI/Contracts/ContractsWindow/Loan" };
  const STATUS_WORDS: Readonly<Record<number, string>> = { 0: "UI/Contracts/ContractsWindow/Outstanding", 1: "UI/Contracts/ContractsWindow/InProgress",
    2: "UI/Contracts/ContractsWindow/ItemsNotYetClaimed", 3: "UI/Contracts/ContractsWindow/UnclaimedBySeller", 4: "UI/Contracts/ContractsWindow/Finished",
    5: "UI/Contracts/ContractsWindow/Cancelled", 6: "UI/Contracts/ContractsWindow/Rejected", 7: "UI/Contracts/ContractsWindow/Failed",
    8: "UI/Contracts/ContractsWindow/Deleted", 9: "UI/Contracts/ContractsWindow/Reversal" };
  $effect(() => { flow.requestWords(["UI/Contracts/ContractsService/ContractTitleAndType", ...Object.values(TYPE_WORDS), ...Object.values(STATUS_WORDS), "UI/Contracts/ContractsWindow/QuestionMark", "UI/Common/Unknown"]); });
  function clientTypeText(type: number): string {
    return TYPE_WORDS[type] ? listWord(TYPE_WORDS[type]!, contractTypeLabel(type)) : listWord("UI/Common/Unknown", contractTypeLabel(type));
  }
  function clientStatusText(status: number): string {
    return STATUS_WORDS[status] ? listWord(STATUS_WORDS[status]!, contractStatusLabel(status)) : listWord("UI/Contracts/ContractsWindow/QuestionMark", contractStatusLabel(status));
  }
  const CONTRACT_ICONS: Readonly<Record<number, string>> = { 1: "contractitemexchange", 2: "contractauction", 3: "contractcourier" };
  const detailHeader = $derived.by(() => {
    const detail = $contracts.detail;
    if (!detail) return null;
    const title = contractTitle(detail.contract, detail.items, titleWord);
    const type = clientTypeText(detail.contract.type);
    return { icon: `/client-res/ui/texture/windowicons/${CONTRACT_ICONS[detail.contract.type] ?? "contracts"}.png`,
      text: listWord("UI/Contracts/ContractsService/ContractTitleAndType", `${title} (${type})`, { contractTitle: title, contractType: type }) };
  });
  /** ContractDraggableIcon.GetDragData (contractDraggableIcon.py): one ContractEntry of the start system, the contract and the header's ContractTitleAndType - a contract link where it is dropped. */
  function dragDetailContract(event: DragEvent): void {
    const detail = $contracts.detail;
    if (!detail || !detailHeader) return;
    startItemLinksDrag(event, [{ url: contractLinkUrl(detail.contract.startSolarSystemID, detail.contract.contractID), text: plainText(detailHeader.text).replaceAll("&gt;", ">") }]);
  }
  const contractFinished = $derived($contracts.detail ? [3, 4].includes($contracts.detail.contract.status) : false);
  /**
   * The details window's history (contractsDetailsWnd HistoryAdd / HistoryRemove, settings.user.ui 'contracts_history',
   * HISTORY_LENGTH 10): each contract opened is put last with its start system and its ContractTitleAndType title, the
   * oldest dropped past ten. The caption's MenuIcon (24 px: ui_77_32_49, alpha 0.8, 1.0 on hover, hint UI/Common/History)
   * opens GetHistoryMenu: Find Related (contracts.FindRelated's searches) and the issuer's Copy Contract entries (not here: Copy Contract), then
   * PreviouslyViewedContracts, a submenu of the history newest first, each opening its contract (SelectHistory ->
   * ShowContract); a contract that is no longer found is removed (Init's HistoryRemove).
   */
  /**
   * The contracts service's ignore list (contracts.py AddIgnore, 841 to 850): settings.user.ui 'contracts_ignorelist', an
   * owner put last unless it is on it, ConIgnoreListFull at MAX_IGNORED (1000); the row menu's Ignore From This Issuer
   * (contractentry.AddIgnore) gives the issuer, or the issuer's corporation for a corporation's contract. The search
   * (contractsearch.py 1518 to 1531) leaves out a contract whose issuer or issuer's corporation is on it while
   * 'contracts_search_client_excludeignore' is on (default 1 - the page draws no checkbox for it), and its found line
   * then adds ContractsFilteredOut.
   */
  const IGNORE_KEY = `companion.user.${store.session.get().accountID ?? 0}.contracts_ignorelist`;
  const EXCLUDE_IGNORE_KEY = `companion.user.${store.session.get().accountID ?? 0}.contracts_search_client_excludeignore`;
  function readIgnoreList(): number[] {
    try {
      const raw = JSON.parse(localStorage.getItem(IGNORE_KEY) ?? "[]");
      return Array.isArray(raw) ? raw.filter((id) => Number.isSafeInteger(id)) : [];
    } catch { return []; }
  }
  let ignoreList = $state.raw<readonly number[]>(readIgnoreList());
  function readExcludeIgnored(): boolean {
    try { const raw = localStorage.getItem(EXCLUDE_IGNORE_KEY); return raw === null ? true : JSON.parse(raw) !== 0 && JSON.parse(raw) !== false; } catch { return true; }
  }
  /**
   * ReconstructBottomFilters' fltClientExcludeIgnore (contractsearch.py 349): Checkbox ExcludeIgnored with settingsKey
   * 'contracts_search_client_excludeignore', checked by its setting (default 1); FilterCheckBoxChange renders the page
   * again (RenderPage), so the shown rows follow at once without a new search. The grid's other filters (Exclude No
   * Gate-to-Gate Jumps, Maximum Jumps, Max Route, Only Current Security) are not drawn.
   */
  let excludeIgnoredOn = $state(readExcludeIgnored());
  const excludeIgnored = () => excludeIgnoredOn;
  function setExcludeIgnored(on: boolean): void {
    excludeIgnoredOn = on;
    try { localStorage.setItem(EXCLUDE_IGNORE_KEY, on ? "1" : "0"); } catch { /* storage refused */ }
  }
  /**
   * The grid's jump filters (contractsearch.py 341 to 358, FilterCheckBoxChange 726 to 744, OnJumpInputReturn /
   * OnRouteInputReturn, MAXJUMPROUTENUM 100), each a settings.user.ui key: ExcludeNoGateToGateJumps
   * 'contracts_search_client_excludeunreachable' (default 1) leaves out a contract with no gate route to its start or
   * along its route (numJumps / routeLength past NUMJUMPS_UNREACHABLE, and IsStationInaccessible of the start or end); Maximum Jumps
   * 'contracts_search_client_maxjumps' (default 0) with its input '..._maxjumps_num' (default 10, at most 100, disabled
   * while unticked) leaves out one more jumps away; Max Route, for a courier search only, '..._maxroute' / '_maxroute_num'
   * the same over a courier's route. The jumps are the autopilot's (names.autopilotJumps), 0 where the contract starts in
   * the pilot's station or system (1405 to 1408); a count not read yet leaves the contract in.
   */
  const ACCOUNT_UI = `companion.user.${store.session.get().accountID ?? 0}.`;
  function readSetting(key: string, fallback: number): number {
    try { const raw = localStorage.getItem(ACCOUNT_UI + key); const v = raw === null ? fallback : Number(JSON.parse(raw)); return Number.isFinite(v) ? v : fallback; } catch { return fallback; }
  }
  function writeSetting(key: string, value: number): void {
    try { localStorage.setItem(ACCOUNT_UI + key, String(value)); } catch { /* storage refused */ }
  }
  let excludeUnreachableOn = $state(readSetting("contracts_search_client_excludeunreachable", 1) !== 0);
  let maxJumpsOn = $state(readSetting("contracts_search_client_maxjumps", 0) !== 0);
  let maxJumpsNum = $state(readSetting("contracts_search_client_maxjumps_num", 10));
  let maxRouteOn = $state(readSetting("contracts_search_client_maxroute", 0) !== 0);
  let maxRouteNum = $state(readSetting("contracts_search_client_maxroute_num", 10));
  const clampJumps = (value: number) => Math.min(Math.max(0, Math.trunc(Number.isFinite(value) ? value : 0)), 100);
  function setExcludeUnreachable(on: boolean): void { excludeUnreachableOn = on; writeSetting("contracts_search_client_excludeunreachable", on ? 1 : 0); }
  function setMaxJumps(on: boolean): void {
    maxJumpsOn = on;
    writeSetting("contracts_search_client_maxjumps", on ? 1 : 0);
    if (on) { maxJumpsNum = clampJumps(maxJumpsNum); writeSetting("contracts_search_client_maxjumps_num", maxJumpsNum); }
  }
  function commitMaxJumps(value: number): void { maxJumpsNum = clampJumps(value); writeSetting("contracts_search_client_maxjumps_num", maxJumpsNum); }
  function setMaxRoute(on: boolean): void {
    maxRouteOn = on;
    writeSetting("contracts_search_client_maxroute", on ? 1 : 0);
    if (on) { maxRouteNum = clampJumps(maxRouteNum); writeSetting("contracts_search_client_maxroute_num", maxRouteNum); }
  }
  function commitMaxRoute(value: number): void { maxRouteNum = clampJumps(value); writeSetting("contracts_search_client_maxroute_num", maxRouteNum); }
  /** numJumps (1405 to 1413): undefined while the autopilot's count is not read, Infinity where there is no route. */
  function searchJumps(row: ContractRow): number | undefined {
    if (hereStation !== null && row.startStationID === hereStation) return 0;
    if (hereSystem !== null && row.startSolarSystemID === hereSystem) return 0;
    if (hereSystem === null) return undefined;
    const count = $names.autopilotJumps[`${hereSystem}:${row.startSolarSystemID}`];
    return count === null ? Infinity : count;
  }
  /** routeLength (1415 to 1421), a courier's only. */
  function searchRoute(row: ContractRow): number | undefined {
    if (row.type !== CONTRACT_TYPE_COURIER) return 0;
    if (row.startSolarSystemID === row.endSolarSystemID) return 0;
    const count = $names.autopilotJumps[`${row.startSolarSystemID}:${row.endSolarSystemID}`];
    return count === null ? Infinity : count;
  }
  /**
   * OnlyCurrentSecurity 'contracts_search_client_currentsecurity' (default 0; contractsearch.py 358 to 364, the last of
   * the grid): with it on, a contract whose start, or end, system is not the pilot's and whose modified security class
   * (securitySvc.get_modified_security_class, 1425 to 1428) is not the pilot's system's is left out (1531 to 1536).
   */
  let currentSecurityOn = $state(readSetting("contracts_search_client_currentsecurity", 0) !== 0);
  function setCurrentSecurity(on: boolean): void { currentSecurityOn = on; writeSetting("contracts_search_client_currentsecurity", on ? 1 : 0); }
  let securityClasses = $state.raw<ReadonlyMap<number, number | null>>(new Map());
  $effect(() => {
    const wanted = new Set<number>();
    if (hereSystem !== null) wanted.add(hereSystem);
    for (const entry of searchFound?.entries ?? []) {
      if (entry.contract.startSolarSystemID > 0) wanted.add(entry.contract.startSolarSystemID);
      if (entry.contract.endSolarSystemID > 0) wanted.add(entry.contract.endSolarSystemID);
    }
    const missing = [...wanted].filter((id) => !securityClasses.has(id));
    if (!missing.length) return;
    void flow.systemSecurityClasses(missing).then((found) => { securityClasses = new Map([...securityClasses, ...found]); }).catch(() => {});
  });
  /**
   * The grid sits in a collapsing section under a CollapseLine (contractsearch.py 150 to 159, ToggleClientFilters and
   * UpdateClientFilterHint 709 to 724: 'contracts_search_expander_clientFilterExpander', default 0 - collapsed), whose
   * hint is GetClientFilterText (621 to 650): hintPageFilter in bold, then each filter on - ExcludeUnreacable,
   * ExcludeIgnored, OnlyCurrentSecurity, labelMaximumJumpsDisttance (maxJumps), and for a courier search
   * labelMaxRouteDistance (maxRoute) - or 'Show all' where none is.
   */
  let clientFiltersExpanded = $state(readSetting("contracts_search_expander_clientFilterExpander", 0) !== 0);
  function toggleClientFilters(): void {
    clientFiltersExpanded = !clientFiltersExpanded;
    writeSetting("contracts_search_expander_clientFilterExpander", clientFiltersExpanded ? 1 : 0);
  }
  const clientFilterHint = $derived.by(() => {
    const lines: string[] = [];
    if (excludeUnreachableOn) lines.push(titleWord("UI/Contracts/ContractsSearch/ExcludeUnreacable") || "Exclude unreachable");
    if (excludeIgnoredOn) lines.push(titleWord("UI/Contracts/ContractsSearch/ExcludeIgnored") || "Exclude ignored");
    if (currentSecurityOn) lines.push(titleWord("UI/Contracts/ContractsSearch/OnlyCurrentSecurity") || "Only current security");
    if (maxJumpsOn) lines.push(titleWord("UI/Contracts/ContractsSearch/labelMaximumJumpsDisttance", { maxJumps: maxJumpsNum }) || `Max jumps: ${maxJumpsNum}`);
    if (courier && maxRouteOn) lines.push(titleWord("UI/Contracts/ContractsSearch/labelMaxRouteDistance", { maxRoute: maxRouteNum }) || `Max route: ${maxRouteNum}`);
    return { title: titleWord("UI/Contracts/ContractsSearch/hintPageFilter") || "Page filter", lines: lines.length ? lines : [titleWord("UI/Common/Show all") || "Show all"] };
  });
  function passesSecurityFilter(row: ContractRow): boolean {
    if (!currentSecurityOn || hereSystem === null) return true;
    const mine = securityClasses.get(hereSystem);
    if (mine === undefined || mine === null) return true;
    const startClass = row.startSolarSystemID !== hereSystem ? securityClasses.get(row.startSolarSystemID) ?? null : null;
    const endClass = row.endSolarSystemID && row.endSolarSystemID !== hereSystem ? securityClasses.get(row.endSolarSystemID) ?? null : null;
    return !(startClass !== null && startClass !== mine) && !(endClass !== null && endClass !== mine);
  }
  // contracts.IsStationInaccessible for the found contracts' structure ends (contractsearch.py 1514 to 1517), read once each.
  let inaccessibleEnds = $state.raw<ReadonlyMap<number, boolean>>(new Map());
  $effect(() => {
    const ids = new Set<number>();
    for (const entry of searchFound?.entries ?? []) {
      for (const id of [entry.contract.startStationID, entry.contract.endStationID]) {
        if (id && !(id >= 60_000_000 && id < 64_000_000) && !untrack(() => inaccessibleEnds.has(id))) ids.add(id);
      }
    }
    for (const id of ids) {
      void flow.stationInaccessible(id).then((shut) => { inaccessibleEnds = new Map([...inaccessibleEnds, [id, shut]]); });
    }
  });
  function passesJumpFilters(row: ContractRow): boolean {
    const jumps = searchJumps(row), route = searchRoute(row);
    if (maxJumpsOn && jumps !== undefined && jumps > maxJumpsNum) return false;
    if (row.type === CONTRACT_TYPE_COURIER && maxRouteOn && maxRouteNum && route !== undefined && route > maxRouteNum) return false;
    if (excludeUnreachableOn && (jumps === Infinity || route === Infinity
      || inaccessibleEnds.get(row.startStationID) === true || (row.endStationID ? inaccessibleEnds.get(row.endStationID) === true : false))) return false;
    return true;
  }
  function addIgnore(c: ContractRow): void {
    const issuerID = c.forCorp ? c.issuerCorpID : c.issuerID;
    const list = readIgnoreList();
    if (list.length >= 1000) {
      flow.sayDialog("ConIgnoreListFull", { type: "dict", entries: [["n", 1000]] }, "Your ignore list is full (1000).");
      return;
    }
    if (!list.includes(issuerID)) list.push(issuerID);
    try { localStorage.setItem(IGNORE_KEY, JSON.stringify(list)); } catch { /* storage refused */ }
    ignoreList = list;
  }
  const shownSearchEntries = $derived.by(() => {
    if (!searchFound) return [];
    // RenderPage reads settings.user.ui's list each time it draws; the page's copy is a cue to draw again.
    void ignoreList;
    const list = readIgnoreList();
    const ignored = new Set(excludeIgnored() ? list : []);
    // contractsearch.py 1503 to 1534, in its order: the jumps, the route, the unreachable, the ignored.
    return searchFound.entries.filter((entry) => passesJumpFilters(entry.contract) &&
      !ignored.has(entry.contract.issuerID) && !ignored.has(entry.contract.issuerCorpID) && passesSecurityFilter(entry.contract));
  });
  const searchFilteredOut = $derived(searchFound ? searchFound.entries.length - shownSearchEntries.length : 0);
  /**
   * ignoreListWnd.IgnoreListWindow (contracts.OpenIgnoreList): caption UI/Contracts/ContractsWindow/IgnoreList, the
   * IgnoreHeader line, a scroll of the ignored owners by name (User entries; NoIgnored as its hint while there are
   * none), a double-click taking one off (DblClickEntry), and Close. Drawn here over the contracts window, as the bid
   * window is; its window icon (GetContractIcon(conTypeNothing)) is not. The start page's entry (contractPanels.py 152
   * to 157: ui_38_16_208, small) is UI/Contracts/ContractsService/Ignoring with IngoringDesc, its link OpenIgnoreList.
   */
  const IGNORE_WORDS = ["UI/Contracts/ContractsWindow/IgnoreList", "UI/Contracts/ContractsWindow/IgnoreHeader",
    "UI/Contracts/ContractEntry/NoIgnored", "UI/Generic/Close", "UI/Contracts/ContractsSearch/ExcludeIgnored",
    "UI/Contracts/ContractsSearch/ExcludeNoGateToGateJumps", "UI/Contracts/ContractsSearch/labelMaximumJumps", "UI/Contracts/ContractsSearch/labelMaxRoute",
    "UI/Contracts/ContractsSearch/OnlyCurrentSecurity", "UI/Contracts/ContractsSearch/ExcludeUnreacable",
    "UI/Contracts/ContractsSearch/labelMaximumJumpsDisttance", "UI/Contracts/ContractsSearch/labelMaxRouteDistance",
    "UI/Contracts/ContractsSearch/hintPageFilter", "UI/Common/Show all", "UI/Contracts/ContractsService/Ignoring", "UI/Contracts/ContractsService/IngoringDesc"];
  $effect(() => { flow.requestWords(IGNORE_WORDS); });
  let ignoreListOpen = $state(false);
  $effect(() => {
    if (ignoreListOpen && ignoreList.length) flow.requestNames(ignoreList.map((id) => ({ kind: "owner" as const, id })));
  });
  function openIgnoreList(): void {
    ignoreList = readIgnoreList();
    ignoreListOpen = true;
  }
  /**
   * The list's rows are listentry.User (userentry.py): a 32 square picture at the left (LoadPortrait, eveIcon.GetOwnerLogo
   * size 32 - a character's portrait with its silhouette behind, a corporation's logo) and the name.
   */
  // svelte-ignore state_referenced_locally
  const imageServer = flow.imageServer;
  function ignoredPictures(ownerID: number): string[] {
    if (isCharacterOwner(ownerID)) {
      const portrait = portraitUrl($imageServer, ownerID, 32);
      return [...(portrait ? [portrait] : []), clientTexture(portraitDefaultPath(32))];
    }
    // GetLogoIcon: a corporation's (or faction's) logo from the client's own art where it has one (an NPC
    // corporation's), else the image server's; an alliance's from the image server (photo.GetAllianceLogo).
    const resPath = $ownerLogos?.corporations[String(ownerID)] ?? $ownerLogos?.factions[String(ownerID)];
    if (resPath) return [clientTexture(resPath)];
    const logo = remoteImageUrl($imageServer, ownerID >= 99000000 && ownerID < 100000000 ? "Alliance" : "Corporation", ownerID, 32, ".png");
    return logo ? [logo] : [];
  }
  // svelte-ignore state_referenced_locally
  const ownerLogos = flow.ownerLogos;
  $effect(() => { if (ignoreListOpen) flow.loadOwnerLogos(); });
  /**
   * User.GetMenu (userentry.py 419 to 440): GetMenuFromItemIDTypeID(ownerID, invtype) - a character's CharacterMenu, here
   * the page's (MemberUserActions, as the corporation member lists' plain User entries have it); a corporation's Show
   * Info. User.GetDragData (586): the row's node, as the page drags a character (dragCharacter) or a corporation's
   * Show Info link. Not here: several rows selected at once (_GetMultiMenu) and a corporation's contact entries.
   */
  let ignoreMenuFor = $state<number | null>(null);
  function openIgnoreMenu(event: MouseEvent, ownerID: number): void {
    event.preventDefault();
    if (isCharacterOwner(ownerID)) { ignoreMenuFor = ownerID; return; }
    ignoreMenuFor = null;
    ignoreItemMenu.open(event.clientX, event.clientY, [{ label: titleWord("UI/Commands/ShowInfo") || "Show Info", info: true, run: () => showInfo({ kind: "corporation", corporationID: ownerID }) }]);
  }
  const ignoreItemMenu = new ContextMenu();
  onDestroy(() => ignoreItemMenu.close());
  function dragIgnored(event: DragEvent, ownerID: number): void {
    if (isCharacterOwner(ownerID)) { dragCharacter(event, ownerID, ownerName(ownerID)); return; }
    event.dataTransfer?.setData("application/x-companion-link", JSON.stringify({ url: `showinfo:2//${ownerID}`, text: ownerName(ownerID) }));
    event.dataTransfer?.setData("text/plain", ownerName(ownerID));
  }
  function removeIgnore(ownerID: number): void {
    const list = readIgnoreList().filter((id) => id !== ownerID);
    try { localStorage.setItem(IGNORE_KEY, JSON.stringify(list)); } catch { /* storage refused */ }
    ignoreList = list;
  }
  type HistoryEntry = { contractID: number; solarSystemID: number; title: string };
  const HISTORY_KEY = `companion.user.${store.session.get().accountID ?? 0}.contracts_history`;
  const HISTORY_ICON = clientTexture("res:/ui/Texture/Icons/77_32_49.png");
  $effect(() => { flow.requestWords(["UI/Common/History", "UI/Contracts/ContractsWindow/PreviouslyViewedContracts"]); });
  function readHistory(): HistoryEntry[] {
    try {
      const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "[]");
      return Array.isArray(raw) ? raw.filter((h) => h && Number.isSafeInteger(h.contractID) && typeof h.title === "string") : [];
    } catch { return []; }
  }
  function writeHistory(history: HistoryEntry[]): void {
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(history)); } catch { /* storage refused */ }
  }
  function historyRemove(contractID: number): void {
    writeHistory(readHistory().filter((h) => h.contractID !== contractID));
  }
  function historyAdd(entry: HistoryEntry): void {
    const history = readHistory().filter((h) => h.contractID !== entry.contractID);
    history.push(entry);
    while (history.length > 10) history.shift();
    writeHistory(history);
  }
  const openDetailID = $derived($contracts.detail?.contract.contractID ?? 0);
  $effect(() => {
    const contractID = openDetailID;
    if (contractID <= 0) return;
    // The title is taken once the names it is made of have had a moment to arrive.
    const timer = setTimeout(() => {
      const detail = store.contracts.get().detail;
      if (!detail || detail.contract.contractID !== contractID || !detailHeader) return;
      historyAdd({ contractID, solarSystemID: detail.contract.startSolarSystemID, title: detailHeader.text });
    }, 600);
    return () => clearTimeout(timer);
  });
  const historyMenu = new ContextMenu();
  function openHistoryMenu(event: MouseEvent): void {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const history = readHistory();
    const viewed: ContextEntry[] = [...history].reverse().map((h) => ({ label: h.title, run: () => void selectHistory(h.contractID) }));
    const detail = $contracts.detail;
    const related = detail ? relatedEntries(detail) : [];
    // GetHistoryMenu 405 to 418: the issuer's Copy Contract (OpenCreateContract(None, contract)); for a corporation's
    // contract the division entries (CopyContractDivisionName, CopyContractFromDivision) are not here.
    const me = $station.online?.characterID ?? -1;
    const copy: ContextEntry[] = detail && detail.contract.issuerID === me && !detail.contract.forCorp && openCreateContract
      ? [{ label: listWord("UI/Contracts/ContractsWindow/CopyContract", "Copy Contract"), run: () => { askContractCopy({ contract: detail.contract, items: detail.items }); openCreateContract?.(); } }]
      : [];
    historyMenu.open(box.left, box.bottom, [
      ...copy,
      ...(related.length ? [{ label: listWord("UI/Contracts/ContractEntry/FindRelated", "Find Related"), sub: related }, null] : []),
      { label: listWord("UI/Contracts/ContractsWindow/PreviouslyViewedContracts", "Previously Viewed Contracts"), sub: viewed },
    ]);
  }
  /**
   * contracts.GetRelatedMenu(contract, typeID): for a one-type contract that is no courier SameType, SameGroup, SameCategory
   * and a line; FromSameIssuer (the issuing corporation for a corp contract) and a line; FromSameSolarSystem,
   * FromSameConstellation and FromSameRegion of the start; for a courier a line and ToSameSolarSystem / Constellation /
   * Region of the end - each contracts.FindRelated with the contract's type (a courier search for a courier).
   */
  const RELATED_WORDS = ["UI/Contracts/ContractEntry/FindRelated", "UI/Contracts/ContractsWindow/SameType", "UI/Contracts/ContractsWindow/SameGroup",
    "UI/Contracts/ContractsWindow/SameCategory", "UI/Contracts/ContractsWindow/FromSameIssuer", "UI/Contracts/ContractsWindow/FromSameSolarSystem",
    "UI/Contracts/ContractsWindow/FromSameConstellation", "UI/Contracts/ContractsWindow/FromSameRegion", "UI/Contracts/ContractsWindow/ToSameSolarSystem",
    "UI/Contracts/ContractsWindow/ToSameConstellation", "UI/Contracts/ContractsWindow/ToSameRegion", "UI/Contracts/ContractsSearch/columnIssuer", "UI/Contracts/ContractsWindow/CopyContract"];
  $effect(() => { flow.requestWords(RELATED_WORDS); });
  let relatedPlaces = $state.raw<Record<number, { constellation: { id: number; name: string } | null; region: { id: number; name: string } | null }>>({});
  let relatedFacts = $state.raw<ReadonlyMap<number, { groupID: number | null; categoryID: number | null }>>(new Map());
  /** What the related menu reads for a contract: the issuer's name, the start and end systems' constellation and region, a one-type contract's group and category. */
  function primeRelated(c: ContractRow, items: readonly { readonly typeID: number }[]): Promise<unknown> {
    flow.requestNames([{ kind: "owner", id: c.forCorp ? c.issuerCorpID : c.issuerID }]);
    const loads: Promise<unknown>[] = [];
    for (const system of [c.startSolarSystemID, c.endSolarSystemID]) {
      if (!system || untrack(() => relatedPlaces[system])) continue;
      loads.push(flow.mapLocationShowInfo(system).then((info) => {
        const of = (typeID: number) => { const p = info?.parents.find((place) => place.typeID === typeID); return p ? { id: p.itemID, name: p.name } : null; };
        relatedPlaces = { ...relatedPlaces, [system]: { constellation: of(4), region: of(3) } };
      }).catch(() => {}));
    }
    const typeID = items.length === 1 ? items[0]!.typeID : 0;
    if (typeID && !untrack(() => relatedFacts.has(typeID))) {
      loads.push(flow.typeFacts([typeID]).then((facts) => {
        const f = facts.get(typeID);
        relatedFacts = new Map([...relatedFacts, [typeID, { groupID: f?.groupID ?? null, categoryID: f?.categoryID ?? null }]]);
      }).catch(() => {}));
    }
    return Promise.all(loads);
  }
  $effect(() => {
    const detail = $contracts.detail;
    if (detail) void primeRelated(detail.contract, detail.items);
  });
  function relatedEntries(detail: { readonly contract: ContractRow; readonly items: readonly { readonly typeID: number }[] }): (ContextEntry | null)[] {
    const c = detail.contract;
    const courier = c.type === 3;
    const ask = (search: Omit<RelatedSearch, "courier" | "typeID"> & { typeID?: number | null }) =>
      () => contractsSearchTarget.askRelated({ typeID: null, ...search, courier });
    const word = (label: string, own: string) => listWord(label, own);
    const out: (ContextEntry | null)[] = [];
    const typeID = detail.items.length === 1 ? detail.items[0].typeID : null;
    if (typeID && !courier) {
      const facts = relatedFacts.get(typeID);
      out.push({ label: word("UI/Contracts/ContractsWindow/SameType", "Same Type"), run: ask({ typeID }) });
      if (facts?.groupID && facts.categoryID) out.push({ label: word("UI/Contracts/ContractsWindow/SameGroup", "Same Group"), run: ask({ groupID: facts.groupID, categoryID: facts.categoryID }) });
      if (facts?.categoryID) out.push({ label: word("UI/Contracts/ContractsWindow/SameCategory", "Same Category"), run: ask({ categoryID: facts.categoryID }) });
      out.push(null);
    }
    const issuerID = c.forCorp ? c.issuerCorpID : c.issuerID;
    out.push({ label: word("UI/Contracts/ContractsWindow/FromSameIssuer", "From Same Issuer"), run: ask({ issuer: { id: issuerID, name: ownerName(issuerID) } }) });
    out.push(null);
    const start = relatedPlaces[c.startSolarSystemID];
    out.push({ label: word("UI/Contracts/ContractsWindow/FromSameSolarSystem", "From Same Solar System"),
      run: ask({ location: { id: c.startSolarSystemID, name: resolvedName($names.resolved, "system", c.startSolarSystemID, String(c.startSolarSystemID)) } }) });
    if (start?.constellation) out.push({ label: word("UI/Contracts/ContractsWindow/FromSameConstellation", "From Same Constellation"), run: ask({ location: start.constellation }) });
    if (start?.region) out.push({ label: word("UI/Contracts/ContractsWindow/FromSameRegion", "From Same Region"), run: ask({ location: start.region }) });
    if (courier) {
      const end = relatedPlaces[c.endSolarSystemID];
      out.push(null);
      out.push({ label: word("UI/Contracts/ContractsWindow/ToSameSolarSystem", "To Same Solar System"),
        run: ask({ endLocation: { id: c.endSolarSystemID, name: resolvedName($names.resolved, "system", c.endSolarSystemID, String(c.endSolarSystemID)) } }) });
      if (end?.constellation) out.push({ label: word("UI/Contracts/ContractsWindow/ToSameConstellation", "To Same Constellation"), run: ask({ endLocation: end.constellation }) });
      if (end?.region) out.push({ label: word("UI/Contracts/ContractsWindow/ToSameRegion", "To Same Region"), run: ask({ endLocation: end.region }) });
    }
    return out;
  }
  async function selectHistory(contractID: number): Promise<void> {
    store.apply({ type: "contracts/detail-error", message: null });
    await run(() => flow.openContract(contractID));
    // Init: a contract GetContract no longer finds is taken out of the history and the window closed.
    if (store.contracts.get().detailError || store.contracts.get().detail?.contract.contractID !== contractID) {
      historyRemove(contractID);
      flow.closeContract();
    }
  }
  function itemName(typeID: number): string {
    return resolvedName($names.resolved, "type", typeID, "an unnamed item");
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

  /** The headings a contract row's menu gives its stations (contractentry.py 76 to 81). */
  const PICK_UP_HEADING = { label: "UI/Contracts/ContractEntry/PickupStation", own: "Collect from" } as const;
  const DROP_OFF_HEADING = { label: "UI/Contracts/ContractEntry/DropOffStation", own: "Deliver to" } as const;

  const mineRows = $derived(
    mineView === "assigned"
      ? $contracts.assigned
      : mineView === "outstanding"
        ? $contracts.outstanding
        : mineView === "accepted"
          ? $contracts.accepted
          : $contracts.expired,
  );

  const mineCount = $derived(
    $contracts.assigned.length +
      $contracts.outstanding.length +
      $contracts.accepted.length +
      $contracts.expired.length,
  );

  /** The contract currently open in full, or null when the pane is closed. */
  const openContractRow = $derived($contracts.detail?.contract ?? null);

  /**
   * Can the open contract be taken on? As contractsDetailsWnd decides it: Accept is among its buttons (outstanding,
   * unexpired, and not the pilot's own unless it is assigned to the pilot - contractDetailsButtons), wherever the
   * contract was opened from (the board, a search, a link, the history). The server guards this too.
   */

  /**
   * The details window's buttons (contractsDetailsWnd.py Init's AddButton calls by status and party, Close last), in the
   * ButtonGroup [data-contract-buttons]. Accept runs the client's accept questions while the contract is in the board or
   * offered-to-you list (the page's own accept flow holds the id); Close closes the details. The others are drawn and not
   * yet wired (disabled). isContractMgr is session.corprole & corpRoleContractManager (72057594037927936).
   */
  const CONTRACT_BUTTON_WORDS = [...Object.values(CONTRACT_BUTTON_LABELS).map((entry) => entry.label), "UI/Contracts/ContractsService/ConfirmFailLoseCollateral"];
  $effect(() => { flow.requestWords(CONTRACT_BUTTON_WORDS); });
  let buttonClock = $state(Date.now());
  $effect(() => { const timer = setInterval(() => { buttonClock = Date.now(); }, 30_000); return () => clearInterval(timer); });
  // The window reads the clock as it draws (contractsDetailsWnd.Init): a contract read again is judged at that moment.
  $effect(() => { void $contracts.detail; buttonClock = Date.now(); });
  const detailButtons = $derived.by((): ContractButton[] => {
    const detail = $contracts.detail;
    if (!detail) return [];
    const online = $station.online;
    return contractDetailsButtons(detail.contract, detail.bids ?? [], {
      charID: online?.characterID ?? -1,
      corpID: online?.corporationID ?? -1,
      allianceID: online?.allianceID ?? null,
      isContractMgr: (BigInt(online?.corpRole ?? "0") & 72057594037927936n) === 72057594037927936n,
    }, wallclockFiletime(buttonClock));
  });
  const canAccept = $derived(openContractRow !== null && detailButtons.includes("accept"));
  const WIRED_BUTTONS: ReadonlySet<ContractButton> = new Set(["close", "delete", "reject", "complete", "fail", "getMoney", "getItems", "placeBid", "acceptForCorp"]);
  function pressContractButton(which: ContractButton): void {
    if (which === "close") flow.closeContract();
    else if (which === "accept") void acceptAsTheClientAsks();
    else if (which === "acceptForCorp") void acceptAsTheClientAsks(true);
    else if (which === "delete") void deleteAsTheClientAsks();
    else if (which === "reject") void rejectAsTheClientAsks();
    else if (which === "complete") void completeAsTheClientAsks();
    else if (which === "fail") void failAsTheClientAsks();
    else if (which === "getMoney" || which === "getItems") void claimAuction(which === "getMoney");
    else if (which === "placeBid") void (async () => { if (await checkEndpointAccess($contracts.detail?.contract.startStationID)) openBidForm(); })();
  }
  /**
   * contracts.ContractsSvc.CompleteContract: ConConfirmComplete (no values) YESNO with Yes suppressible; on Yes
   * CompleteContract(contractID, conStatusFinished), then ConCourierContractDelivered whatever it answered - but not after
   * a refusal: the UserError is raised before it (contracts.py 483 to 490) -, and the window read again.
   */
  async function completeAsTheClientAsks(): Promise<void> {
    const detail = $contracts.detail;
    if (!detail || detail.contract.contractID <= 0) return;
    const contractID = detail.contract.contractID;
    if (!(await flow.askClientDialogWith("ConConfirmComplete", {}, "Complete this contract?", true).catch(() => false))) return;
    let done = false, answered = false;
    await run(async () => { done = await flow.endContract(contractID, 4); answered = true; });
    if (answered) flow.sayDialog("ConCourierContractDelivered", null, "The contract has been delivered.");
    if (answered && !done && !error) error = "The contract was not completed.";
  }
  /**
   * contracts.ContractsSvc.FailContract: for the acceptor (the pilot or its corporation) ConConfirmFailContractAcceptor
   * with collateral (ConfirmFailLoseCollateral of the collateral, FmtISKWithDescription); for the issuer
   * ConConfirmFailContractIssuerOverdue with timeoverdue (how long past dateAccepted + numDays days) while in progress and
   * overdue, else ConConfirmFailContractIssuerFinishedAcceptor, each with acceptor (the acceptor's owner name);
   * contractname (GetContractTitle) in every one; YESNO, not suppressible; then CompleteContract(contractID, conStatusFailed).
   */
  /**
   * contracts.ContractsSvc.PlaceBid's bid window (uix.HybridWnd 'biddingOnContract', title BiddingOnContract, OK / Cancel,
   * minW 340): BiddingOnName (contractName), StartingBid (FmtISKWithDescription price), BuyoutPrice (the collateral, or
   * NoBuyoutPrice), CurrentBid (the first bid's amount, else 0), YourBid (floatonly 0 to maxBid, set to minBid) and, where
   * there is a buyout, the Buyout checkbox (PlaceBidBuyoutCallback: the edit disabled at the buyout, else back to its
   * minimum). minBid = int(max(price, b)) where b = currentBid + max(int(0.1 x price), 1000), capped at the collateral; maxBid
   * the collateral, else MAX_AMOUNT. CheckEndpointAccess of the start is asked first (pressContractButton). Not here: the
   * PlaceBidForCorp checkbox (the page is not told the corp roles).
   */
  const BID_WORDS = ["UI/Contracts/ContractsService/BiddingOnName", "UI/Contracts/ContractsWindow/StartingBid", "UI/Contracts/ContractsWindow/BuyoutPrice",
    "UI/Contracts/ContractsWindow/CurrentBid", "UI/Contracts/ContractsWindow/YourBid", "UI/Contracts/ContractsWindow/Buyout",
    "UI/Contracts/ContractsWindow/BiddingOnContract", "UI/Contracts/ContractEntry/NoBuyoutPrice", "UI/Generic/OK", "UI/Generic/Cancel"];
  $effect(() => { flow.requestWords(BID_WORDS); });
  let bidForm = $state<{ contractID: number; price: number; collateral: number; currentBid: number; minBid: number; maxBid: number; bid: string; buyout: boolean } | null>(null);
  function openBidForm(): void {
    const detail = $contracts.detail;
    if (!detail || detail.contract.contractID <= 0) return;
    const c = detail.contract;
    const price = Number(c.price ?? 0), collateral = Number(c.collateral ?? 0);
    const currentBid = detail.bids && detail.bids.length > 0 ? Number(detail.bids[0].amount) : 0;
    let b = currentBid + Math.max(Math.trunc(0.1 * price), 1000);
    let maxBid = 10_000_000_000_000;
    if (collateral > 0) { b = Math.min(b, collateral); maxBid = collateral; }
    const minBid = Math.trunc(Math.max(price, b));
    bidForm = { contractID: c.contractID, price, collateral, currentBid, minBid, maxBid, bid: String(minBid), buyout: false };
  }
  function toggleBuyout(on: boolean): void {
    if (!bidForm) return;
    const f = bidForm;
    const minBid = Math.trunc(Math.max(f.price, Math.min(f.currentBid + 0.1 * f.price + 0.1, f.collateral)));
    bidForm = { ...f, buyout: on, bid: String(on ? f.collateral : minBid) };
  }
  /**
   * The bid window's OK -> DoPlaceBid: ConConfirmPlaceBid (youoryourcorp UI/Common/You, contractname, amount
   * FmtISKWithDescription, itemsget ConfirmItemsGet of the crate's items) YESNO with Yes suppressible, then PlaceBid; a
   * ConBidTooLow refusal is shown and the bid window opened again, as PlaceBid(contractID, force=True) does.
   */
  async function submitBid(): Promise<void> {
    const f = bidForm;
    const detail = $contracts.detail;
    if (!f || !detail) return;
    let bid = Math.trunc(Number(f.bid));
    if (!Number.isFinite(bid) || bid < 0 || bid > f.maxBid) return;
    if (f.buyout) bid = f.collateral;
    bidForm = null;
    const c = detail.contract;
    const line = (item: ContractItemRow) => `<t>${Math.max(1, item.quantity).toLocaleString("en-US")} x ${itemName(item.typeID)}.<br>`;
    const gets = detail.items.filter((item) => item.inCrate).map(line).join("");
    const values = {
      youoryourcorp: listWord("UI/Common/You", "you"),
      contractname: contractTitle(c, detail.items, titleWord),
      amount: iskWithDescription(String(bid)),
      itemsget: gets ? listWord("UI/Contracts/ContractsService/ConfirmItemsGet", gets, { items: gets }) : "",
    };
    if (!(await flow.askClientDialogWith("ConConfirmPlaceBid", values, "Place this bid?", true).catch(() => false))) return;
    let tooLow = false;
    await run(async () => {
      try {
        if (!(await flow.placeBid(c.contractID, bid, false))) throw new Error("The bid was not placed.");
      } catch (cause) {
        tooLow = String(cause instanceof Error ? cause.message : cause).includes("ConBidTooLow");
        throw cause;
      }
    });
    if (tooLow) openBidForm();
  }
  /** contractsDetailsWnd GetMoney / GetItems: FinishAuction(contractID, isIssuer) with no question, then Init. */
  async function claimAuction(isIssuer: boolean): Promise<void> {
    const contractID = $contracts.detail?.contract.contractID ?? 0;
    if (contractID <= 0) return;
    await run(async () => { if (!(await flow.finishAuction(contractID, isIssuer))) throw new Error("The auction was not settled."); });
  }
  async function failAsTheClientAsks(): Promise<void> {
    const detail = $contracts.detail;
    if (!detail || detail.contract.contractID <= 0) return;
    const c = detail.contract;
    const online = $station.online;
    const values: Record<string, string | number> = { contractname: contractTitle(c, detail.items, titleWord) };
    let dialog: string;
    if (c.acceptorID === online?.characterID || c.acceptorID === online?.corporationID) {
      dialog = "ConConfirmFailContractAcceptor";
      values.collateral = listWord("UI/Contracts/ContractsService/ConfirmFailLoseCollateral", iskWithDescription(c.collateral), { numISK: iskWithDescription(c.collateral) });
    } else {
      const overdueFt = (c.dateAccepted ?? 0n) + 864_000_000_000n * BigInt(c.numDays);
      const nowFt = wallclockFiletime();
      if (nowFt > overdueFt && c.status === 1) {
        dialog = "ConConfirmFailContractIssuerOverdue";
        values.timeoverdue = spanText(Number((nowFt - overdueFt) / 10000n));
      } else {
        dialog = "ConConfirmFailContractIssuerFinishedAcceptor";
      }
      if (c.acceptorID) {
        flow.requestNames([{ kind: "owner", id: c.acceptorID }]);
        await new Promise((done) => setTimeout(done, 300));
      }
      values.acceptor = c.acceptorID ? ownerName(c.acceptorID) : "";
    }
    if (!(await flow.askClientDialogWith(dialog, values, "Fail this contract?").catch(() => false))) return;
    await run(async () => { if (!(await flow.endContract(c.contractID, 7))) throw new Error("The contract was not failed."); });
  }
  /**
   * contracts.ContractsSvc.RejectContract: ConConfirmRejectContract where the contract is assigned to the pilot,
   * ...RejectContractCorp to its corporation, ...RejectContractAlliance to its alliance, else UserError ConNotYourContract;
   * contractname (GetContractTitle) and issuer (the issuer's name, its corporation's for a corp contract), YESNO with Yes
   * suppressible; then CompleteContract(contractID, conStatusRejected) and the window read again.
   */
  async function rejectAsTheClientAsks(): Promise<void> {
    const detail = $contracts.detail;
    if (!detail || detail.contract.contractID <= 0) return;
    const c = detail.contract;
    const online = $station.online;
    const dialog = c.assigneeID === online?.characterID ? "ConConfirmRejectContract"
      : c.assigneeID === online?.corporationID ? "ConConfirmRejectContractCorp"
      : online?.allianceID && c.assigneeID === online.allianceID ? "ConConfirmRejectContractAlliance" : null;
    if (!dialog) {
      flow.sayDialog("ConNotYourContract", null, "This contract is not yours to reject.");
      return;
    }
    const issuerID = c.forCorp ? c.issuerCorpID : c.issuerID;
    flow.requestNames([{ kind: "owner", id: issuerID }]);
    await new Promise((done) => setTimeout(done, 300));
    const values = { contractname: contractTitle(c, detail.items, titleWord), issuer: ownerName(issuerID) };
    if (!(await flow.askClientDialogWith(dialog, values, "Reject this contract?", true).catch(() => false))) return;
    await run(async () => { if (!(await flow.endContract(c.contractID, 6))) throw new Error("The contract was not rejected."); });
  }
  /**
   * contracts.ContractsSvc.DeleteContract: an unexpired contract that is not rejected asks ConConfirmDeleteContract
   * (contractname, GetContractTitle) YESNO first, and is left on No; then contractProxy.DeleteContract and the window closed.
   */
  async function deleteAsTheClientAsks(): Promise<void> {
    const detail = $contracts.detail;
    if (!detail || detail.contract.contractID <= 0) return;
    const c = detail.contract;
    if ((c.dateExpired ?? -1n) >= wallclockFiletime() && c.status !== 6) {
      const values = { contractname: contractTitle(c, detail.items, titleWord) };
      if (!(await flow.askClientDialogWith("ConConfirmDeleteContract", values, "Are you sure you want to delete this contract?").catch(() => false))) return;
    }
    // contracts.DeleteContract answers True once the call returns (447 to 451: OnDeleteContracts only for a deletion), so
    // contractsDetailsWnd.Delete closes the window either way; a refusal (UserError) leaves it open.
    let answered = false;
    await run(async () => { await flow.deleteContract(c.contractID); answered = true; });
    if (answered && $contracts.detail?.contract.contractID === c.contractID) flow.closeContract();
  }

  /** True while THIS contract's accept is in flight. */
  const acceptingOpen = $derived(
    openContractRow !== null && $contracts.accepting === openContractRow.contractID,
  );

  const justAccepted = $derived(
    openContractRow !== null && $contracts.acceptedContractID === openContractRow.contractID,
  );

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

  function open(contractID: number): void {
    confirmingAccept = false;
    void run(() => flow.openContract(contractID));
  }

  /**
   * Take on the contract that is OPEN. It reads the id back off the store
   * rather than closing over one, so the click can never fire against a
   * contract other than the one whose terms are on screen.
   */
  function acceptOpenContract(forCorp = false): void {
    const contractID = $contracts.detail?.contract.contractID ?? 0;
    if (contractID <= 0) {
      return;
    }
    confirmingAccept = false;
    void run(() => flow.acceptContract(contractID, forCorp));
  }

  /**
   * The details window's Accept (contractsDetailsWnd AddButton BAccept: UI/Contracts/ContractsWindow/Accept) ->
   * contracts.ContractsSvc.AcceptContract(contractID, forCorp=False): for an item exchange ConConfirmAcceptItemExchange
   * (ConConfirmAcceptItemExchangeGift where nothing is handed over, no reward, and something is asked or paid) with
   * youoryourcorp (UI/Common/You), contractname (GetContractTitle), itemsget (ConfirmItemsGet of '<t>' + each handed-over
   * type and quantity + '.<br>'), itemspay (ConfirmAcceptItemsPay of the asked ones) and payorgetmoney (ConfirmAcceptPayMoney
   * of the price, else ConfirmAcceptGetMoney of the reward, FmtISKWithDescription); for a courier ConConfirmAcceptCourier
   * with numdays, destination, volume and collateral (YouWillHaveToProvideCollateralAmount, where there is some); asked
   * YESNO, accepted only on Yes. (Not asked here: ConConfirmNotReachable past 1000 jumps, ConNeedFreighter and
   * ConCourierDoesNotFit, nor CheckEndpointAccess.)
   */
  const ACCEPT_WORDS = ["UI/Contracts/ContractsService/StructureMayBeInaccessible", "UI/Common/Confirm", "UI/Contracts/ContractsWindow/Accept", "UI/Common/You", "UI/Contracts/ContractsService/ConfirmItemsGet",
    "UI/Contracts/ContractsService/ConfirmAcceptItemsPay", "UI/Contracts/ContractsService/ConfirmAcceptPayMoney",
    "UI/Contracts/ContractsService/ConfirmAcceptGetMoney", "UI/Contracts/ContractsService/YouWillHaveToProvideCollateralAmount",
    "UI/Contracts/ContractsService/YouOnBehalfOfYourCorp", "UI/Contracts/ContractsWindow/ConfirmAcceptCorpItems"];
  $effect(() => { flow.requestWords(ACCEPT_WORDS); });
  // svelte-ignore state_referenced_locally
  const inventoryState = store.inventory;
  // svelte-ignore state_referenced_locally
  const fittingState = store.fitting;
  /**
   * contracts.ContractsSvc.CheckEndpointAccess: a station passes; a structure the pilot is docked in passes; another
   * structure asks CustomQuestion (header UI/Common/Confirm, question ContractsService/StructureMayBeInaccessible with its
   * id and type) and passes only on Yes; an unknown place passes.
   */
  async function checkEndpointAccess(endpoint: number | null | undefined): Promise<boolean> {
    if (!endpoint || (endpoint >= 60_000_000 && endpoint < 64_000_000) || endpoint === hereStation) return true;
    const info = await flow.structureInfo(endpoint).catch(() => null);
    if (!info) return true;
    flow.requestNames([{ kind: "evelocation", id: endpoint }]);
    await new Promise((done) => setTimeout(done, 300));
    const question = listWord("UI/Contracts/ContractsService/StructureMayBeInaccessible", `${stationName(endpoint)} may be inaccessible to you.`, { structureID: endpoint, typeID: info.typeID ?? 0, linkinfo: "" });
    return await flow.askClientDialogWith("CustomQuestion", { header: listWord("UI/Common/Confirm", "Confirm"), question }, question).catch(() => false);
  }
  /** forCorp (Accept For Corp): youoryourcorp is YouOnBehalfOfYourCorp (the corporation's name, GetMyCorpAccountName's
   * wallet), ConfirmAcceptCorpItems follows the asked items, and AcceptContract(contractID, True). */
  async function acceptAsTheClientAsks(forCorp = false): Promise<void> {
    const detail = $contracts.detail;
    if (!detail || detail.contract.contractID <= 0) return;
    const c = detail.contract;
    const corpID = $station.online?.corporationID ?? 0;
    const wallet = forCorp ? await flow.corpAccountName().catch(() => "") : "";
    if (forCorp) flow.requestNames([{ kind: "owner", id: corpID }]);
    const values: Record<string, string | number> = {
      youoryourcorp: forCorp
        ? listWord("UI/Contracts/ContractsService/YouOnBehalfOfYourCorp", `${ownerName(corpID)} (${wallet})`, { corpName: ownerName(corpID), wallet })
        : listWord("UI/Common/You", "you"),
      contractname: contractTitle(c, detail.items, titleWord),
    };
    // CheckEndpointAccess of the start, then the end where it differs: a station passes; a structure the pilot is not docked
    // in asks CustomQuestion (header UI/Common/Confirm, question ContractsService/StructureMayBeInaccessible with its id and
    // type), the accept dropped on No.
    for (const endpoint of [c.startStationID, ...(c.endStationID && c.endStationID !== c.startStationID ? [c.endStationID] : [])]) {
      if (!(await checkEndpointAccess(endpoint))) return;
    }
    // AcceptContract's checks first: the farther of the start and end systems more than 1000 autopilot jumps away (no route
    // counts as unreachable) asks ConConfirmNotReachable; a courier over const_conCourierWarningVolume 20000 m³ asks
    // ConNeedFreighter (vol), one at most that over the ship's capacity ConCourierDoesNotFit (shipCapacity, packageVolume) -
    // each YESNO, the accept dropped on No. (CheckEndpointAccess's StructureMayBeInaccessible question is not asked.)
    const jumpsTo = (system: number): number | null | undefined => hereSystem === null || !system ? 0 : system === hereSystem ? 0 : $names.autopilotJumps[`${hereSystem}:${system}`];
    const far = [jumpsTo(c.startSolarSystemID), c.endSolarSystemID ? jumpsTo(c.endSolarSystemID) : 0];
    if (far.some((n) => n === null || (typeof n === "number" && n > 1000))) {
      if (!(await flow.askClientDialogWith("ConConfirmNotReachable", {}, "The contract's locations cannot be reached. Accept anyway?").catch(() => false))) return;
    }
    if (c.type === 3) {
      if (c.volume > 20000) {
        if (!(await flow.askClientDialogWith("ConNeedFreighter", { vol: c.volume }, "This package needs a freighter. Accept anyway?", true).catch(() => false))) return;
      } else {
        // godma.GetItem(shipid).GetCapacity().capacity: the ship's capacity attribute (38), else the cargo hold's as read.
        const shipCapacity = ($fittingState.shipAttributes?.[38] as number | undefined) ?? $inventoryState.cargo.capacity?.capacity ?? null;
        if (shipCapacity !== null && shipCapacity < c.volume) {
          if (!(await flow.askClientDialogWith("ConCourierDoesNotFit", { shipCapacity, packageVolume: c.volume }, "The package does not fit in your ship. Accept anyway?", true).catch(() => false))) return;
        }
      }
    }
    let dialog: string;
    if (c.type === 1) {
      dialog = "ConConfirmAcceptItemExchange";
      const line = (item: ContractItemRow) => `<t>${Math.max(1, item.quantity).toLocaleString("en-US")} x ${itemName(item.typeID)}.<br>`;
      const gets = detail.items.filter((item) => item.inCrate).map(line).join("");
      const pays = detail.items.filter((item) => !item.inCrate).map(line).join("");
      values.itemsget = gets ? listWord("UI/Contracts/ContractsService/ConfirmItemsGet", gets, { items: gets }) : "";
      values.itemspay = pays ? listWord("UI/Contracts/ContractsService/ConfirmAcceptItemsPay", pays, { items: pays }) : "";
      if (pays && forCorp) values.itemspay += listWord("UI/Contracts/ContractsWindow/ConfirmAcceptCorpItems", "");
      if (!gets && Number(c.reward ?? 0) === 0 && (pays || Number(c.price ?? 0) > 0)) dialog = "ConConfirmAcceptItemExchangeGift";
      values.payorgetmoney = Number(c.price ?? 0) > 0
        ? listWord("UI/Contracts/ContractsService/ConfirmAcceptPayMoney", iskWithDescription(c.price), { numISK: iskWithDescription(c.price) })
        : Number(c.reward ?? 0) > 0 ? listWord("UI/Contracts/ContractsService/ConfirmAcceptGetMoney", iskWithDescription(c.reward), { numISK: iskWithDescription(c.reward) }) : "";
    } else if (c.type === 3) {
      dialog = "ConConfirmAcceptCourier";
      values.numdays = c.numDays;
      values.destination = c.endStationID;
      values.volume = c.volume.toLocaleString("en-US");
      values.collateral = Number(c.collateral ?? 0) > 0
        ? listWord("UI/Contracts/ContractsService/YouWillHaveToProvideCollateralAmount", iskWithDescription(c.collateral), { numISK: iskWithDescription(c.collateral) }) : "";
    } else {
      return;
    }
    const yes = await flow.askClientDialogWith(dialog, values, `Accept ${values.contractname}?`).catch(() => false);
    if (yes) acceptOpenContract(forCorp);
  }

  onMount(() => {
    if (!detailsOnly) void run(() => flow.loadContracts(0));
  });
  // Another contract in the details (a link followed while the details are open): no acceptance left asking.
  $effect(() => {
    void $contracts.detail?.contract.contractID;
    untrack(() => { confirmingAccept = false; });
  });
</script>

<!-- Where a contract runs, in words: its station, and the drop-off where it has one. Each has its route entries under
     the heading the client's row menu gives it (contractentry.py 76 to 81): the pick-up where there is one, the
     drop-off where it is another station. -->
{#snippet routeCell(row: ContractRow, searched = false)}
  <td data-label="Route">
    {stationName(row.startStationID)}
    {#if row.startStationID > 0}<PlaceRouteMenu {store} {flow} placeID={row.startStationID} heading={PICK_UP_HEADING} />{/if}
    {#if row.endStationID > 0}
      → {stationName(row.endStationID)}
      {#if row.endStationID !== row.startStationID}<PlaceRouteMenu {store} {flow} placeID={row.endStationID} heading={DROP_OFF_HEADING} />{/if}
    {/if}
    {#if searched}
      {@const away = jumpsAway(row)}
      {@const length = routeLength(row)}
      {#if away || length}
        <!-- The search's jumps (how far off it starts) and route (how far it goes), the autopilot's way. -->
        <span class="contract-jumps">
          {#if away}<span class:contract-unreachable={away.unreachable}>{away.text}</span>{/if}
          {#if away && length} · {/if}
          {#if length}<span class:contract-unreachable={length.unreachable}>{length.text}</span>{/if}
        </span>
      {/if}
    {/if}
  </td>
{/snippet}

<!-- contractsDetailsWnd.ContractDetailsWindow's body: the open contract's details (moved into the play page's
     own details window). -->
{#snippet contractDetails()}
    <section class="bulk" use:detailsWindowBody>
      <h2 data-contract-header style="display: flex; align-items: center; gap: 6px">{#if detailHeader}<img src={detailHeader.icon} width="64" height="64" alt="" data-contract-icon draggable="true" ondragstart={dragDetailContract} />{detailHeader.text}{/if}
        <button type="button" data-contract-history title={listWord("UI/Common/History", "History")} style="margin-left: auto; padding: 0; border: 0; background: none; cursor: pointer; opacity: 0.8"
          onmouseenter={(event) => { (event.currentTarget as HTMLElement).style.opacity = "1"; }} onmouseleave={(event) => { (event.currentTarget as HTMLElement).style.opacity = "0.8"; }}
          onclick={(event) => openHistoryMenu(event)}><img src={HISTORY_ICON} width="24" height="24" alt="" /></button></h2>
      <div class="table-wrap overflow-x-auto">
        <table class="guests" data-contract-basic-info>
          <tbody>
            {#each basicInfo as row (row.key)}
              <tr data-basic-row={row.key}>
                <th>{row.label}</th>
                <td style:color={row.color} style:font-weight={row.bold ? "bold" : undefined}>{#if row.dot}<span data-basic-dot style:color={row.dot.color}>{row.dot.text}</span>{" "}{/if}{#if row.link}<button type="button" class="contract-link" style="padding: 0; border: 0; background: none; color: inherit; text-decoration: underline; cursor: pointer" onclick={row.link}>{row.value}</button>{:else}{row.value}{/if}{#each row.lines ?? [] as line, li (li)}<br />{#if typeof line === "string"}<span style="color: var(--text, inherit)">{line}</span>{:else}<span style:color={line.color ?? "var(--text, inherit)"}>{line.text}</span>{#if line.tail} - <span style:color={line.tail.color}>{line.tail.text}</span>{/if}{/if}{/each}</td>
              </tr>
            {/each}
            {#if $contracts.detail.contract.type !== 1 && $contracts.detail.contract.type !== 3 && $contracts.detail.contract.type !== 2}
            {#if $contracts.detail.contract.endStationID > 0}
              <tr>
                <th>Deliver to</th>
                <td>
                  {stationName($contracts.detail.contract.endStationID)}
                  in {systemName($contracts.detail.endSolarSystemID)}
                </td>
              </tr>
            {/if}
            <tr>
              <th>Pays</th>
              <td class="num">{formatIsk($contracts.detail.contract.reward)}</td>
            </tr>
            <tr>
              <th>You must cover</th>
              <td class="num">{formatIsk($contracts.detail.contract.collateral)}</td>
            </tr>
            <tr>
              <th>Cargo size</th>
              <td class="num">{formatVolume($contracts.detail.contract.volume)}</td>
            </tr>
            <tr>
              <th>Time allowed</th>
              <td>
                {$contracts.detail.contract.numDays > 0
                  ? `${$contracts.detail.contract.numDays} days`
                  : "—"}
              </td>
            </tr>
            {/if}
            <!-- (the assignee and the acceptor are the basic info rows Availability and Contractor) -->
          </tbody>
        </table>
      </div>
      {#if auctionRows.length}
        <table class="guests" data-contract-auction>
          <tbody>
            {#each auctionRows as row (row.key)}
              <tr data-auction-row={row.key}><th>{row.label}</th><td style:color={row.color} style:font-weight={row.bold ? "bold" : undefined}>{#if row.link}<button type="button" style="padding: 0; border: 0; background: none; color: inherit; text-decoration: underline; cursor: pointer" onclick={row.link}>{row.value}</button>{:else}{row.value}{/if}{#if row.tail}{" "}<span data-auction-tail>{row.tail}</span>{/if}</td></tr>
            {/each}
          </tbody>
        </table>
      {/if}
      {#if courierRows.length}
        <table class="guests" data-contract-courier>
          <tbody>
            {#each courierRows as row (row.key)}
              <tr data-courier-row={row.key}><th>{row.label}</th><td style:color={row.color} style:font-weight={row.bold ? "bold" : undefined}>{#if row.dot}<span data-basic-dot style:color={row.dot.color}>{row.dot.text}</span>{" "}{/if}{row.value}{#each row.lines ?? [] as line, li (li)}<br />{#if typeof line === "string"}<span>{line}</span>{:else}<span data-courier-inaccessible style:color={line.color}>{line.text}</span>{/if}{/each}</td></tr>
            {/each}
          </tbody>
        </table>
      {/if}
      {#if loanRows.length}
        <table class="guests" data-contract-loan>
          <tbody>
            {#each loanRows as row (row.key)}
              <tr data-loan-row={row.key}><th>{row.label}</th><td style:color={row.color} style:font-weight={row.bold ? "bold" : undefined}>{row.value}</td></tr>
            {/each}
          </tbody>
        </table>
      {/if}
      {#if exchangeMoney.length}
        <table class="guests" data-contract-money>
          <tbody>
            {#each exchangeMoney as row (row.key)}
              <tr data-money-row={row.key}><th>{row.label}</th><td style:color={row.color} style="font-weight: bold">{row.value}</td></tr>
            {/each}
          </tbody>
        </table>
      {/if}

      {#if $contracts.detail.contract.description}
        <p class="note">{$contracts.detail.contract.description}</p>
      {/if}

      {#if itemLists.length > 0}
        {#each itemLists as list (list.inCrate)}
          <h3 data-contract-list={list.inCrate ? "get" : "pay"} style:color={list.color}>{list.title}</h3>
          {#if list.items.length === 1 && !list.forceList}
            {@const item = list.items[0]!}
            <div class="contract-single" role="group" data-contract-item={item.typeID} data-contract-single style="display: flex; gap: 8px; align-items: flex-start" oncontextmenu={(e) => void openItemMenu(e, item)}>
              {#if contractItemStyle(item.typeID, item.copy === true)}<BlueprintIcon typeID={item.typeID} name={itemName(item.typeID)} size="lg" style={contractItemStyle(item.typeID, item.copy === true) ?? "original"} />{:else}<TypeIcon typeID={item.typeID} name={itemName(item.typeID)} size="lg" />{/if}
              <div>
                <p class="contract-caption"><b>{listWord("UI/Contracts/ContractsService/NameXQuantity", `${itemName(item.typeID)} x ${Math.max(1, item.quantity).toLocaleString("en-US")}`, { typeID: item.typeID, quantity: Math.max(1, item.quantity).toLocaleString("en-US") })}</b><button type="button" class="contract-info" data-contract-info aria-label={listWord("UI/Commands/ShowInfo", "Show Info")} style="margin-left: 8px; padding: 0; border: 0; background: none; cursor: pointer; vertical-align: middle" onclick={() => showInfo(item.copy ? { kind: "type", typeID: item.typeID, blueprintCopy: true } : { kind: "type", typeID: item.typeID })}><img src={CONTRACT_INFO_ICON} width="16" height="16" alt="" /></button></p>
                {#if corpseName(item)}<p data-contract-corpse>{corpseName(item)}</p>{/if}
                <p>{listWord("UI/Contracts/ContractEntry/CategoryAndGroup", `${categoryNameOf(item.typeID)} / ${groupNameOf(item.typeID)}`, { categoryName: categoryNameOf(item.typeID), groupName: groupNameOf(item.typeID) })}</p>
                <p data-contract-details>{#if damageText(item)}<span data-contract-damage style="color: rgb(255, 68, 68)">{damageText(item)}</span>{" "}{/if}{itemDetails(item, contractFinished)}</p>
              </div>
            </div>
          {:else}
            <div class="table-wrap overflow-x-auto" data-contract-fixed={list.fixedSize ? "" : undefined} style:height={list.fixedSize ? "100px" : undefined} style:overflow-y={list.fixedSize ? "auto" : undefined}>
              <table class="guests reflow">
                <thead>
                  <tr>
                    <th>{listWord("UI/Contracts/ContractsWindow/Name", "Name")}</th>
                    <th class="num">{listWord("UI/Inventory/ItemQuantityShort", "Qty")}</th>
                    <th>{listWord("UI/Common/Type", "Type")}</th>
                    {#if !list.forceList}<th>{listWord("UI/Common/Category", "Category")}</th><th>{listWord("UI/Common/Details", "Details")}</th>{/if}
                  </tr>
                </thead>
                <tbody>
                  {#each list.rows as { item, sublevel }, index (`${item.typeID}-${index}`)}
                    <tr oncontextmenu={(e) => void openItemMenu(e, item)} data-contract-sublevel={sublevel} title={corpseName(item) || undefined}>
                      <td><span class="contract-item" style="display: inline-flex; align-items: center; gap: 6px" style:padding-left={sublevel ? `${16 * sublevel}px` : undefined} data-contract-item={item.typeID}>{#if contractItemStyle(item.typeID, item.copy === true)}<BlueprintIcon typeID={item.typeID} name={itemName(item.typeID)} style={contractItemStyle(item.typeID, item.copy === true) ?? "original"} />{:else}<TypeIcon typeID={item.typeID} name={itemName(item.typeID)} />{/if}{itemName(item.typeID)}</span></td>
                      <td class="num">{Math.max(1, item.quantity).toLocaleString("en-US")}</td>
                      <td>{groupNameOf(item.typeID)}</td>
                      {#if !list.forceList}<td>{categoryNameOf(item.typeID)}</td><td data-contract-details>{itemDetails(item, contractFinished)}{#if damageText(item)}{" "}<span data-contract-damage style="color: rgb(255, 68, 68)">{damageText(item)}</span>{/if}</td>{/if}
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}
        {/each}
      {:else}
        <p class="note">This contract lists no items.</p>
      {/if}

      {#if loanNote}
        <div data-contract-loan-note style="margin-top: 6px">
          <h4 style="color: #ff4444; margin: 0 0 4px">{loanNote.head}</h4>
          <p>{loanNote.lines[0]}<br />{loanNote.lines[1]}</p>
          <p>{loanNote.lines[2]}</p>
          <p>{loanNote.lines[3]}</p>
        </div>
      {/if}

      {#if $contracts.acceptError}
        <!-- The SERVER'S words. A refusal here is specific and actionable —
             not enough ISK, no room for the cargo, someone got there first —
             and rewording it would throw that away. -->
        <p class="error">{$contracts.acceptError}</p>
      {/if}

      {#if justAccepted}
        <p class="note">
          You have taken this on. It is now in <strong>Taken on</strong> under
          Yours.
        </p>
      {/if}

      {#if canAccept && !justAccepted}
        {#if !confirmingAccept}
          <!-- Accept is in the details window's button group below. -->
        {:else}
          <!-- The whole point of the second step: what changes hands, in one
               place, before anything moves. -->
          <div class="table-wrap overflow-x-auto">
            <table class="guests">
              <tbody>
                <tr>
                  <th>You are paid</th>
                  <td class="num">{formatIsk($contracts.detail.contract.reward)}</td>
                </tr>
                <tr>
                  <th>You must cover</th>
                  <td class="num">{formatIsk($contracts.detail.contract.collateral)}</td>
                </tr>
                {#if $contracts.detail.contract.type === CONTRACT_TYPE_ITEM_EXCHANGE}
                  <tr>
                    <th>You pay</th>
                    <td class="num">{formatIsk($contracts.detail.contract.price)}</td>
                  </tr>
                {/if}
                <tr>
                  <th>Collect from</th>
                  <td>{stationName($contracts.detail.contract.startStationID)}</td>
                </tr>
                {#if $contracts.detail.contract.endStationID > 0}
                  <tr>
                    <th>Deliver to</th>
                    <td>{stationName($contracts.detail.contract.endStationID)}</td>
                  </tr>
                  <tr>
                    <th>Time allowed</th>
                    <td>
                      {$contracts.detail.contract.numDays > 0
                        ? `${$contracts.detail.contract.numDays} days`
                        : "—"}
                    </td>
                  </tr>
                {/if}
              </tbody>
            </table>
          </div>
          <p class="note">
            Taking this on moves ISK and items straight away and
            <strong>cannot be undone</strong>. The collateral is held until the
            job is finished, and you lose it if it is not.
          </p>
          <p class="controls">
            <button
              type="button"
              class="danger"
              disabled={busy || acceptingOpen}
              onclick={() => acceptOpenContract()}
            >
              {acceptingOpen ? "Taking it on…" : "Yes, take this contract on"}
            </button>
            <button
              type="button"
              class="minor"
              disabled={busy || acceptingOpen}
              onclick={() => (confirmingAccept = false)}
            >
              Never mind
            </button>
          </p>
        {/if}
      {/if}

      <p class="controls" data-contract-buttons>
        {#each detailButtons as which (which)}
          <button
            type="button"
            class={which === "close" ? "minor" : undefined}
            data-contract-button={which}
            data-contract-accept={which === "accept" ? "" : undefined}
            style="min-width: 84px"
            disabled={which === "accept" ? busy || acceptingOpen || !canAccept || justAccepted : WIRED_BUTTONS.has(which) ? busy : true}
            title={which === "accept" || WIRED_BUTTONS.has(which) ? undefined : "Not yet available here"}
            onclick={() => pressContractButton(which)}
          >
            {listWord(CONTRACT_BUTTON_LABELS[which].label, CONTRACT_BUTTON_LABELS[which].own)}
          </button>
        {/each}
      </p>
      {#if bidForm}
        {@const f = bidForm}
        <div data-contract-bid-form style="position: fixed; inset: 0; z-index: 50; display: flex; align-items: center; justify-content: center; background: rgba(0, 0, 0, 0.4)">
          <div role="dialog" aria-label={listWord("UI/Contracts/ContractsWindow/BiddingOnContract", "Bidding on Contract")} style="min-width: 340px; display: flex; flex-direction: column; gap: 6px; padding: 8px; background: #1b1d21; border: 1px solid rgba(255, 255, 255, 0.15)">
            <header style="display: flex; align-items: center; gap: 6px; font-weight: bold"><img src={clientTexture("res:/ui/Texture/WindowIcons/wallet.png")} alt="" width="32" height="32" />{listWord("UI/Contracts/ContractsWindow/BiddingOnContract", "Bidding on Contract")}</header>
            <div data-bid-row="name">{listWord("UI/Contracts/ContractsService/BiddingOnName", "", { contractName: contractTitle($contracts.detail.contract, $contracts.detail.items, titleWord) })}</div>
            <div data-bid-row="starting"><strong>{listWord("UI/Contracts/ContractsWindow/StartingBid", "Starting Bid")}</strong><br />{iskWithDescription(String(f.price))}</div>
            <div data-bid-row="buyout"><strong>{listWord("UI/Contracts/ContractsWindow/BuyoutPrice", "Buyout Price")}</strong><br />{f.collateral > 0 ? iskWithDescription(String(f.collateral)) : listWord("UI/Contracts/ContractEntry/NoBuyoutPrice", "(no buyout price)")}</div>
            <div data-bid-row="current"><strong>{listWord("UI/Contracts/ContractsWindow/CurrentBid", "Current Bid")}</strong><br />{iskWithDescription(String(f.currentBid))}</div>
            <label style="display: flex; align-items: center; gap: 6px"><span style="width: 100px">{listWord("UI/Contracts/ContractsWindow/YourBid", "Your Bid")}</span>
              <input data-bid-input type="number" min="0" max={f.maxBid} value={f.bid} disabled={f.buyout} oninput={(event) => { if (bidForm) bidForm = { ...bidForm, bid: (event.currentTarget as HTMLInputElement).value }; }} /></label>
            {#if f.collateral > 0}
              <label style="display: flex; align-items: center; gap: 6px"><input data-bid-buyout type="checkbox" checked={f.buyout} onchange={(event) => toggleBuyout((event.currentTarget as HTMLInputElement).checked)} />{listWord("UI/Contracts/ContractsWindow/Buyout", "Buyout")}</label>
            {/if}
            <footer style="display: flex; justify-content: flex-end; gap: 6px">
              <button type="button" data-bid-ok onclick={() => void submitBid()}>{listWord("UI/Generic/OK", "OK")}</button>
              <button type="button" data-bid-cancel onclick={() => { bidForm = null; }}>{listWord("UI/Generic/Cancel", "Cancel")}</button>
            </footer>
          </div>
        </div>
      {/if}
    </section>
{/snippet}

{#snippet ignoreListBox()}
  {#if ignoreListOpen}
    <div data-contract-ignore-list style="position: fixed; inset: 0; z-index: 50; display: flex; align-items: center; justify-content: center; background: rgba(0, 0, 0, 0.4)">
      <div role="dialog" aria-label={titleWord("UI/Contracts/ContractsWindow/IgnoreList") || "Ignore List"} style="min-width: 200px; min-height: 200px; display: flex; flex-direction: column; gap: 6px; padding: 8px; background: #1b1d21; border: 1px solid rgba(255, 255, 255, 0.15)">
        <header style="font-weight: bold">{titleWord("UI/Contracts/ContractsWindow/IgnoreList") || "Ignore List"}</header>
        <p data-ignore-header style="margin: 0; text-align: center">{titleWord("UI/Contracts/ContractsWindow/IgnoreHeader")}</p>
        <ul style="flex: 1; margin: 0; padding: 0; list-style: none; overflow-y: auto; border: 1px solid rgba(255, 255, 255, 0.1)">
          {#each ignoreList as ownerID (ownerID)}
            <li data-ignore-owner={ownerID} draggable="true" ondragstart={(event) => dragIgnored(event, ownerID)} oncontextmenu={(event) => openIgnoreMenu(event, ownerID)}
              ondblclick={() => { if (ignoreMenuFor === ownerID) ignoreMenuFor = null; removeIgnore(ownerID); }} style="display: flex; align-items: center; gap: 6px; padding: 2px 4px; cursor: default"><OwnerPicture name={ownerName(ownerID)} urls={ignoredPictures(ownerID)} size={32} />{ownerName(ownerID)}</li>
          {:else}
            <li data-ignore-none style="padding: 8px; text-align: center; opacity: 0.6">{titleWord("UI/Contracts/ContractEntry/NoIgnored") || "You are not ignoring anyone"}</li>
          {/each}
        </ul>
        <!-- Kept mounted, as the member lists keep it: it closes itself (onDone) as it first runs. -->
        <div data-ignore-menu={ignoreMenuFor ?? ""}>
          <MemberUserActions {store} {flow} ownerIDs={ignoreMenuFor !== null ? [ignoreMenuFor] : []} active={ignoreMenuFor !== null} onDone={() => { ignoreMenuFor = null; }} />
        </div>
        <footer style="display: flex; justify-content: center">
          <button type="button" data-ignore-close style="min-width: 81px" onclick={() => { ignoreListOpen = false; ignoreMenuFor = null; }}>{titleWord("UI/Generic/Close") || "Close"}</button>
        </footer>
      </div>
    </div>
  {/if}
{/snippet}

{#if detailsOnly}
  {#if $contracts.detail !== null}
    {@render contractDetails()}
  {/if}
  {@render ignoreListBox()}
{:else}
<section class="panel">
  <!-- The play window's caption is the window's own (Tooltips/Neocom/Contracts); ContractsWindow draws no heading and no
       Refresh in its body - each tab reads again as contractsWnd.Load does. -->
  {#if !retail}
  <header class="panel-head">
    <h2 class="panel-title">Contracts</h2>
    <p class="controls">
      <button type="button" class="primary" disabled={busy} onclick={() => void run(() => flow.loadContracts(0))}>
        Refresh
      </button>
    </p>
  </header>
  {/if}

  {#if error}
    <p class="error">{error}</p>
  {/if}

  {#if !retail && $contracts.summary && ($contracts.summary.needsAttention > 0 || $contracts.summary.inProgress > 0 || $contracts.summary.assignedToMe > 0)}
    <p class="note">
      {#if $contracts.summary.needsAttention > 0}
        {$contracts.summary.needsAttention} need your attention.
      {/if}
      {#if $contracts.summary.inProgress > 0}
        {$contracts.summary.inProgress} in progress.
      {/if}
      {#if $contracts.summary.assignedToMe > 0}
        {$contracts.summary.assignedToMe} waiting for you.
      {/if}
    </p>
  {/if}

  {#if retail}
  <nav class="tabs con-tabs">
    <button type="button" class:active={tab === "board"} onclick={() => (chosenTab = "board")}>{titleWord("Tooltips/Neocom/Contracts") || "Contracts"}</button>
    <button type="button" class:active={tab === "mine"} onclick={() => (chosenTab = "mine")}>{titleWord("UI/Contracts/ContractsWindow/MyContracts") || "My Contracts"}</button>
    <button type="button" data-ui-pointer={CONTRACT_POINTERS.search} class:active={tab === "search"} onclick={() => (chosenTab = "search")}>{titleWord(SEARCH_WORDS.tab) || "Contract Search"}</button>
  </nav>
  {:else}
  <nav class="tabs">
    <button type="button" class:active={tab === "board"} onclick={() => (chosenTab = "board")}>
      Jobs on offer
    </button>
    <button type="button" class:active={tab === "search"} onclick={() => (chosenTab = "search")}>
      {titleWord(SEARCH_WORDS.tab) || "Contract search"}
    </button>
    <button type="button" class:active={tab === "mine"} onclick={() => (chosenTab = "mine")}>
      Yours{mineCount > 0 ? ` (${mineCount})` : ""}
    </button>
  </nav>
  {/if}

  {#if tab === "board" && retail}
    <!-- StartPagePanel: its caption (EveCaptionLarge MyStartPage, 14 in, 8 down) and its entries -->
    <div class="con-start">
      <h3 class="con-start-cap">{titleWord("UI/Contracts/ContractEntry/MyStartPage") || "My Start Page"}</h3>
      {#each startEntries as e (e.key)}
        <div class="con-start-entry" data-contract-start-entry={e.key}>
          <img alt="" src={startIconUrl(e.icon)} />
          {#if e.run}<button type="button" class="con-start-head" onclick={e.run}>{e.header}</button>{:else}<span class="con-start-head">{e.header}</span>{/if}
          {#if e.text}<p class="con-start-text">{e.text}</p>{/if}
          {#each e.links as link, i (i)}<p class="con-start-text">- <button type="button" class="con-start-link" onclick={link.run}>{link.label}</button></p>{/each}
        </div>
      {/each}
      {#if ignoreList.length > 0}
        <div class="con-start-entry small" data-contract-start-ignore={ignoreList.length}>
          <img alt="" src={CONTRACT_INFO_ICON} width="16" height="16" />
          <button type="button" class="con-start-head" onclick={openIgnoreList}>{titleWord("UI/Contracts/ContractsService/Ignoring", { numIssuers: ignoreList.length }) || `Ignoring ${ignoreList.length} issuers`}</button>
          <p class="con-start-text">{titleWord("UI/Contracts/ContractsService/IngoringDesc", { numIssuers: 1000 })}</p>
        </div>
      {/if}
      {#each $contractMessages as m, i (i)}
        {@const parts = messageParts(m)}
        <div class="con-start-entry small" data-contract-start-message={m.contract.contractID}>
          <img alt="" src={CONTRACT_INFO_ICON} width="16" height="16" />
          <p class="con-start-text">{parts.before}<button type="button" class="con-start-link" onclick={() => open(m.contract.contractID)}>{parts.title}</button>{parts.after}</p>
        </div>
      {/each}
      {#if openCreateContract}
        <p class="controls"><button type="button" data-contract-create style="min-width: 84px" onclick={() => openCreateContract?.()}>{titleWord("UI/Inventory/ItemActions/CreateContract") || "Create Contract"}</button></p>
      {/if}
    </div>
  {/if}
  {#if tab === "board"}
    {#if !$contracts.loaded}
      <p class="note">Looking for jobs…</p>
    {:else if $contracts.browseError}
      <!-- A FAILED browse. Deliberately worded differently from an empty one:
           "nothing was found" and "nothing could be looked up" are different
           facts and the player must be able to tell them apart. -->
      <p class="error">
        The job board could not be loaded just now, so there may be jobs you
        cannot see. Try again in a moment.
      </p>
    {:else if $contracts.worldHasNoContracts}
      <!-- ⚠ EXPECTED, NOT AN ERROR. Nobody has created a contract in this
           world yet, and there is no system that creates them automatically.
           Said plainly so the empty page reads as a fact, not a fault. -->
      <p class="note">
        There are no public delivery jobs in this world yet. Jobs appear here
        once a player creates one — nothing posts them automatically.
      </p>
    {:else}
      <div class="table-wrap overflow-x-auto">
        <table class="guests reflow">
          <thead>
            <tr>
              <th>Issued by</th>
              <th>Route</th>
              <th class="num">Pays</th>
              <th class="num">You must cover</th>
              <th class="num">Cargo</th>
              <th>Expires</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {#each $contracts.browse as row (row.contractID)}
              <tr data-contract-row={row.contractID} oncontextmenu={(e) => void openContractMenu(e, row)}>
                <td data-label="Issued by">{personName(row.issuerID)}</td>
                {@render routeCell(row, true)}
                <td class="num" data-label="Pays">{formatIsk(row.reward)}</td>
                <td class="num" data-label="You must cover">{formatIsk(row.collateral)}</td>
                <td class="num" data-label="Cargo">{formatVolume(row.volume)}</td>
                <td data-label="Expires">{dateText(row.dateExpired)}</td>
                <td data-label="">
                  <div class="row-actions">
                    <button type="button" disabled={busy} onclick={() => open(row.contractID)}>
                      See details
                    </button>
                  </div>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      {#if $contracts.numFound > $contracts.browse.length}
        <p class="note">
          Showing the first {$contracts.browse.length} of {$contracts.numFound} jobs.
        </p>
      {/if}
    {/if}
  {:else if tab === "search" && retail}
    <!-- ContractSearchPanel: the left column (DragResizeCont 200, 180 - 280; padded 8 at the right) - the Buy & Sell /
         Courier toggle, the item type field (UI/Wallet/WalletWindow/ItemType), the Search button at its foot; at the
         right the result scroll, item exchange's columns (Contract, Location, Price, Jumps, Time Left, Issuer, Created),
         and the found line (labelNumberContractsFound; NoSearch before one). -->
    <div class="con-search">
      <form class="con-search-left" style:flex-basis={`${searchLeftWidth}px`} style:background="rgba(255, 255, 255, 0.05)" onsubmit={(event) => {
        event.preventDefault();
        // DoSearch reads the drop-off as it stands (fltDropOffID while the field has a name) and parses nothing; only the
        // field's own Return (OnDropOffReturn) looks the name up first.
        if (startPicker) void lookupPlace("start");
        else search(searchedType);
      }}>
        <div class="con-toggle">
          <button type="button" class:active={!courier} aria-pressed={!courier} disabled={searching} onclick={() => setCourier(false)}>{titleWord("UI/Contracts/ContractsSearch/tabBuyAndSell") || "Buy & Sell"}</button>
          <button type="button" class:active={courier} aria-pressed={courier} disabled={searching} onclick={() => setCourier(true)}>{titleWord("UI/Contracts/ContractsSearch/tabCourier") || "Courier"}</button>
        </div>
        {#if !courier}
          <div class="con-place-search">
            <input type="search" aria-label={titleWord("UI/Wallet/WalletWindow/ItemType") || "Item Type"}
              placeholder={titleWord("UI/Wallet/WalletWindow/ItemType") || "Item Type"}
              value={itemText || (searchedType === null ? "" : itemName(searchedType))}
              oninput={(event) => { itemText = event.currentTarget.value; searchedType = null; resetItemLookup(); }}
              ondragover={(event) => {
                if (event.dataTransfer?.types.some(type => type === DRAG_MIME || type === MARKET_ITEM_DRAG_MIME)) event.preventDefault();
              }}
              ondrop={dropItem} />
            <!-- ConstructTypeNameEdit (543 to 546): the field alone with its clear button (here the search input's own); the
                 type list comes from Search with Exact Type Match (SelectItemTypeDlg), no button of its own. -->
          </div>
          {#if itemChoices}
            <!-- contractutils.SelectItemTypeDlg (123 to 139): a ListWnd captioned SelectItemType of every matching type, each row
                 ItemTypeLine (item, categoryName). -->
            <div class="con-place-choices" role="listbox" aria-label={listWord("UI/Contracts/Util/SelectItemType", "Select Item Type")} data-select-item-type>
              <p><b>{listWord("UI/Contracts/Util/SelectItemType", "Select Item Type")}</b></p>
              {#each itemChoices as choice (choice.typeID)}
                <button type="button" onclick={() => chooseItem(choice.typeID, choice.name)}>{listWord("UI/Contracts/Util/ItemTypeLine", `${choice.name}${choice.category ? ` (${choice.category})` : ""}`, { item: choice.typeID, categoryName: choice.category })}</button>
              {:else}
                <p role="status">No matching item types.</p>
              {/each}
            </div>
          {/if}
        {/if}
        <label class="con-location-scope">
          {titleWord(SEARCH_WORDS.locationFilter) || "Location"}
          <!-- PopulateLocationCombo (806 to 836): a picked location (an id over 100) put first as well, the six options, then
               where locations were picked an empty row ('', None) and the picked ones, the newest first. -->
          <select value={startPicker ? 10 : locationScope} onchange={(event) => { if (event.currentTarget.value !== "") setLocationScope(Number(event.currentTarget.value)); }}>
            {#if locationScope > 100 && recentPlaces.some((place) => place.id === locationScope)}
              <option value={locationScope} data-location-chosen>{recentPlaces.find((place) => place.id === locationScope)?.name}</option>
            {/if}
            {#each LOCATION_SCOPES as option (option.id)}
              <option value={option.id}>{titleWord(option.label) || option.fallback}</option>
            {/each}
            {#if recentPlaces.length}<option value="" disabled data-location-separator></option>{/if}
            {#each recentPlaces as place (place.id)}
              <option value={place.id}>{place.name}</option>
            {/each}
          </select>
        </label>
        {#if startPicker}
          <div class="con-place-search">
            <input type="search" aria-label={titleWord(SEARCH_WORDS.enterLocation) || "Enter location name"}
              placeholder={titleWord(SEARCH_WORDS.enterLocation) || "Enter location name"} maxlength="20"
              bind:value={startText} oninput={clearPlaceLookup}
              onkeydown={(event) => {
                if (event.key === "Enter" && startText.trim()) {
                  event.preventDefault();
                  void lookupPlace("start");
                }
              }} />
            <button type="button" disabled={placeBusy || !startText.trim()} onclick={() => void lookupPlace("start")}>
              {titleWord("UI/Contracts/ContractsSearch/buttonSearch") || "Search"}
            </button>
            <button type="button" onclick={() => { startPicker = false; clearPlaceLookup(); }}>Cancel</button>
          </div>
        {/if}
        <button type="button" data-ui-pointer={CONTRACT_POINTERS.options} aria-expanded={advanced} onclick={() => setAdvanced(!advanced)}>
          {advanced ? titleWord(SEARCH_WORDS.less) || "Show Fewer Options" : titleWord(SEARCH_WORDS.more) || "Show More Options"}
        </button>
        {#if advanced}
          {#if !courier}
            <label class="con-location-scope">{titleWord("UI/Contracts/ContractsWindow/ContractType") || "Contract Type"}
              <select data-contract-search-type value={contractOption} onchange={(event) => { contractOption = Number(event.currentTarget.value); localStorage.setItem(searchPref + "contractOptions", String(contractOption)); }}>
                {#each CONTRACT_TYPE_OPTIONS as o (o.value)}<option value={o.value}>{titleWord(o.label) || o.own}</option>{/each}
              </select>
            </label>
          {/if}
          <input type="search" data-contract-search-issuer aria-label={titleWord("UI/Contracts/ContractsSearch/columnIssuer") || "Issuer"}
            placeholder={titleWord("UI/Contracts/ContractsSearch/columnIssuer") || "Issuer"} value={issuerText}
            oninput={(event) => { issuerText = event.currentTarget.value; issuerChoices = null; if (issuerID !== null) { issuerID = null; localStorage.setItem(searchPref + "issuerID", ""); } }}
            onkeydown={(event) => { if (event.key === "Enter" && issuerText.trim()) { event.preventDefault(); void run(async () => { await parseIssuers(); }); } }}
            ondragover={(event) => { if (event.dataTransfer?.types.includes(CHARACTER_DRAG_MIME)) event.preventDefault(); }}
            ondrop={(event) => dropIssuer(event)} />
          {#if issuerChoices}
            <div data-issuer-choices>
              <p>{listWord("UI/Search/ManyGroupsFoundWith", `${issuerChoices.length} found`, { itemCount: issuerChoices.length, groupNames: listWord("UI/Common/Owners", "Owners"), searchTerm: issuerText.trim() })}</p>
              <p>{listWord("UI/Search/GenericSelection", "Select one", { groupName: listWord("UI/Common/Owner", "Owner") })}</p>
              {#each issuerChoices as owner (owner.id)}
                <button type="button" data-issuer-choice={owner.id} onclick={() => setIssuer(owner)}>{owner.name}</button>
              {/each}
            </div>
          {/if}
          {#if courier}
          <div class="con-place-search con-dropoff">
            <input type="search" aria-label={titleWord(SEARCH_WORDS.dropoffFilter) || "Drop Off Location"}
              placeholder={titleWord(SEARCH_WORDS.dropoffFilter) || "Drop Off Location"} bind:value={dropoffText}
              oninput={() => { if (!dropoffText.trim()) dropoff = null; clearPlaceLookup(); }}
              onkeydown={(event) => {
                if (event.key === "Enter" && dropoffText.trim()) {
                  event.preventDefault();
                  void lookupPlace("end", true);
                }
              }} />
            <button type="button" disabled={placeBusy || !dropoffText.trim()} onclick={() => void lookupPlace("end")}>
              {titleWord("UI/Contracts/ContractsSearch/buttonSearch") || "Search"}
            </button>
          </div>
          {#each COURIER_RANGES as r (r.name)}
            <fieldset class="con-price-filter" data-contract-range={r.name}>
              <legend>{titleWord(r.label) || r.own}</legend>
              <div class="con-price-bounds">
                <input type="checkbox" aria-label={titleWord(r.label) || r.own} checked={courierRanges[r.name].on} onchange={(event) => setRange(r.name, "on", event.currentTarget.checked)} />
                <input type="number" data-range-part="min" placeholder={titleWord(SEARCH_WORDS.min) || "Min"} min="0" max={r.millions ? maxPriceMillions : undefined} step="1" disabled={!courierRanges[r.name].on}
                  value={courierRanges[r.name].min} oninput={(event) => setRange(r.name, "min", event.currentTarget.value)} />
                <span>{titleWord(SEARCH_WORDS.to) || "To"}</span>
                <input type="number" data-range-part="max" placeholder={titleWord(SEARCH_WORDS.max) || "Max"} min="0" max={r.millions ? maxPriceMillions : undefined} step="1" disabled={!courierRanges[r.name].on}
                  value={courierRanges[r.name].max} oninput={(event) => setRange(r.name, "max", event.currentTarget.value)} />
              </div>
            </fieldset>
          {/each}
          {:else}
          <label class="con-location-scope">
            {titleWord(SEARCH_WORDS.category) || "Item Category"}
            <select value={categoryChoice} onchange={(event) => setCategory(event.currentTarget.value)}>
              <option value="">{titleWord(SEARCH_WORDS.all) || "All"}</option>
              {#each principalCategories as option (option.id)}
                <option value={`${option.id}:0`}>{option.name}</option>
                {#if option.id === 9}
                  <option value="9:1">{titleWord(SEARCH_WORDS.originals, { categoryName: option.name }) || `${option.name} Original`}</option>
                  <option value="9:2">{titleWord(SEARCH_WORDS.copies, { categoryName: option.name }) || `${option.name} Copy`}</option>
                {/if}
              {/each}
              {#if moreCategories.length}<option disabled value="separator"></option>{/if}
              {#each moreCategories as option (option.id)}
                <option value={`${option.id}:0`}>{option.name}</option>
              {/each}
            </select>
          </label>
          {#if categoryID !== null}
            <label class="con-location-scope">
              {titleWord(SEARCH_WORDS.group) || "Item Group"}
              <select value={groupID} onchange={(event) => setGroup(Number(event.currentTarget.value))}>
                <option value={0}>{titleWord(SEARCH_WORDS.all) || "All"}</option>
                {#each groups as group (group.id)}
                  <option value={group.id}>{group.name}</option>
                {/each}
              </select>
            </label>
          {/if}
          {#if categoryError || groupError}<p role="status" class="error">Item categories or groups are unavailable.</p>{/if}
          <label>
            <input type="checkbox" data-contract-exclude-multiple checked={excludeMultiple} onchange={(event) => { excludeMultiple = event.currentTarget.checked; localStorage.setItem(searchPref + "excludemultiple", excludeMultiple ? "1" : "0"); }} />
            {titleWord("UI/Contracts/ContractsSearch/labelExcludeMultipleItems") || "Exclude Multiple Items"}
          </label>
          <label>
            <input type="checkbox" checked={exactType} onchange={(event) => setExactType(event.currentTarget.checked)} />
            {titleWord(SEARCH_WORDS.exactType) || "Exact Type Match"}
          </label>
          <fieldset class="con-price-filter">
            <legend>{titleWord(SEARCH_WORDS.priceMillions) || "Price (million)"}</legend>
            <div class="con-price-bounds">
              <input type="checkbox" aria-label={titleWord(SEARCH_WORDS.priceMillions) || "Price (million)"} bind:checked={priceEnabled}
                onchange={(event) => localStorage.setItem(searchPref + "priceEnabled", String(event.currentTarget.checked))} />
              <input type="number" aria-label={titleWord(SEARCH_WORDS.min) || "Min"} placeholder={titleWord(SEARCH_WORDS.min) || "Min"}
                min="0" max={maxPriceMillions} step="1" disabled={!priceEnabled} bind:value={minimum} />
              <span>{titleWord(SEARCH_WORDS.to) || "To"}</span>
              <input type="number" aria-label={titleWord(SEARCH_WORDS.max) || "Max"} placeholder={titleWord(SEARCH_WORDS.max) || "Max"}
                min="0" max={maxPriceMillions} step="1" disabled={!priceEnabled} bind:value={maximum} />
            </div>
          </fieldset>
          {/if}
          <label class="con-location-scope">
            {titleWord(SEARCH_WORDS.availability) || "Availability"}
            <select data-ui-pointer={CONTRACT_POINTERS.availability} value={availability} onchange={(event) => setAvailability(Number(event.currentTarget.value))}>
              {#each availabilityOptions as option (option.id)}
                <option value={option.id}>{titleWord(option.label) || option.fallback}</option>
              {/each}
            </select>
          </label>
          <fieldset class="con-price-filter con-security-filter">
            <legend>{titleWord(SEARCH_WORDS.security) || "Security Filters"}</legend>
            <div>
              {#each SECURITY_FILTERS as filter (filter.key)}
                <label title={titleWord(filter.hint)}>
                  <input type="checkbox" checked={securityChecked[filter.key]}
                    onchange={(event) => setSecurity(filter.key, event.currentTarget.checked)} />
                  {titleWord(filter.label) || filter.fallback}
                </label>
              {/each}
            </div>
          </fieldset>
        {/if}
        <button type="button" class="con-client-filter-line" data-contract-client-filter-toggle aria-expanded={clientFiltersExpanded}
          title={[clientFilterHint.title, ...clientFilterHint.lines].join(String.fromCharCode(10))} onclick={toggleClientFilters}
          style="display: flex; align-items: center; gap: 6px; width: 100%; padding: 0; border: 0; border-top: 1px solid rgba(255, 255, 255, 0.15); background: none; color: inherit; cursor: pointer; height: 20px">
          <span aria-hidden="true" style="width: 30px; text-align: center">{clientFiltersExpanded ? "▾" : "▸"}</span>
        </button>
        {#if clientFiltersExpanded}
        <div class="con-client-filters" data-contract-client-filters style="display: grid; grid-template-columns: repeat(3, auto); justify-content: start; align-items: center; gap: 2px 8px; margin-left: 14px">
          <label><input type="checkbox" data-contract-exclude-unreachable checked={excludeUnreachableOn}
            onchange={(event) => setExcludeUnreachable(event.currentTarget.checked)} />{titleWord("UI/Contracts/ContractsSearch/ExcludeNoGateToGateJumps") || "Exclude No Gate-to-Gate Jumps"}</label>
          <label><input type="checkbox" data-contract-max-jumps checked={maxJumpsOn}
            onchange={(event) => setMaxJumps(event.currentTarget.checked)} />{titleWord("UI/Contracts/ContractsSearch/labelMaximumJumps") || "Maximum Jumps"}</label>
          <input type="number" data-contract-max-jumps-num style="width: 60px" min="0" max="100" value={maxJumpsNum} disabled={!maxJumpsOn}
            placeholder={titleWord(SEARCH_WORDS.max) || "Max"}
            onchange={(event) => commitMaxJumps(Number(event.currentTarget.value))}
            onkeydown={(event) => { if (event.key === "Enter") { event.preventDefault(); commitMaxJumps(Number(event.currentTarget.value)); } }} />
          <label><input type="checkbox" data-contract-exclude-ignored checked={excludeIgnoredOn}
            onchange={(event) => setExcludeIgnored(event.currentTarget.checked)} />{titleWord("UI/Contracts/ContractsSearch/ExcludeIgnored") || "Exclude Ignored"}</label>
          {#if courier}
            <label><input type="checkbox" data-contract-max-route checked={maxRouteOn}
              onchange={(event) => setMaxRoute(event.currentTarget.checked)} />{titleWord("UI/Contracts/ContractsSearch/labelMaxRoute") || "Max Route"}</label>
            <input type="number" data-contract-max-route-num style="width: 60px" min="0" max="100" value={maxRouteNum} disabled={!maxRouteOn}
              placeholder={titleWord(SEARCH_WORDS.max) || "Max"}
              onchange={(event) => commitMaxRoute(Number(event.currentTarget.value))}
              onkeydown={(event) => { if (event.key === "Enter") { event.preventDefault(); commitMaxRoute(Number(event.currentTarget.value)); } }} />
          {/if}
          <label style="width: 160px"><input type="checkbox" data-contract-current-security checked={currentSecurityOn}
            onchange={(event) => setCurrentSecurity(event.currentTarget.checked)} />{titleWord("UI/Contracts/ContractsSearch/OnlyCurrentSecurity") || "Only Current Security"}</label>
        </div>
        {/if}
        {#if placeChoices && (placeChoices.endpoint === "start" ? startPicker : courier && advanced)}
          <div class="con-place-choices" aria-label={titleWord(SEARCH_WORDS.selectLocation) || "Select Location"}>
            {#each placeChoices.places as place (place.id)}
              {@const kind = LOCATION_KINDS[place.kind]}
              <button type="button" onclick={() => { if (placeChoices) choosePlace(placeChoices.endpoint, place, placeChoices.submit); }}>
                {place.name} ({titleWord(kind.label) || kind.fallback})
              </button>
            {/each}
          </div>
        {/if}
        {#if placeError}<p role="status" class="error">{placeError}</p>{/if}
        <span class="con-search-fill"></span>
        <button type="submit" class="con-search-btn" disabled={busy || searching || placeBusy || startPicker || itemLookupBusy}>{titleWord("UI/Contracts/ContractsSearch/buttonSearch") || "Search"}</button>
      </form>
      <!-- DragResizeCont (contractsearch.py 108): the left panel dragged between 180 and 280 (200 at first), kept as
           contractSearch_resizer. -->
      <div class="con-search-resizer" role="separator" aria-orientation="vertical" data-contract-search-resizer
        style="flex: 0 0 4px; cursor: ew-resize; align-self: stretch"
        onpointerdown={(event) => {
          const startX = event.clientX, startWidth = searchLeftWidth;
          const target = event.currentTarget as HTMLElement;
          try { target.setPointerCapture(event.pointerId); } catch { /* a pointer the page does not hold */ }
          const move = (e: PointerEvent) => { searchLeftWidth = Math.min(280, Math.max(180, Math.round(startWidth + e.clientX - startX))); };
          const up = () => {
            target.removeEventListener("pointermove", move);
            target.removeEventListener("pointerup", up);
            try { localStorage.setItem(SEARCH_RESIZER_KEY, String(searchLeftWidth)); } catch { /* kept for the window */ }
          };
          target.addEventListener("pointermove", move);
          target.addEventListener("pointerup", up);
        }}></div>
      <div class="con-search-right">
        <div class="con-view-modes" style="display: flex; gap: 0; margin: 4px 0 0 6px">
          <button type="button" data-contract-view="details" class:selected={!simpleView} aria-pressed={!simpleView} title={titleWord("UI/Common/Details") || "Details"}
            style="width: 16px; height: 16px; padding: 0; border: 0; background: none; opacity: {simpleView ? 0.5 : 1}" onclick={() => setSimpleView(false)}><img src={clientTexture("res:/UI/Texture/Icons/38_16_157.png")} width="16" height="16" alt="" /></button>
          <button type="button" data-contract-view="list" class:selected={simpleView} aria-pressed={simpleView} title={titleWord("UI/Inventory/List") || "List"}
            style="width: 16px; height: 16px; padding: 0; border: 0; background: none; opacity: {simpleView ? 1 : 0.5}" onclick={() => setSimpleView(true)}><img src={clientTexture("res:/UI/Texture/Icons/38_16_158.png")} width="16" height="16" alt="" /></button>
        </div>
        <label class="con-search-sort" style="display: flex; align-items: center; gap: 6px; justify-content: flex-end; font-size: 11px">{titleWord("UI/Contracts/ContractsSearch/SortPageBy") || "Sort Page By"}
          <select data-contract-search-sortby style="width: 160px" value={sortChoice} onchange={(event) => setSortChoice(event.currentTarget.value)}>
            {#each sortOptions as o (o.value)}<option value={o.value}>{o.text}</option>{/each}
          </select>
        </label>
        <p class="con-found">
          {#if searching}Searching for contracts…
          {:else if searchFound}{titleWord("UI/Contracts/ContractsSearch/labelNumberContractsFound", { num: searchFoundCount }) || `${searchFoundCount} contracts found`}{#if searchFilteredOut}<span data-contract-filtered-out={searchFilteredOut}>{titleWord("UI/Contracts/ContractsSearch/ContractsFilteredOut", { numFilteredOut: searchFilteredOut }) || `(${searchFilteredOut} filtered out)`}</span>{/if}
          {:else if !error}{titleWord("UI/Contracts/ContractsSearch/NoSearch") || "No search made"}{/if}
        </p>
        {#if searchTip}
          {@const tip = searchTip}
          <div data-contract-search-tip role="tooltip" style="position: fixed; left: {tip.x + 14}px; top: {tip.y + 14}px; z-index: 60; width: 250px; padding: 6px 8px; background: #1b1d21; border: 1px solid rgba(255, 255, 255, 0.15); font-size: 12px; pointer-events: none">
            {#each searchTipLines(tip.entry) as line, i (i)}<div style="font-weight: {line.bold ? 'bold' : 'normal'}; padding-left: {line.indent ? 10 : 0}px; color: {line.bold ? '#ffa600' : 'inherit'}">{#if line.parts}{#each line.parts as part, pi (pi)}<span style:color={part.color} style:font-size={part.small ? "10px" : undefined}>{part.text}</span>{/each}{:else}{line.text}{/if}</div>{/each}
          </div>
        {/if}
        {#if searchNumPages > 1}
          <div class="con-search-paging" data-contract-search-paging style="display: flex; align-items: center; justify-content: flex-end; gap: 4px; margin: 2px 0">
            {#if searchPage > 0}<button type="button" data-contract-search-page="back" style="width: 20px; height: 20px; padding: 0; border: 0; background: none" onclick={() => void goToSearchPage(searchPage - 1)}><img src={clientTexture("res:/UI/Texture/Icons/38_16_223.png")} width="16" height="16" alt="" /></button>{/if}
            {#each searchPageLinks as p (p)}<button type="button" data-contract-search-page={p + 1} class:selected={p === searchPage} aria-current={p === searchPage ? "page" : undefined} style="min-width: 20px; padding: 0 2px; border: 0; background: none; color: inherit; font-weight: {p === searchPage ? 'bold' : 'normal'}" onclick={() => void goToSearchPage(p)}>{p + 1}</button>{/each}
            {#if searchPage < searchNumPages - 1}<button type="button" data-contract-search-page="forward" style="width: 20px; height: 20px; padding: 0; border: 0; background: none" onclick={() => void goToSearchPage(searchPage + 1)}><img src={clientTexture("res:/UI/Texture/Icons/38_16_224.png")} width="16" height="16" alt="" /></button>{/if}
          </div>
        {/if}
        <div class="con-scroll con-search-list">
          <table>
            <thead><tr>
              {#each [...searchHeaders, "UI/Contracts/ContractsSearch/columnJumps", "UI/Contracts/ContractsSearch/columnTimeLeft", SEARCH_WORDS.issuer, "UI/Contracts/ContractsSearch/columnCreated", "UI/Contracts/ContractsWindow/InfoByIssuer"] as label (label)}
                <th data-contract-search-sort={label} class:r={[SEARCH_WORDS.volume, SEARCH_WORDS.reward, SEARCH_WORDS.collateral, SEARCH_WORDS.route, SEARCH_WORDS.price, "UI/Contracts/ContractsSearch/columnJumps"].includes(label)}
                  style="cursor: pointer" style:min-width={SEARCH_MIN_WIDTHS[label]} onclick={() => sortSearchBy(label)}>{titleWord(label) || label.split("/").pop()}{searchSort?.by === label ? (searchSort.reversed ? " ▲" : " ▼") : ""}</th>
              {/each}
            </tr></thead>
            <tbody>
              {#if searchFound && shownSearchEntries.length > 0}
                {#each sortedSearchEntries as entry (entry.contract.contractID)}
                  <tr data-contract-row={entry.contract.contractID} class:selected={selectedSearch.has(entry.contract.contractID)} draggable="true" ondragstart={(e) => dragContracts(e, entry.contract.contractID, sortedSearchEntries, selectedSearch)} onclick={(e) => clickSearch(e, entry, sortedSearchEntries)} ondblclick={() => viewByDoubleClick(entry.contract.contractID)}
                    onmouseenter={(e) => { searchTip = { entry, x: e.clientX, y: e.clientY }; }} onmouseleave={() => { searchTip = null; }}
                    oncontextmenu={(e) => void contextSearch(e, entry, sortedSearchEntries)}>
                    {#if searchedCourier}
                      <td>{#if !simpleView}<img data-contract-row-icon src={searchRowIcon(entry)} width="32" height="32" alt="" style="vertical-align: middle; margin-right: 5px" />{/if}<span data-contract-pickup style="color: #ffa600">{#if searchLocation(entry).dot}<span data-security-dot style="color: {searchLocation(entry).dot}">•</span>{" "}{/if}{searchLocation(entry).name}{#if searchLocation(entry).structure}<span style="color: #ff6666"> &lt;!&gt; </span>{/if}{#if searchLocation(entry).region}<br /><span data-contract-other-region style="color: #ff6666">&nbsp;&nbsp;{searchLocation(entry).region}</span>{/if}</span></td><td><span data-contract-dropoff style="color: #ffa600">{#if locationText(entry.contract.endSolarSystemID, null, entry.contract.endStationID).dot}<span data-security-dot style="color: {locationText(entry.contract.endSolarSystemID, null, entry.contract.endStationID).dot}">•</span>{" "}{/if}{locationText(entry.contract.endSolarSystemID, null, entry.contract.endStationID).name}{#if locationText(entry.contract.endSolarSystemID, null, entry.contract.endStationID).structure}<span style="color: #ff6666"> &lt;!&gt; </span>{/if}{#if locationText(entry.contract.endSolarSystemID, null, entry.contract.endStationID).region}<br /><span data-contract-other-region style="color: #ff6666">&nbsp;&nbsp;{locationText(entry.contract.endSolarSystemID, null, entry.contract.endStationID).region}</span>{/if}</span></td>
                      <td class="r" data-contract-volume>{courierVolume(entry.contract.volume)}</td><td class="r" data-contract-reward style="color: #ffffff">{courierAmount(entry.contract.reward)}</td>
                      <td class="r" data-contract-collateral style="color: #ffffff">{courierAmount(entry.contract.collateral)}</td><td class="r" data-contract-route style:color={routeLength(entry.contract)?.unreachable ? "#ff6666" : "#ffffff"}>{routeLength(entry.contract)?.text ?? "—"}</td>
                    {:else if searchedAuction}
                      <td data-contract-label>{#if !simpleView}<img data-contract-row-icon src={searchRowIcon(entry)} width="32" height="32" alt="" style="vertical-align: middle; margin-right: 5px" />{/if}<span style="color: #ffa600">{searchLabel(entry)}</span></td><td data-contract-location>{#if searchLocation(entry).dot}<span data-security-dot style="color: {searchLocation(entry).dot}">•</span>{" "}{/if}{searchLocation(entry).name}{#if searchLocation(entry).structure}<span style="color: #ff6666"> &lt;!&gt; </span>{/if}{#if searchLocation(entry).region}<br /><span data-contract-other-region style="color: #ff6666">&nbsp;&nbsp;{searchLocation(entry).region}</span>{/if}</td>
                      <td class="r" data-contract-current-bid style="color: #ffffff">{iskWithDescription(String(currentBid(entry)))}</td>
                      <td class="r" data-contract-buyout style:color={Number(entry.contract.collateral ?? 0) > 0 ? "#ffffff" : "#999999"}>{Number(entry.contract.collateral ?? 0) > 0 ? iskWithDescription(String(entry.contract.collateral)) : listWord("UI/Contracts/ContractEntry/NoneParen", "(None)")}</td>
                      <td class="r" data-contract-bids>{entry.numBids}</td>
                    {:else}
                      <td data-contract-label>{#if !simpleView}<img data-contract-row-icon src={searchRowIcon(entry)} width="32" height="32" alt="" style="vertical-align: middle; margin-right: 5px" />{/if}<span style="color: #ffa600">{searchLabel(entry)}</span></td><td data-contract-location>{#if searchLocation(entry).dot}<span data-security-dot style="color: {searchLocation(entry).dot}">•</span>{" "}{/if}{searchLocation(entry).name}{#if searchLocation(entry).structure}<span style="color: #ff6666"> &lt;!&gt; </span>{/if}{#if searchLocation(entry).region}<br /><span data-contract-other-region style="color: #ff6666">&nbsp;&nbsp;{searchLocation(entry).region}</span>{/if}</td>
                      <td class="r" data-contract-price style:color={searchPrice(entry).grey ? "#999999" : "#ffffff"}>{searchPrice(entry).text}{#if searchPrice(entry).second}<br /><span data-contract-price-second>{searchPrice(entry).second}</span>{/if}</td>
                    {/if}
                    <td class="r" style:color={jumpsAway(entry.contract)?.unreachable ? "#ff6666" : null}>{jumpsAway(entry.contract)?.text ?? "—"}</td>
                    <td data-contract-time-left>{contractTimeLeftText(entry.contract)}</td>
                    <td>{entry.contract.forCorp ? ownerName(entry.contract.issuerCorpID) : personName(entry.contract.issuerID)}</td>
                    <td data-contract-created>{createdText(entry.contract)}</td>
                    <td data-contract-info>{entry.contract.title}</td>
                  </tr>
                {/each}
              {:else if searchFound}
                <tr><td colspan={searchedCourier ? 11 : searchedAuction ? 10 : 8} class="con-none">{titleWord("UI/Contracts/ContractsSearch/labelNoContractsFound") || "No contracts found"}</td></tr>
              {/if}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  {:else if tab === "search"}
    {#if searchedType === null}
      <p class="note">A type's menu finds its contracts here (Find in Contracts).</p>
    {:else if searching || searchFound === null}
      <p class="note">Looking for contracts of {itemName(searchedType)}…</p>
    {:else if searchFound.entries.length === 0}
      <p class="note">{titleWord(SEARCH_WORDS.nothingFound) || "Nothing found"}</p>
    {:else}
      <!-- ContractEntrySearchItemExchange and ContractEntrySearchAuction (645 to 711): the contract's name, where it is,
           its price (an auction's: the price, with no bids here), who issued it, when it ends. -->
      <div class="table-wrap overflow-x-auto">
        <table class="guests reflow">
          <thead>
            <tr>
              <th>{titleWord(SEARCH_WORDS.contract) || "Contract"}</th>
              <th>{titleWord(SEARCH_WORDS.location) || "Where"}</th>
              <th class="num">{titleWord(SEARCH_WORDS.price) || "Price"}</th>
              <th>{titleWord(SEARCH_WORDS.issuer) || "Issued by"}</th>
              <th>Expires</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {#each shownSearchEntries as entry (entry.contract.contractID)}
              <tr>
                <td data-label="Contract">{searchLabel(entry)}</td>
                <td data-label="Where">{systemName(entry.contract.startSolarSystemID)}</td>
                <td class="num" data-label="Price">{formatIsk(entry.contract.price)}</td>
                <td data-label="Issued by">{entry.contract.forCorp ? ownerName(entry.contract.issuerCorpID) : personName(entry.contract.issuerID)}</td>
                <td data-label="Expires">{dateText(entry.contract.dateExpired)}</td>
                <td data-label="">
                  <div class="row-actions">
                    <button type="button" disabled={busy} onclick={() => open(entry.contract.contractID)}>See details</button>
                  </div>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      {#if searchFound.numFound > searchFound.entries.length}
        <p class="note">Showing the first {searchFound.entries.length} of {searchFound.numFound}.</p>
      {/if}
    {/if}
  {:else if retail}
    <div class="con-my-filters">
      <label>{titleWord("UI/Contracts/ContractsWindow/ContractType") || "Contract Type"}
        <select bind:value={myType}>
          <option value={null}>{titleWord("UI/Common/All") || "All"}</option>
          <option value={2}>{titleWord("UI/Contracts/Auction") || "Auction"}</option>
          <option value={1}>{titleWord("UI/Contracts/ContractsWindow/ItemExchange") || "Item Exchange"}</option>
          <option value={3}>{titleWord("UI/Contracts/ContractsWindow/Courier") || "Courier"}</option>
        </select>
      </label>
      <label>{titleWord("UI/Contracts/ContractsWindow/Action") || "Action"}
        <select bind:value={myAction}>
          <option value="both">{titleWord("UI/Contracts/ContractsWindow/IssuedToBy") || "Issued To/By"}</option>
          <option value="by">{titleWord("UI/Contracts/ContractsWindow/IssuedBy") || "Issued By"}</option>
          <option value="to">{titleWord("UI/Contracts/ContractsWindow/IssuedTo") || "Issued To"}</option>
        </select>
      </label>
      <label>{titleWord("UI/Contracts/ContractsWindow/Owner") || "Owner"}
        <input data-contract-owner list="contract-owner-choices" value={ownerText || meName} onchange={(event) => setOwnerText(event.currentTarget.value)} />
        <datalist id="contract-owner-choices"><option value={meName}></option><option value={corpName}></option></datalist>
      </label>
      <label>{titleWord("UI/Contracts/ContractsWindow/Status") || "Status"}
        <select bind:value={myStatus}>
          <option value="outstanding">{titleWord("UI/Contracts/ContractEntry/Outstanding") || "Outstanding"}</option>
          <option value="inProgress">{titleWord("UI/Contracts/ContractsWindow/InProgress") || "In Progress"}</option>
          <option value="finished">{titleWord("UI/Contracts/ContractsWindow/Finished") || "Finished"}</option>
          <option value="attention">{titleWord("UI/Journal/JournalWindow/Contracts/RequiresAttentionFilter") || "Requires Attention"}</option>
          <option value="bidOnBy">{titleWord("UI/Journal/JournalWindow/Contracts/BidOnByFilter") || "Bid On By"}</option>
        </select>
      </label>
      <button type="button" data-contract-page="back" aria-label={titleWord("UI/Common/Previous") || "Previous"} title={titleWord("UI/Common/Previous") || "Previous"} disabled={myPage === 0} onclick={() => browseMyContracts(-1)}>‹</button>
      <button type="button" data-contract-page="forward" aria-label={titleWord("UI/Common/ViewMore") || "View More"} title={titleWord("UI/Common/ViewMore") || "View More"} disabled={myRows.length < 100 || myStatus === "attention"} onclick={() => browseMyContracts(1)}>›</button>
      <button type="button" data-contract-get disabled={busy || getContractsResting} onclick={fetchMyContracts}>{titleWord("UI/Contracts/ContractsWindow/GetContracts") || "Get Contracts"}</button>
    </div>
    <div class="con-scroll con-my-list">
      <table>
        <thead><tr>
          {#each myHeaders as h (h.label)}<th data-contract-sort={h.label} class:sorted={mySort?.by === h.label} style="cursor: pointer" onclick={() => sortMyBy(h.label)}>{h.text}{mySort?.by === h.label ? (mySort.reversed ? " ▲" : " ▼") : ""}</th>{/each}
        </tr></thead>
        <tbody>
          {#each shownMyRows as row (row.contractID)}
            <tr data-contract-row={row.contractID} class:selected={selectedMine.has(row.contractID)} draggable="true" ondragstart={(e) => dragContracts(e, row.contractID, shownMyRows.map((r) => ({ contract: r, items: r.items ?? [] })), selectedMine)} onclick={(e) => clickMine(e, row, shownMyRows)} ondblclick={() => viewByDoubleClick(row.contractID)} onmouseenter={(e) => showMineTip(e, row)} onmouseleave={() => { mineTip = null; }} oncontextmenu={(e) => void contextMine(e, row, shownMyRows)}>
              <td data-contract-title>{plainText(contractTitle(row, row.items ?? [], titleWord))}</td><td>{contractTypeLabel(row.type)}</td>
              <td>{ownerName(row.forCorp ? row.issuerCorpID : row.issuerID)}</td>
              <td data-contract-to>{(row.acceptorID || row.assigneeID) ? ownerName((row.acceptorID || row.assigneeID)!) : titleWord("UI/Contracts/ContractEntry/NoneParen") || "(None)"}</td>
              {#if myStatus === "outstanding"}<td>{myIssuedText(row)}</td><td>{timeLeft(row.dateExpired)}</td>
              {:else if myStatus === "inProgress"}<td>{dateText(row.dateAccepted)}</td><td>{timeLeft(myInProgressDue(row))}</td>
              {:else if myStatus === "attention"}<td>{contractStatusLabel(row.status)}</td><td data-contract-attention-left style="color: red">{attentionTimeLeft(row)}</td>
              {:else}<td>{contractStatusLabel(row.status)}</td><td>{dateText(row.dateCompleted)}</td>{/if}
              <td data-contract-my-info>{row.title ?? ""}</td>
            </tr>
          {:else}
            <!-- DoFetchContracts: FetchingData while it reads, NoContractsFound (ContractEntry's) where none came. -->
            <tr><td colspan="7" class="con-none">{$contracts.loaded ? titleWord("UI/Contracts/ContractEntry/NoContractsFound") || "No contracts found" : titleWord("UI/Contracts/ContractsWindow/FetchingData") || "Fetching data..."}</td></tr>
          {/each}
        </tbody>
      </table>
      {#if mineTip}
        {@const tip = mineTip}
        <div data-contract-mine-tip role="tooltip" style="position: fixed; left: {tip.x + 14}px; top: {tip.y + 14}px; z-index: 60; width: 250px; padding: 6px 8px; background: #1b1d21; border: 1px solid rgba(255, 255, 255, 0.15); font-size: 12px; pointer-events: none">
          {#each mineTipLines(tip.row) as line, i (i)}<div style="font-weight: {line.bold ? 'bold' : 'normal'}; padding-left: {line.indent ? 10 : 0}px">{line.text}</div>{/each}
        </div>
      {/if}
    </div>
    <!-- MyContractsPanel.Init (207 to 208): its ButtonGroup's Create Contract (contracts.OpenCreateContract) under the list. -->
    {#if openCreateContract}
      <p class="controls"><button type="button" data-contract-create="mine" style="min-width: 84px" onclick={() => openCreateContract?.()}>{titleWord("UI/Inventory/ItemActions/CreateContract") || "Create Contract"}</button></p>
    {/if}
  {:else}
    <nav class="tabs">
      <!-- FIRST, and first on purpose: this is the list the summary line's
           "waiting for you" count refers to, and it is the only one holding a
           contract somebody handed to this character. -->
      <button
        type="button"
        class:active={mineView === "assigned"}
        onclick={() => (chosenMineView = "assigned")}
      >
        Offered to you ({$contracts.assigned.length})
      </button>
      <button
        type="button"
        class:active={mineView === "outstanding"}
        onclick={() => (chosenMineView = "outstanding")}
      >
        Waiting ({$contracts.outstanding.length})
      </button>
      <button
        type="button"
        class:active={mineView === "accepted"}
        onclick={() => (chosenMineView = "accepted")}
      >
        Taken on ({$contracts.accepted.length})
      </button>
      <button
        type="button"
        class:active={mineView === "expired"}
        onclick={() => (chosenMineView = "expired")}
      >
        Expired ({$contracts.expired.length})
      </button>
    </nav>

    {#if $contracts.mineError}
      <p class="error">
        Some of your contracts could not be loaded, so this list may be
        incomplete.
      </p>
    {/if}

    {#if mineView === "assigned" && $contracts.assignedError}
      <p class="error">
        Some of the contracts offered to you could not be loaded, so this list
        may be incomplete.
      </p>
    {/if}

    {#if mineView === "assigned" && $contracts.numAssigned > $contracts.assigned.length && !$contracts.assignedError}
      <p class="note">
        Showing {$contracts.assigned.length} of the {$contracts.numAssigned}
        contracts offered to you.
      </p>
    {/if}

    {#if !$contracts.loaded}
      <p class="note">Looking up your contracts…</p>
    {:else if mineRows.length === 0 && mineView === "assigned" && $contracts.assignedError}
      <!-- ⚠ DELIBERATELY NOTHING. The error above already says the look-up
           broke. Adding "nobody has offered you a contract" underneath it would
           state as fact the very thing that could not be established. -->
    {:else if mineRows.length === 0}
      <p class="note">
        {mineView === "assigned"
          ? "Nobody has offered you a contract."
          : mineView === "outstanding"
            ? "You have no contracts waiting."
            : mineView === "accepted"
              ? "You have not taken on any contracts."
              : "You have no expired contracts."}
      </p>
    {:else}
      <div class="table-wrap overflow-x-auto">
        <table class="guests reflow">
          <thead>
            <tr>
              <th>Kind</th>
              <!-- On the offered-to-you tab, WHO offered it is the first thing
                   worth knowing; on your own contracts you are the issuer, so
                   the column would say your own name in every row. -->
              {#if mineView === "assigned"}
                <th>Issued by</th>
              {/if}
              <th>Route</th>
              <th class="num">Pays</th>
              {#if mineView === "assigned"}
                <th class="num">You must cover</th>
              {/if}
              <th>Status</th>
              <th>{mineView === "assigned" ? "Expires" : "Issued"}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {#each mineRows as row (row.contractID)}
              <tr data-contract-row={row.contractID} oncontextmenu={(e) => void openContractMenu(e, row)}>
                <td data-label="Kind">{contractTypeLabel(row.type)}</td>
                {#if mineView === "assigned"}
                  <td data-label="Issued by">{personName(row.issuerID)}</td>
                {/if}
                {@render routeCell(row)}
                <td class="num" data-label="Pays">{formatIsk(row.reward ?? row.price)}</td>
                {#if mineView === "assigned"}
                  <td class="num" data-label="You must cover">{formatIsk(row.collateral)}</td>
                {/if}
                <td data-label="Status">{contractStatusLabel(row.status)}</td>
                {#if mineView === "assigned"}
                  <td data-label="Expires">{dateText(row.dateExpired)}</td>
                {:else}
                  <td data-label="Issued">{dateText(row.dateIssued)}</td>
                {/if}
                <td data-label="">
                  <div class="row-actions">
                    <button type="button" disabled={busy} onclick={() => open(row.contractID)}>
                      See details
                    </button>
                  </div>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  {/if}

  {#if $contracts.detailError}
    <p class="error">{$contracts.detailError}</p>
  {/if}

  {#if $contracts.detail !== null}
    {@render contractDetails()}
  {/if}
  {@render ignoreListBox()}
</section>
{/if}
