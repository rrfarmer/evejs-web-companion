<script lang="ts">
  import type { AppFlow } from "../app/flow.ts";
  import { formatTemplate, plainText, type TemplateArguments } from "../bridge/clientWords.ts";
  import { CONTRACT_TITLE_LABELS, contractTitle, contractStatusLabel, formatIsk } from "../bridge/contracts.ts";
  import { containerFlagLabel } from "../bridge/containerContents.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import type { ContractDetail } from "../store/types.ts";
  import { contractDamageText, contractItemDetails, ITEM_LIST_WORDS, orderedContractItems, shortDateTime } from "./contractPresentation.ts";
  import { showInfo } from "./showInfo.ts";
  import { typeIconUrl } from "./typeIcons.ts";

  let { flow, store }: { flow: AppFlow; store: ClientStore } = $props();
  const created = $derived(flow.createdContracts);
  const station = $derived(store.station);
  const names = $derived(store.names);
  const words = $derived(store.words);
  const labels = {
    tab: "UI/Contracts/ContractsWindow/ContractWithNum", by: "UI/Contracts/ContractsWindow/IssuedBy",
    description: "UI/Contracts/ContractsWindow/InfoByIssuer", location: "UI/Contracts/ContractsWindow/Location",
    availability: "UI/Contracts/ContractsWindow/Availability", private: "UI/Generic/Private", public: "UI/Generic/Public",
    expiry: "UI/Contracts/ContractsWindow/Expiration", exchange: "UI/Contracts/ContractsWindow/ItemExchange",
    status: "UI/Contracts/ContractsWindow/Status", issued: "UI/Contracts/ContractsWindow/DateIssued",
    pay: "UI/Contracts/ContractsWindow/BuyerWillPay", receive: "UI/Contracts/ContractsWindow/BuyerWillGet",
    empty: "UI/Contracts/ContractEntry/NoneParen", damaged: "UI/Contracts/ContractsService/PercentDamaged",
  };
  const columns = [
    ["UI/Contracts/ContractsWindow/Name", "Name"], ["UI/Inventory/ItemQuantityShort", "Qty"],
    ["UI/Common/Type", "Type"], ["UI/Common/Category", "Category"], ["UI/Common/Details", "Details"],
  ] as const;
  $effect(() => { flow.requestWords([...Object.values(labels), ...ITEM_LIST_WORDS, ...CONTRACT_TITLE_LABELS]); });
  const word = (key: string, fallback = "", values: TemplateArguments = {}) =>
    plainText(formatTemplate($words.templates[key] ?? "", values, {
      nameOf: (kind, id) => resolvedName($names.resolved, kind, id, ""),
    })) || fallback;
  const batch = $derived($created && $created.pilot === $station.online?.characterID ? $created : null);
  let selected = $state<number | null>(null);
  const active = $derived(selected && batch?.ids.includes(selected) ? selected : batch?.ids[0] ?? null);
  let detail = $state.raw<ContractDetail | null>(null);
  let failed = $state(false);
  let retry = $state(0);
  let tabs = $state<HTMLDivElement>();
  let blueprints = $state.raw<ReadonlySet<number>>(new Set());
  let hp = $state.raw<Readonly<Record<number, number>>>({});
  // Each batch owns a fresh cache. Selecting a tab never replaces the ordinary contract details.
  const cache = $derived.by(() => {
    void batch;
    return new Map<number, Promise<ContractDetail | null>>();
  });
  $effect(() => {
    const id = active, details = cache;
    void retry;
    detail = null;
    failed = false;
    hp = {};
    blueprints = new Set();
    if (!id) return;
    let current = true;
    const request = details.get(id) ?? flow.createdContractDetail(id);
    details.set(id, request);
    void request.then(async result => {
      if (!current) return;
      if (!result) { failed = true; details.delete(id); return; }
      detail = result;
      const c = result.contract;
      const typeIDs = [...new Set(result.items.map(item => item.typeID))];
      const owners = [c.forCorp ? c.issuerCorpID : c.issuerID, c.assigneeID].filter((n): n is number => !!n);
      flow.requestNames([
        ...owners.map(id => ({ kind: "owner" as const, id })),
        ...typeIDs.flatMap(id => [{ kind: "typeGroup" as const, id }, { kind: "typeCategory" as const, id }]),
      ]);
      flow.requestWords(result.items.flatMap(row => {
        const flag = containerFlagLabel(row.flagID ?? null);
        return flag ? [flag[0]] : [];
      }));
      const damaged = result.items.filter(item => item.damage).map(item => item.typeID);
      const [facts, attrs] = await Promise.all([
        flow.typeFacts(typeIDs).catch(() => null),
        damaged.length ? flow.typeAttributes(damaged, [9]).catch(() => null) : null,
      ]);
      if (!current) return;
      blueprints = new Set(typeIDs.filter(typeID => facts?.get(typeID)?.categoryID === 9));
      hp = Object.fromEntries(damaged.map(typeID => [typeID, attrs?.[typeID]?.[9] ?? 0]));
    }).catch(() => {
      details.delete(id);
      if (current) failed = true;
    });
    return () => { current = false; };
  });
  function cycle(event: KeyboardEvent, index: number): void {
    if (!batch) return;
    const ids = batch.ids;
    const next = event.key === "ArrowRight" ? (index + 1) % ids.length
      : event.key === "ArrowLeft" ? (index + ids.length - 1) % ids.length
      : event.key === "Home" ? 0 : event.key === "End" ? ids.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    selected = ids[next]!;
    tabs?.querySelectorAll("button")[next]?.focus();
  }
</script>

<section class="created" data-created-contracts>
  {#if batch}
    <div class="tabs" role="tablist" aria-label="Created contracts" bind:this={tabs}>
      {#each batch.ids as id, index (id)}
        <button type="button" role="tab" tabindex={id === active ? 0 : -1} id={"created-tab-" + id}
          aria-controls="created-content" aria-selected={id === active} data-created-contract={id}
          onkeydown={(event) => cycle(event, index)} onclick={() => { selected = id; }}>
          {word(labels.tab, `Contract ${index + 1}`, { contractNum: index + 1 })}
        </button>
      {/each}
    </div>
    <div class="result" id="created-content" role="tabpanel" aria-labelledby={"created-tab-" + active} tabindex="0">
      {#if failed}
        <p role="alert">The contract could not be loaded. <button type="button" onclick={() => retry++}>Retry</button></p>
      {:else if !detail || detail.contract.contractID !== active}
        <p role="status">Loading contract…</p>
      {:else}
        {@const c = detail.contract}
        {@const given = detail.items.filter(item => item.inCrate)}
        {@const hull = given.find(item => !item.parentID)}
        {@const issuer = c.forCorp ? c.issuerCorpID : c.issuerID}
        {@const issuerName = resolvedName($names.resolved, "owner", issuer, "")}
        {@const exchange = word(labels.exchange, "Item Exchange")}
        {@const title = contractTitle(c, detail.items, (label, args) => word(label, "", args))}
        <h2>
          {#if hull && typeIconUrl(hull.typeID)}<img width="36" height="36" src={typeIconUrl(hull.typeID)} alt="" />{/if}
          <button type="button" class="link" onclick={() => void flow.openContract(c.contractID)}>
            {title || (hull ? resolvedName($names.resolved, "type", hull.typeID, exchange) : exchange)} ({exchange})
          </button>
        </h2>
        <dl>
          <dt>{word(labels.description, "Info by Issuer")}</dt><dd>{c.title || word(labels.empty, "(None)")}</dd>
          <dt>{word("UI/Common/Type", "Type")}</dt><dd>{exchange}</dd>
          <dt>{word(labels.by, "Issued By")}</dt>
          <dd><button class="link" type="button" onclick={() => showInfo(c.forCorp ? { kind: "corporation", corporationID: issuer } : { kind: "character", characterID: issuer })}>{issuerName || resolvedName($names.resolved, "character", issuer, "")}</button></dd>
          <dt>{word(labels.availability, "Availability")}</dt>
          <dd>{c.assigneeID ? `${word(labels.private, "Private")} · ${resolvedName($names.resolved, "owner", c.assigneeID, "")}` : word(labels.public, "Public")}</dd>
          <dt>{word(labels.status, "Status")}</dt><dd>{contractStatusLabel(c.status)}</dd>
          <dt>{word(labels.location, "Location")}</dt><dd><button type="button" class="link"
            onclick={() => showInfo({ kind: "spaceObject", itemID: c.startStationID, typeID: null })}>
            {resolvedName($names.resolved, "station", c.startStationID, "")}</button></dd>
          <dt>{word(labels.issued, "Date Issued")}</dt><dd>{shortDateTime(c.dateIssued)}</dd>
          <dt>{word(labels.expiry, "Expiration")}</dt><dd>{shortDateTime(c.dateExpired)}</dd>
        </dl>
        <dl class="payment">
          <dt>{word(labels.pay, "Buyer will pay")}</dt><dd>{formatIsk(c.price)}</dd>
        </dl>
        <h3>{word(labels.receive, "Buyer will get")}</h3>
        <table>
          <thead><tr>{#each columns as [label, fallback]}<th>{word(label, fallback)}</th>{/each}</tr></thead>
          <tbody>
            {#each orderedContractItems(given) as { item, sublevel }}
              {@const icon = typeIconUrl(item.typeID)}
              {@const damage = contractDamageText(item, hp[item.typeID] ?? null, word)}
              <tr class:child={sublevel > 0} data-created-type={item.typeID}>
                <td><button type="button" class="link" onclick={() => showInfo({ kind: "type", typeID: item.typeID })}>
                  {#if icon}<img src={icon} width="20" height="20" alt="" />{/if}
                  {resolvedName($names.resolved, "type", item.typeID, "")}
                </button></td>
                <td>{Math.max(1, item.quantity).toLocaleString("en-US")}</td>
                <td>{resolvedName($names.resolved, "typeGroup", item.typeID, "")}</td>
                <td>{resolvedName($names.resolved, "typeCategory", item.typeID, "")}</td>
                <td>{contractItemDetails(item, c.status === 3 || c.status === 4, blueprints.has(item.typeID), word)}
                  {#if damage}<span class="damage">{damage}</span>{/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      {/if}
    </div>
  {/if}
</section>

<style>
  .created { height: 100%; display: flex; flex-direction: column; font-size: 13px; }
  .tabs { display: flex; flex: none; overflow-x: auto; border-bottom: 1px solid #ffffff25; }
  .tabs button { flex: 1 0 auto; color: #bec4c9; background: none; border: 0; border-bottom: 2px solid transparent; }
  .tabs button[aria-selected="true"] { color: white; border-bottom-color: currentColor; background: #ffffff14; }
  .result { overflow: auto; flex: 1; min-height: 0; padding: 4px; }
  .created .link { display: inline-flex; align-items: center; gap: 5px; min-height: 0; color: #a5def7; background: none; padding: 0; border: 0; text-align: left; font: inherit; }
  .created .link:hover { color: white; text-decoration: underline; }
  .created img { flex: none; }
  h2 { display: flex; align-items: center; gap: 10px; font-size: 16px; margin: 8px 0; }
  dl { display: grid; grid-template-columns: minmax(100px, 24%) 1fr; gap: 3px 10px; margin: 8px 0; }
  dt, h3 { font-weight: bold; text-transform: uppercase; font-size: 12px; color: #bfc7cf; }
  dd { margin: 0; overflow-wrap: anywhere; }
  .payment { border-top: 1px solid #ffffff24; padding-top: 9px; }
  .payment dd { font-weight: bold; color: #8fd0aa; }
  h3 { margin: 12px 0 4px; }
  table { border-collapse: collapse; width: 100%; font-size: 12px; }
  td, th { padding: 4px; text-align: left; border-bottom: 1px solid #ffffff12; vertical-align: middle; }
  .child td:first-child { padding-left: 20px; }
  .damage { color: #ff7676; }
</style>
