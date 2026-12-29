<script lang="ts">
  import { onMount } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import { insuranceTarget } from "./insuranceTarget.ts";
  import { canViewCorporationInsurance, INSURANCE_PACKAGES, insuranceTerms, type InsurancePackage, type StationInsuranceShip } from "../bridge/stationInsurance.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { nameKey, resolvedName } from "../store/names.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import { showInfo } from "./showInfo.ts";
  import TypeIcon from "./TypeIcon.svelte";

  let { store, flow, placeID }: { store: ClientStore; flow: AppFlow; placeID: number } = $props();
  const names = $derived(store.names);
  const station = $derived(store.station);
  const split = $derived(canViewCorporationInsurance($station.online?.corpRole));
  const sections = $derived(split ? [false, true] : [false]);
  let ships = $state<readonly StationInsuranceShip[]>([]);
  let selected = $state<number | null>(null);
  let tier = $state<InsurancePackage>("Basic");
  let action = $state<"buy" | "cancel" | null>(null);
  let confirmed = $state(false);
  let busy = $state(false);
  let error = $state("");
  let status = $state("");
  const chosen = $derived(ships.find(ship => ship.itemID === selected));
  const terms = $derived(chosen ? insuranceTerms(chosen.insuredValue, tier) : null);
  const name = (typeID: number) => resolvedName($names.resolved, "type", typeID, "Ship");
  const isk = (amount: number) => amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " ISK";
  const packageOf = (fraction: number) => INSURANCE_PACKAGES[Math.round(fraction * 10) - 5] ?? `${Math.round(fraction * 100)}% payout`;
  /**
   * InsuranceWindow (station/insurance/base_insurance.py 223 to 400): one scroll of the pilot's ships (the corporation's
   * below for an accountant), its headers Type, From Date, To Date, Level, Name; each row the type's name, the contract's
   * start and end (FmtDate 'ls'), its level (GetInsuranceName: UI/Insurance/QuoteWindow/<package>) or '-', and the ship's
   * own name (cfg.evelocations); NothingToInsure where there is none; GetItemMenu Cancel Insurance for the pilot's own
   * contract, then the item's menu; a double click Insure; one Insure button centred below.
   */
  // svelte-ignore state_referenced_locally
  const words = store.words;
  const WORDS = ["UI/Common/Type", "UI/Common/DateWords/FromDate", "UI/Common/DateWords/ToDate", "UI/Insurance/InsuranceWindow/Level",
    "UI/Insurance/InsuranceWindow/Name", "UI/Insurance/InsuranceWindow/Commands/Insure", "UI/Insurance/InsuranceWindow/Commands/CancelInsurance",
    "UI/Insurance/InsuranceWindow/MyShips", "UI/Insurance/InsuranceWindow/CorpShips",
    "UI/Insurance/InsuranceWindow/NothingToInsure", "UI/Commands/ShowInfo", ...INSURANCE_PACKAGES.map((p) => `UI/Insurance/QuoteWindow/${p}`),
    "UI/Insurance/QuoteWindow/Title", "UI/Insurance/QuoteWindow/SelectInsuranceLevel", "UI/Insurance/QuoteWindow/Line", "UI/Common/Cost",
    "UI/Insurance/QuoteWindow/EstimatedPayout", "UI/Insurance/QuoteWindow/CurrentLevel", "UI/Common/Buttons/Cancel"];
  /**
   * InsuranceSvc.Insure: InsAskAcceptTerms (YES/NO, suppressible with Yes), then InsuranceTermsWindow (base_insurance.py
   * 433 to 560): the ship's 64 px icon beside its type's name, its own name and, where it has the pilot's contract,
   * CurrentLevel; SelectInsuranceLevel; a radio per quote (UI/Insurance/QuoteWindow/Line: the level's name, Cost, the
   * premium, EstimatedPayout and the payout), the 0.5 one (Basic) chosen; Insure (default) buying at once, and Cancel.
   * InsureFromBtn with nothing selected says SelectShipToInsure; Cancel Insurance asks InsAskUnInsure first.
   */
  async function startInsure(ship: StationInsuranceShip | undefined): Promise<void> {
    if (busy) return;
    if (!ship) { flow.sayDialog("SelectShipToInsure", null, "Select a ship to insure."); return; }
    pick(ship.itemID);
    if (!await flow.askDialog("InsAskAcceptTerms", null, "Do you accept the terms and conditions of this insurance?", "yesno", { suppressAnswer: "yes" })) return;
    tier = "Basic";
    action = "buy";
  }
  // an item menu's Insure (insuranceTarget): its ship's Insure started once the ships are read
  const insureRequests = insuranceTarget.requests;
  $effect(() => {
    const wanted = $insureRequests;
    // (not while the first read is busy: startInsure would return at once, the request taken)
    if (busy || wanted === null || !ships.some((ship) => Number(ship.itemID) === Number(wanted))) return;
    insuranceTarget.take();
    void startInsure(ships.find((ship) => Number(ship.itemID) === Number(wanted)));
  });
  async function askCancel(ship: StationInsuranceShip): Promise<void> {
    if (busy || !ship.contract) return;
    pick(ship.itemID);
    if (!await flow.askDialog("InsAskUnInsure", null, "Are you sure you want to cancel the insurance on this ship? The premium is not refunded.", "yesno")) return;
    action = "cancel";
    confirmed = true;
    finish();
  }
  function quoteLine(option: InsurancePackage, premium: number, payout: number): string {
    const template = $words.templates["UI/Insurance/QuoteWindow/Line"];
    const args = { name: word(`UI/Insurance/QuoteWindow/${option}`, option), cost: word("UI/Common/Cost", "Cost"), amount: isk(premium),
      payout: word("UI/Insurance/QuoteWindow/EstimatedPayout", "Estimated Payout"), price: isk(payout) };
    return typeof template === "string" ? plainText(formatTemplate(template, args, { nameOf: (kind, id) => resolvedName($names.resolved, kind, id, "") })) : `${args.name} - ${args.cost}: ${args.amount} - ${args.payout}: ${args.price}`;
  }
  const word = (label: string, fallback: string) => plainText($words.templates[label] ?? "") || fallback;
  const levelOf = (fraction: number) => { const p = packageOf(fraction); return word(`UI/Insurance/QuoteWindow/${p}`, p); };
  /** FmtDate(..., 'ls'): the date and the hours and minutes, as the client writes them. */
  function dateLs(time: number | null): string {
    if (time === null) return "-";
    const d = new Date(time);
    const p = (n: number) => String(n).padStart(2, "0");
    return `${d.getUTCFullYear()}.${p(d.getUTCMonth() + 1)}.${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
  }
  const shipName = (itemID: number) => { const own = $names.resolved[nameKey("evelocation", itemID)]; return typeof own === "string" ? own : ""; };
  $effect(() => {
    if (ships.length) flow.requestNames(ships.map((ship) => ({ kind: "evelocation" as const, id: ship.itemID })));
  });
  const rowMenu = new ContextMenu();
  function openRowMenu(event: MouseEvent, ship: StationInsuranceShip): void {
    event.preventDefault();
    pick(ship.itemID);
    const entries: (ContextEntry | null)[] = [];
    if (ship.contract) {
      entries.push({ label: word("UI/Insurance/InsuranceWindow/Commands/CancelInsurance", "Cancel Insurance"),
        run: () => void askCancel(ship) }, null);
    }
    entries.push({ label: word("UI/Commands/ShowInfo", "Show Info"), info: true, run: () => showInfo({ kind: "ship", itemID: ship.itemID, typeID: ship.typeID }) });
    rowMenu.open(event.clientX, event.clientY, entries);
  }

  async function run(task: () => Promise<void>): Promise<void> {
    if (busy) return;
    busy = true;
    error = "";
    status = "";
    try { await task(); }
    catch (cause) { error = panelErrorWords(cause); }
    finally { busy = false; }
  }

  function pick(shipID: number | null): void {
    selected = shipID;
    action = null;
    confirmed = false;
  }

  async function refresh(): Promise<void> {
    ships = await flow.loadStationInsurance(placeID);
    if (selected !== null && !ships.some(ship => ship.itemID === selected)) pick(null);
  }

  onMount(() => { flow.requestWords(WORDS); void run(refresh); });

  function finish(): void {
    const ship = chosen, quote = terms, what = action;
    if (!ship || !confirmed || !what || busy) return;
    // Clear approval before sending a write so a failed refresh cannot submit it again.
    confirmed = false;
    action = null;
    void run(async () => {
      if (what === "buy") {
        if (!quote) return;
        if (!await flow.buyStationInsurance(placeID, ship, tier)) {
          await refresh();
          return;
        }
      } else {
        if (!ship.contract) return;
        await flow.cancelStationInsurance(placeID, ship);
      }
      await refresh();
      const updated = ships.find(row => row.itemID === ship.itemID);
      if (!updated || (what === "buy" ? updated.contract?.fraction !== quote?.fraction : updated.contract !== null)) {
        throw new Error("The updated insurance contract could not be verified.");
      }
      status = what === "buy" ? tier + " insurance purchased." : "Insurance canceled.";
    });
  }
</script>

<div class="insurance" data-window="insurance" aria-busy={busy}>
  {#each sections as corporate}
    {@const rows = ships.filter(ship => ship.corporate === corporate)}
    <section data-insurance-owner={corporate ? "corporation" : "pilot"}>
      {#if split}
        <h3>{corporate ? word("UI/Insurance/InsuranceWindow/CorpShips", "Corporation Ships") : word("UI/Insurance/InsuranceWindow/MyShips", "My Ships")}</h3>
      {/if}
      <table class="hulls">
        <thead><tr><th>{word("UI/Common/Type", "Type")}</th><th>{word("UI/Common/DateWords/FromDate", "From Date")}</th>
          <th>{word("UI/Common/DateWords/ToDate", "To Date")}</th><th>{word("UI/Insurance/InsuranceWindow/Level", "Level")}</th>
          <th>{word("UI/Insurance/InsuranceWindow/Name", "Name")}</th></tr></thead>
        <tbody>
          {#each rows as ship (ship.itemID)}
            <tr class:sel={selected === ship.itemID} data-insurance-row={ship.itemID} oncontextmenu={(event) => openRowMenu(event, ship)}
              ondblclick={() => void startInsure(ship)}>
              <td>
                <button type="button" class="hull" aria-pressed={selected === ship.itemID} disabled={busy} onclick={() => pick(ship.itemID)}>
                  <TypeIcon typeID={ship.typeID} name={name(ship.typeID)} size="sm" />
                  {name(ship.typeID)}
                </button>
              </td>
              <td>{ship.contract ? dateLs(ship.contract.startsAt) : "-"}</td>
              <td>{ship.contract ? dateLs(ship.contract.expiresAt) : "-"}</td>
              <td>{ship.contract ? levelOf(ship.contract.fraction) : "-"}</td>
              <td>{shipName(ship.itemID)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
      {#if !rows.length && !busy && !error}<p>{word("UI/Insurance/InsuranceWindow/NothingToInsure", "You have nothing to insure.")}</p>{/if}
    </section>
  {/each}
  {#if error || status}<p role="status">{error || status}</p>{/if}
  {#if chosen && action === "buy"}
    <fieldset class="terms-window" disabled={busy} data-insurance-terms>
      <legend>{word("UI/Insurance/QuoteWindow/Title", "Insurance Quote")}</legend>
      <div class="terms-top">
        <TypeIcon typeID={chosen.typeID} name={name(chosen.typeID)} size="lg" />
        <div class="terms-ship">
          <span>{name(chosen.typeID)}</span>
          {#if shipName(chosen.itemID)}<span>{shipName(chosen.itemID)}</span>{/if}
          {#if chosen.contract}<span data-insurance-current>{word("UI/Insurance/QuoteWindow/CurrentLevel", "Current level") + ": " + levelOf(chosen.contract.fraction)}</span>{/if}
        </div>
      </div>
      <h3 class="terms-caption">{word("UI/Insurance/QuoteWindow/SelectInsuranceLevel", "Select Insurance Level")}</h3>
      {#each INSURANCE_PACKAGES as option (option)}
        {@const details = insuranceTerms(chosen.insuredValue, option)!}
        <label class="terms" data-insurance-quote={option}>
          <input type="radio" name="insurance-package" value={option} bind:group={tier} />
          <span>{quoteLine(option, details.premium, details.payout)}</span>
        </label>
      {/each}
      <div class="actions">
        <button type="button" class="default" disabled={busy || !terms} onclick={() => { confirmed = true; finish(); }}>{word("UI/Insurance/InsuranceWindow/Commands/Insure", "Insure")}</button>
        <button type="button" onclick={() => (action = null)}>{word("UI/Common/Buttons/Cancel", "Cancel")}</button>
      </div>
    </fieldset>
  {:else}
    <div class="actions">
      <button type="button" disabled={busy} onclick={() => void startInsure(chosen)}>{word("UI/Insurance/InsuranceWindow/Commands/Insure", "Insure")}</button>
    </div>
  {/if}
</div>

<style>
  .insurance { font-size: 13px; }
  .hulls { width: 100%; border-collapse: collapse; text-align: left; }
  th, td { padding: 4px; border-bottom: 1px solid rgb(255 255 255 / .12); }
  .hull { display: flex; align-items: center; gap: 6px; text-align: left; }
  .hull[aria-pressed="true"] { outline: 1px solid var(--theme-focus, #58a7bf); }
  fieldset { margin: 12px 0 0; border: 1px solid rgb(255 255 255 / .2); }
  .terms { display: flex; align-items: center; gap: 6px; padding: 3px 0; font-size: 12px; }
  .terms-top { display: flex; gap: 6px; margin: 2px 2px 6px; }
  .terms-ship { display: flex; flex-direction: column; padding: 0 6px; }
  .terms-caption { margin: 0 0 4px; font-size: 14px; font-weight: normal; }
  .actions { display: flex; flex-wrap: wrap; justify-content: end; gap: 6px; margin-top: 12px; }
  /* The Insure button centred below the scroll, 16 down. */
  .actions:has(> button:only-child) { justify-content: center; margin-top: 16px; }
  tr.sel { background: rgb(255 255 255 / .08); }
</style>
