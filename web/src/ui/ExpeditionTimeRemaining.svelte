<script lang="ts">
  import type { AppFlow } from "../app/flow.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { clientTexture } from "./skillGroupIcons.ts";

  let { store, flow, expiryTime, compact = false }: {
    store: ClientStore; flow: AppFlow; expiryTime: bigint; compact?: boolean;
  } = $props();
  const words = $derived(store.words);
  const label = "UI/Generic/ExpiresIn";
  let now = $state(Date.now());
  const remaining = $derived(expiryTime - BigInt(now) * 10_000n - 116_444_736_000_000_000n);
  const text = $derived(plainText(formatTemplate($words.templates[label] ?? "",
    { color: "", remaining: { type: "long", value: remaining.toString() } },
    { nameOf: () => "" })));
  $effect(() => {
    flow.requestWords([label]);
    const interval = setInterval(() => { now = Date.now(); }, compact ? 5_000 : 1_000);
    return () => clearInterval(interval);
  });
</script>

{#if remaining > 0n}
  <span class="expiry" title={text} aria-label={text}>
    <img width="16" height="16" alt="" src={clientTexture("res:/UI/Texture/eveicon/system_icons/hourglass_16px.png")} />
    {#if !compact}{text}{/if}
  </span>
{/if}

<style>
  .expiry { display: inline-flex; align-items: center; gap: 4px; }
</style>
