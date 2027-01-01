<script lang="ts">
  import { loadArchetypeMessages } from "../app/api.ts";
  import type { AppFlow } from "../app/flow.ts";
  import type { ResultRow, ResultWording, ShownResult } from "../bridge/probeResults.ts";
  import { probeResultInfo, specialCombatSite } from "../play/probeResultInfo.ts";
  import { fmtDist } from "../space/overview.ts";
  import { showInfo } from "./showInfo.ts";
  import TooltipPanel from "./TooltipPanel.svelte";

  let { anchor, row, result, wording, flow, hold, leave, close }: {
    anchor: HTMLTableRowElement; row: ResultRow; result: ShownResult; wording: ResultWording; flow: AppFlow;
    hold(): void; leave(): void; close(): void;
  } = $props();

  const archetype = $derived(specialCombatSite(result));
  let message = $state<{ archetype: number; id: number } | null>(null);
  $effect(() => {
    const site = archetype;
    if (site === null) return;
    let current = true;
    void loadArchetypeMessages([site], flow.requestOptions()).then(({ descriptions }) => {
      const id = descriptions[site];
      if (current && id) {
        flow.requestWords([`#${id}`]);
        message = { archetype: site, id };
      }
    }).catch(() => { /* use the local combat-site explanation */ });
    return () => { current = false; };
  });

  const info = $derived(probeResultInfo(result, wording, message?.archetype === archetype ? message.id : null));
  const extra = $derived.by(() => {
    const clipped = (column: number) => {
      const cell = anchor.cells[column];
      return cell && cell.scrollWidth > cell.clientWidth;
    };
    const details = [clipped(2) && row.id, (info?.icon || clipped(3)) && row.name !== info?.title && row.name !== info?.detail && row.name,
      clipped(1) && row.distance !== null && fmtDist(row.distance)];
    return details.filter(Boolean).join(" · ");
  });
  $effect(() => {
    if (!info) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  });
</script>

{#if info}
  {#key info.title + info.detail + extra}
    <TooltipPanel {anchor}>
      <div role="presentation" class="ps-description" class:linked={!!info.equipment} onpointerenter={hold} onpointerleave={leave}>
        <div class="heading">
          {#if info.icon}<img src={`/client-res/${row.icon}`} alt="" width="16" height="16" />{/if}
          <strong>{info.title}</strong>
          {#if info.level}<span class="difficulty">{info.level}</span>{/if}
        </div>
        {#if extra}<div class="extra">{extra}</div>{/if}
        {#if info.equipment}
          {@const link = info.equipment}
          <span>{link.before}<button type="button" onfocus={hold} onblur={leave}
            onclick={() => { close(); showInfo({ kind: "type", typeID: link.typeID }); }}>{link.name}</button>{link.after}</span>
        {:else}
          <span>{info.detail}</span>
        {/if}
      </div>
    </TooltipPanel>
  {/key}
{/if}

<style>
  .ps-description { width: min(200px, calc(100vw - 26px)); color: #e7e7e7; font-size: 14px; line-height: 17px; overflow-wrap: anywhere; white-space: pre-line; }
  .ps-description.linked { pointer-events: auto; }
  .heading { display: flex; align-items: center; gap: 5px; margin-bottom: 6px; }
  .heading strong { color: #aaa; font-weight: bold; }
  .heading img { flex: none; }
  .difficulty { margin-left: auto; white-space: nowrap; }
  .extra { color: #c4c4c4; margin-bottom: 6px; }
  .ps-description button { display: inline; color: #ffca75; font: inherit; text-decoration: underline; cursor: pointer;
    border: 0; padding: 0; background: none; min-width: 0; min-height: 0; }
</style>
