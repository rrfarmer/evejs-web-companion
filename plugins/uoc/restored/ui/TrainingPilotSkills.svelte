<script lang="ts">
  import CenterStatus from "./CenterStatus.svelte";
  import TrainingEstimate from "./TrainingEstimate.svelte";
  import {
    clearTrainingQueue,
    confirmIndependentTraining,
    readTrainingSkillSheet,
    readTrainingProgress,
    reviewIndependentTraining,
    checkPendingFunding,
    type ApiOptions,
  } from "../adapters/training.ts";
  import type { FundingPolicy, TrainingSheet } from "../training/types.ts";
  import type { TrainingWallet } from "../training/settings.ts";
  import { formatTrainingISK } from "../training/estimate.ts";
  let {
    characterID,
    options,
    fundingPolicy,
    trainingWallet,
    latestSheet,
    queueChanged,
  }: {
    characterID: number;
    options: ApiOptions;
    latestSheet: TrainingSheet | null;
    fundingPolicy: FundingPolicy;
    trainingWallet: TrainingWallet | null;
    queueChanged: (sheet: TrainingSheet) => void;
  } = $props();
  let result = $state<Awaited<ReturnType<typeof readTrainingSkillSheet>> | null>(null);
  let reviewed = $state<Awaited<ReturnType<typeof reviewIndependentTraining>> | null>(null);
  let query = $state(""),
    typeID = $state(0),
    level = $state(1),
    busy = $state(false),
    error = $state(""),
    notice = $state("");
  let fundingCheck = $state<Awaited<ReturnType<typeof checkPendingFunding>> | null>(null);
  const names = $derived(new Map(result?.catalog.map((skill) => [skill.typeID, skill.name])));
  const sheet = $derived(latestSheet ?? result?.sheet);
  const trained = $derived(new Map(sheet?.skills.map((skill) => [skill.typeID, skill.level])));
  const matches = $derived(
    (result?.catalog ?? [])
      .filter((skill) => skill.name.toLowerCase().includes(query.trim().toLowerCase()))
      .slice(0, 25),
  );
  async function run(action: () => Promise<void>) {
    if (busy) return;
    busy = true;
    error = "";
    notice = "";
    try {
      await action();
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
    } finally {
      busy = false;
    }
  }
  async function load() {
    reviewed = null;
    const previous = latestSheet;
    const fresh =
      result && !result.catalogUnavailable
        ? { ...result, sheet: await readTrainingProgress(characterID, options, result.catalog) }
        : await readTrainingSkillSheet(characterID, options);
    result = fresh;
    if (previous === latestSheet) queueChanged(fresh.sheet);
  }
  async function inspect() {
    const previous = latestSheet;
    reviewed = null;
    reviewed = await reviewIndependentTraining(
      { characterID, typeID, level, policy: fundingPolicy, trainingWallet },
      options,
      result?.catalogUnavailable ? undefined : result?.catalog,
    );
    if (previous === latestSheet) queueChanged(reviewed.sheet);
  }
  async function apply() {
    const id = reviewed?.reviewID;
    if (!id) return;
    reviewed = null;
    queueChanged(await confirmIndependentTraining(id, options));
    notice = "The native training queue was verified.";
  }
  async function stopQueue() {
    if (
      !sheet?.queue.entries.length ||
      !window.confirm(
        "Stop training and clear this pilot’s entire skill queue? Earned skill points and injected books are kept.",
      )
    )
      return;
    const cleared = await clearTrainingQueue(sheet, options);
    reviewed = null;
    queueChanged(cleared);
    notice = "Training stopped. The native queue is empty.";
  }
  async function verifyFunding(confirmedAbsent?: string) {
    fundingCheck = null;
    fundingCheck = await checkPendingFunding(characterID, options, confirmedAbsent);
  }
</script>

<section aria-label="Pilot skills and training queue">
  <h3>Skills and training queue</h3>
  {#if sheet}
    <p>{sheet.skills.length} skills · {sheet.queue.entries.length} queued
      <CenterStatus state={sheet.queue.active ? "ACTIVE" : "STOPPED"} label={sheet.queue.active ? "Training active" : "No active training"} /></p>
    {#if sheet.queue.entries.length}
      {#if options.token}<button type="button" class="danger" disabled={busy} onclick={() => void run(stopQueue)}>Stop / Clear queue</button>{/if}
      <details><summary>Current queue</summary><ol>
        {#each sheet.queue.entries as entry}<li>{names.get(entry.typeID) ?? entry.name ?? `Skill ${entry.typeID}`} · Level {entry.toLevel}</li>{/each}
      </ol></details>
    {/if}
    {#if result?.catalogUnavailable}<p>The skill catalogue is unavailable. Refresh skills to try again.</p>{/if}
    <div class="choices">
      <label>Search skills <input type="search" bind:value={query} disabled={busy} oninput={() => { typeID = 0; reviewed = null; }} /></label>
      <label>Skill <select bind:value={typeID} disabled={busy} onchange={() => { reviewed = null; }}>
        <option value={0}>Choose a skill</option>
        {#each matches as skill (skill.typeID)}<option value={skill.typeID}>{skill.name} · {trained.has(skill.typeID) ? `Level ${trained.get(skill.typeID)}` : "Skillbook required"}</option>{/each}
      </select></label>
      <label>Target level <select bind:value={level} disabled={busy} onchange={() => { reviewed = null; }}>
        {#each [1,2,3,4,5] as target}<option value={target}>{target}</option>{/each}
      </select></label>
    </div>
    {#if !reviewed}
      <button type="button" disabled={busy || !typeID} onclick={() => void run(inspect)}>Review training</button>
    {:else}
      <h4>{reviewed.target.name} · Level {reviewed.target.level}</h4>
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
        <p>This level is already trained or queued.</p>
      {/if}
      {#if reviewed.blockers.length}
        <ul>{#each reviewed.blockers as blocker}<li>{blocker}</li>{/each}</ul>
      {/if}
      {#if reviewed.reviewID}
        <button type="button" class="primary" disabled={busy} onclick={() => void run(apply)}>Confirm training</button>
      {/if}
      <button type="button" disabled={busy} onclick={() => { reviewed = null; }}>Back to skills</button>
    {/if}
  {:else if busy}<p>Reading skills…</p>{/if}
  {#if !busy && error}<p role="alert">{error}</p>{/if}
  <details>
    <summary>Corporate funding</summary>
    <button type="button" disabled={busy} onclick={() => void run(() => verifyFunding())}>Check pending funding</button>
    {#if fundingCheck}
      <p role="status">{fundingCheck.message}</p>
      {#if fundingCheck.reference}
        {@const ref = fundingCheck.reference}
        <p>Check the original request has finished and both wallet histories cover the attempt. Include archived entries if needed.</p>
        <button type="button" disabled={busy} onclick={() => {
          if (window.confirm(`I verified that the original request has finished and neither wallet recorded ${ref}. Release this attempt?`))
            void run(() => verifyFunding(ref));
        }}>Confirm absent and release</button>
      {/if}
    {/if}
  </details>
  <button type="button" disabled={busy} onclick={() => void run(load)}>{sheet ? "Refresh skills" : "Read skills and queue"}</button>
  {#if notice}<p role="status">{notice}</p>{/if}
</section>
<style>
  section {
    margin-block: 1rem;
    border-block: 1px solid #405062;
    padding-block: 0.75rem;
  }
  .choices {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
    margin-block: 0.75rem;
  }
  label {
    display: grid;
    gap: 0.35rem;
  }
  input,
  select {
    padding: 0.4rem;
    color: inherit;
    background: #16202e;
    border: 1px solid #455569;
  }
  [role="alert"] {
    color: #ffc099;
  }
</style>
