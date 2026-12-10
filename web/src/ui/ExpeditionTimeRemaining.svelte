<script lang="ts">
  import type { AppFlow } from "../app/flow.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { BLUE_TIME, INTERVAL_WORD_LABELS, SHORT_INTERVAL_WORD_LABELS, intervalWriters } from "../bridge/timeInterval.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import LabelText from "./LabelText.svelte";
  import { clientTexture } from "./skillGroupIcons.ts";

  let { store, flow, expiryTime, compact = false }: {
    store: ClientStore; flow: AppFlow; expiryTime: bigint; compact?: boolean;
  } = $props();
  const words = $derived(store.words);
  const label = "UI/Generic/ExpiresIn";
  const icon = clientTexture("res:/UI/Texture/eveicon/system_icons/hourglass_16px.png");
  const colors = {
    neutral: { icon: "rgba(255, 255, 255, .3)", text: "rgba(255, 255, 255, .5)", time: "0xBFFFFFFF" },
    warning: { icon: "#9f583a", text: "#9f583a", time: "0xFFF39058" },
    danger: { icon: "#991f24", text: "#991f24", time: "0xFFFF454B" },
  } as const;
  let now = $state(Date.now());
  const remaining = $derived(expiryTime - BigInt(now) * BLUE_TIME.MSEC - 116_444_736_000_000_000n);
  const color = $derived(remaining < 6n * BLUE_TIME.HOUR ? colors.danger : remaining < 24n * BLUE_TIME.HOUR ? colors.warning : colors.neutral);
  const markup = $derived(formatTemplate($words.templates[label] ?? "",
    { color: color.time, remaining: { type: "long", value: remaining.toString() } },
    { nameOf: () => "", ...intervalWriters($words.templates) }));
  $effect(() => {
    flow.requestWords([label, ...INTERVAL_WORD_LABELS, ...SHORT_INTERVAL_WORD_LABELS]);
    const interval = setInterval(() => { now = Date.now(); }, compact ? 5_000 : 1_000);
    return () => clearInterval(interval);
  });
</script>

{#if remaining > 0n}
  <span class="expiry" role="timer" title={plainText(markup)} aria-label={compact ? plainText(markup) : undefined} style:color={color.text}
    onmouseenter={() => { now = Date.now(); }}>
    <span class="expiry-icon" style:background-color={color.icon} style:mask-image={`url("${icon}")`} aria-hidden="true"></span>
    {#if !compact}<LabelText {markup} inline />{/if}
  </span>
{/if}

<style>
  .expiry { display: inline-flex; align-items: center; gap: 4px; }
  .expiry-icon { flex: none; width: 16px; height: 16px; mask: center / contain no-repeat; }
</style>
