<script lang="ts">
  import { onMount } from "svelte";
  import { plainText } from "../bridge/clientWords.ts";
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { PROBE_METRICS, probePercent, probeValue, type ProbeMetric, type ProbePerformance } from "../play/probeBonuses.ts";
  import TooltipPanel from "./TooltipPanel.svelte";

  let { performance, store, flow }: {
    performance: ProbePerformance;
    store: ClientStore;
    flow: AppFlow;
  } = $props();

  const words = $derived(store.words);
  const path = "/client-res/ui/texture/classes/probescanner/16/";
  const prefix = "UI/Inflight/Scanner/";
  const word = (key: string, fallback: string) => plainText($words.templates[prefix + key] ?? fallback);
  const title = (label: string) => word("Scan" + label, "Scan " + label);
  const rows = [
    ["skills", "SkillsBonus", "Skills"], ["modules", "ModulesBonus", "Modules"],
    ["implants", "ImplantBonus", "Implants"], ["boosters", "BoostersBonus", "Boosters"], ["ship", "ShipBonus", "Ship"],
  ] as const;
  let tip = $state.raw<{ key: ProbeMetric; anchor: HTMLElement } | null>(null);
  onMount(() => flow.requestWords([
    ...PROBE_METRICS.flatMap(({ label }) => ["Scan" + label, "Scan" + label + "Help"]),
    ...rows.map(([, key]) => key), "BaseValue", "TotalBonus", "TotalValue",
  ].map(key => prefix + key)));
</script>

<div class="bonuses">
  {#each PROBE_METRICS as { key, icon, label } (key)}
    {@const values = performance[key]}
    {#if values}
      <button type="button" class="bonus" data-metric={key} data-own-sound
        aria-label={`${title(label)} ${probeValue(key, values.total)}`}
        onpointerenter={event => tip = { key, anchor: event.currentTarget }}
        onpointerleave={() => { if (tip?.key === key) tip = null; }}
        onfocus={event => tip = { key, anchor: event.currentTarget }}
        onblur={() => { if (tip?.key === key) tip = null; }}
        onkeydown={event => { if (event.key === "Escape" && tip?.key === key) { tip = null; event.stopPropagation(); } }}>
        <img alt="" src={path + icon + ".png"} />
      </button>
      {#if tip?.key === key}
        {@const help = word("Scan" + label + "Help", "")}
        {@const total = (values.total / values.base - 1) * 100}
        <TooltipPanel anchor={tip.anchor}>
          <div class="probe-detail">
            <strong><img alt="" src={path + icon + ".png"} />{title(label)}</strong>
            {#if help}<p>{help}</p>{/if}
            <div class="pair"><span>{word("BaseValue", "Base value")}</span><span>{probeValue(key, values.base, true)}</span></div>
            {#each rows as [attribute, name, fallback]}
              {@const amount = values[attribute]}
              {#if amount !== null}
                <div class="pair">
                  <span>{word(name, fallback)}</span>
                  <span class:modified={Math.abs(amount) >= 0.005}>{probePercent(amount)}</span>
                </div>
              {/if}
            {/each}
            <div class="pair total"><span>{word("TotalBonus", "Total bonus")}</span>
              <span class:modified={Math.abs(total) >= 0.005}>{probePercent(total)}</span></div>
            <div class="pair"><span>{word("TotalValue", "Total value")}</span><span>{probeValue(key, values.total)}</span></div>
          </div>
        </TooltipPanel>
      {/if}
    {/if}
  {/each}
</div>

<style>
  .bonuses { display: flex; align-items: center; gap: 6px; margin-right: 8px; }
  .bonuses .bonus {
    display: grid; place-items: center; width: 16px; min-width: 16px; height: 22px; min-height: 0;
    border: 0; padding: 0; background: none; box-shadow: none; cursor: help; opacity: 0.72;
  }
  .bonuses .bonus:hover, .bonuses .bonus:focus-visible { opacity: 1; }
  .bonus img, .probe-detail img { display: block; width: 16px; height: 16px; }
  .probe-detail { min-width: 175px; }
  .probe-detail strong { display: flex; align-items: center; gap: 6px; color: white; font-size: 15px; }
  .probe-detail p { width: 175px; color: #c2c7cb; margin: 5px 0 8px; white-space: normal; }
  .pair { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; }
  .pair span:last-child { color: white; font-variant-numeric: tabular-nums; }
  .pair span.modified { color: #61cf9d; }
  .pair.total { border-top: 1px solid #ffffff30; margin-top: 7px; padding: 5px 0 2px; font-weight: bold; }
</style>
