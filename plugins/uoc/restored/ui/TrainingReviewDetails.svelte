<script lang="ts">
  import type { reviewIndependentTraining } from "../adapters/training.ts";
  import { formatTrainingISK } from "../training/estimate.ts";
  import TrainingEstimate from "./TrainingEstimate.svelte";

  let { reviewed, completeMessage = "This level is already trained or queued." }: {
    reviewed: Awaited<ReturnType<typeof reviewIndependentTraining>>;
    completeMessage?: string;
  } = $props();
</script>

{#if reviewed.prerequisites.length}
  <h5>Prerequisites</h5>
  <ul>{#each reviewed.prerequisites as skill (skill.typeID)}
    <li>{skill.name} · Level {skill.level}
      {#if skill.reviewState === "TRAINED"} · trained
      {:else if skill.reviewState === "TRAINING"} · training
      {:else if skill.reviewState === "ALREADY_QUEUED"} · queued
      {:else} · will train{/if}
    </li>
  {/each}</ul>
{/if}
{#if reviewed.books.length}
  <h5>Skillbooks to buy and inject</h5>
  <ul>{#each reviewed.books as book (book.typeID)}
    <li>{book.name} · {book.priceISK === null ? "Price unavailable" : formatTrainingISK(book.priceISK)}</li>
  {/each}</ul>
{:else}
  <p>No skillbooks needed.</p>
{/if}
<TrainingEstimate estimate={reviewed} />
{#if reviewed.additions.length}
  <h5>Queue additions</h5>
  {#if reviewed.sheet.queue.entries.length}
    <p>Keep {reviewed.sheet.queue.entries.length} current entries.</p>
  {/if}
  <ol start={reviewed.sheet.queue.entries.length + 1}>
    {#each reviewed.additions as entry}<li>{entry.name} · Level {entry.toLevel}</li>{/each}
  </ol>
{:else}
  <p>{completeMessage}</p>
{/if}
{#if reviewed.blockers.length}
  <ul>{#each reviewed.blockers as blocker}<li>{blocker}</li>{/each}</ul>
{/if}
