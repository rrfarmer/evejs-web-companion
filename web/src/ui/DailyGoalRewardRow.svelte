<script lang="ts">
  import type { AppFlow, DailyGoal } from "../app/flow.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { dailyGoalRewardIcon } from "./dailyGoalOpportunities.ts";
  import { clientTexture } from "./skillGroupIcons.ts";

  let { store, flow, goal, title, busy, claimed, onClaim, onOpen }: {
    store: ClientStore; flow: AppFlow; goal: DailyGoal; title: string; busy: boolean; claimed: boolean;
    onClaim: () => Promise<void>; onOpen: (separate: boolean) => void;
  } = $props();
  const words = $derived(store.words);
  const label = (path: string, fallback: string) => plainText($words.templates[path] ?? "") || fallback;
  const claim = "UI/Generic/Claim", claimedWord = "UI/Generic/Claimed";
  const isk = "UI/Common/ISK", daily = "UI/DailyGoals/CardTitle";
  const unit = (kind: DailyGoal["rewards"][number]["kind"]) => kind === "isk" ? label(isk, "ISK") : kind === "sp" ? "SP" : "EverMarks";
  const amount = (value: number) => value.toLocaleString("en-US");
  $effect(() => { flow.requestWords([claim, claimedWord, isk, daily]); });
</script>

<article class="daily-reward-row" class:claimed data-daily-reward={goal.goalID}>
  <button class="daily-reward-title" type="button" title={title}
    onclick={event => onOpen(event.shiftKey)} onkeydown={event => {
      if (event.shiftKey && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        onOpen(true);
      }
    }}>{title || label(daily, "Daily Goal")}</button>
  <div class="daily-reward-assets">
    {#each goal.rewards as reward, index (index)}
      <span data-reward-kind={reward.kind} data-reward-amount={reward.amount}>
        <img alt={unit(reward.kind)} src={clientTexture(dailyGoalRewardIcon(reward, 16))} />
        {amount(reward.amount)}
      </span>
    {/each}
  </div>
  <button class="daily-reward-claim" type="button" disabled={busy || claimed} onclick={() => void onClaim()}>
    {claimed ? label(claimedWord, "Claimed") : label(claim, "Claim")}
  </button>
</article>

<style>
  .daily-reward-row { box-sizing: border-box; min-height: 46px; display: flex; min-width: 0; align-items: center; gap: 8px;
    padding: 0 12px 0 14px; background: #101a27; border-left: 2px solid #5fb85f; border-radius: 0 6px 6px 0; }
  .daily-reward-title { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; border: 0;
    background: transparent; text-align: left; color: inherit; font: inherit; font-weight: 600; cursor: pointer; }
  .daily-reward-title:hover { text-decoration: underline; }
  .daily-reward-assets, .daily-reward-assets span { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
  .daily-reward-assets { gap: 8px; }
  .daily-reward-assets img { width: 16px; height: 16px; }
  .daily-reward-claim { min-height: 24px; flex: none; }
  .claimed .daily-reward-assets { color: #6fba78; }
</style>
