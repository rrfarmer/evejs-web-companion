<script lang="ts">
  // OfficesPanel's buttons (dockedUI/offices.py _load_buttons): a ButtonGroup at the bottom, each button stretched -
  // RentOffice where the pilot may rent and the corporation has none here, UnrentOffice where it may give one up and has
  // one, MoveHeadquartersHere where the headquarters may move and is elsewhere, ReleaseItems for a director whose
  // corporation has no office here but items impounded. Their confirms are the client's: AskPayOfficeRentalFee
  // (cost, duration rentalPeriodOffice * DAY), crpUnrentOfficeWithContent where the office holds items, else
  // crpUnrentOffice (officeName), CrpJunkAcceptCost in flow.releaseStationOfficeImpound; Move HQ asks nothing.
  import { onMount } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import { formatIsk } from "./isk.ts";

  let { store, flow, disabled = false }: { store: ClientStore; flow: AppFlow; disabled?: boolean } = $props();
  const station = $derived(store.station);
  const inventory = $derived(store.inventory);
  const words = $derived(store.words);
  const names = $derived(store.names);
  const labels = {
    rent: "UI/Station/Lobby/RentOffice",
    unrent: "UI/Station/Hangar/UnrentOffice",
    moveHQ: "UI/Station/Lobby/MoveHeadquartersHere",
    release: "UI/Inventory/ReleaseItems",
  };
  const word = (label: string, fallback: string) => plainText($words.templates[label] ?? "") || fallback;
  onMount(() => flow.requestWords([...Object.values(labels), "dialog:AskPayOfficeRentalFee/title", "dialog:AskPayOfficeRentalFee/body",
    "dialog:crpUnrentOffice/title", "dialog:crpUnrentOffice/body", "dialog:crpUnrentOfficeWithContent/title", "dialog:crpUnrentOfficeWithContent/body"]));

  /** carbon DAY: a day in FILETIME ticks. */
  const DAY = 864_000_000_000n;
  const offices = $derived($station.offices);
  const place = $derived($station.online?.structureID ?? $station.online?.stationID ?? null);
  const scope = $derived(`${$station.online?.characterID}:${$station.online?.corporationID}:${place}`);
  const canRent = $derived(place !== null && offices?.available && offices.canRent && !offices.ownOffice);
  const canUnrent = $derived(place !== null && offices?.available && offices.canGiveUp && offices.ownOffice);
  const stationID = $derived($station.online?.structureID ? null : $station.online?.stationID ?? null);
  const canMoveHQ = $derived(stationID !== null && offices?.available && offices.canGiveUp &&
    offices.headquartersID !== undefined && offices.headquartersID !== stationID);
  const canRelease = $derived(stationID !== null && offices?.available && offices.canGiveUp && offices.impounded && !offices.ownOffice);
  $effect(() => { if (place !== null) flow.requestNames([{ kind: "evelocation", id: place }]); });
  const officeName = $derived(place === null ? "" : resolvedName($names.resolved, "evelocation", place, ""));
  let error = $state<{ scope: string; text: string } | null>(null);
  let busy = $state(false);

  async function run(action: (currentScope: string) => Promise<void>): Promise<void> {
    if (busy || disabled) return;
    const currentScope = scope;
    busy = true;
    error = null;
    try {
      await action(currentScope);
    } catch (cause) {
      if (scope === currentScope) error = { scope, text: panelErrorWords(cause) };
    } finally {
      busy = false;
    }
  }

  // OfficesPanel._rent_office: GetCostForOpeningOffice, AskPayOfficeRentalFee (YESNO), then RentOffice(cost)
  async function rentOffice(currentScope: string): Promise<void> {
    const quote = await flow.quoteStationOffice();
    if (scope !== currentScope || !canRent) return;
    const yes = await flow.askDialog("AskPayOfficeRentalFee",
      { type: "dict", entries: [["cost", quote.cost], ["duration", { type: "long", value: (BigInt(quote.days) * DAY).toString() }]] },
      `Renting an office here costs ${formatIsk(quote.cost.toFixed(2))} for ${quote.days} days. Pay it?`, "yesno");
    if (!yes || scope !== currentScope || !canRent) return;
    await flow.rentStationOffice(quote);
    await flow.loadStationOffices();
  }

  async function readOfficeContents(): Promise<boolean> {
    await flow.loadCorpHangar();
    const corp = inventory.get().corp;
    if (!corp.available || !corp.loaded || !corp.divisions.length || corp.divisions.some(division => division.error)) {
      throw new Error("The office contents could not be checked.");
    }
    return corp.divisions.some(division => division.rows.length > 0);
  }

  // OfficesPanel._unrent_office: IsEmptyOffice picks the question, YESNO, then UnrentOffice
  async function unrentOffice(currentScope: string): Promise<void> {
    const hasItems = await readOfficeContents();
    if (scope !== currentScope || !canUnrent) return;
    const yes = hasItems
      ? await flow.askDialog("crpUnrentOfficeWithContent", { type: "dict", entries: [] },
        "The office still holds items. Giving it up impounds them. Give it up?", "yesno")
      : await flow.askDialog("crpUnrentOffice", { type: "dict", entries: [["officeName", officeName]] },
        `Give up your corporation's office at ${officeName || "this station"}?`, "yesno");
    if (!yes || scope !== currentScope || !canUnrent) return;
    await flow.giveUpStationOffice();
    await flow.loadStationOffices();
    await flow.loadCorpHangar();
  }
</script>

{#if canRent || canUnrent || canMoveHQ || canRelease || (error?.scope === scope)}
  <div class="office-actions" aria-busy={busy} data-office-buttons>
    {#if error?.scope === scope}<p role="status">{error.text}</p>{/if}
    <div>
      {#if canRent}
        <button type="button" data-office-rent disabled={busy || disabled} onclick={() => run(rentOffice)}>{word(labels.rent, "Rent Office")}</button>
      {/if}
      {#if canUnrent}
        <button type="button" data-office-unrent disabled={busy || disabled} onclick={() => run(unrentOffice)}>{word(labels.unrent, "Unrent Office")}</button>
      {/if}
      {#if canMoveHQ && stationID !== null}
        <button type="button" disabled={busy || disabled}
          onclick={() => { const target = stationID; if (target !== null) void run(() => flow.moveCorporationHeadquartersHere(target)); }}>
          {word(labels.moveHQ, "Move Headquarters Here")}
        </button>
      {/if}
      {#if canRelease && stationID !== null}
        <button type="button" disabled={busy || disabled}
          onclick={() => { const target = stationID; if (target !== null) void run(() => flow.releaseStationOfficeImpound(target)); }}>
          {word(labels.release, "Release Items")}
        </button>
      {/if}
    </div>
  </div>
{/if}

<style>
  .office-actions { display: grid; gap: 6px; padding: 6px 4px; font: 12px/1.35 var(--font); }
  .office-actions div { display: flex; gap: 6px; }
  .office-actions p { margin: 0; }
  button { flex: 1; color: inherit; font: inherit; cursor: pointer; padding: 4px 8px; text-align: center;
    background: rgba(255, 255, 255, 0.07); border: 1px solid rgba(255, 255, 255, 0.20); }
  button:disabled { opacity: .5; cursor: default; }
</style>
