<script lang="ts">
  import { onDestroy, tick, untrack } from "svelte";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import { emptyMailSelection, mailActionTargets, selectMail, visibleMailSelection, type MailSelection } from "../play/mailSelection.ts";
  import { MAIL_SORT_KEYS, type MailRowState, type MailSortKey } from "../bridge/mail.ts";

  let {
    rows, columns, sortedBy, reversed, busy, currentID, preview, popup, actions, changeSort, remove,
  }: {
    rows: readonly {
      id: number;
      state: MailRowState;
      status: string;
      sender: string;
      subject: string;
      date: string;
      labels: readonly { name: string; color: string | null }[];
    }[];
    columns: Record<MailSortKey | "labels", string>;
    sortedBy: MailSortKey;
    reversed: boolean;
    busy: boolean;
    currentID: number | null;
    preview: (id: number) => void;
    popup: (id: number) => void;
    actions: (ids: readonly number[]) => readonly (ContextEntry | null)[];
    changeSort: (by: MailSortKey) => void;
    remove: (ids: readonly number[]) => void;
  } = $props();

  const menu = new ContextMenu();
  let list: HTMLDivElement;
  let selection = $state.raw<MailSelection>(emptyMailSelection);
  const page = $derived(rows.map(row => row.id));
  const visible = $derived(visibleMailSelection(selection, page));
  const cursor = $derived(visible.cursor ?? (currentID !== null && page.includes(currentID) ? currentID : page[0]));
  onDestroy(() => menu.close());

  // A folder, page or sort change invalidates the previous range and any menu opened on it.
  $effect(() => {
    const ids = page;
    menu.close();
    selection = visibleMailSelection(untrack(() => selection), ids);
  });

  function choose(event: MouseEvent | KeyboardEvent, id: number) {
    const toggle = event.ctrlKey || event.metaKey;
    selection = selectMail(visible, page, id, event.shiftKey, toggle);
    if (!event.shiftKey && !toggle && event instanceof MouseEvent && event.detail > 1) return;
    if (!event.shiftKey && !toggle) preview(id);
  }

  function showMenu(x: number, y: number, id: number) {
    if (busy) return;
    const targets = mailActionTargets(visible, page, id);
    if (!targets.length) return;
    if (!visible.ids.includes(id)) selection = selectMail(visible, page, id);
    menu.open(x, y, actions(targets));
  }

  function more(event: MouseEvent, id: number) {
    event.preventDefault();
    event.stopPropagation();
    showMenu(event.clientX, event.clientY, id);
  }

  function keys(event: KeyboardEvent, id: number) {
    const index = page.indexOf(id);
    const key = event.key;
    if (index < 0 || event.altKey) return;
    if ((event.ctrlKey || event.metaKey) && key.toLowerCase() === "a") {
      selection = { anchor: page[0]!, ids: page, cursor: id };
    } else if (key === "Delete" && !event.repeat && !busy) {
      remove(visible.ids.length ? visible.ids : [id]);
    } else if (key === "ContextMenu" || (key === "F10" && event.shiftKey)) {
      const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
      showMenu(rect.x + 20, rect.bottom, id);
    } else if (key === "Enter") {
      if (!event.repeat) popup(id);
    } else if (key === " ") {
      if (!event.repeat) choose(event, id);
    } else if (["ArrowUp", "ArrowDown", "Home", "End"].includes(key)) {
      const to = key === "Home" ? 0 : key === "End" ? page.length - 1 : index + (key === "ArrowUp" ? -1 : 1);
      const next = page[Math.min(page.length - 1, Math.max(0, to))]!;
      choose(event, next);
      void tick().then(() => list?.querySelector<HTMLElement>(`[data-mail-id="${next}"]`)?.focus());
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }
</script>

<div class="mail-grid" bind:this={list} role="grid" aria-label="Messages" aria-multiselectable="true" onscroll={() => menu.close()}>
  <div class="mail-grid-row headings" role="row">
    {#each MAIL_SORT_KEYS as key}
      <div role="columnheader" aria-sort={sortedBy === key ? (reversed ? "descending" : "ascending") : "none"}>
        <button type="button" title={columns[key]} onclick={() => changeSort(key)}>
          <span>{columns[key]}</span>{#if sortedBy === key}<small aria-hidden="true">{reversed ? "▼" : "▲"}</small>{/if}
        </button>
      </div>
    {/each}
    <div role="columnheader">{columns.labels}</div><div role="columnheader" aria-label="Actions"></div>
  </div>
  {#each rows as row (row.id)}
    <div class="mail-grid-row message" role="row" data-mail-id={row.id} data-status={row.state}
      class:unread={row.state === "unread"} class:reading={row.id === currentID}
      aria-selected={visible.ids.includes(row.id)} tabindex={cursor === row.id ? 0 : -1}
      onclick={event => choose(event, row.id)} ondblclick={event => { if (!event.shiftKey && !event.ctrlKey && !event.metaKey) popup(row.id); }}
      onkeydown={event => keys(event, row.id)} oncontextmenu={event => more(event, row.id)}>
      <div role="gridcell" class="state" title={row.status} aria-label={row.status}>
        <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
          {#if row.state === "replied" || row.state === "forwarded"}
            <path transform={row.state === "forwarded" ? "translate(20 0) scale(-1 1)" : undefined}
              d="M2 9 9 3v4q8 0 9 10-3-6-9-5v4Z" />
          {:else if row.state === "unread"}
            <path d="M2 4h16v12H2Z" fill="currentColor" /><path d="m2 5 8 6 8-6" stroke="#15252b" />
          {:else}
            <path d="M2 8 10 2l8 6v9H2Zm0 0 8 5 8-5M2 17l5-6m11 6-5-6" />
          {/if}
        </svg>
      </div>
      <div role="gridcell" title={row.sender}>{row.sender}</div>
      <div role="gridcell" title={row.subject}>{row.subject || "(no subject)"}</div>
      <div role="gridcell" class="received" title={row.date}>{row.date}</div>
      <div role="gridcell" title={row.labels.map(label => label.name).join(", ")}>
        {#each row.labels as label, i}{i ? ", " : ""}<span style:color={label.color}>{label.name}</span>{/each}
      </div>
      <div role="gridcell" class="more">
        <button type="button" aria-label="Message actions" aria-haspopup="menu" tabindex="-1" disabled={busy}
          ondblclick={event => event.stopPropagation()} onclick={event => more(event, row.id)}>•••</button>
      </div>
    </div>
  {/each}
</div>

<style>
  .mail-grid {
    flex: 1 1 auto; min-height: 86px; min-width: 0; overflow: auto;
    background: rgb(7 12 15 / 45%); border: 1px solid rgb(255 255 255 / 12%);
    scrollbar-width: thin; color: #c2c9cc; font-size: 13px;
  }
  .mail-grid-row {
    display: grid; grid-template-columns: 47px minmax(86px, 1fr) minmax(112px, 1.8fr) 111px minmax(68px, .75fr) 27px;
    min-width: 451px; align-items: center; line-height: 1.2; white-space: nowrap; text-align: left;
  }
  .mail-grid-row > div { overflow: hidden; text-overflow: ellipsis; min-width: 0; padding: 0 6px; }
  .headings {
    position: sticky; top: 0; z-index: 1; min-height: 25px; background: #1c2428;
    font-size: 12px; color: #b5bdc1; border-bottom: 1px solid rgb(255 255 255 / 18%);
  }
  .headings > div { border-right: 1px solid rgb(255 255 255 / 12%); }
  .headings > div:first-child { padding-inline: 3px; }
  .mail-grid .headings button, .mail-grid .more button {
    border: 0; padding: 0; margin: 0; min-height: 23px; min-width: 0; width: 100%; height: 100%;
    background: none; color: inherit; font: inherit; display: flex; align-items: center; gap: 3px;
  }
  .mail-grid .headings span { overflow: hidden; text-overflow: ellipsis; }
  .mail-grid .headings small { color: #91d8ec; font-size: 8px; }
  .mail-grid .headings button:hover, .mail-grid .more button:hover { color: white; background: #ffffff12; }
  .mail-grid .message { height: 28px; cursor: default; border-bottom: 1px solid #ffffff0c; }
  .mail-grid .message:nth-child(odd) { background: #ffffff05; }
  .mail-grid .message:hover { background: #d3eefb18; }
  .mail-grid .message.reading { box-shadow: inset 2px 0 #8ccadf; }
  .mail-grid .message[aria-selected="true"] { background: #6f9ebd4a; color: #fff; }
  .mail-grid .message:focus-visible { outline: 1px solid #9dcfe8; outline-offset: -1px; }
  .state { display: grid; place-items: center; color: #91a5ae; }
  .message.unread { font-weight: 700; color: #fafafa; }
  .message.unread .state { color: #96e0f4; }
  .received { font-size: 12px; font-variant-numeric: tabular-nums; }
  .mail-grid-row .more { padding: 0; }
  .mail-grid .more button { justify-content: center; color: #abc1ca; }
</style>
