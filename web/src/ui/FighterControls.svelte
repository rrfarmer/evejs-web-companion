<script lang="ts">
  import { getContext } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import { hasSpaceView } from "../bridge/flight.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import type { TubeTask } from "../bridge/fighterControls.ts";
  import { fetchTypeDogma } from "../app/api.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import { activeTargetID, activeTargetName } from "../play/activeTarget.ts";
  import { friendlyFireAt } from "../bridge/ownerInfo.ts";
  import { fighterSafety, type FighterSafetyInput } from "../play/targetSafety.ts";
  import type { SpaceView } from "../play/spaceView.ts";
  import type { FighterAbilitySlot } from "../bridge/dogma/fighters.ts";
  import type { FighterAbilityUse } from "../bridge/fighterControls.ts";
  import { cooldownRemaining, cycleRemaining, rearmAt, restrictedAbility, slotKey } from "../bridge/fighterAbilities.ts";
  import { ATTRIBUTE_FIGHTER_SQUADRON_MAX_SIZE as MAX_SIZE } from "../bridge/dogma/fighters.ts";
  import TypeIcon from "./TypeIcon.svelte";
  import { hudSettingNow } from "../store/hudSettings.ts";
  import { fighterRackPlan } from "../play/legacyFighters.ts";
  import LegacyFighters from "./LegacyFighters.svelte";
  import { allowFighterDrop, dropOnTube } from "./fighterTubeDrop.ts";

  let { flow, store, onBay, legacy = false }: { flow: AppFlow; store: ClientStore; onBay: () => void; legacy?: boolean } = $props();
  const controls = $derived(flow.fighters);
  const panel = $derived(controls.state);
  const names = $derived(store.names);
  const words = $derived(store.words);
  const flight = $derived(store.flight);
  const sim = getContext<() => number | null>("flightSimNow");
  const spaceView = getContext<() => SpaceView | null>("flightSpaceView");
  const system = $derived($flight.status?.solarSystemID ?? null);
  const security = $derived(system ? $names.systemSecurity[system] ?? flow.systemSecurity(system) : null);
  let now = $state(0);
  const slots = $derived([...$panel.slots.values()].flat().filter((slot): slot is FighterAbilitySlot => !!slot));
  const resources = $derived(slots.map(slot => [slot.displayNameID, slot.tooltipTextID].join("/")).join(","));
  const label = (id?: number | null) => id ? plainText($words.templates["#" + id] ?? "") : "";
  $effect(() => {
    if (!resources) return;
    const entries = resources.split(",").map(ref => ref.split("/").map(Number));
    flow.requestWords(entries.flatMap(([name, text]) => [name, text].filter(Boolean).map(id => "#" + id)));
  });
  const timing = $derived($panel.tubes.some(tube => !!tube.timing) ||
    [...$panel.abilities.values()].some(row => row.cycle || rearmAt(row) !== null || cooldownRemaining(row, now) > 0));
  $effect(() => {
    if (!timing) return;
    const tick = () => {
      const clock = sim?.() ?? 0;
      now = clock;
      void controls.refreshRearmed(clock);
    };
    tick();
    const timer = setInterval(tick, 200);
    return () => clearInterval(timer);
  });
  let stockID = $state<number | null>(null);
  const stock = $derived($panel.stock ?? []);
  const chosen = $derived(stock.find(row => row.itemID === stockID) ?? stock[0]);
  const locked = $derived($panel.busy || $panel.loading || !!$panel.error);
  const selected = $derived($panel.tubes.filter(t => t.squadron && $panel.selected.has(t.squadron.itemID)));
  const active = $derived(selected.some(t => t.task === "INSPACE"));
  const ready = $derived(selected.some(t => t.task === "READY"));
  const taskText: Record<TubeTask, string> = {
    EMPTY: "Empty", LOADING: "Loading", READY: "Ready", UNLOADING: "Unloading", LAUNCHING: "Launching",
    INSPACE: "In space", RECALLING: "Returning", LANDING: "Landing", REFUELLING: "Refuelling",
  };
  const typeName = (id: number) => resolvedName($names.resolved, "type", id, "Fighter " + id);
  /** In the legacy HUD, a key may activate a ship module, matching selected fighters, or both.
   * Keep targeted uses on the same safety and lock checks as a click. */
  export function rackKey(family: "high" | "mid" | "low", slot: number, moduleActive: boolean | null): boolean {
    const current = controls, p = current.state.get();
    const detached = hudSettingNow("detachFighterUI");
    if (!legacy || !p.inSpace || !p.shipID || !(detached || hudSettingNow("displayFighterUI"))) return false;
    const plan = fighterRackPlan(p, detached, family, slot, moduleActive, sim?.() ?? 0, security);
    if (plan.blocked && !p.busy && !p.loading && !p.error) {
      const { dialog, fighterTypeID, abilityNameID } = plan.blocked;
      flow.sayDialog(dialog, { type: "dict", entries: [["fighterTypeID", fighterTypeID], ["abilityNameID", abilityNameID]] },
        "This ability cannot be used in the current security band.");
    }
    for (const group of plan.groups) void useGroup(group, slot, plan.stop);
    return !plan.module;
  }

  function targetCheck(spec: FighterAbilitySlot, id: number, friendlyFire?: FighterSafetyInput["friendlyFire"]) {
    return fighterSafety({
      systemID: system, security, safety: store.flight.get().crimewatch?.states?.safetyLevel,
      npcFlags: flow.npcAttackFlags.get(),
      pilotID: store.station.get().online?.characterID, offensive: spec.offensiveTarget === true,
      target: store.space.get().snapshot?.entities.find(row => row.itemID === id),
      relations: spaceView()?.targetRelationships(), friendlyFire,
    });
  }

  /** Hover uses the same current target as a click, without requesting corporation settings. */
  function safetyWarning(spec: FighterAbilitySlot) {
    const id = activeTargetID.get();
    if (spec.targetMode !== "itemTargeted" || !id || !store.targeting.get().lockedTargetIDs.includes(id)) return null;
    const issue = targetCheck(spec, id);
    return issue === "criminal" || issue === "suspect" ? issue : null;
  }

  async function useSlot(itemID: number, slot: number, spec: FighterAbilitySlot, group: boolean) {
    const p = controls.state.get();
    const stop = !!p.abilities.get(slotKey(itemID, slot))?.cycle;
    const ids = group && p.selected.has(itemID) ? p.tubes.flatMap(t => {
      const squad = t.squadron;
      if (t.task !== "INSPACE" || !squad || !p.selected.has(squad.itemID) ||
          p.slots.get(squad.typeID)?.[slot]?.abilityID !== spec.abilityID) return [];
      const state = p.abilities.get(slotKey(squad.itemID, slot));
      return !state?.pending && !!state?.cycle === stop &&
        (stop || state?.charges !== 0 && !cooldownRemaining(state, sim?.() ?? 0)) ? [squad.itemID] : [];
    }) : [itemID];
    await useGroup(ids.map(id => ({ id, spec })), slot, stop);
  }

  async function useGroup(group: readonly FighterAbilityUse[], slot: number, stop: boolean) {
    const current = controls, p = current.state.get(), first = group[0];
    if (!first || p.loading || p.busy || p.error) return;
    if (stop || first.spec.targetMode === "untargeted") {
      await current.abilityGroup(group, slot, stop, sim?.() ?? 0, security);
    } else if (first.spec.targetMode === "itemTargeted") {
      const target = activeTargetID.get();
      const values = ({ id, spec }: FighterAbilityUse) => {
        const fighter = p.tubes.find(t => t.squadron?.itemID === id)?.squadron;
        return { type: "dict", entries: [
          ["fighterTypeID", fighter?.typeID ?? null], ["abilityNameID", spec.displayNameID ?? null],
        ] };
      };
      if (!target || !store.targeting.get().lockedTargetIDs.includes(target)) {
        flow.sayDialog("CannotActivateAbilityRequiresTarget", values(first), "Select a locked target first.");
        return;
      }
      if (flow.npcAttackFlags.get() === null) {
        const origin = system;
        await flow.loadNpcAttackFlags();
        if (system !== origin || current !== controls || current.state.get().shipID !== p.shipID ||
          activeTargetID.get() !== target || !store.targeting.get().lockedTargetIDs.includes(target)) return;
      }
      // Target and relationships are shared. A non-offensive first member
      // must never mask the first offensive member's safety check.
      const attack = group.find(use => use.spec.offensiveTarget) ?? first;
      let block = targetCheck(attack.spec, target);
      if (block && typeof block === "object") {
        const corporationID = block.checkCorporation, origin = system;
        const read = await flow.corporationAggressionAt(corporationID).catch(() => null);
        if (system !== origin || current !== controls || current.state.get().shipID !== p.shipID ||
            activeTargetID.get() !== target || !store.targeting.get().lockedTargetIDs.includes(target)) return;
        block = targetCheck(attack.spec, target, { corporationID, allowed: read?.settings ? friendlyFireAt(read.settings, read.readAt).legal : null });
      }
      if (block === "starter") {
        flow.sayDialog("CustomNotify", null, "You cannot attack another pilot in this starter system.");
        return;
      }
      if (block === "criminal" || block === "suspect") {
        spaceView()?.safetyCheckFailed();
        flow.sayDialog("CannotActivateAbilityViolatesSafety", values(attack), "Your safety setting prevents you from using this ability on that target.");
        return;
      }
      if (block) return;
      await current.abilityGroup(group, slot, false, sim?.() ?? 0, security, target);
    } else if (first.spec.targetMode === "pointTargeted") {
      const origin = system;
      spaceView()?.aimFighterAbility(group.map(use => use.id), async point => {
        const location = store.flight.get().status;
        if (!location || !hasSpaceView(location) || location.shipID !== p.shipID || location.solarSystemID !== origin) return;
        await current.abilityGroup(group, slot, false, sim?.() ?? 0, security, point);
      });
    }
  }

  let sizes = $state.raw<Readonly<Record<number, Readonly<Record<number, number>>>>>({});
  const types = $derived([...new Set([...stock.map(s => s.typeID), ...$panel.tubes.flatMap(t => t.squadron ? [t.squadron.typeID] : [])])].sort().join(","));
  $effect(() => {
    if (!types) return;
    let current = true;
    const ids = types.split(",").map(Number);
    flow.requestNames(ids.map(id => ({ kind: "type", id })));
    void fetchTypeDogma(ids, [MAX_SIZE, 2270, 2212, 2213, 2214, 2740, 2741, 2742], flow.requestOptions()).then(attrs => {
      if (current) sizes = attrs;
    }).catch(() => {});
    return () => { current = false; };
  });
</script>

{#if legacy}
  <LegacyFighters {flow} {store} {onBay} {sizes} {typeName} {label} {taskText} {useSlot} {safetyWarning} {now} {security} />
{:else}
<section class="fighter-controls" aria-label="Fighter squadrons" aria-busy={$panel.loading || $panel.busy}>
  <div class="stock-row">
    <button type="button" class="open-bay" onclick={onBay} title="Open fighter bay">Bay</button>
    <select aria-label="Stack to load" value={chosen?.itemID ?? ""} disabled={!stock.length || locked}
      onchange={e => stockID = Number(e.currentTarget.value)}>
      {#each stock as row (row.itemID)}
        <option value={row.itemID}>{typeName(row.typeID)} × {Math.max(1, row.quantity)}</option>
      {:else}
        <option value="">{$panel.stock ? "Empty bay" : $panel.loading ? "Reading bay…" : "Bay unavailable"}</option>
      {/each}
    </select>
    <button type="button" disabled={$panel.loading || $panel.busy} onclick={() => void controls.refresh()}>Refresh</button>
  </div>
  <div class="selection">
    <span>{selected.length} selected</span>
    <button type="button" onclick={() => controls.command("CmdSelectAllFighters")}>Select all</button>
    <button type="button" disabled={!selected.length} onclick={() => controls.command("CmdDeselectAllFighters")}>Clear</button>
    {#if $panel.inSpace && !$panel.structure}
      <button type="button" aria-pressed={$panel.shipSelected} class:chosen={$panel.shipSelected}
        title="Include the carrier in movement orders for selected squadrons"
        onclick={() => controls.command("CmdToggleShipSelection")}>Include ship</button>
    {/if}
  </div>
  {#each $panel.tubes as t, i (t.flag)}
    {@const squad = t.squadron}
    {@const maxSize = squad ? sizes[squad.typeID]?.[MAX_SIZE] : null}
    {@const picked = squad && $panel.selected.has(squad.itemID)}
    <div class="tube" role="group" aria-label={"Tube " + (i + 1)} class:picked={!!picked} data-tube={t.flag} data-task={t.task}
        ondragover={e => allowFighterDrop(e, t, locked)} ondrop={e => dropOnTube(e, t, controls)}>
      <button class="name" type="button" title={squad ? "Toggle squadron selection" : "Choose a stack above to load this tube"}
        aria-label={"Tube " + (i + 1) + (squad ? ", " + typeName(squad.typeID) : "")} aria-pressed={!!picked}
        disabled={!squad || !!$panel.error} onclick={() => controls.toggle(t.flag)}>
        <span class="number">{i + 1}</span>
        {#if squad}
          <TypeIcon typeID={squad.typeID} name={typeName(squad.typeID)} size="sm" />
          <span class="label">{typeName(squad.typeID)}</span><b>{squad.squadronSize}{maxSize ? "/" + maxSize : ""}</b>
        {:else}
          <span class="label">{$panel.error ? "Unknown" : "No squadron"}</span>
        {/if}
      </button>
      <span class="task" class:live={t.task === "INSPACE"}>{$panel.error ? "—" : taskText[t.task]}</span>
      <div class="actions">
        {#if t.task === "EMPTY" || t.task === "READY" && !squad}
          <button type="button" disabled={locked || !chosen || t.task !== "EMPTY"}
            onclick={() => chosen && void controls.load(t.flag, chosen.itemID)}>Load</button>
        {:else if t.task === "READY"}
          {#if chosen && squad && chosen.typeID === squad.typeID && maxSize && squad.squadronSize < maxSize}
            <button type="button" class="top-up" title="Add fighters from the selected bay stack" aria-label={"Top up tube " + (i + 1)}
              disabled={locked} onclick={() => chosen && void controls.load(t.flag, chosen.itemID)}>+</button>
          {/if}
          <button type="button" disabled={locked} onclick={() => void controls.unload(t.flag)}>Unload</button>
          {#if $panel.inSpace}
            <button type="button" class="primary" disabled={locked} onclick={() => void controls.launch(false, t.flag)}>Launch</button>
          {/if}
        {:else if t.task === "INSPACE"}
          <button type="button" class="primary" disabled={locked || !$panel.inSpace} onclick={() => void controls.recall(false, t.flag)}>Recall</button>
        {/if}
      </div>
    </div>
    {#if t.task === "INSPACE" && squad && $panel.inSpace}
      <div class="abilities" data-fighter={squad.itemID}>
        {#each $panel.slots.get(squad.typeID) ?? [] as spec, slot}
          {#if spec?.targetMode}
            {@const state = $panel.abilities.get(slotKey(squad.itemID, slot))}
            {@const left = cooldownRemaining(state, now)}
            {@const cycle = state?.cycle}
            {@const remaining = cycle && now ? cycleRemaining(cycle, now) : 0}
            {@const title = label(spec.displayNameID) || "Ability " + (slot + 1)}
            {@const icon = spec.iconFile}
            {@const restricted = restrictedAbility(spec, security)}
            {@const assigned = cycle?.targetID}
            {@const targetName = assigned ? spaceView()?.slimItemName(assigned) || "Target " + assigned : null}
            {@const aim = spec.targetMode === "untargeted" ? "Self" : spec.targetMode === "pointTargeted"
              ? "Click twice in space to aim. Right-click to cancel."
              : cycle ? "Assigned target · " + (targetName || "Unknown") : "Selected target · " + ($activeTargetName || "None")}
            <button type="button" data-ability={slot} aria-label={title} aria-pressed={!!cycle} class:running={!!cycle}
              aria-describedby={"ability-hint-" + t.flag + "-" + slot} style:grid-column={slot + 1}
              style:--cycle-progress={cycle && now ? (100 - 100 * remaining / cycle.duration) + "%" : "0%"}
              title={[title, label(spec.tooltipTextID), restricted ? "Restricted in this system" : aim,
                "Shift-click for matching selected squadrons"].filter(Boolean).join("\n")}
              disabled={locked || !state || !!state.pending || !cycle && (restricted || left > 0 || state.charges === 0)}
              onclick={event => useSlot(squad.itemID, slot, spec, event.shiftKey)}>
              <span hidden id={"ability-hint-" + t.flag + "-" + slot}>{aim}</span>
              {#if icon}<img src={clientTexture(icon)} alt="" />{/if}
              <span class="label">{title}</span>
              {#if state?.charges != null}<b>{state.charges}</b>{/if}
              {#if state?.pending}<em>…</em>
              {:else if cycle}
                <em>{now ? Math.ceil(remaining / 1000) + "s" : "On"}</em>
              {:else if left}<em>{now ? Math.ceil(left / 1000) + "s" : "…"}</em>{/if}
            </button>
            {#if targetName}
              <span class="assigned label" data-ability-target={assigned} style:grid-column={slot + 1}
                title={title + " → " + targetName}>→ {targetName}</span>
            {/if}
          {/if}
        {:else}<span>Ability data unavailable.</span>{/each}
      </div>
    {/if}
  {/each}
  {#if $panel.inSpace}
    <div class="orders">
      <button type="button" title="Launch selected ready tubes" disabled={locked || !ready} onclick={() => void controls.launch(true)}>Launch</button>
      <button type="button" title="Recall selected squadrons" disabled={locked || !active} onclick={() => void controls.recall(true)}>Recall</button>
      <button type="button" title={$panel.structure ? "Orbit this structure at 1,500 m" : "Orbit this carrier at 1,500 m"} disabled={locked || !active} onclick={() => void controls.orbitShip()}>{$panel.structure ? "Orbit structure" : "Orbit ship"}</button>
      <button type="button" title="Stop the selected squadrons" disabled={locked || !active} onclick={() => void controls.move(["STOP"])}>Stop</button>
    </div>
    <p class="hint">Movement orders apply to {$panel.structure ? "selected squadrons only" : active ? $panel.shipSelected ? "the ship and selected squadrons" : "selected squadrons only" : "the ship"}.</p>
  {:else}
    <p class="hint">Load squadrons here. Launch and recall are available in space.</p>
  {/if}
  {#if $panel.error || $panel.warning}
    <p class="warning" role="status">{$panel.error ?? $panel.warning}</p>
  {/if}
</section>
{/if}

<style>
  .fighter-controls { box-sizing: border-box; min-height: 100%; padding: 5px 7px; font-size: 13px; color: #d5dbdd; }
  .stock-row, .selection, .tube, .orders, .actions, .name { display: flex; align-items: center; gap: 4px; }
  .stock-row, .selection { margin-bottom: 5px; }
  button, select { padding: 2px 7px; border: 1px solid #97c2cb36; background: #9eb5be17; color: inherit; font: inherit; min-height: 22px; white-space: nowrap; }
  select { flex: 1; min-width: 0; }
  option { background: #151d21; }
  button:enabled:hover, select:enabled:hover { cursor: pointer; background: #74c3db37; border-color: #a2e3ed9e; }
  button:focus-visible, select:focus-visible { outline: 1px solid #92d5e3; }
  button:disabled, select:disabled { opacity: .5; }
  .primary, .chosen, .picked { background: #3c9db54a; border-color: #67cfde70; }
  .selection span { flex: 1; color: #b3c8cf; }
  .tube { min-height: 33px; border-top: 1px solid #dae8f21a; }
  .tube:last-child { border-bottom: 1px solid #dae8f21a; }
  .name { flex: 1; min-width: 0; text-align: left; background: none; padding: 2px 3px; border-color: transparent; }
  .name :global(img) { max-width: 24px; max-height: 24px; }
  .number { width: 14px; text-align: center; color: #b6d5df; }
  .label { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  b { font-weight: normal; color: #badde8; }
  .task { width: 59px; color: #b9c4c7; font-size: 12px; }
  .live { color: #8fe6bf; }
  .actions { justify-content: flex-end; min-width: 55px; }
  .actions button { padding: 2px 5px; }
  .orders { margin-top: 7px; }
  .abilities { display: grid; grid-template-columns: minmax(0, .84fr) minmax(0, 1fr) minmax(0, 1.16fr); gap: 4px; margin: 0 0 5px 18px; }
  .abilities > span { grid-column: 1/-1; font-size: 11px; color: #9cabb5; }
  .abilities button { grid-row: 1; min-width: 0; display: flex; height: 26px; align-items: center; gap: 4px; padding: 2px 4px; font-size: 12px; }
  .abilities .assigned { grid-row: 2; color: #92e1c0; padding-left: 4px; }
  .abilities button.running { position: relative; border-color: #7cd4ab; background: #288c5a42; }
  .abilities button.running::after { content: ""; position: absolute; left: 0; bottom: 0; height: 2px; width: var(--cycle-progress); background: #7cd4ab; pointer-events: none; }
  .abilities img { width: 17px; height: 17px; }
  .abilities em { font-size: 11px; font-style: normal; margin-left: auto; font-variant-numeric: tabular-nums; }
  .orders button { flex: 1; }
  .hint, .warning { margin: 6px 0 2px; font-size: 12px; color: #aabcc2; }
  .warning { color: #ffcf99; }
</style>
