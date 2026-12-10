<script lang="ts">
  import { getContext, onMount, tick } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { securityStatusReason, type SecurityStatusTransaction } from "../bridge/securityStatusHistory.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import { sortScrollRows } from "../bridge/scrollSort.ts";
  import { selectScrollRow } from "../bridge/scrollSelection.ts";
  import { ContextMenu } from "../play/contextMenu.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName, type NameRef } from "../store/names.ts";
  import LabelText from "./LabelText.svelte";
  import { linkFollowerOf } from "./linkFollowers.ts";

  let { store, flow }: { store: ClientStore; flow: AppFlow } = $props();
  const showDetails = getContext<((flow: AppFlow, title: string, markup: string, closeLabel: string, shift: boolean) => void) | undefined>(
    "openSecurityStatusDetails",
  );
  const words = $derived(store.words);
  const names = $derived(store.names);
  const reasonPath = "UI/Generic/FormatStandingTransactions/";
  const scrollPath = "UI/CharacterSheet/CharacterSheetWindow/SecurityStatusScroll/";
  const columns = [
    ["UI/Common/Date", "Date"],
    ["UI/Common/Change", "Change"],
    ["UI/CharacterSheet/CharacterSheetWindow/SecurityStatus", "Security Status"],
    [scrollPath + "Subject", "Subject"],
  ] as const;
  const detailLabel = "UI/Standings/TransactionWindow/Details";
  const detailsLabel = "UI/Common/Details";
  const closeLabel = "UI/Common/Buttons/Close";
  const emptyLabel = scrollPath + "NoSecurityStatusChanges";
  const changeLabel = scrollPath + "Persentage";
  const dateLabel = "/Carbon/UI/Common/DateTime/DateLongShort";
  const menu = new ContextMenu();
  const word = (label: string, fallback: string) => $words.templates[label] || fallback;
  const followerOf = (url: string, text: string) => linkFollowerOf(url, flow, null, label => word(label, ""), text);
  const context = $derived({ nameOf: (kind: NameRef["kind"], id: number) => resolvedName($names.resolved, kind, id, "") });
  let rows = $state.raw<readonly SecurityStatusTransaction[] | null>(null);
  let selected = $state.raw<SecurityStatusTransaction | null>(null);
  let selectedRows = $state.raw<ReadonlySet<SecurityStatusTransaction>>(new Set());
  let selectionAnchor: number | null = null;
  let error = $state("");
  const sort = $derived(flow.scrollSortPreference("charsheet_securitystatus"));
  const sortPreference = $derived(sort.value);
  const headers = $derived(columns.map(([label, fallback]) => plainText(word(label, fallback))));
  const sortColumn = $derived(Math.max(0, headers.indexOf($sortPreference.by ?? "")));
  let modal: HTMLDialogElement | undefined = $state();

  function subject(row: SecurityStatusTransaction) {
    const [suffix, fallback] = securityStatusReason(row.eventTypeID);
    return plainText(word(reasonPath + "subject" + suffix, fallback));
  }
  function body(row: SecurityStatusTransaction) {
    const [suffix, , fallback] = securityStatusReason(row.eventTypeID);
    const owner = row.otherOwnerID === null ? "" : context.nameOf("owner", row.otherOwnerID);
    const label = row.eventTypeID === 380 || row.eventTypeID === 386 ? "ResetBySlashCmd" : suffix;
    return formatTemplate(word(reasonPath + "message" + label, fallback),
      { name: owner, ownerName: owner, locationID: row.locationID, typeID: row.otherTypeID }, context);
  }
  function change(row: SecurityStatusTransaction) {
    if (row.modification === null) return "";
    return plainText(formatTemplate(word(changeLabel, "{[numeric]value, decimalPlaces=4}%"),
      { value: row.modification * 100, decimalPlaces: 4 }, context));
  }
  function date(row: SecurityStatusTransaction) {
    return plainText(formatTemplate(word(dateLabel, "{[datetime]datetime, date=long, time=short}"),
      { datetime: row.eventDate.toString() }, context));
  }

  const ordered = $derived(sortScrollRows(rows ?? [],
    row => [date(row), change(row), "<right>" + row.newValue.toFixed(2) + "</right>", subject(row)].join("<t>"),
    sortColumn, $sortPreference.reversed,
    (row, column) => column === 0 ? row.eventDate : column === 1 ? row.modification : null));

  onMount(() => {
    let active = true;
    flow.requestWords([...columns.map(([label]) => label), detailLabel, detailsLabel, closeLabel, emptyLabel, changeLabel, dateLabel]);
    void flow.securityStatusHistory().then(result => {
      if (!active) return;
      const labels = new Set<string>(), refs: NameRef[] = [];
      for (const row of result) {
        const [suffix] = securityStatusReason(row.eventTypeID);
        if (suffix) {
          labels.add(reasonPath + "subject" + suffix);
          labels.add(reasonPath + "message" + (suffix === "SetBySlashCmd" ? "ResetBySlashCmd" : suffix));
        }
        if (row.otherOwnerID) refs.push({ kind: "owner", id: row.otherOwnerID });
        if (row.otherTypeID) refs.push({ kind: "type", id: row.otherTypeID });
        if (row.locationID) refs.push({ kind: "system", id: row.locationID });
      }
      flow.requestWords([...labels]);
      flow.requestNames(refs);
      rows = result;
    }).catch(cause => { if (active) error = panelErrorWords(cause); });
    return () => { active = false; menu.close(); };
  });

  async function open(row: SecurityStatusTransaction, shift = false) {
    if (showDetails) {
      showDetails(flow, word(detailLabel, "Transaction Details"), body(row), word(closeLabel, "Close"), shift);
      return;
    }
    selected = row;
    await tick();
    if (modal && !modal.open) modal.showModal();
  }
  function selectRow(event: MouseEvent, row: SecurityStatusTransaction) {
    (event.currentTarget as HTMLTableRowElement).querySelector("button")?.focus({ preventScroll: true });
    selectAt(ordered.indexOf(row), event.shiftKey, event.ctrlKey || event.metaKey);
  }

  function selectAt(index: number, shift: boolean, additive: boolean) {
    const next = selectScrollRow(ordered, selectedRows, selectionAnchor, index, shift, additive);
    selectedRows = next.rows;
    selectionAnchor = next.anchor;
  }

  function browseRows(event: KeyboardEvent) {
    const upward = event.key === "ArrowUp";
    const additive = event.ctrlKey || event.metaKey;
    const indexes = ordered.flatMap((row, index) => selectedRows.has(row) ? [index] : []);
    const first = indexes[0], last = indexes.at(-1);
    let next: number;
    if (first === undefined || last === undefined) next = upward ? ordered.length - 1 : 0;
    else if (event.shiftKey && !additive) {
      // Shrink or grow the edge opposite the native Scroll's selection anchor.
      const extendsUp = selectionAnchor !== null && first < selectionAnchor;
      next = (extendsUp ? first : last) + (upward ? -1 : 1);
    } else next = upward ? first - 1 : last + 1;
    event.stopPropagation();
    if (next < 0 || next >= ordered.length) return;
    event.preventDefault();
    selectAt(next, event.shiftKey, additive);
    const tableBody = (event.currentTarget as HTMLButtonElement).closest("tbody");
    tableBody?.rows[next]?.querySelector("button")?.focus();
  }

  function contextDetails(event: MouseEvent | KeyboardEvent, row: SecurityStatusTransaction) {
    event.preventDefault();
    const target = event.currentTarget as HTMLElement;
    const anchor = target instanceof HTMLButtonElement ? target : target.querySelector("button") ?? undefined;
    const bounds = (anchor ?? target).getBoundingClientRect();
    const pointer = event instanceof MouseEvent && (event.clientX !== 0 || event.clientY !== 0);
    menu.open(pointer ? event.clientX : bounds.left, pointer ? event.clientY : bounds.bottom,
      [{ label: word(detailsLabel, "Details"), run: click => void open(row, click?.shiftKey) }], anchor);
  }

  function clipboardText() {
    return ordered.filter(row => selectedRows.size === 0 || selectedRows.has(row))
      .map(row => [date(row), change(row), row.newValue.toFixed(2), subject(row)].join("\t")).join("\n");
  }

  function copy(event: ClipboardEvent) {
    if (!event.clipboardData) return;
    event.clipboardData.setData("text/plain", clipboardText());
    event.preventDefault();
  }

  function rowShortcut(event: KeyboardEvent, row: SecurityStatusTransaction) {
    if (event.key === "ContextMenu" || event.shiftKey && event.key === "F10") {
      contextDetails(event, row);
      return;
    }
    if (!event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      browseRows(event);
      return;
    }
    if ((!event.ctrlKey && !event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key !== "a" && key !== "c") return;
    event.preventDefault();
    event.stopPropagation();
    if (key === "a") selectedRows = new Set(ordered);
    else void navigator.clipboard.writeText(clipboardText()).catch(cause => { error = panelErrorWords(cause); });
  }
</script>

<section class="security-history" aria-label={word(columns[2][0], columns[2][1])}>
  {#if error}<p role="alert">{error}</p>
  {:else if rows === null}<p role="status">Loading security status history…</p>
  {:else if !rows.length}<p>{word(emptyLabel, "No Security Status Changes Found")}</p>
  {:else}
    <table>
      <thead><tr>{#each headers as title, column (column)}
        <th scope="col" aria-sort={sortColumn === column ? ($sortPreference.reversed ? "descending" : "ascending") : undefined}>
          <button type="button" onclick={() => sort.set(title, column === sortColumn && !$sortPreference.reversed)}>
            {title}{#if sortColumn === column}<span class="sort-arrow" aria-hidden="true">{$sortPreference.reversed ? "▾" : "▴"}</span>{/if}
          </button>
        </th>
      {/each}</tr></thead>
      <tbody>
        {#each ordered as row}
          <tr data-security-event={row.eventTypeID} class:selected={selectedRows.has(row)} title={`${row.newValue.toFixed(4)}\n${subject(row)}`}
            onclick={event => selectRow(event, row)} ondblclick={event => void open(row, event.shiftKey)} oncontextmenu={event => contextDetails(event, row)}>
            <td>{date(row)}</td>
            <td class="number">{change(row)}</td>
            <td class="number">{row.newValue.toFixed(2)}</td>
            <td><button type="button" oncopy={copy} onkeydown={event => rowShortcut(event, row)}
              onclick={event => {
                if (event.detail !== 0) return;
                event.stopPropagation();
                void open(row, event.shiftKey);
              }}>{subject(row)}</button></td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
</section>

{#if selected}
  <dialog bind:this={modal} aria-label={word(detailLabel, "Transaction Details")} onclose={() => { selected = null; }}>
    <strong>{word(detailLabel, "Transaction Details")}</strong>
    <LabelText markup={body(selected)} {followerOf} />
    <form method="dialog"><button type="submit">{word(closeLabel, "Close")}</button></form>
  </dialog>
{/if}

<style>
  table { width: 100%; border-collapse: collapse; text-align: left; }
  td, th { padding: 0.25rem 0.4rem; border-bottom: 1px solid var(--color-line); }
  th { white-space: nowrap; }
  tbody { user-select: none; }
  th[aria-sort] { background: rgb(255 255 255 / 8%); }
  .sort-arrow { margin-inline-start: 0.25rem; }
  tr.selected { background: var(--color-panel-2); }
  .number { text-align: right; font-variant-numeric: tabular-nums; }
  table button { background: none; border: 0; padding: 0; text-align: left; color: inherit; }
  table button:hover { text-decoration: underline; }
  dialog { color: var(--color-text); background: var(--color-panel, #181e23); border: 1px solid var(--color-line);
    max-width: min(460px, 90vw); padding: 1rem; }
  dialog strong { display: block; margin-bottom: 0.7rem; }
  form { display: flex; justify-content: flex-end; margin-top: 0.8rem; }
</style>
