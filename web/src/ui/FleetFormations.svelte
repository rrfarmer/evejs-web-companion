<script lang="ts">
  import { onMount } from "svelte";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import {
    FLEET_FORMATIONS, FORMATION_DISTANCE_SKILL, FORMATION_LABELS, FORMATION_SIZE, FORMATION_SKILL,
    FORMATION_SPACING, formationInfo, formationLevels,
  } from "../bridge/fleetFormations.ts";
  import { clientTexture } from "../play/window.ts";

  let { store, flow, detach }: { store: ClientStore; flow: AppFlow; detach?: () => void } = $props();
  const skills = $derived(store.skills);
  const words = $derived(store.words);
  const selection = $derived(flow.fleetFormation);
  const choice = $derived(formationInfo($selection));
  const levels = $derived(formationLevels($skills.skills));
  const distanceWord = "/Carbon/UI/Common/FormatDistance/fmtDistInKiloMeters";
  const detachWord = "UI/Inflight/Scanner/OpenInWindow";
  const size = FORMATION_LABELS + "SetFleetFormationSize";
  const spacing = FORMATION_LABELS + "SetFleetFormationSpacing";
  let error = $state("");

  const word = (path: string, fallback: string) => plainText($words.templates[path] ?? fallback);
  const km = (metres: number) => plainText(formatTemplate($words.templates[distanceWord] ?? "{distance} km",
    { distance: (metres / 1000).toLocaleString("en-US") }, { nameOf: () => "" }));
  function requires(typeID: number, level: number) {
    const skill = $skills.skills?.find(row => row.typeID === typeID);
    const label = skill?.name || (typeID === FORMATION_SKILL ? "Fleet Formations" : "Fleet Coordination");
    return `${label} ${["", "I", "II", "III", "IV", "V"][level]}`;
  }

  onMount(() => {
    flow.requestWords([size, spacing, distanceWord, detachWord, ...FLEET_FORMATIONS.flatMap(f => [f.short, f.title, f.description])]);
    if ($skills.skills === null) void flow.loadSkills().catch(e => { error = e.message; });
  });
</script>

<div class="fleet-formations">
  <header>
    <strong>{word(choice.title, choice.name)}</strong>
    {#if detach}
      <button class="detach" type="button" title={word(detachWord, "Open in Window")}
        aria-label={word(detachWord, "Open in Window")} onclick={detach}>
        <img alt="" src={clientTexture("res:/UI/Texture/classes/DockPanel/floatButton.png")} />
      </button>
    {/if}
  </header>
  <div class="shapes" role="group" aria-label={word(FORMATION_LABELS + "Formations", "Formations")}>
    {#each FLEET_FORMATIONS as shape (shape.id)}
      {@const locked = shape.id > levels.shape}
      <button type="button" aria-pressed={shape.id === choice.id} disabled={locked}
        title={[word(shape.title, shape.name), word(shape.description, ""), locked ? requires(FORMATION_SKILL, shape.id) : ""].filter(Boolean).join("\n")}
        onclick={() => flow.keepFleetFormation({ formationType: shape.id })}>
        <img alt="" src={clientTexture(shape.icon)} />
        <span>{word(shape.short, shape.name)}</span>
      </button>
    {/each}
  </div>
  {#if error}<p class="error">{error}</p>{/if}
  <div class="distances" class:standalone={!detach}>
    {#if choice.usesSize}
      <label>{word(size, "Formation size")}
        <select value={$selection.formationSize} onchange={event => flow.keepFleetFormation({ formationSize: Number(event.currentTarget.value) })}>
          {#each FORMATION_SIZE as metres, level}
            <option value={metres} disabled={level > levels.distance}>{km(metres)}{level > levels.distance ? " · " + requires(FORMATION_DISTANCE_SKILL, level) : ""}</option>
          {/each}
        </select>
      </label>
    {/if}
    {#if choice.usesSpacing}
      <label>{word(spacing, "Formation spacing")}
        <select value={$selection.formationSpacing} onchange={event => flow.keepFleetFormation({ formationSpacing: Number(event.currentTarget.value) })}>
          {#each FORMATION_SPACING as metres, level}
            <option value={metres} disabled={level > levels.distance}>{km(metres)}{level > levels.distance ? " · " + requires(FORMATION_DISTANCE_SKILL, level) : ""}</option>
          {/each}
        </select>
      </label>
    {/if}
  </div>
  <p>{word(choice.description, "")}</p>
</div>

<style>
  .fleet-formations { box-sizing: border-box; min-width: 0; min-height: 0; width: 100%; padding: 6px; overflow: auto; font-size: 13px; }
  header { display: flex; justify-content: space-between; align-items: center; min-height: 22px; margin-bottom: 6px; }
  .shapes { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 2px; }
  button { color: #dce8f0; font: inherit; border: 1px solid transparent; cursor: pointer; padding: 4px 0; background: #769bbb19; }
  button img { width: 28px; height: 28px; display: block; margin: 0 auto; }
  button span { display: block; text-overflow: ellipsis; overflow: hidden; font-size: 12px; white-space: nowrap; }
  button:disabled { opacity: .38; cursor: default; }
  button[aria-pressed="true"] { background: #57879a70; border-color: #85c9d4; }
  button:not(:disabled):hover { background: #769bb954; }
  .detach { background: none; padding: 2px; }
  .detach img { width: 16px; height: 16px; }
  .distances { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 8px; }
  label { display: flex; gap: 4px; flex: 1 1 110px; flex-direction: column; color: #b7cbd7; }
  .standalone label + label { order: -1; }
  select { font: inherit; width: 100%; min-height: 24px; background: #12202a; color: #eff7ff; border: 1px solid #83a9c154; }
  p { margin: 9px 0 0; color: #afc4d2; line-height: 1.4; }
  .error { color: #ffba88; }
</style>
