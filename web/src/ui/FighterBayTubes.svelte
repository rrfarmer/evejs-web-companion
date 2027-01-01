<script lang="ts">
  import { getContext, onDestroy, untrack } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import type { FighterTube, TubeTask } from "../bridge/fighterControls.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import { FIGHTER_TYPES, FIGHTER_TASKS, squadronSlots, type FighterTypes } from "../play/fighterBay.ts";
  import { fighterReading, fighterInSpace, tubeProgress, type FighterReading } from "../play/legacyFighters.ts";
  import type { SpaceView } from "../play/spaceView.ts";
  import { ContextMenu } from "../play/contextMenu.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import { fighterTubeMenu } from "./fighterTubeMenu.ts";
  import { allowFighterDrop, dropOnTube } from "./fighterTubeDrop.ts";
  import { allowGaugeDrop, dropGauge, endGaugeDrag, startGaugeDrag } from "./fighterGaugeDrag.ts";
  import FighterGauge from "./FighterGauge.svelte";

  let { flow, store, host, structure = false }: {
    flow: AppFlow; store: ClientStore; host: number; structure?: boolean;
  } = $props();
  const controls = $derived(flow.fighters);
  const roster = $derived(controls.state);
  const fitting = $derived(store.fitting);
  const names = $derived(store.names);
  const words = $derived(store.words);
  const types = getContext<() => FighterTypes>(FIGHTER_TYPES);
  const view = getContext<() => SpaceView | null>("flightSpaceView");
  const sim = getContext<() => number | null>("flightSimNow");
  const sizes = $derived(types?.() ?? {});
  const active = $derived(host === $roster.shipID && $roster.structure === structure &&
    $fitting.activeShipID === host && $roster.tubes.length > 0);
  const locked = $derived($roster.busy || $roster.loading || !!$roster.error);
  const slots = $derived(squadronSlots($roster.tubes, sizes, $fitting.shipAttributes));
  const typeName = (id: number) => resolvedName($names.resolved, "type", id, "Fighter squadron");
  const tray = "UI/Inventory/Fighters/";
  const paths: Record<TubeTask, string> = {
    EMPTY: "Open", READY: "Ready", LOADING: "Loading", UNLOADING: "Unloading", LAUNCHING: "Launching",
    INSPACE: "InSpace", RECALLING: "Returning", LANDING: "Landing", REFUELLING: "Refueling",
  };
  const word = (key: string, fallback: string) => plainText($words.templates[key] ?? "") || fallback;
  $effect(() => {
    if (active) flow.requestWords([...Object.values(paths).map(name => tray + name),
      ...["Light", "Support", "Heavy"].map(name => "UI/Fighters/Class/" + name)]);
  });
  const texture = (name: string) => clientTexture("res:/UI/Texture/classes/CarrierBay/" + name + ".png");

  let width = $state(440), tubeHeight = $state(196);
  const column = $derived(Math.max(54, Math.min(86, Math.floor(width / $roster.tubes.length) - 2)));
  const statusHeight = $derived(tubeHeight >= 138 ? 24 : 18);
  const side = $derived(Math.max(22, Math.min(column, Math.floor((tubeHeight - statusHeight) / 2))));
  let now = $state(0);
  const timed = $derived(active && $roster.tubes.some(t => t.timing));
  $effect(() => {
    if (!timed) return;
    const tick = () => { now = sim?.() ?? 0; };
    tick();
    const timer = setInterval(tick, 200);
    return () => clearInterval(timer);
  });
  const flying = $derived(active && $roster.inSpace && $roster.tubes.some(t => t.squadron && fighterInSpace(t.task)));
  let readings = $state.raw<Record<number, FighterReading | null>>({});
  $effect(() => {
    if (!flying) { readings = {}; return; }
    const read = () => {
      const next: typeof readings = {};
      for (const { task, squadron } of controls.state.get().tubes) {
        if (!squadron || !fighterInSpace(task)) continue;
        const { itemID, squadronSize } = squadron;
        next[itemID] = fighterReading(squadronSize, view?.()?.fighterTelemetry(itemID) ?? null, readings[itemID]);
      }
      readings = next;
    };
    untrack(read);
    const timer = setInterval(read, 1000);
    return () => clearInterval(timer);
  });

  const menu = new ContextMenu();
  let opened = $state.raw<{ id: number; tube: FighterTube; locked: boolean; flight: boolean; onGrid: boolean } | null>(null);
  $effect(() => {
    if (!opened || !menu.isOpen) return;
    const { id, tube, flight, onGrid } = opened;
    const current = $roster.tubes.find(t => t.flag === tube.flag);
    if (!active || host !== id || locked !== opened.locked || flight !== $roster.inSpace ||
        current?.task !== tube.task || current.squadron?.itemID !== tube.squadron?.itemID ||
        current.squadron?.typeID !== tube.squadron?.typeID ||
        (onGrid && !view?.()?.squadronOnGrid(id, tube))) menu.close();
  });
  onDestroy(() => { menu.close(); endGaugeDrag(controls); });

  function openMenu(event: MouseEvent, tube: FighterTube) {
    event.preventDefault();
    event.stopPropagation();
    if (!active) return;
    const { entries, onGrid } = fighterTubeMenu(flow, tube, sizes, typeName, view?.() ?? null);
    const anchor = event.currentTarget as HTMLElement;
    const at = anchor.getBoundingClientRect();
    opened = { id: host, tube, flight: $roster.inSpace, onGrid, locked };
    menu.open(event.clientX || at.left, event.clientY || at.top, entries, anchor);
  }
  type Zone = "space" | "tube";
  function over(event: DragEvent, tube: FighterTube, zone: Zone) {
    if (!active || locked) return;
    if (!allowGaugeDrop(event, controls, { zone, flag: tube.flag }) && zone === "tube") allowFighterDrop(event, tube, locked);
  }
  function drop(event: DragEvent, tube: FighterTube, zone: Zone) {
    if (!active || locked) return;
    if (!dropGauge(event, controls, { zone, flag: tube.flag }) && zone === "tube") dropOnTube(event, tube, controls);
  }
</script>

{#snippet end(tube: FighterTube, zone: Zone, index: number)}
  {@const squad = tube.squadron}
  {@const outside = fighterInSpace(tube.task)}
  {@const portrait = squad && (outside === (zone === "space")) ? squad : null}
  {@const docked = !$roster.inSpace && zone === "space"}
  {@const launch = $roster.inSpace && zone === "space" && tube.task === "READY" && !!squad}
  {@const recall = $roster.inSpace && zone === "tube" && tube.task === "INSPACE" && !!squad}
  {@const empty = zone === "tube" && tube.task === "EMPTY"}
  {@const action = docked ? "Cannot launch while docked" : launch ? "Launch to Space" : recall ? "Recall to Launch Tube"
    : portrait ? typeName(portrait.typeID) + " × " + portrait.squadronSize : empty ? "Load fighters" : "Tube orders"}
  {@const draggable = !!portrait && !locked && (tube.task === "READY" || tube.task === "INSPACE")}
  <button type="button" class="zone" class:portrait={!!portrait} class:launch class:recall class:empty
    data-zone={zone} aria-label={action + ", tube " + (index + 1)} disabled={docked || locked}
    title={action + (draggable ? (outside ? " · Drag down to recall" : docked || !$roster.inSpace
      ? " · Drag to the bay to unload" : " · Drag up to launch or to the bay to unload") : empty ? " · Drop a stack here" : "")}
    {draggable} ondragstart={event => startGaugeDrag(event, controls, tube)} ondragend={() => endGaugeDrag(controls)}
    ondragover={event => over(event, tube, zone)} ondrop={event => drop(event, tube, zone)}
    oncontextmenu={event => openMenu(event, tube)}
    onclick={event => {
      if (locked || !active) return;
      if (launch) void controls.launch(false, tube.flag);
      else if (recall) void controls.recall(false, tube.flag);
      else openMenu(event, tube);
    }}>
    {#if portrait}
      <span class="face" style:transform={"scale(" + side / 86 + ")"}>
        <FighterGauge squad={portrait} attributes={sizes[portrait.typeID]} flying={outside} reading={readings[portrait.itemID]} />
      </span>
      <b class="members">{portrait.squadronSize}</b>
    {:else if docked || launch || recall || empty}
      <img class="action" alt="" draggable="false"
        src={texture(docked ? "unableToLaunch" : launch ? "tubeLaunch_Up" : recall ? "tubeRecall_Up" : "tubeOpen_Up")} />
    {:else if tube.task === "LAUNCHING" || tube.task === "RECALLING" || tube.task === "LANDING"}
      <span class="transit" class:returning={tube.task !== "LAUNCHING"}></span>
    {/if}
    {#if zone === "space"}<span class="number">{index + 1}</span>{/if}
  </button>
{/snippet}

{#if active}
  <div role="region" class="fighter-bay" class:structure data-fighter-bay={host} aria-label="Fighter launch tubes"
    aria-busy={$roster.loading || $roster.busy}>
    <header>
      {#each slots as group (group.name)}
        {@const label = word("UI/Fighters/Class/" + group.name, group.name)}
        {@const count = ($roster.error ? "—" : group.used ?? "—") + "/" + group.total}
        <span class="capacity" data-class={group.name} aria-label={label + " " + count} title={label + " " + count}>
          <img src={texture(group.icon)} alt="" draggable="false" />
          <span>{label}</span>{count}
        </span>
      {/each}
      {#if $roster.error}
        <button class="again" type="button" title={$roster.error} onclick={() => void controls.refresh()}>Refresh</button>
      {/if}
    </header>
    <div class="tubes" bind:clientWidth={width} bind:clientHeight={tubeHeight} style:--column={column + "px"} style:--side={side + "px"} style:--status={statusHeight + "px"}>
      {#each $roster.tubes as tube, index (tube.flag)}
        {@const progress = tubeProgress(tube.timing, now)}
        {@const status = $roster.error ? "Unknown" : word(tray + paths[tube.task], FIGHTER_TASKS[tube.task])}
        <div class="tube" class:flight={$roster.inSpace} role="group" aria-label={"Tube " + (index + 1)}
          data-bay-tube={tube.flag} data-task={tube.task}>
          {@render end(tube, "space", index)}
          <span class="state" title={status} aria-label={status}>
            <span>{status}</span>
            {#if progress !== null}
              <i data-progress={progress} style:width={progress * 100 + "%"}></i>
            {/if}
          </span>
          {@render end(tube, "tube", index)}
        </div>
      {/each}
    </div>
  </div>
{/if}

<style>
  .fighter-bay {
    flex: 0 1 auto; width: 100%; min-width: 0; min-height: 100px;
    height: clamp(100px, calc(100% - 164px), 216px);
    container-type: inline-size; user-select: none;
    color: #c8d3da; font: 12px/1 "EVE Sans Neue", "Segoe UI", sans-serif;
    font-variant-numeric: tabular-nums;
  }
  .fighter-bay.structure { height: clamp(100px, calc(100% - 256px), 216px); flex-shrink: 0; }
  header, .capacity, .tubes { display: flex; align-items: center; }
  header { height: 20px; gap: 14px; padding: 0 4px; }
  .capacity { gap: 4px; white-space: nowrap; }
  .capacity img { width: 16px; height: 16px; }
  .capacity span { color: #a1adb6; }
  @container (width < 340px) {
    .capacity span { display: none; }
    header { gap: 6px; }
  }
  .again { color: white; background: #62768155; padding: 2px 6px; border: none; font: inherit; cursor: pointer; }
  .tubes { gap: 2px; height: calc(100% - 20px); overflow-x: auto; overflow-y: hidden; scrollbar-width: thin; }
  .tube {
    --tone: #a2adb6; flex: none; position: relative; width: var(--column); display: grid;
    grid-template-rows: var(--side) var(--status) var(--side);
    background: linear-gradient(to bottom, #18222e59, #03070b49 48%, #1a242d49);
    color: var(--tone); text-shadow: 0 1px 2px black;
  }
  .tube.flight[data-task="INSPACE"] { --tone: #76d6ff; }
  .tube.flight[data-task="READY"] { --tone: #87f858; }
  .tube.flight:is([data-task="LANDING"], [data-task="RECALLING"], [data-task="REFUELLING"]) { --tone: #ffed82; }
  .tube::before, .tube::after {
    position: absolute; content: ""; inset: 0 auto 0 0; width: 15px; pointer-events: none; opacity: .68;
    background: currentColor;
    mask: url("/client-res/ui/texture/classes/carrierbay/tubesideelement.png") center / 100% 100% no-repeat;
  }
  .tube::after { left: auto; right: 0; transform: scaleX(-1); }
  .zone {
    width: 100%; height: var(--side); min-height: 0; min-width: 0; border: none; padding: 0;
    display: grid; place-items: center; position: relative; overflow: hidden;
    background: transparent; font: inherit; color: inherit; text-shadow: inherit; box-shadow: none; cursor: pointer;
  }
  .zone[draggable="true"] { cursor: grab; }
  .zone:disabled { cursor: default; }
  .zone:enabled:is(:hover,:focus-visible) { filter: brightness(1.35); background: #93bed514; }
  .zone:focus-visible { outline: 1px solid #c3e0ed; outline-offset: -2px; }
  .zone:enabled:active { filter: brightness(1.6); }
  .zone > * { pointer-events: none; }
  .action { width: min(44px, calc(var(--side) * .65)); height: auto; opacity: .9; }
  .zone:disabled .action { opacity: .45; }
  .zone .face {
    position: absolute; width: 86px; height: 86px; top: calc(50% - 43px); left: calc(50% - 43px);
    display: grid; place-items: center;
    background: url("/client-res/ui/texture/classes/shipui/fighters/fighteritemunderlay.png") center / contain no-repeat;
  }
  .number, .members { position: absolute; font-size: 11px; text-align: center; min-width: 14px; line-height: 14px; color: white; }
  .number { left: 3px; top: 1px; background: url("/client-res/ui/texture/classes/shipui/fighters/squadnumberflag.png") center / contain no-repeat; }
  .members { background: #080f17bd; bottom: 1px; }
  .state { position: relative; display: grid; place-items: center; font-weight: 600; }
  .state > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: calc(var(--column) - 6px); }
  .state i { position: absolute; bottom: 0; left: 0; height: 2px; background: currentColor; transition: width .2s linear; }
  .transit { width: 16px; height: 70%; background: linear-gradient(to bottom, transparent, currentColor 45%, transparent) 0 0 / 100% 45%; animation: travel 1s linear infinite; }
  .transit.returning { animation-direction: reverse; }
  @keyframes travel { to { background-position: 0 -82%; } }
  @media (prefers-reduced-motion: reduce) { .transit { animation: none; } }
</style>
