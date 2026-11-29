<script lang="ts">
  // The create contract window (createContractWnd.CreateContractWnd, 'createcontract', caption
  // UI/Inventory/ItemActions/CreateContract, min 410 x 520): a four-step wizard - its caption 'pageTitle (n of 4)' by
  // ContractsService/PageOfTotal, the step's contract icon at the top, the form, the limits line at the bottom of the first
  // step, and the Cancel / Previous / Next buttons (84 wide). Ported so far: the first step (BuildPage0: the contract type
  // and the availability) and its Next (FinishPage0's checks). The later steps (picking items, the options, the
  // confirmation and CreateContract) are not ported: Next on them is disabled.
  import type { AppFlow } from "../app/flow.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { isNpcCorporation } from "../bridge/ownerInfo.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import { typeIconUrl } from "./typeIcons.ts";
  import { resolvedName } from "../store/names.ts";

  let { store, flow, onClose }: { store: ClientStore; flow: AppFlow; onClose?: () => void } = $props();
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
  } as const;
  const MATCH = [["PartialTerms", "Partial Terms"], ["ExactTerms", "Exact Terms"], ["ExactPhrase", "Exact Phrase"]] as const;
  $effect(() => { flow.requestWords([...Object.values(WORD), ...MATCH.map(([name]) => `UI/Search/UniversalSearch/${name}`)]); });
  const word = (key: string, fallback: string, values: Record<string, string | number> = {}): string =>
    plainText(formatTemplate($words.templates[key] ?? "", values, { nameOf: (kind, id) => resolvedName($names.resolved, kind, id, "") })) || fallback;

  // const.conTypeItemExchange 1, conTypeAuction 2, conTypeCourier 3; the options in BuildPage0's order.
  const TYPES = [[2, WORD.auction, "Auction"], [3, WORD.courier, "Courier"], [1, WORD.itemExchange, "Item Exchange"]] as const;
  const TITLES = [[WORD.selectType, "Select Contract Type"], [WORD.pickItems, "Pick Items"], [WORD.selectOptions, "Select Options"], [WORD.confirm, "Confirm"]] as const;
  // GetContractIcon by type (conTypeNothing on the first step).
  const ICONS: Record<number, string> = { 0: "contracts", 1: "contractitemexchange", 2: "contractauction", 3: "contractcourier" };

  let page = $state(0);
  let type = $state(1);
  let avail = $state(0);
  let name = $state("");
  // settings.char.ui contracts_searchNameBy (MatchBy.partial_terms by default).
  // svelte-ignore state_referenced_locally
  const searchByKey = `evejs.char.${$station.online?.characterID ?? 0}.contracts_searchNameBy`;
  let searchBy = $state(Number(localStorage.getItem(searchByKey) ?? 0) || 0);
  let assignee = $state.raw<{ id: number; name: string } | null>(null);
  let choices = $state.raw<readonly { id: number; name: string }[] | null>(null);
  let busy = $state(false);

  const corpID = $derived($station.online?.corporationID ?? null);
  const allianceID = $derived($station.online?.allianceID ?? null);
  const title = $derived(word(WORD.pageOfTotal, `${word(TITLES[page][0], TITLES[page][1])} (${page + 1} of 4)`,
    { pageTitle: word(TITLES[page][0], TITLES[page][1]), pageNum: page + 1, numPages: 4 }));
  const icon = $derived(clientTexture(`res:/ui/Texture/WindowIcons/${ICONS[page === 0 ? 0 : type]}.png`));

  // GetNumContractsAndLimits: NUM_CONTRACTS_BY_SKILL[Contracting] + NUM_CONTRACTS_BY_ADVSKILL[Advanced Contracting]
  // (Corporation Contracting's NUM_CONTRACTS_BY_SKILL_CORP for a corp contract - not offered: no corp roles on the
  // page), MAX_NUM_CONTRACTS 500 for one assigned within the pilot's player corporation; the count from
  // contracts.NumOutstandingContracts (nonCorpForMyChar, myCharTotal within the corporation).
  const NUM_BY_SKILL = [1, 5, 9, 13, 17, 21];
  const NUM_BY_ADVSKILL = [0, 4, 8, 12, 16, 20];
  const level = (typeID: number) => $pilotSkills.skills?.find((skill) => skill.typeID === typeID)?.level ?? 0;
  let outstanding = $state.raw<{ nonCorpForMyChar: number; myCharTotal: number } | null>(null);
  $effect(() => {
    if ($pilotSkills.skills === null && !$pilotSkills.error) void flow.loadSkills().catch(() => {});
    void flow.numOutstandingContracts().then((counts) => { outstanding = counts; }).catch(() => {});
  });
  function limits(assigneeID: number | null): { n: number; max: number } | null {
    if (!outstanding) return null;
    const innerCorp = assigneeID !== null && assigneeID === corpID && corpID !== null && !isNpcCorporation(corpID);
    const max = innerCorp ? 500 : NUM_BY_SKILL[Math.min(5, level(25235))] + NUM_BY_ADVSKILL[Math.min(5, level(12180))];
    return { n: innerCorp ? outstanding.myCharTotal : outstanding.nonCorpForMyChar, max };
  }
  const limitText = $derived.by(() => {
    const l = limits(assignee?.id ?? null);
    return l ? word(WORD.display, `Outstanding contracts: ${l.n} / ${l.max}`, { numContracts: l.n, maxContracts: l.max })
      : word(WORD.unknown, "Outstanding contracts: unknown");
  });

  /**
   * The second step (WriteSelectItems, the pilot's own - not for the corporation): the station combo (its title
   * SelectStationToGetItems at 0, then ListStations by lowered name, each ItemsInStation with its item count, one less
   * at the station the pilot is docked in), the session's station chosen at first; the items there
   * (GetItemsInDockableLocation: the active ship left out, a ship's or a container's own name as its Details), each with
   * its checkbox (ContractItemSelect), the Type / Qty / Volume / Details columns and the select-all checkbox (SelectAll /
   * DeselectAll); under them NumberOfWithVolume of the chosen items, in red past MAX_NUM_ITEMS 500. A station change
   * forgets the chosen items (OnComboChange). Not here: FinishStep1 (Next stays disabled on this step).
   */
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
  $effect(() => {
    if (page !== 1 || stations !== null) return;
    void flow.contractStations().then((rows) => {
      stations = rows;
      flow.requestNames(rows.map((row) => ({ kind: "evelocation" as const, id: row.stationID })));
    }).catch(() => { stations = []; });
  });
  $effect(() => {
    if (page !== 1) return;
    const station = startStation;
    items = null;
    itemsError = "";
    if (!station) return;
    void flow.contractItemsAt(station).then((rows) => {
      if (station !== startStation) return;
      items = rows;
      flow.requestNames([...new Set(rows.map((row) => row.typeID))].map((id) => ({ kind: "type" as const, id })));
      flow.requestNames(rows.filter((row) => row.singleton && (row.categoryID === 6 || [12, 340, 448, 649].includes(row.groupID))).map((row) => ({ kind: "evelocation" as const, id: row.itemID })));
    }).catch((cause) => { if (station === startStation) itemsError = cause instanceof Error ? cause.message : String(cause); });
  });
  const stationOptions = $derived(([...(stations ?? [])]
    .map((row) => ({ id: row.stationID, name: nameOf("evelocation", row.stationID, String(row.stationID)), count: row.stationID === here ? row.itemCount - 1 : row.itemCount }))
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()))));
  const shownItems = $derived((items ?? []).filter((item) => item.itemID !== shipID));
  const chosenItems = $derived(shownItems.filter((item) => chosen.has(item.itemID)));
  const chosenVolume = $derived(chosenItems.reduce((sum, item) => sum + (item.volume ?? 0), 0));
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
  const settingPrefix = `evejs.char.${$station.online?.characterID ?? 0}.contracts_`;
  let reward = $state("0");
  let price = $state("0");
  let collateral = $state("0");
  let description = $state("");
  let requestItems = $state(false);
  let expireTime = $state(1440);
  $effect(() => {
    if (page !== 2) return;
    const kept = Number(localStorage.getItem(`${settingPrefix}expiretime_${type}`) ?? 1440);
    expireTime = EXPIRE_TIMES.includes(kept) ? kept : 1440;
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
    const l = limits(ownerID);
    if (l && l.n >= l.max && l.max >= 0) {
      const skillInfo = word(WORD.increaseSkill, "", { skillType: 25235 });
      info(word(WORD.maxReached, `You have reached the maximum of ${l.max} contracts.`, { numContracts: l.max, skillInfo }));
      return false;
    }
    return true;
  }

  /**
   * FinishStep1 (the pilot's own items, no fitted-ship contract): a capsule refuses (ConIllegalType); the active ship
   * refuses (ConCannotTradeCurrentShip); a ship or container with things in it (contracts.GetItemsInContainer, flagHangar)
   * asks ConNonEmptyShip or ConNonEmptyContainer2 (container its type, items their names joined by ', ', volume theirs) -
   * YESNO, Yes suppressible, stopping on No; a courier over const_conCourierMaxVolume 1200000 m³ refuses
   * (ConExceedsMaxVolume max, vol) and over const_conCourierWarningVolume 20000 m³ asks ConNeedFreighter (vol); no start
   * station says UserErrorSelectStartingPointForContract, a courier or auction with no items
   * UserErrorSelectItemsForContract. Not here: the insured ship questions (insurance.GetContractForShip) and LockItems.
   */
  async function finishStep1(): Promise<boolean> {
    const picked = chosenItems;
    for (const item of picked) {
      if (item.groupID === 29) { flow.sayDialog("ConIllegalType", null, "That item cannot be put in a contract."); return false; }
      if (item.itemID === shipID) { flow.sayDialog("ConCannotTradeCurrentShip", null, "You cannot trade the ship you are flying."); return false; }
      const isContainer = item.categoryID === 6 || [12, 340, 448, 649].includes(item.groupID);
      if (isContainer) {
        const inside = await flow.contractItemsInContainer(startStation, item.itemID).catch(() => []);
        if (inside.length) {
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
    } else if (type === 1) {
      if (p !== 0 && r !== 0) { info(word(WORD.giveAndReceive, "You cannot both give and receive ISK.")); return false; }
      if (!assigneeID && p < 1000) { info(word(WORD.requestNotMet, "Ask for at least 1,000 ISK.", { minimum: 1000 })); return false; }
      if (!assigneeID && p > 0 && chosenItems.length === 0 && r === 0) { info(word(WORD.oneSided, "You cannot ask for something for nothing.")); return false; }
    } else {
      return false;
    }
    localStorage.setItem(`${settingPrefix}expiretime_${type}`, String(expireTime));
    return true;
  }

  async function next(): Promise<void> {
    if (page > 2 || busy) return;
    if (page === 2 && type === 3) return;
    busy = true;
    try {
      if (page === 0 ? await finishPage0() : page === 1 ? await finishStep1() : finishStep2()) page += 1;
    } finally {
      busy = false;
    }
  }
</script>

<div class="cc" data-create-contract>
  <header class="cc-top"><img src={icon} width="64" height="64" alt="" data-create-contract-icon /><h2 data-create-contract-title>{title}</h2></header>
  {#if page === 0}
    <form class="cc-form" onsubmit={(event) => { event.preventDefault(); void next(); }}>
      <h3>{word(WORD.contractType, "Contract Type")}</h3>
      {#each TYPES as [value, label, own] (value)}
        <label><input type="radio" name="cc-type" data-create-contract-type={value} checked={type === value} onchange={() => { type = value; }} />{word(label, own)}</label>
      {/each}
      <hr />
      <h3>{word(WORD.availability, "Availability")}</h3>
      <label><input type="radio" name="cc-avail" data-create-contract-avail="0" checked={avail === 0} onchange={() => { avail = 0; }} />{word(WORD.public, "Public")}</label>
      <label><input type="radio" name="cc-avail" data-create-contract-avail="1" checked={avail === 1} onchange={() => { avail = 1; }} />{word(WORD.private, "Private")}</label>
      <label class="cc-indent">{word(WORD.name, "Name")}
        <input type="text" data-create-contract-name style="width: 120px" value={name}
          oninput={(event) => { name = event.currentTarget.value; choices = null; if (name.trim()) avail = 1; }} /></label>
      <label class="cc-indent">{word(WORD.searchBy, "Search By")}
        <select style="width: 120px" value={searchBy} onchange={(event) => { searchBy = Number(event.currentTarget.value); localStorage.setItem(searchByKey, String(searchBy)); }}>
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
      <p class="cc-limits" data-create-contract-limits>{limitText}</p>
    </form>
  {:else if page === 1}
    <div class="cc-form" data-create-contract-pick>
      <select data-create-contract-station value={startStation} onchange={(event) => { startStation = Number(event.currentTarget.value); chosen = new Set(); }}>
        <option value={0}>{word(WORD.selectStation, "Select station to get items from")}</option>
        {#each stationOptions as option (option.id)}
          <option value={option.id}>{word(WORD.itemsInStation, `${option.name} (${option.count})`, { station: option.id, numItems: option.count })}</option>
        {/each}
      </select>
      <table class="cc-items" data-create-contract-items>
        <thead><tr>
          <th>{#if shownItems.length}<input type="checkbox" data-create-contract-select-all checked={shownItems.length > 0 && chosenItems.length === shownItems.length}
            title={chosenItems.length === shownItems.length ? word(WORD.deselectAll, "Deselect All") : word(WORD.selectAll, "Select All")}
            onchange={(event) => { chosen = event.currentTarget.checked ? new Set(shownItems.map((item) => item.itemID)) : new Set(); }} />{/if}</th>
          <th>{word(WORD.type, "Type")}</th><th>{word(WORD.qty, "Qty")}</th><th>{word(WORD.volume, "Volume")}</th><th>{word(WORD.details, "Details")}</th>
        </tr></thead>
        <tbody>
          {#each shownItems as item (item.itemID)}
            <tr data-create-contract-item={item.itemID}>
              <td><input type="checkbox" checked={chosen.has(item.itemID)} onchange={(event) => toggleItem(item.itemID, event.currentTarget.checked)} /></td>
              <td>{#if typeIconUrl(item.typeID)}<img src={typeIconUrl(item.typeID)} width="16" height="16" alt="" />{/if}{nameOf("type", item.typeID, String(item.typeID))}</td>
              <td class="num">{item.stacksize.toLocaleString("en-US")}</td>
              <td class="num">{item.volume === null ? "" : item.volume.toLocaleString("en-US", { maximumFractionDigits: 2 })}</td>
              <td>{itemDetails(item)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
      {#if !startStation}
        <p class="cc-hint">{word(WORD.pickStation, "Select a station")}</p>
      {:else if itemsError}
        <p class="cc-hint">{itemsError}</p>
      {:else if items === null}
        <p class="cc-hint">{word(WORD.gettingItems, "Getting items...")}</p>
      {:else if !shownItems.length}
        <p class="cc-hint">{word(WORD.noItems, "No items found")}</p>
      {/if}
      <p class="cc-volume" data-create-contract-volume style={chosenItems.length > 500 ? "color: red" : undefined}>
        {word(WORD.numberOfWithVolume, `${chosenItems.length} items, ${chosenVolume} m³`, { number: chosenItems.length, volume: chosenVolume.toLocaleString("en-US", { maximumFractionDigits: 2 }) })}</p>
    </div>
  {:else if page === 2 && (type === 1 || type === 2)}
    <div class="cc-form cc-options" data-create-contract-options>
      {#if type === 1}
        <label><span>{word(WORD.iWillPay, "I will pay")}</span><input type="text" data-create-contract-field="reward" style="width: 120px" bind:value={reward} onblur={() => { reward = String(amount(reward)); }} /></label>
        <label><span>{word(WORD.iWillReceive, "I will receive")}</span><input type="text" data-create-contract-field="price" style="width: 120px" bind:value={price} onblur={() => { price = String(amount(price)); }} />
          <button type="button" data-create-contract-est="price" onclick={() => void estPrice((value) => { price = value; })}>{word(WORD.estPrice, "Est. Price")}</button></label>
        <label><span>{word(WORD.expiration, "Expiration")}</span><select data-create-contract-field="expiretime" style="width: 120px" bind:value={expireTime}>{#each expireOptions as option (option.value)}<option value={option.value}>{option.text}</option>{/each}</select></label>
        <label><span>{word(WORD.description, "Description (Optional)")}</span><input type="text" data-create-contract-field="description" maxlength="50" style="width: 220px" bind:value={description} /></label>
        <label class="cc-check"><input type="checkbox" data-create-contract-field="requestitems" bind:checked={requestItems} />{word(WORD.alsoRequest, "Also request items from buyer")}</label>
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
    <button type="button" data-create-contract-button="cancel" onclick={() => onClose?.()}>{word(WORD.cancel, "Cancel")}</button>
    {#if page > 0}
      <button type="button" data-create-contract-button="previous" onclick={() => { page = Math.max(0, page - 1); }}>{word(WORD.previous, "Previous")}</button>
    {/if}
    <button type="button" data-create-contract-button="next" disabled={busy || page > 2 || (page === 2 && type === 3)} title={page > 2 || (page === 2 && type === 3) ? "Not yet available here" : undefined}
      onclick={() => void next()}>{word(WORD.next, "Next")}</button>
  </footer>
</div>

<style>
  .cc { display: flex; flex-direction: column; height: 100%; box-sizing: border-box; padding: 0 6px; }
  .cc-top { display: flex; align-items: center; gap: 6px; height: 42px; overflow: visible; }
  .cc-top h2 { font-size: 16px; margin: 0; }
  .cc-form { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 2px; }
  .cc-form h3 { font-size: 12px; margin: 6px 0 2px; }
  .cc-form label { display: flex; align-items: center; gap: 6px; }
  .cc-indent { padding-left: 16px; justify-content: space-between; max-width: 260px; }
  .cc-form hr { border: 0; border-top: 1px solid rgba(255, 255, 255, 0.15); width: 100%; }
  .cc-limits { margin-top: auto; padding: 0 6px 8px; font-size: 10px; color: #999999; }
  .cc-buttons { display: flex; justify-content: center; gap: 6px; padding: 6px 0; }
  .cc-items { width: 100%; border-collapse: collapse; font-size: 12px; }
  .cc-items th { text-align: left; font-weight: normal; opacity: 0.7; }
  .cc-items td img { vertical-align: middle; margin-right: 4px; }
  .cc-items .num { text-align: right; }
  .cc-hint { opacity: 0.6; text-align: center; }
  .cc-volume { margin-top: auto; text-align: right; padding: 0 6px; }
  .cc-options { gap: 8px; padding-top: 8px; }
  .cc-options label > span { display: inline-block; width: 150px; }
  .cc-options .cc-check { padding-top: 10px; }
  .cc-buttons button { min-width: 84px; }
</style>
