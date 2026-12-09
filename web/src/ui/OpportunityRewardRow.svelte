<script lang="ts">
  import type { AppFlow, DailyGoal } from "../app/flow.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { dailyGoalRewardIcon } from "./dailyGoalOpportunities.ts";
  import { resolvedName } from "../store/names.ts";
  import { remoteImageUrl } from "./ownerImages.ts";

  let { store, flow, id, kind, title, rewards, progress, systemName, corporationID, completed, busy, claimed, locked = false, onClaim, onOpen }: {
    store: ClientStore; flow: AppFlow; id: string; kind: "daily" | "corporation" | "freelance"; title: string;
    rewards: DailyGoal["rewards"]; progress?: number; systemName?: string; corporationID?: number;
    completed: boolean; busy?: boolean; claimed?: boolean; locked?: boolean;
    onClaim?: () => Promise<void>; onOpen: (separate: boolean) => void;
  } = $props();
  const words = $derived(store.words);
  const names = $derived(store.names);
  const label = (path: string, fallback: string) => plainText($words.templates[path] ?? "") || fallback;
  const claim = "UI/Generic/Claim", claimedWord = "UI/Generic/Claimed";
  const isk = "UI/Common/ISK", daily = "UI/DailyGoals/CardTitle";
  const unit = (kind: DailyGoal["rewards"][number]["kind"]) => kind === "isk" ? label(isk, "ISK") : kind === "sp" ? "SP" : "EverMarks";
  const amount = (value: number) => value.toLocaleString("en-US");
  const imageServer = $derived(flow.imageServer);
  const corporationLogo = $derived(corporationID ? remoteImageUrl($imageServer, "Corporation", corporationID, 32, ".png") : null);
  $effect(() => {
    flow.requestWords([claim, claimedWord, isk, daily]);
    if (corporationID) flow.loadImageServer();
  });
</script>

<article class="opportunity-reward-row" class:daily-reward-row={kind === "daily"} class:claimed class:completed class:locked
  data-reward-id={id} data-reward-source={kind} data-daily-reward={kind === "daily" ? id : undefined}>
  {#if corporationLogo}<img class="corporation-logo" src={corporationLogo} alt="" />{/if}
  <button class="daily-reward-title" type="button" title={title}
    onclick={event => onOpen(event.shiftKey)} onkeydown={event => {
      if (event.shiftKey && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        onOpen(true);
      }
    }}>{title || label(daily, "Daily Goal")}</button>
  {#if progress !== undefined}
    <span class="reward-progress" title={Math.floor(progress * 100) + "%"} style:--progress={Math.min(1, Math.max(0, progress)) * 360 + "deg"}></span>
  {/if}
  {#if systemName}<span class="reward-system">{systemName}</span>{/if}
  <div class="daily-reward-assets">
    {#each rewards as reward, index (index)}
      <span data-reward-kind={reward.kind} data-reward-amount={reward.amount}>
        <img alt={reward.kind === "item" ? resolvedName($names.resolved, "type", reward.typeID, "") : unit(reward.kind)}
          src={dailyGoalRewardIcon(reward, 16)} />
        {reward.kind === "item" && (reward.typeID === 83639 || reward.typeID === 83679)
          ? label("#722238", amount(reward.amount)) : amount(reward.amount)}
      </span>
    {/each}
  </div>
  {#if onClaim && !locked}
    <button class="daily-reward-claim" type="button" disabled={busy || claimed} onclick={() => void onClaim?.()}>
      {claimed ? label(claimedWord, "Claimed") : label(claim, "Claim")}
    </button>
  {/if}
</article>

<style>
  .opportunity-reward-row { box-sizing: border-box; min-height: 46px; display: flex; min-width: 0; align-items: center; gap: 8px;
    padding: 0 12px 0 14px; background: #101a27; border-left: 2px solid var(--theme-focus, #58a6dc); border-radius: 0 6px 6px 0; }
  .opportunity-reward-row.completed { border-left-color: #5fb85f; }
  .opportunity-reward-row.locked { border-left-color: #ffc64a; background: linear-gradient(90deg, #ffc64a19, transparent 75%), #101a27; }
  .opportunity-reward-row.locked:hover { box-shadow: inset 0 0 0 1px #ffc64a66; }
  .corporation-logo, .reward-progress { width: 24px; height: 24px; flex: none; }
  .reward-progress { border-radius: 50%; background: radial-gradient(circle, #101a27 58%, transparent 63%),
    conic-gradient(var(--theme-focus, #58a6dc) var(--progress), #ffffff25 0); }
  .reward-system { white-space: nowrap; max-width: 22%; overflow: hidden; text-overflow: ellipsis; color: #b9c5ce; }
  .daily-reward-title { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; border: 0;
    background: transparent; text-align: left; color: inherit; font: inherit; font-weight: 600; cursor: pointer; }
  .daily-reward-title:hover { text-decoration: underline; }
  .daily-reward-assets, .daily-reward-assets span { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
  .daily-reward-assets { gap: 8px; }
  .daily-reward-assets img { width: 16px; height: 16px; }
  .daily-reward-claim { min-height: 24px; flex: none; }
  .claimed .daily-reward-assets { color: #6fba78; }
</style>
