<script lang="ts">
  import { onMount } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { iskWords } from "../bridge/questions.ts";
  import { SECURITY_PROCESSING_FEE, SECURITY_TAGS, securityTagSteps } from "../bridge/securityOffice.ts";

  let { store, flow, stationID }: { store: ClientStore; flow: AppFlow; stationID: number } = $props();
  const station = $derived(store.station);
  const inventory = $derived(store.inventory);
  const names = $derived(store.names);
  const wallet = $derived(store.wallet);
  const words = $derived(store.words);
  const OFFICE = "UI/SecurityOffice/";
  const HEADING = OFFICE + "HeaderCaption";
  const DESCRIPTION = OFFICE + "WindowSubheaderDescription";
  const EXCHANGE = OFFICE + "ExchangeTags";
  const COST = OFFICE + "AdditionalCost";
  // securityOfficeConst.SEC_BAND_DATA gives the feedback for the selected target.
  const bands = [
    { min: -10, max: -5, pve: 1, pvp: 1 },
    { min: -5, max: -4.5, pve: 1, pvp: 2 },
    { min: -4.5, max: -4, pve: 2, pvp: 2 },
    { min: -4, max: -3.5, pve: 3, pvp: 2 },
    { min: -3.5, max: -3, pve: 4, pvp: 2 },
    { min: -3, max: -2.5, pve: 5, pvp: 2 },
    { min: -2.5, max: -2, pve: 6, pvp: 2 },
    { min: 0, max: 10, pve: 7, pvp: 2 },
  ] as const;
  const word = (label: string) => plainText($words.templates[label] ?? "");
  const hint = (kind: "Pve" | "Pvp", index: number) => OFFICE + "SecBandHint" + kind + index;
  let fees = $state<ReadonlyMap<number, number | null> | null>(null);
  let selected = $state<{ current: number | null; count: number } | null>(null);
  let busy = $state(false);
  let error = $state("");
  let receipt = $state("");

  onMount(() => {
    flow.requestOwnSecurityStatus();
    flow.requestWords([HEADING, DESCRIPTION, EXCHANGE, COST, "UI/Util/FmtIsk", "UI/Util/FmtIskNoDecimal", ...new Set(bands.flatMap(band => [hint("Pve", band.pve), hint("Pvp", band.pvp)]))]);
    flow.requestNames(SECURITY_TAGS.map(tag => ({ kind: "type", id: tag.typeID })));
    void flow.loadInventory().catch(() => {});
    void flow.loadWallet().catch(() => {});
    void Promise.all(SECURITY_TAGS.map(async ({ typeID }) => {
      const facts = await flow.typeDogmaFacts(typeID).catch(() => null);
      return [typeID, facts?.attributes.find(([id]) => id === SECURITY_PROCESSING_FEE)?.[1] ?? null] as const;
    })).then(rows => { fees = new Map(rows); });
  });

  const current = $derived($station.ownSecurityStatus);
  const steps = $derived(current === null ? [] : securityTagSteps(current));
  const count = $derived(selected?.current === current ? Math.min(selected?.count ?? 0, steps.length) : 0);
  const target = $derived(steps[count - 1]?.status ?? current);
  const band = $derived(target === null ? undefined : bands.find(({ min, max }) => min <= target && target < max));
  const rows = $derived(SECURITY_TAGS.map(tag => {
    const owned = $inventory.stationID !== stationID ? null : $inventory.hangar.rows
      .filter(item => item.typeID === tag.typeID && item.ownerID === $station.online?.characterID &&
        item.locationID === stationID && item.flagID === 4)
      .reduce((sum, item) => sum + item.quantity, 0);
    const required = steps.slice(0, count).filter(step => step.typeID === tag.typeID).length;
    return { ...tag, owned, required, fee: fees?.get(tag.typeID) ?? null };
  }));
  const quote = $derived(rows.some(row => row.required > 0 && row.fee === null) ? null :
    rows.reduce((sum, row) => sum + row.required * (row.fee ?? 0), 0));
  const balance = $derived($wallet.cashBalance === null ? null : Number($wallet.cashBalance));
  const canExchange = $derived(!busy && count > 0 && quote !== null && balance !== null && balance >= quote &&
    rows.every(row => row.required === 0 || (row.owned !== null && row.owned >= row.required)));
  const statusText = (value: number | null) => value === null ? "—" : value.toFixed(2);
  function writeIsk(amount: number, places: number): string {
    return iskWords(amount, places, $words.templates, (kind, id) => resolvedName($names.resolved, kind, id, "")) ??
      amount.toLocaleString(undefined, { minimumFractionDigits: places, maximumFractionDigits: places }) + " ISK";
  }
  const cost = $derived(quote === null ? "Additional Cost —" : $words.templates[COST]
    ? plainText(formatTemplate($words.templates[COST], { cost: quote }, { writeIsk }))
    : "Additional Cost " + writeIsk(quote, 2));

  async function exchange(): Promise<void> {
    if (!canExchange || current === null || target === null) return;
    const chosen = target;
    busy = true;
    error = receipt = "";
    try {
      await flow.exchangeSecurityTags(stationID, chosen, current);
      receipt = "Security status updated to " + statusText(chosen) + ".";
    } catch (cause) {
      error = panelErrorWords(cause);
    } finally {
      busy = false;
    }
  }
</script>

<div class="security-office" data-window="securityOffice">
  <header class="security-intro">
    <h3>{word(HEADING) || "Security Office"}</h3>
    {#if word(DESCRIPTION)}<p>{word(DESCRIPTION)}</p>{/if}
  </header>
  <div class="status">
    <span>Current security <strong>{statusText(current)}</strong></span>
    <span>Target security <strong>{statusText(target)}</strong></span>
  </div>
  <label class="target">
    <span>Security increase</span>
    <input type="range" min="0" max={steps.length} step="1" value={count}
      aria-valuetext={statusText(target)} disabled={steps.length === 0 || busy}
      oninput={event => {
        selected = { current, count: event.currentTarget.valueAsNumber };
        error = receipt = "";
      }} />
  </label>
  <table>
    <thead><tr><th scope="col">Security tag</th><th scope="col">In hangar</th><th scope="col">Required</th></tr></thead>
    <tbody>
      {#each rows as row (row.typeID)}
        <tr class:short={row.owned !== null && row.required > row.owned}>
          <th scope="row">{resolvedName($names.resolved, "type", row.typeID, row.name)}</th>
          <td>{row.owned ?? "—"}</td><td>{row.required}</td>
        </tr>
      {/each}
    </tbody>
  </table>
  <div class="actions">
    <span class="fee" class:short={quote !== null && balance !== null && quote > balance}>
      <strong>{cost}</strong>
    </span>
    <button type="button" disabled={!canExchange} onclick={() => void exchange()}>
      {busy ? "Exchanging…" : word(EXCHANGE) || "Exchange Tags"}
    </button>
  </div>
  {#if band}
    <div class="security-hints">
      {#if word(hint("Pve", band.pve))}<p>{word(hint("Pve", band.pve))}</p>{/if}
      {#if word(hint("Pvp", band.pvp))}<p>{word(hint("Pvp", band.pvp))}</p>{/if}
    </div>
  {/if}
  <p class="availability">
    {#if error}<span class="short" role="alert">{error}</span>
    {:else if receipt}<span role="status">{receipt}</span>
    {:else if current === null}Reading security status…
    {:else if steps.length === 0}Your security status is already at or above 0.00.
    {/if}
  </p>
</div>

<style>
  .security-office { display: grid; gap: 6px; padding: 10px 12px; color: #e2e5e3; font-size: 13px; }
  .security-intro { text-align: center; }
  .security-intro h3 { margin: 0; font-size: 15px; }
  .security-intro p, .security-hints p { margin: 0; color: #b0b9b5; }
  .security-hints { display: grid; gap: 2px; }
  .status, .actions { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
  strong { margin-left: 6px; font-variant-numeric: tabular-nums; }
  .target { display: grid; grid-template-columns: auto 1fr; align-items: center; gap: 12px; }
  .target input { width: 100%; accent-color: #7bbdb8; }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: 4px 6px; text-align: right; font-weight: normal; }
  th:first-child { text-align: left; }
  thead { color: #aab3af; border-bottom: 1px solid #464d4a; }
  tbody tr:nth-child(odd) { background: #ffffff08; }
  .short { color: #ff9690; }
  .availability { color: #b0b9b5; margin: 0; }
</style>
