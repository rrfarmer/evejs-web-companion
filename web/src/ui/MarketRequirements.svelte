<script module lang="ts">
  import type { AppFlow } from "../app/flow.ts";
  import { batchedReads } from "./batchedReads.ts";

  const POWER = 30;
  const CPU = 50;
  type Need = readonly [skillID: number, level: number];
  type Load = { readonly power: number; readonly cpu: number };
  type Reads = { readonly needs: (id: number) => Promise<readonly Need[] | null>; readonly load: (id: number) => Promise<Load | null> };
  const readsOf = new WeakMap<AppFlow, Reads>();
  function reads(flow: AppFlow): Reads {
    let own = readsOf.get(flow);
    if (!own) {
      own = {
        needs: batchedReads(async (ids) => {
          const answer = await flow.requiredSkillsFor(ids);
          return (id) => (answer ? answer[id] ?? [] : null);
        }),
        load: batchedReads(async (ids) => {
          const answer = await flow.typeAttributes(ids, [POWER, CPU]);
          return (id) => ({ power: answer[id]?.[POWER] ?? 0, cpu: answer[id]?.[CPU] ?? 0 });
        }),
      };
      readsOf.set(flow, own);
    }
    return own;
  }
</script>

<script lang="ts">
  // What a type asks of the pilot, under its name in the market (marketbase.LoadRequirements): a skill's own level, or the
  // skills the type needs as one icon; an Expert System for a ship; and what a module takes of the ship's power and CPU.
  import type { ClientStore } from "../store/clientStore.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import { showInfo } from "./showInfo.ts";

  let { store, flow, typeID, categoryID, word }: {
    store: ClientStore; flow: AppFlow; typeID: number; categoryID: number | null; word: (label: string) => string;
  } = $props();
  const SHIP = 6, MODULE = 7, SKILL = 16, STRUCTURE_MODULE = 66;
  const FRAMES = {
    missing: ["doNotHaveFrame", "DoNotHave", "Required skillbooks are missing"],
    partial: ["levelPartiallyTrainedFrame", "PartiallyTrained", "Required skills are partially trained"],
    trained: ["levelTrainedFrame", "Trained", "Required skills are trained"],
    full: ["fullyTrainedFrame", "FullyTrained", "Required skills are fully trained"],
  } as const;

  // svelte-ignore state_referenced_locally
  const skills = store.skills, fitting = store.fitting, words = store.words, expertSystemsChanged = flow.expertSystemsChanged;
  // svelte-ignore state_referenced_locally
  flow.requestWords(["ShipSkillReq", "SkillReq", "ItemSkillReq"].flatMap((prefix) => Object.values(FRAMES).map(([, suffix]) => `UI/InfoWindow/${prefix}${suffix}`)));
  const trained = $derived($skills.skills === null ? null : new Map($skills.skills.map((skill) => [skill.typeID, skill])));

  let needs = $state.raw<readonly Need[] | null>(null);
  let load = $state.raw<Load | null>(null);
  let expert = $state<"available" | "active" | null>(null);
  $effect(() => {
    const id = typeID, module = categoryID === MODULE || categoryID === STRUCTURE_MODULE;
    let current = true;
    needs = null;
    load = null;
    if ($skills.skills === null && !$skills.error) void flow.loadSkills().catch(() => {});
    void reads(flow).needs(id).then((answer) => { if (current) needs = answer; });
    if (module) {
      void reads(flow).load(id).then((answer) => { if (current) load = answer; });
      if (!$fitting.loaded) void flow.loadFitting().catch(() => {});
    }
    return () => { current = false; };
  });
  $effect(() => {
    void $expertSystemsChanged;
    expert = null;
    if (categoryID !== SHIP || !needs?.length || !trained) return;
    const id = typeID;
    let current = true;
    void flow.marketExpertSystemStates([id], new Map([...trained].map(([skill, { level }]) => [skill, level])))
      .then((states) => { if (current) expert = states.get(id) ?? null; }).catch(() => {});
    return () => { current = false; };
  });

  const own = $derived(categoryID === SKILL ? trained?.get(typeID) ?? null : null);
  const status = $derived.by(() => {
    if (!trained || !needs?.length) return null;
    const levels = needs.map(([id, need]) => ({ level: trained.get(id)?.level, need }));
    const kind = levels.some(({ level }) => level === undefined) ? "missing" : levels.some(({ level, need }) => (level ?? 0) < need) ? "partial"
      : levels.every(({ level }) => level === 5) ? "full" : "trained";
    const [frame, suffix, fallback] = FRAMES[kind];
    const prefix = categoryID === SHIP ? "ShipSkillReq" : categoryID === SKILL ? "SkillReq" : "ItemSkillReq";
    return { frame, hint: $words.templates[`UI/InfoWindow/${prefix}${suffix}`] || fallback };
  });
  const resources = $derived(!load ? [] : [
    { icon: "power", label: "Power", amount: load.power, reading: $fitting.resources?.powergrid },
    { icon: "cpu", label: "Cpu", amount: load.cpu, reading: $fitting.resources?.cpu },
  ].flatMap(({ icon, label, amount, reading }) => {
    // Without the ship's own totals neither state can be told.
    if (!reading?.known) return [];
    const state = reading.total - reading.used >= amount ? "Met" : "NotMet";
    return [{ icon: `res:/UI/Texture/Classes/Market/${icon}Requirement${state}.png`, hint: word(`UI/Market/Marketbase/${label}Requirement${state}`), amount }];
  }));
  const open = (): void => showInfo({ kind: "type", typeID }, { selectRequirements: true });
</script>

{#if own || status || resources.length}
  <div class="requirements">
    {#if own}
      <span class="level" role="img" aria-label={`${own.level} / 5`}>{#each [1, 2, 3, 4, 5] as level (level)}<i class:trained={level <= own.level} class:training={level === own.level + 1 && own.inTraining}></i>{/each}</span>
    {:else if status}
      <button type="button" title={status.hint} aria-label={status.hint} onclick={open}><img src={clientTexture(`res:/UI/Texture/Classes/Skills/${status.frame}.png`)} alt="" /></button>
      {#if expert}
        {@const hint = word(expert === "active" ? "UI/ExpertSystem/AssociatedSystemActive" : "UI/ExpertSystem/AssociatedSystemAvailable")}
        <button type="button" title={hint} aria-label={hint} onclick={open}><img src={clientTexture(`res:/UI/Texture/classes/ExpertSystems/${expert === "active" ? "badge" : "logo_inactive"}_24.png`)} alt="" /></button>
      {/if}
    {/if}
    {#each resources as resource (resource.icon)}
      <span class="resource" title={resource.hint}><img src={clientTexture(resource.icon)} alt={resource.hint} />{resource.amount.toLocaleString("en-US", { maximumFractionDigits: 2 })}</span>
    {/each}
  </div>
{/if}

<style>
  .requirements { display: flex; align-items: center; gap: 8px; min-height: 24px; }
  button { display: grid; place-items: center; width: 24px; height: 24px; min-width: 0; min-height: 0; padding: 0; border: 0; background: none; box-shadow: none; cursor: pointer; }
  img { display: block; width: 24px; height: 24px; object-fit: contain; }
  .resource { display: flex; align-items: center; gap: 4px; color: rgba(255, 255, 255, 0.75); }
  .level { display: flex; gap: 2px; }
  .level i { width: 10px; height: 10px; border: 1px solid rgba(255, 255, 255, 0.5); }
  .level i.trained { background: rgba(255, 255, 255, 0.75); }
  .level i.training { background: var(--theme-focus, #58a7bf); }
</style>
