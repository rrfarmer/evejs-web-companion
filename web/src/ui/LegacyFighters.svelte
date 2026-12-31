<script lang="ts">
  import { getContext, onDestroy, untrack } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { hudSetting, setHudSetting } from "../store/hudSettings.ts";
  import type { FighterTube, TubeTask } from "../bridge/fighterControls.ts";
  import { ATTRIBUTE_FIGHTER_SQUADRON_MAX_SIZE as MAX_SIZE, type FighterAbilitySlot } from "../bridge/dogma/fighters.ts";
  import { cooldownRemaining, cycleRemaining, restrictedAbility, slotKey } from "../bridge/fighterAbilities.ts";
  import { reactivationDial } from "../play/legacyTimers.ts";
  import { fighterDashes, fighterReading, type FighterReading, fighterGeometry, fighterInSpace, fighterPosition, sameTube, tubeProgress, type FighterPosition } from "../play/legacyFighters.ts";
  import type { SpaceView } from "../play/spaceView.ts";
  import type { ModuleTooltipRow } from "../play/moduleTooltip.ts";
  import { safetyWarningRow } from "../play/targetSafety.ts";
  import { fighterTooltipRows, FIGHTER_TIP_LABELS, FIGHTER_TIP_ATTRIBUTES } from "../play/fighterTooltip.ts";
  import { fmtDist } from "../space/overview.ts";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import { hideLabelShortcutTooltip, showLabelShortcutTooltip, tooltipDue } from "../play/labelShortcutTooltip.ts";
  import { shortcutOf } from "../play/shortcutKeys.ts";
  import { activeTargetName } from "../play/activeTarget.ts";
  import { INV_ITEMS_DRAG_TYPE } from "./droneGroups.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import { showInfo } from "./showInfo.ts";
  import { typeIconUrl } from "./typeIcons.ts";
  import { squadronEffects } from "../play/fighterEwar.ts";
  import FighterEffects from "./FighterEffects.svelte";

  let { flow, store, onBay, sizes, typeName, label, taskText, useSlot, safetyWarning, now, security }: {
    flow: AppFlow; store: ClientStore; onBay: () => void;
    sizes: Readonly<Record<number, Readonly<Record<number, number>>>>;
    typeName: (typeID: number) => string;
    label: (id?: number | null) => string;
    taskText: Record<TubeTask, string>;
    useSlot: (itemID: number, slot: number, spec: FighterAbilitySlot, group: boolean) => Promise<void>;
    safetyWarning: (spec: FighterAbilitySlot) => "criminal" | "suspect" | null;
    now: number; security: number | null;
  } = $props();

  const controls = $derived(flow.fighters);
  const panel = $derived(controls.state);
  const incoming = $derived($panel.incoming);
  const effects = $derived.by(() => {
    const targets = new Set(incoming.map(n => n.targetID));
    return new Map(Array.from(targets, id => [id, squadronEffects(incoming, id)] as const));
  });
  const station = $derived(store.station);
  const pilot = $derived($station.online?.characterID);
  const view = getContext<() => SpaceView | null>("flightSpaceView");
  const hud = $derived(view()?.legacyHud);
  const offset = $derived(hud?.placement.offset);
  const dockedToHud = hudSetting("displayFighterUI");
  const detached = hudSetting("detachFighterUI");
  const alignTop = hudSetting("shipuialigntop");
  const compass = hudSetting("showSensorOverlay");
  const visible = $derived($detached || $dockedToHud);
  const locked = $derived(!!$panel.error || $panel.loading || $panel.busy);
  const menu = new ContextMenu();
  const roles = [
    "",
    "res:/UI/Texture/classes/ShipUI/Fighters/roleIcon_Interceptor.png",
    "res:/UI/Texture/classes/ShipUI/Fighters/roleIcon_General.png",
    "res:/UI/Texture/classes/ShipUI/Fighters/roleIcon_Support.png",
    "res:/UI/Texture/classes/ShipUI/Fighters/roleIcon_AntiCapital.png",
    "res:/UI/Texture/classes/ShipUI/Fighters/roleIcon_Bomber.png",
  ];
  const placement = $derived("companion.ui.fightersDetachedPosition." + pilot);
  let width = $state(innerWidth), height = $state(innerHeight);
  let saved = $state<FighterPosition | null>(null);
  let lastFlag: number | null = null;
  const host = $derived($panel.shipID);
  let menuTube = $state.raw<{ shipID: number | null; tube: FighterTube; onGrid: boolean; locked: boolean } | null>(null);
  $effect(() => {
    if (host) lastFlag = null;
  });
  function checkMenu() {
    if (!menuTube || !menu.isOpen) return;
    const { shipID, tube, onGrid } = menuTube;
    if (!visible || locked !== menuTube.locked || !sameTube($panel, shipID, tube) || (onGrid && !view()?.squadronOnGrid(shipID, tube))) menu.close();
  }
  $effect(checkMenu);
  let drag: { x: number; y: number; pointerID: number; moved: boolean } | null = null;
  let dragEnded = false;
  const layout = $derived(fighterGeometry($panel.tubes.length, { w: width, h: height },
    $detached ? null : { top: $alignTop, compass: $compass, offset: $offset ?? 0 }, saved));
  $effect(() => {
    const key = placement;
    try { saved = fighterPosition(localStorage.getItem(key)); } catch { saved = null; }
  });
  function resetPosition() {
    saved = null;
    try { localStorage.removeItem(placement); } catch { /* settings are optional */ }
  }

  function toggle() {
    if ($detached) setHudSetting("detachFighterUI", false);
    else setHudSetting("displayFighterUI", !$dockedToHud);
    if (!$detached && !$dockedToHud) controls.clearNavigation();
  }
  function selectShip(ctrl: boolean) {
    if (!visible || $panel.structure || !$panel.shipID) return;
    if (ctrl) controls.command("CmdToggleShipSelection");
    else controls.selectObject($panel.shipID, false);
  }
  // Changes to a single flight must not unbind the tray or dismiss its tooltip.
  const flightHost = $derived($panel.inSpace ? host : null);
  $effect(() => {
    if (!hud || !flightHost) return;
    return hud.bindFighters(toggle, selectShip, resetPosition);
  });
  $effect(() => {
    if (!hud || !flightHost) return;
    hud.showFighters(visible && !$detached, visible && $panel.shipSelected);
    if (!visible) {
      risk = null;
      menu.close();
      hideLabelShortcutTooltip();
      lastFlag = null;
    }
  });

  function toggleAttachment(event: MouseEvent) {
    if (dragEnded && event.detail) { dragEnded = false; return; }
    setHudSetting("detachFighterUI", !$detached);
    if (!visible) controls.clearNavigation();
    hideLabelShortcutTooltip();
  }
  function begin(event: PointerEvent) {
    if (event.button !== 0 || !event.isPrimary) return;
    dragEnded = false;
    drag = { x: event.clientX, y: event.clientY, pointerID: event.pointerId, moved: false };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointerID) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
    if (!drag.moved) {
      drag.moved = true;
      hideLabelShortcutTooltip();
      setHudSetting("detachFighterUI", true);
    }
    saved = { x: event.clientX, y: event.clientY - layout.height * layout.scale };
  }
  function end(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointerID) return;
    dragEnded = drag.moved;
    drag = null;
    if (!dragEnded) return;
    saved = { x: Math.round(layout.x), y: Math.round(layout.y) };
    try { localStorage.setItem(placement, JSON.stringify(saved)); } catch { /* still detachable */ }
  }
  onDestroy(() => { menu.close(); hideLabelShortcutTooltip(); });

  const flying = $derived($panel.tubes.flatMap(t => t.squadron && fighterInSpace(t.task) ? [t.squadron.itemID] : []).join(","));
  let readings = $state.raw<Record<number, FighterReading | null>>({});
  let showDistance = $state(false);
  $effect(() => {
    if (!visible || !flying) { readings = {}; return; }
    const tick = () => {
      const next: Record<number, FighterReading | null> = {};
      for (const { task, squadron } of controls.state.get().tubes) {
        if (!squadron || !fighterInSpace(task)) continue;
        const { itemID, squadronSize } = squadron;
        next[itemID] = fighterReading(squadronSize, view()?.fighterTelemetry(itemID) ?? null, readings[itemID]);
      }
      readings = next;
    };
    untrack(tick);
    showDistance = false;
    const read = setInterval(() => { checkMenu(); tick(); }, 1000);
    const change = setInterval(() => showDistance = !showDistance, 3000);
    return () => { clearInterval(read); clearInterval(change); };
  });
  function distance(m: number) {
    if (m < 10000) return Math.trunc(m).toLocaleString("en-US") + " m";
    if (m < 1e10) return Math.trunc(m / 1000).toLocaleString("en-US") + " km";
    return (m / 149597870700).toFixed(1) + " AU";
  }
  const velocity = (v: number) => Math.trunc(v).toLocaleString("en-US") + " m/s";
  function tip(event: MouseEvent, text: string, cmd = "", lines: readonly string[] = []) {
    const button = event.currentTarget as HTMLButtonElement;
    tooltipDue(button, () => showLabelShortcutTooltip(button, text, cmd ? shortcutOf(cmd) : "",
      lines, $alignTop && !$detached ? "top" : "bottom", "wrap"));
  }
  const buttonTips = {
    launch: ["Tooltips/Hud/LaunchAll", "Launch all fighters", "CmdLaunchAllFighters"],
    bay: ["Tooltips/Hud/FighterBay", "Fighter Bay", "OpenFighterBayOfActiveShip"],
    recall: ["Tooltips/Hud/RecallAll", "Recall all fighters", "CmdRecallAllFightersToTubes"],
  } as const;
  let attributeLooks = $state.raw<ReadonlyMap<number, { displayNameID: number | null; iconFile: string | null }>>(new Map());
  $effect(() => {
    if (!visible || !host) return;
    flow.requestWords([...FIGHTER_TIP_LABELS, ...Object.values(buttonTips).flatMap(([path]) => [path, path + "_description"])]);
    let keep = true;
    void flow.attributeDisplay(FIGHTER_TIP_ATTRIBUTES).then(looks => {
      if (!keep || !looks) return;
      attributeLooks = looks;
      flow.requestWords([...looks.values()].flatMap(v => v.displayNameID ? ["#" + v.displayNameID] : []));
    }).catch(() => {});
    return () => { keep = false; };
  });

  function buttonTip(event: MouseEvent, key: keyof typeof buttonTips) {
    const [path, fallback, command] = buttonTips[key];
    const detail = hud?.word?.(path + "_description");
    const cmd = key === "recall" && !shortcutOf(command) ? "CmdDronesReturnToBay" : command;
    tip(event, hud?.word?.(path) || fallback, cmd, detail ? [detail] : []);
  }

  function squadronTip(event: MouseEvent, tube: FighterTube, index: number, hint: readonly string[]) {
    const owner = hud, shipID = host, { flag, squadron } = tube;
    const cmd = "CmdToggleTubeSelection_" + index;
    if (!squadron || !owner) return tip(event, "Tube " + (index + 1), cmd, hint);
    const { itemID, typeID } = squadron;
    let first = true;
    owner.showRackTip(event.currentTarget as HTMLButtonElement, () => {
      const panel = controls.state.get();
      const current = panel.tubes.find(t => t.flag === flag);
      if (!visible || shipID !== panel.shipID || panel.error || current?.squadron?.itemID !== itemID ||
          current.squadron.typeID !== typeID) return [];
      const space = view();
      const figures = flow.fighterTooltipFigures(itemID, first);
      first = false;
      return fighterTooltipRows({
        name: typeName(typeID), icon: typeIconUrl(typeID), count: current.squadron.squadronSize, shortcut: shortcutOf(cmd),
        status: taskText[current.task], figures,
        telemetry: space?.squadronOnGrid(shipID, current)
          ? fighterReading(current.squadron.squadronSize, space.fighterTelemetry(itemID), readings[itemID]) : null,
        abilityName: (slot, abilityID) => {
          const spec = panel.slots.get(typeID)?.[slot];
          return spec?.abilityID === abilityID ? label(spec.displayNameID) : null;
        },
        attribute: id => {
          const attr = attributeLooks.get(id);
          return attr ? { name: label(attr.displayNameID), icon: attr.iconFile ? clientTexture(attr.iconFile) : null } : null;
        },
      }, (path, args) => owner.wordWith?.(path, args) ?? null, fmtDist);
    }, () => $alignTop && !$detached);
  }

  let risk = $state<{ key: string; level: "criminal" | "suspect" } | null>(null);

  function abilityTip(event: MouseEvent, id: number, slot: number, spec: FighterAbilitySlot,
    read: () => { title: string; details: readonly string[] }) {
    const owner = hud;
    if (!owner) return;
    const button = event.currentTarget as HTMLButtonElement;
    const updateWarning = () => {
      const active = controls.state.get().abilities.get(slotKey(id, slot))?.cycle;
      const level = active ? null : safetyWarning(spec);
      risk = level ? { key: slotKey(id, slot), level } : null;
      return level;
    };
    updateWarning();
    owner.showRackTip(button, () => {
      const { title, details } = read();
      const state = controls.state.get().abilities.get(slotKey(id, slot));
      const level = updateWarning();
      const rows: ModuleTooltipRow[] = [{
        icon: spec.iconFile ? clientTexture(spec.iconFile) : null, iconSize: 26,
        text: "<b>" + title + "</b>", shortcut: shortcutOf("CmdActivateHighPowerSlot" + (slot + 1)),
      }];
      if (details.length) rows.push({ icon: null, iconSize: 24, text: details.join("\n"), wrapWidth: 300 });
      if (state?.charges != null && spec.chargeCount != null) {
        rows.push({ icon: null, iconSize: 24, text: "Charges", value: state.charges + " / " + spec.chargeCount });
      }
      if (level) rows.push(safetyWarningRow(level, owner.wordWith));
      return rows;
    }, () => $alignTop && !$detached);
  }

  function clearAbilityTip(fade = false) {
    risk = null;
    hud?.clearModuleTip(fade);
  }

  function select(event: MouseEvent, tube: FighterTube) {
    hideLabelShortcutTooltip();
    hud?.clearModuleTip();
    if (!tube.squadron) { tubeMenu(event, tube); return; }
    if (!event.ctrlKey && !event.shiftKey && view()?.combatOnSquadron(host, tube)) return;
    if (!event.shiftKey || lastFlag !== null) controls.selectTube(tube.flag, event.ctrlKey, event.shiftKey ? lastFlag : null);
    lastFlag = tube.flag;
  }
  function all(launch: boolean) {
    hideLabelShortcutTooltip();
    controls.command("CmdSelectAllFighters");
    controls.command(launch ? "CmdLaunchAllFighters" : "CmdRecallAllFightersToTubes");
  }
  function stackClass(type: number) {
    const attrs = sizes[type];
    if (attrs?.[2214] || attrs?.[2742]) return 0;
    if (attrs?.[2212] || attrs?.[2740]) return 1;
    if (attrs?.[2213] || attrs?.[2741]) return 2;
    return 3;
  }

  function tubeMenu(event: MouseEvent, tube: FighterTube) {
    event.preventDefault();
    event.stopPropagation();
    hideLabelShortcutTooltip();
    const { flag, squadron: squad, task } = tube;
    const entries: (ContextEntry | null)[] = [];
    const disabled = locked ? "Waiting for fighter assignments" : null;
    hud?.clearModuleTip();
    if (task === "EMPTY" || task === "READY" && squad && squad.squadronSize < (sizes[squad.typeID]?.[MAX_SIZE] ?? 0)) {
      const stacks = ($panel.stock ?? []).filter(s => !squad || squad.typeID === s.typeID)
        .sort((a,b) => stackClass(a.typeID) - stackClass(b.typeID) || typeName(a.typeID).localeCompare(typeName(b.typeID)));
      let previous = -1;
      for (const s of stacks) {
        const group = stackClass(s.typeID);
        if (previous >= 0 && previous !== group) entries.push(null);
        previous = group;
        entries.push({ label: (squad ? "Top up · " : "") + typeName(s.typeID) + " × " + Math.max(1, s.quantity),
          disabled, run: () => void controls.load(flag, s.itemID) });
      }
      if (!stacks.length && !squad) entries.push({
        label: $panel.stock ? "No fighters in bay" : "Fighter bay unavailable", disabled: "Open the bay or refresh",
      });
      if (entries.length) entries.push(null);
    }
    if (squad && task === "READY") {
      entries.push({ label: "Launch to Space", disabled, run: () => void controls.launch(false, flag) },
        { label: "Unload from Launch Tube", disabled, run: () => void controls.unload(flag) });
    }
    if (squad && task === "INSPACE") {
      entries.push({ label: "Recall to Launch Tube", disabled, run: () => void controls.recall(false, flag) },
        { label: "Return and Orbit", disabled, run: () => void controls.moveOne(squad.itemID, "orbit") },
        { label: "Stop", disabled, run: () => void controls.moveOne(squad.itemID, "stop") },
        { label: "Abandon Fighter", disabled, run: () => void controls.abandon(squad.itemID, () =>
          flow.askDialog("ConfirmAbandonFighter", { type: "dict", entries: [] },
            "Abandon this squadron in space? You will lose control of these fighters.", "yesno", { defaultAnswer: "no" })) });
    }
    const space = view();
    const ordinary = squad && space?.squadronOnGrid(host, tube) ? space.menuEntriesFor(squad.itemID) : null;
    if (ordinary?.length) entries.push(null, ...ordinary, null);
    else if (squad) entries.push({ label: "Show Info", info: true,
      run: () => showInfo({ kind: "type", typeID: squad.typeID, itemID: squad.itemID }) }, null);
    entries.push({ label: "Open Fighter Bay", run: onBay }, { label: "Refresh", run: () => void controls.refresh() });
    const at = (event.currentTarget as HTMLElement).getBoundingClientRect();
    menuTube = { shipID: host, tube, onGrid: !!ordinary, locked };
    menu.open(event.clientX || at.left, event.clientY || at.top, entries);
  }

  function allow(event: DragEvent, tube: FighterTube) {
    if (locked || !["EMPTY", "READY"].includes(tube.task) || !event.dataTransfer?.types.includes(INV_ITEMS_DRAG_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  }
  function drop(event: DragEvent, tube: FighterTube) {
    event.preventDefault();
    event.stopPropagation();
    if (locked) return;
    let rows: unknown;
    try { rows = JSON.parse(event.dataTransfer?.getData(INV_ITEMS_DRAG_TYPE) || "[]"); } catch { return; }
    if (!Array.isArray(rows) || rows.length !== 1) return;
    const row = rows[0];
    const stack = $panel.stock?.find(s => s.itemID === row?.itemID && s.typeID === row?.typeID);
    if (stack) void controls.load(tube.flag, stack.itemID);
  }
</script>

<div class="fighter-layer" bind:clientWidth={width} bind:clientHeight={height}>
  {#if visible && $panel.inSpace && hud}
    <div role="group" class="legacy-fighters" class:detached={$detached} aria-label="Fighter squadrons" aria-busy={$panel.loading || $panel.busy}
      style:left={layout.x + "px"} style:top={layout.y + "px"}
      style:width={layout.width + "px"} style:height={layout.height + "px"} style:transform={"scale(" + layout.scale + ")"}>
      <div class="commands">
        <button class="tray-control launch" type="button" aria-label="Launch all fighters"
          disabled={locked || !$panel.tubes.some(t => t.task === "READY")} onclick={() => all(true)}
          onmouseenter={e => buttonTip(e, "launch")} onmouseleave={hideLabelShortcutTooltip}>
          <img src={clientTexture("res:/UI/Texture/classes/ShipUI/Fighters/iconScrambleSquads-.png")} alt="" />
        </button>
        <button class="tray-control" type="button" aria-label="Open fighter bay" onclick={() => { hideLabelShortcutTooltip(); onBay(); }}
          onmouseenter={e => buttonTip(e, "bay")} onmouseleave={hideLabelShortcutTooltip}>
          <img src={clientTexture("res:/UI/Texture/classes/ShipUI/Fighters/iconFighterBay.png")} alt="" />
        </button>
        <button class="tray-control recall" type="button" aria-label="Recall all fighters"
          disabled={locked || !$panel.tubes.some(t => t.task === "INSPACE")} onclick={() => all(false)}
          onmouseenter={e => buttonTip(e, "recall")} onmouseleave={hideLabelShortcutTooltip}>
          <img src={clientTexture("res:/UI/Texture/classes/ShipUI/Fighters/iconRecallSquads.png")} alt="" />
        </button>
        <button class="handle" type="button" aria-label={$detached ? "Attach fighter controls" : "Detach fighter controls"}
          onmouseenter={e => tip(e, $detached ? "Click to attach" : "Drag to detach")} onmouseleave={hideLabelShortcutTooltip}
          onpointerdown={begin} onpointermove={move} onpointerup={end} onpointercancel={end} onlostpointercapture={end}
          onclick={toggleAttachment}>
          <img alt="" draggable="false" src={clientTexture($detached ? "res:/UI/Texture/classes/ShipUI/Fighters/moveFighters_Up.png"
            : "res:/UI/Texture/classes/ShipUI/Fighters/positionFighters_Up.png")} />
        </button>
      </div>

      {#each $panel.tubes as tube, i (tube.flag)}
        {@const squad = tube.squadron}
        {@const picked = squad && $panel.selected.has(squad.itemID)}
        {@const flying = fighterInSpace(tube.task)}
        {@const progress = tubeProgress(tube.timing, now)}
        {@const reading = squad && flying ? readings[squad.itemID] : null}
        {@const role = squad ? roles[sizes[squad.typeID]?.[2270] ?? 0] : null}
        {@const maximum = squad ? sizes[squad.typeID]?.[MAX_SIZE] : undefined}
        {@const count = squad ? squad.squadronSize + (maximum ? "/" + maximum : "") : ""}
        {@const name = squad ? typeName(squad.typeID) : $panel.error ? "Unknown" : taskText[tube.task]}
        {@const icon = squad ? typeIconUrl(squad.typeID) : null}
        {@const hint = squad ? [name + "  " + count, taskText[tube.task],
          ...(reading ? [distance(reading.distance) + " · " + velocity(reading.speed)] : []), "Right-click for orders"]
          : tube.task !== "EMPTY" ? [taskText[tube.task]] : ["Click to load a squadron or drag fighters from your bay."]}
        <div class="tube" data-tube={tube.flag} data-task={tube.task} class:picked={!!picked}>
          <button class="squad" type="button" aria-pressed={!!picked} class:empty={!squad}
            aria-label={"Tube " + (i + 1) + ", " + name} aria-describedby={"squad-hint-" + tube.flag}
            onmouseenter={e => squadronTip(e, tube, i, hint)} onmouseleave={() => { hideLabelShortcutTooltip(); hud?.clearModuleTip(true); }}
            oncontextmenu={e => tubeMenu(e, tube)} onclick={e => select(e, tube)}
            ondragover={e => allow(e, tube)} ondrop={e => drop(e, tube)}>
            <span hidden id={"squad-hint-" + tube.flag}>{hint.join(" · ")}</span>
            <span class="face">
              {#if squad}
                {#if icon}<img alt="" src={icon} draggable="false" class="hull" />{/if}
                <span class="rim"></span>
                <svg class="health" aria-hidden="true" viewBox="0 0 86 86">
                  {#each fighterDashes(squad.squadronSize, maximum, flying, reading?.membersAtHit === squad.squadronSize ? reading.shield : null) as dash}
                    <circle cx="43" cy="43" r="30" pathLength="360" stroke-width="2.5" fill="none" stroke={dash.tint}
                      stroke-dasharray={dash.span + " 360"} transform={"rotate(" + dash.start + " 43 43)"} />
                  {/each}
                </svg>
                {#if role}<img alt="" class="role" src={clientTexture(role)} />{/if}
                {#if picked}<span class="selected"></span>{/if}
              {/if}
              {#if progress !== null}
                <svg class="task-ring" aria-hidden="true" viewBox="0 0 86 86" data-progress={progress}>
                  <circle cx="43" cy="43" r="26" fill="none" stroke="black" stroke-width="2.5" />
                  <circle cx="43" cy="43" r="26" fill="none" stroke="#a8a8a8" stroke-width="2.5" pathLength="1"
                    stroke-dasharray={progress + " 1"} transform="rotate(-90 43 43)" />
                  <circle cx="43" cy="17" r="1.8" fill="white" transform={"rotate(" + progress * 360 + " 43 43)"} />
                </svg>
              {/if}
              <span class="number">{i + 1}</span>
            </span>
            <span class="status">{$panel.error ? "Unknown" : taskText[tube.task]}</span>
            {#if progress !== null && tube.timing}
              <span class="reading">{Math.max(0, Math.ceil((tube.timing[1] - now) / 1000))} s</span>
            {:else if reading}
              <span class="reading">{showDistance ? distance(reading.distance) : velocity(reading.speed)}</span>
            {:else if squad}<span class="reading">{count}</span>{/if}
          </button>
          {#if squad && flying && effects.has(squad.itemID)}
            <div class="effects" role="group" aria-label={"Effects on tube " + (i + 1)}>
              {#each effects.get(squad.itemID) ?? [] as entry (entry.iconID)}
                <FighterEffects {flow} {store} {entry} />
              {/each}
            </div>
          {/if}
          {#if squad && tube.task === "INSPACE"}
            <div class="abilities" data-fighter={squad.itemID}>
              {#each $panel.slots.get(squad.typeID) ?? [] as spec, slot}
                {#if spec?.targetMode}
                  {@const state = $panel.abilities.get(slotKey(squad.itemID, slot))}
                  {@const cycle = state?.cycle}
                  {@const left = cooldownRemaining(state, now)}
                  {@const dial = !cycle && !state?.pending ? reactivationDial(state?.cooldown, now) : null}
                  {@const remaining = cycle && now ? cycleRemaining(cycle, now) : 0}
                  {@const title = label(spec.displayNameID) || "Ability " + (slot + 1)}
                  {@const restricted = restrictedAbility(spec, security)}
                  {@const target = cycle?.targetID}
                  {@const aim = spec.targetMode === "untargeted" ? "Self"
                    : spec.targetMode === "pointTargeted" ? "Click twice in space to aim. Right-click to cancel."
                    : target ? "Assigned target · " + (view()?.slimItemName(target) || target) : "Selected target · " + ($activeTargetName || "None")}
                  {@const details = [label(spec.tooltipTextID), restricted ? "Restricted in this system" : aim,
                    "Shift-click for matching selected squadrons"].filter(Boolean)}
                  {@const warning = risk?.key === slotKey(squad.itemID, slot) ? risk.level : null}
                  <button class="ability" type="button" data-ability={slot} data-ability-target={target}
                    data-safety={warning} data-pending={state?.pending?.kind} aria-busy={!!state?.pending}
                    aria-label={title} aria-pressed={!!cycle} aria-describedby={"ability-hint-" + tube.flag + "-" + slot}
                    class:running={!!cycle} class:pending={!!state?.pending} class:cooling={!cycle && !!left}
                    style:bottom={slot * 50 + "px"}
                    onmouseenter={e => abilityTip(e, squad.itemID, slot, spec, () => ({ title, details }))}
                    onmouseleave={() => clearAbilityTip(true)}
                    disabled={locked || !state || !!state.pending || !cycle && (restricted || left > 0 || state.charges === 0)}
                    onclick={e => { clearAbilityTip(); void useSlot(squad.itemID, slot, spec, e.shiftKey); }}>
                    <span hidden id={"ability-hint-" + tube.flag + "-" + slot}>{details.join(" · ")}
                      {#if warning}{warning === "criminal" ? "Criminal" : "Suspect"} action blocked by safety{/if}
                    </span>
                    {#if dial}<i class="legacy-reactivation" aria-hidden="true" style:--time-left={dial.angle}></i>{/if}
                    {#if spec.iconFile}<img src={clientTexture(spec.iconFile)} alt="" />{:else}F{slot + 1}{/if}
                    {#if cycle}
                      <i class="legacy-cycle" aria-hidden="true" style:--p={now ? (360 - 360 * remaining / cycle.duration) + "deg" : "0deg"}></i>
                    {/if}
                    {#if state?.charges != null}<b>{state.charges}</b>{/if}
                    {#if !state?.pending && left && !cycle}<span>{dial ? Math.ceil(dial.remainingMs / 1000) + "s" : "…"}</span>{/if}
                  </button>
                {/if}
              {/each}
            </div>
          {/if}
        </div>
      {/each}
      {#if $panel.warning || $panel.error}
        <p role="status">{$panel.warning ?? $panel.error}
          <button type="button" onclick={() => void controls.refresh()} disabled={$panel.loading}>Refresh</button>
        </p>
      {/if}
    </div>
  {/if}
</div>

<style>
  .fighter-layer, .legacy-fighters { position: absolute; pointer-events: none; }
  .fighter-layer { inset: 0; }
  .legacy-fighters {
    display: flex; align-items: end; transform-origin: top left; user-select: none;
    color: white; font: 12px/14px "EVE Sans Neue", "Segoe UI", sans-serif;
    font-variant-numeric: tabular-nums; text-shadow: 0 1px 2px black;
  }
  .legacy-fighters button {
    display: grid; position: relative; place-items: center; pointer-events: auto; cursor: pointer; color: inherit;
    border: 0; padding: 0; background: transparent; font: inherit; text-shadow: inherit; box-shadow: none;
    min-height: 0; min-width: 0; touch-action: none;
  }
  .legacy-fighters button:disabled { cursor: default; opacity: .55; }
  .legacy-fighters button:enabled:is(:hover,:focus-visible) { filter: brightness(1.4); }
  .legacy-fighters button:enabled:active { filter: brightness(1.7); }
  button :is(span,img,svg,b) { pointer-events: none; }
  .commands { width: 40px; height: 121px; flex: none; }
  .commands .tray-control {
    width: 36px; height: 32px; border-radius: 50%;
    --legacy-button-size: 36px 36px; background: var(--legacy-button-bg);
  }
  .commands .tray-control img { width: 32px; height: 32px; }
  .commands .handle { width: 24px; height: 24px; margin: 1px 0 0 2px; cursor: grab; }
  .commands .handle img { width: 24px; height: 24px; }
  .commands .handle:active { cursor: grabbing; }
  .tube { position: relative; width: 86px; height: 116px; flex: none; }
  .tube .squad { display: flex; width: 86px; height: 116px; flex-direction: column; align-items: center; }
  .face {
    position: relative; display: grid; place-items: center; width: 86px; height: 86px; flex-shrink: 0;
    background: url("/client-res/ui/texture/classes/shipui/fighters/fighteritemunderlay.png") center / contain no-repeat;
  }
  .squad:hover .face { background-image: url("/client-res/ui/texture/classes/shipui/fighters/fighteritemunderlayover.png"); }
  .empty .face { background-image: url("/client-res/ui/texture/classes/shipui/fighters/fighteritemempty_up.png"); }
  .empty:hover .face { background-image: url("/client-res/ui/texture/classes/shipui/fighters/fighteritemempty_over.png"); }
  .face .number {
    position: absolute; top: 1px; left: 1px; font-size: 10px; width: 14px; height: 14px; text-align: center;
    background: url("/client-res/ui/texture/classes/shipui/fighters/squadnumberflag.png") center / contain no-repeat;
  }
  .hull { width: 52px; height: 52px; mask: url("/client-res/ui/texture/classes/shipui/fighters/fighteritemmask.png") center / contain; }
  .face .role { position: absolute; bottom: 18px; width: 16px; height: 16px; }
  .health, .task-ring, .rim, .selected { position: absolute; inset: 0; width: 86px; height: 86px; }
  .rim { background: url("/client-res/ui/texture/classes/shipui/fighters/fighteritemoverlay.png") center / contain no-repeat; }
  .selected::before {
    content: ""; position: absolute; inset: 0;
    background: url("/client-res/ui/texture/classes/shipui/fighters/selectionring.png") center / contain no-repeat;
    animation: squad-select .2s;
  }
  .selected::after {
    content: ""; position: absolute; inset: 0;
    background: url("/client-res/ui/texture/classes/shipui/fighters/selectionbracket.png") center / contain no-repeat;
    animation: squad-flash .2s;
  }
  @keyframes squad-select { from { opacity: .2; } }
  @keyframes squad-flash { from { filter: brightness(3); } to { filter: brightness(1); } }
  .status, .reading { white-space: nowrap; padding: 0 4px; background: #03080d80; border-radius: 2px; }
  .status { color: #c5c5c5; }
  .reading { font-size: 11px; }
  [data-task="INSPACE"] .status { color: #76d6ff; }
  [data-task="READY"] .status { color: #87f858; }
  :is([data-task="LOADING"], [data-task="UNLOADING"], [data-task="LAUNCHING"],
    [data-task="LANDING"], [data-task="RECALLING"], [data-task="REFUELLING"]) .status { color: #ffed82; }
  .effects {
    position: absolute; bottom: 116px; left: 0; height: 150px; display: flex; flex-flow: column-reverse wrap;
    align-content: start; column-gap: 48px; width: 20px; pointer-events: none;
  }
  .abilities { position: absolute; height: 150px; bottom: 116px; left: 20px; width: 48px; }
  .abilities .ability {
    width: 48px; height: 48px; position: absolute; border-radius: 50%;
    background: url("/client-res/ui/texture/classes/shipui/fighters/slotfighterability.png") center / 64px no-repeat;
  }
  .ability img { width: 32px; height: 32px; position: relative; }
  .ability:enabled:is(:hover,:focus-visible)::after {
    content: ""; position: absolute; inset: 2px; pointer-events: none;
    background: url("/client-res/ui/texture/classes/shipui/slothilite.png") center / contain no-repeat;
    mix-blend-mode: plus-lighter;
  }
  .ability:enabled:active { background-position: center calc(50% + 2px); }
  .ability:enabled:active > *, .ability:enabled:active::before, .ability:enabled:active::after { transform: translateY(2px); }
  .ability[data-safety="criminal"] { --risk: var(--hud-unsafe, #dd0000); }
  .ability[data-safety="suspect"] { --risk: var(--hud-partial, #fbb338); }
  .ability:is(.running,[data-safety])::before {
    content: ""; position: absolute; inset: -8px; pointer-events: none;
    mask: url("/client-res/ui/texture/classes/shipui/slotglow.png") center / 64px no-repeat,
      radial-gradient(circle, transparent 15px, black 21px);
    mask-composite: intersect;
    background-color: var(--risk, var(--hud-running, #3dab29));
  }
  .ability.running::before { animation: ability-wave 1s ease-in-out infinite alternate; }
  .ability[data-pending="stop"]::before { background-color: var(--hud-stopping, #ff2100); }
  .ability[data-pending="start"] img { animation: ability-wave .5s ease-in-out infinite alternate; }
  @keyframes ability-wave { from { opacity: .75; } to { opacity: .15; } }
  .legacy-fighters .ability:is(.cooling,.pending) { opacity: 1; }
  .ability.cooling img { opacity: .45; }
  .ability span { position: absolute; padding: 0 3px; background: #080b10e0; border-radius: 2px; }
  .ability b {
    position: absolute; bottom: 6px; right: 8px; width: 24px; font-size: 10px; line-height: 10px;
    text-align: center; isolation: isolate;
  }
  .ability b::before {
    content: ""; position: absolute; inset: 0; z-index: -1; background: black;
    mask: url("/client-res/ui/texture/classes/shipui/slotquantityunderlay.png") center / 100% 100% no-repeat;
  }
  .legacy-fighters p {
    position: absolute; left: 0; right: 0; bottom: 118px; margin: 0; background: #11171bed;
    border-left: 2px solid #fd9f58; padding: 8px; pointer-events: auto;
  }
  .legacy-fighters p button { display: inline-block; margin-left: 6px; color: #a6d9ef; }
</style>
