<script module lang="ts">
  export interface RewardSummaryGroup {
    readonly id: "corporation" | "daily";
    readonly label: string;
    readonly icon: string | null;
    readonly entries: readonly {
      key: string;
      kind: "isk" | "lp" | "sp" | "item";
      icon: string;
      amount: number;
      text?: string;
    }[];
  }
</script>

<script lang="ts">
  import { clientTexture } from "./skillGroupIcons.ts";
  import { portal } from "./portal.ts";

  let { label, groups, disabled, onClaim }: {
    label: string;
    groups: readonly RewardSummaryGroup[];
    disabled: boolean;
    onClaim: () => Promise<void>;
  } = $props();

  const tooltipID = $props.id();
  let anchor = $state<HTMLButtonElement>();
  let panel = $state<HTMLDivElement>();
  let hovered = $state(false);
  let focused = $state(false);
  let dismissed = $state(false);
  let left = $state(0), top = $state(0);
  const visible = $derived(!disabled && groups.length > 0 && (hovered || focused) && !dismissed);

  function position(): void {
    if (!anchor || !panel) return;
    const bounds = anchor.getBoundingClientRect();
    const { offsetWidth, offsetHeight } = panel;
    left = Math.max(8, Math.min(bounds.right - offsetWidth, innerWidth - offsetWidth - 8));
    const below = bounds.bottom + 6;
    top = below + offsetHeight <= innerHeight - 8 ? below : Math.max(8, bounds.top - offsetHeight - 6);
  }

  $effect(() => {
    if (visible && groups.length > 0) position();
  });
</script>

<svelte:window onresize={position} onkeydown={event => { if (event.key === "Escape" && visible) dismissed = true; }} />
<button class="claim-all-rewards" type="button" bind:this={anchor} {disabled} aria-describedby={visible ? tooltipID : undefined}
  onmouseenter={() => { hovered = true; dismissed = false; }} onmouseleave={() => { hovered = false; }}
  onfocus={() => { focused = true; dismissed = false; }} onblur={() => { focused = false; }}
  onclick={() => { dismissed = true; void onClaim(); }}>
  {label}
</button>

{#if visible}
  <div class="claim-all-rewards-summary" id={tooltipID} role="tooltip" bind:this={panel} use:portal
    style:left={left + "px"} style:top={top + "px"}>
    {#each groups as group (group.id)}
      <section data-reward-group={group.id}>
        <div class="reward-summary-label">
          {#if group.icon}<img alt="" src={clientTexture(group.icon)} />{/if}
          {group.label}
        </div>
        {#each group.entries as entry (entry.key)}
          <div class="reward-summary-value" class:sp={entry.kind === "sp"} class:item={entry.kind === "item"} data-reward-kind={entry.kind}>
            <img alt={entry.kind === "isk" ? "ISK" : entry.kind === "sp" ? "SP" : entry.kind === "lp" ? "EverMarks" : ""} src={entry.icon} />
            <span>{entry.text ?? entry.amount.toLocaleString("en-US")}</span>
          </div>
        {/each}
      </section>
    {/each}
  </div>
{/if}

<style>
  button { min-height: 24px; padding: 0 10px; }
  .claim-all-rewards-summary { position: fixed; z-index: 100002; pointer-events: none; padding: 8px 10px;
    min-width: 140px; max-width: min(260px, calc(100vw - 16px)); color: #e4edf2;
    background: #131c26; border: 1px solid #3d4d5b; border-radius: 4px; box-shadow: 0 3px 12px #0008; font-size: 13px; }
  section + section { margin-top: 8px; padding-top: 7px; border-top: 1px solid #ffffff16; }
  .reward-summary-label, .reward-summary-value { display: flex; align-items: center; gap: 7px; min-height: 20px; }
  .reward-summary-label { margin-bottom: 2px; font-weight: 600; }
  .reward-summary-value { color: #7ac789; }
  .reward-summary-value.sp { color: #77bae3; }
  .reward-summary-value.item { color: inherit; }
  img { width: 16px; height: 16px; object-fit: contain; flex: none; }
</style>
