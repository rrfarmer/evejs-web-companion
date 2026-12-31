<script lang="ts">
  import { getContext, onDestroy, tick } from "svelte";
  import { EFFECT_BASE, EFFECT_GRADIENT, EFFECT_SHADOW, effectCounterMask, effectIconColor, effectSlotMotion } from "../play/legacyEffects.ts";
  import { gfx, onGfx } from "../play/gfxSettings.ts";
  import { hudHueMask } from "../play/hudColors.ts";
  import { loadImage, tinted } from "../play/hudSprite.ts";
  import { ContextMenu } from "../play/contextMenu.ts";
  import type { SpaceView } from "../play/spaceView.ts";
  // The ship HUD's buff bar (buffBarContainer.py, buffButtons.py; bridge/buffBar.ts): a slot for each kind of buff the
  // server says is on the pilot's ship and each kind of electronic warfare other ships' modules are working on it, as
  // the bar lays them out, each with its icon, its timer (buffs, Breacher Pods and successful jams), and its
  // hint: the slot's caption, the attackers, then each buff's value, name and time left, written again every quarter
  // second while it is up (LoadTooltipPanel's AutoTimer).
  import { onMount, untrack } from "svelte";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow } from "../app/flow.ts";
  import SystemWideEffects from "./SystemWideEffects.svelte";
  import BuffSlotTimers from "./BuffSlotTimers.svelte";
  import { visibleDots } from "../bridge/dotWeapons.ts";
  import { DOT_LABELS, dotHintRows, maximumHitPoints } from "./dotWeaponHints.ts";
  import { BUFF_SLOTS, type BuffSlot } from "../bridge/dbuffs.ts";
  import {
    buffClock,
    updateBuffTimer,
    buffHintRows,
    buffSlotOf,
    ewarHintRows,
    newBuffBarLayout,
    relaidBuffBar,
    shownBuffSlots,
    SYSTEM_EFFECTS_CHILD,
    slotBuffEndMs,
    type BuffTimer,
    UNIT_MODIFIER_RELATIVE_PERCENT,
    type BuffHintWriter,
    type EwarHintWriter,
    type EwarSourceOf,
    type HintRow,
  } from "../bridge/buffBar.ts";
  import { valueAndUnitText, type AttributeWords } from "../bridge/typeComparison.ts";
  import { SHORT_INTERVAL_WORD_LABELS, shortWrittenInterval } from "../bridge/timeInterval.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { resolvedName } from "../store/names.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import { portal } from "./portal.ts";
  import { placeBuffHint } from "./buffHint.ts";
  import { spaceSelection } from "../space/selection.ts";
  import { showInfo } from "./showInfo.ts";
  import { actionsForRow, type RowAction } from "../space/rowActions.ts";
  import { dispatchRowAction, isSingleCallAction } from "../space/rowActionRunner.ts";
  import { gateLinkFor } from "../space/gateLinks.ts";
  import { flyingDistances } from "./flyingDistances.ts";

  let { store, flow, legacy = false, effectSimNow }: { store: ClientStore; flow: AppFlow; legacy?: boolean; effectSimNow?: () => number | undefined } = $props();
  // svelte-ignore state_referenced_locally
  const warpDistance = flow.warpDistance;
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // svelte-ignore state_referenced_locally
  const names = store.names;
  // svelte-ignore state_referenced_locally
  const buffBar = flow.buffBar;
  // svelte-ignore state_referenced_locally
  const { space, fitting, station, flight, targeting } = store;

  const HINT_LABELS = {
    numAttacks: "UI/Inflight/NumAttacks",
    attacker: "UI/Inflight/EwarAttacker2",
    attackerNpc: "UI/Inflight/EwarAttackerNPC2",
    andMore: "UI/Inflight/AndMorewarAttackers",
    failedAttempts: "UI/Inflight/EwarHints/FailedEwarAttempts",
  } as const;

  let counterMask = $state<string | null>(null);
  let hueMask = $state(0);

  function paintEffectIcon(node: HTMLSpanElement, settings: { path: string; kind: BuffSlot["kind"]; mask: number }) {
    let generation = 0;
    function paint({ path, kind, mask }: typeof settings) {
      const request = ++generation;
      void loadImage(path).then(image => {
        if (request === generation) node.replaceChildren(tinted(image, effectIconColor(kind, mask), 40, 40));
      }).catch(() => {
        if (request === generation) node.replaceChildren();
      });
    }
    paint(settings);
    return { update: paint, destroy() { generation++; } };
  }

  // Initial effects and the system-wide group appear at their full width.
  let motionReady = false;
  function revealEffect(_node: HTMLElement, name: string) {
    return effectSlotMotion(motionReady && name !== SYSTEM_EFFECTS_CHILD && !matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  onMount(() => {
    void tick().then(() => { motionReady = true; });
    flow.requestWords([
      ...new Set(BUFF_SLOTS.map((slot) => slot.hint)),
      ...Object.values(HINT_LABELS),
      ...Object.values(DOT_LABELS),
      "UI/InfoWindow/ValueAndUnit",
      ...SHORT_INTERVAL_WORD_LABELS,
    ]);
    flow.wantBuffBar();
    if (legacy) {
      hueMask = hudHueMask(gfx());
      void effectCounterMask().then(mask => { counterMask = mask; });
      return onGfx(settings => { hueMask = hudHueMask(settings); });
    }
  });

  let nowMs = $state(Date.now());
  const simNow = $derived(buffClock(nowMs, $buffBar.clockOffsetMs, effectSimNow?.()));
  const dots = $derived.by(() => {
    if (!$buffBar.dotByTarget.size) return undefined;
    const ship = $flight.status?.shipID ?? $space.snapshot?.shipID ?? null;
    const pilot = $station.online?.characterID ?? null;
    const grid = $space.gridIDs;
    return visibleDots($buffBar.dotByTarget, ship, pilot, id => grid?.has(id) ?? false, simNow);
  });
  /** The bar's children and which show, laid out again at each change of what is on the ship (relaidBuffBar). */
  let layout = $state(newBuffBarLayout());
  $effect(() => {
    const state = $buffBar;
    // (Read again as time goes: an effect's run ends with no notice, CheckForStopCandidates.)
    layout = relaidBuffBar(untrack(() => layout), state, nowMs, dots, simNow);
  });
  const order = $derived(shownBuffSlots(layout, $buffBar.systemEffects.length > 0));

  /**
   * Each slot's buff timer (UpdateDbuffTimer): started when the latest end of its buffs changes, and running down from
   * then to that end (ModuleEffectTimer.StartTimer(duration), at least 0.2 s), on the simulation clock.
   */
  let buffTimers = $state<Record<string, BuffTimer>>({});
  $effect(() => {
    const state = $buffBar;
    const shown = order;
    const before = untrack(() => buffTimers);
    const started = buffClock(Date.now(), state.clockOffsetMs, effectSimNow?.());
    const next: Record<string, BuffTimer> = {};
    for (const name of shown) {
      const slot = buffSlotOf(name);
      const isDot = name === "dotWeaponTarget";
      const endMs = isDot ? dots?.latestExpiryMs ?? null : slot === null ? null : slotBuffEndMs(slot, state.incoming);
      if (endMs !== null) next[name] = updateBuffTimer(before[name], isDot ? "dot" : "dbuff", endMs, started);
    }
    buffTimers = next;
  });

  let tip = $state.raw<{ readonly slot: string; readonly anchor: HTMLElement } | null>(null);
  $effect(() => {
    if (tip && !order.includes(tip.slot)) tip = null;
    if (order.length === 0 && tip === null) return;
    const handle = setInterval(() => { nowMs = Date.now(); }, 250);
    return () => clearInterval(handle);
  });

  const nameOf = (kind: Parameters<typeof resolvedName>[1], id: number): string => resolvedName($names.resolved, kind, id, "");
  function said(label: string, args: Readonly<Record<string, string | number>> = {}): string {
    const template = $words.templates[label];
    return typeof template === "string" ? plainText(formatTemplate(template, args, { nameOf })) : "";
  }
  const attributeWords: AttributeWords = {
    label: (path, args) => said(path, args ?? {}) || (path === "UI/InfoWindow/ValueAndUnit" && args ? `${args.value ?? ""} ${args.unit ?? ""}`.trim() : ""),
    message: () => "",
    unitName: (unitID) => (unitID === UNIT_MODIFIER_RELATIVE_PERCENT ? $buffBar.percentUnitName : ""),
    typeName: () => "",
    groupName: () => "",
    attribute: () => null,
    shortInterval: (ticks) => shortWrittenInterval(ticks, $words.templates),
  };
  const buffWriter: BuffHintWriter = {
    valueAndUnit: (value, unitID) => valueAndUnitText(value, unitID, attributeWords),
    interval: (ticks) => shortWrittenInterval(ticks, $words.templates) ?? "",
  };
  // localization.util.Sort's comparison (GetSortFunc): the names in lower case by the collator, then as they are the
  // other way about.
  const collator = new Intl.Collator("en");
  const ewarWriter: EwarHintWriter = {
    numAttacks: (num) => said(HINT_LABELS.numAttacks, { num }) || `${num}×`,
    attacker: (characterID, shipTypeID) => (characterID !== null
      ? said(HINT_LABELS.attacker, { attackerID: characterID, attackerShipID: shipTypeID }) || `${nameOf("character", characterID)} (${nameOf("type", shipTypeID)})`
      : said(HINT_LABELS.attackerNpc, { attackerShipID: shipTypeID }) || nameOf("type", shipTypeID)),
    andMore: (num) => said(HINT_LABELS.andMore, { num }) || `+${num}`,
    failedAttempts: () => said(HINT_LABELS.failedAttempts) || "Did not land",
    compare: (a, b) => collator.compare(a.toLowerCase(), b.toLowerCase()) || collator.compare(b, a),
  };
  /** The ballpark's item for a source (GetInvItem): the ship in space the page last saw, its type and its pilot. */
  const sourceOf: EwarSourceOf = (sourceID) => {
    const entity = store.space.get().snapshot?.entities.find((each) => each.itemID === sourceID) ?? null;
    return entity === null || entity.typeID === null ? null : { typeID: entity.typeID, characterID: entity.characterID };
  };

  function targetName(id: number): string {
    const item = $space.snapshot?.entities.find(e => e.itemID === id);
    return (item?.characterID && nameOf("character", item.characterID)) || item?.name ||
      (item?.typeID && nameOf("type", item.typeID)) || String(id);
  }

  /** Attackers, warfare buffs and Breacher Pod applications for this slot. */
  function hintRows(name: string): HintRow[] {
    const slot = buffSlotOf(name);
    if (slot === null) return [];
    const ewar = ewarHintRows(slot, $buffBar, sourceOf, ewarWriter, nowMs, effectSimNow?.());
    const buffs = buffHintRows(slot, $buffBar.incoming, $buffBar.facts, buffWriter, simNow)
      .map((row) => ({ col1: row.value ?? "", col2: row.name, col3: row.timeLeft, fullRowText: null }));
    if (!dots || (name !== "dotWeaponTarget" && name !== "dotWeaponAttacker")) return [...ewar, ...buffs];
    const hp = $fitting.activeShipID === $flight.status?.shipID ? maximumHitPoints($fitting.shipAttributes) : null;
    const damage = dotHintRows(name, dots, hp, simNow, {
      current: said(DOT_LABELS.current) || "Current",
      pending: said(DOT_LABELS.pending) || "Pending",
      dps: dps => said(DOT_LABELS.dps, { dps }) || `${dps} DPS`,
      total: totalTime => said(DOT_LABELS.total, { totalTime }) || `Total time remaining ${totalTime}`,
      interval: ms => buffWriter.interval(BigInt(Math.round(ms * 10_000))) || `${Math.ceil(ms / 1000)} s`,
      character: id => nameOf("character", id) || String(id),
      target: targetName,
    });
    return [...ewar, ...buffs, ...damage];
  }

  /**
   * BuffBtnController.GetButtonMenu: each source of the slot's electronic warfare on the ship that is in space, by its
   * pilot's name or else its type's, in name order (localization.util.Sort on the names), each opening that object's
   * menu (CelestialMenu; here what the overview and the tactical ring offer for it, after Show Info). A slot with no
   * source has no menu. OnButtonClick acts only with a combat command held (IsSomeCombatCommandLoaded): the command run
   * on the nearest source by surface distance (a lock skipping those already targeted or being targeted) - onSlotClick.
   */
  let menu = $state<{ readonly slot: string; readonly x: number; readonly y: number; readonly open: number | null } | null>(null);
  function menuSources(name: string): { readonly itemID: number; readonly name: string }[] {
    const sources = [...new Set(($buffBar.jammers.get(name) ?? []).map((jammer) => jammer.sourceID))];
    const rows: { readonly itemID: number; readonly name: string }[] = [];
    for (const itemID of sources) {
      const item = sourceOf(itemID);
      if (item === null) continue;
      rows.push({ itemID, name: item.characterID !== null ? nameOf("character", item.characterID) : nameOf("type", item.typeID) });
    }
    return rows.sort((a, b) => ewarWriter.compare(a.name, b.name));
  }
  function sourceActions(itemID: number): readonly RowAction[] {
    const row = $space.snapshot?.entities.find((each) => each.itemID === itemID) ?? null;
    if (row === null) return [];
    return actionsForRow({
      kind: row.kind,
      locked: $targeting.lockedTargetIDs.includes(itemID),
      acquiring: $targeting.acquiringTargetIDs.includes(itemID),
      gateLink: gateLinkFor($space.gateLinks, itemID),
      groupID: row.groupID ?? null,
      warping: $space.snapshot?.ship?.mode === "WARP",
      categoryID: row.categoryID,
    }).filter((action) => isSingleCallAction(action.id));
  }
  // in flight, the sources in the shared context menu, each its object's own CelestialMenu as the submenu
  const flightView = getContext<(() => SpaceView | null) | undefined>("flightSpaceView");
  const sharedMenu = new ContextMenu();
  onDestroy(() => sharedMenu.close());
  // BuffBtnController.OnButtonClick (with a combat command held; nothing without one)
  function onSlotClick(name: string): void {
    const sources = $buffBar.jammers.get(name) ?? [];
    if (sources.length) flightView?.()?.combatOnNearest(sources.map(source => source.sourceID));
  }
  function openMenu(event: MouseEvent, name: string): void {
    event.preventDefault();
    tip = null;
    const sources = menuSources(name);
    if (sources.length === 0) {
      menu = null;
      return;
    }
    const view = flightView?.();
    if (view) {
      sharedMenu.open(event.clientX, event.clientY, sources.map((source) => ({ label: source.name || "-", sub: view.menuEntriesFor(source.itemID) ?? [] })));
      return;
    }
    menu = { slot: name, x: event.clientX, y: event.clientY, open: null };
  }
  async function pickAction(itemID: number, action: RowAction): Promise<void> {
    menu = null;
    if (action.unavailable !== null) return;
    spaceSelection.select(itemID);
    await dispatchRowAction(flow, action.id, { itemID, gateLink: gateLinkFor($space.gateLinks, itemID) }, {
      warp: $warpDistance,
      orbit: Number($flyingDistances.orbit),
      hold: Number($flyingDistances.hold),
    }).catch((error: unknown) => console.error(error));
  }
  function pickShowInfo(itemID: number): void {
    menu = null;
    const row = $space.snapshot?.entities.find((each) => each.itemID === itemID) ?? null;
    if (row !== null) showInfo({ kind: "spaceObject", itemID, typeID: row.typeID });
  }

  function showTip(event: Event, name: string): void {
    tip = { slot: name, anchor: event.currentTarget as HTMLElement };
    // The attackers' names, asked for as the hint shows them.
    const refs = (($buffBar.jammers.get(name) ?? []).flatMap((jammer) => {
      const item = sourceOf(jammer.sourceID);
      return item === null ? [] : [{ kind: "type" as const, id: item.typeID }, ...(item.characterID === null ? [] : [{ kind: "character" as const, id: item.characterID }])];
    }));
    if (name === "dotWeaponTarget" && dots) {
      for (const hit of dots.incoming) refs.push({ kind: "character", id: hit.attackerID });
    } else if (name === "dotWeaponAttacker" && dots) {
      for (const hit of dots.outgoing) {
        const target = sourceOf(hit.targetID);
        if (target?.characterID) refs.push({ kind: "character", id: target.characterID });
        else if (target?.typeID) refs.push({ kind: "type", id: target.typeID });
      }
    }
    if (refs.length > 0) flow.requestNames(refs);
  }
</script>

{#snippet effect(name: string)}
  {@const slot = buffSlotOf(name)}
  {#if name === SYSTEM_EFFECTS_CHILD}
    <SystemWideEffects {store} {flow} />
  {:else if slot !== null}
    {@const iconFile = $buffBar.iconFiles.get(slot.iconID) ?? null}
    <button type="button" class="buff-slot {slot.kind}" data-buff-slot={name}
      aria-describedby={tip?.slot === name ? "buff-slot-hint" : undefined}
      onkeydown={event => { if (event.key === "Escape" && tip?.slot === name) { event.stopPropagation(); tip = null; } }}
      onmouseenter={(event) => showTip(event, name)} onmouseleave={() => (tip = null)}
      onfocus={(event) => showTip(event, name)} onblur={() => (tip = null)}
      oncontextmenu={(event) => openMenu(event, name)} onclick={() => onSlotClick(name)}>
      {#if legacy}
        <span class="effect-shadow" style:background-image={`url(${EFFECT_SHADOW})`} aria-hidden="true"></span>
        <span class="effect-base" style:mask-image={`url(${EFFECT_BASE})`} aria-hidden="true"></span>
        <span class="effect-gradient" style:mask-image={`url(${EFFECT_GRADIENT})`} aria-hidden="true"></span>
        {#if iconFile !== null}
          <span class="buff-slot-icon" aria-hidden="true"
            use:paintEffectIcon={{ path: clientTexture(iconFile), kind: slot.kind, mask: hueMask }}></span>
        {/if}
      {:else}
        <span class="buff-slot-underlay" style:--underlay-grad={`url(${EFFECT_GRADIENT})`}
          style:--underlay-clean={`url(${EFFECT_BASE})`} aria-hidden="true"></span>
        {#if iconFile !== null}
          <img class="buff-slot-icon" src={clientTexture(iconFile)} alt="" width="40" height="40" />
        {/if}
      {/if}
      <BuffSlotTimers jams={$buffBar.jamTimers.get(name)} buff={buffTimers[name]}
        clockOffsetMs={$buffBar.clockOffsetMs} {effectSimNow} />
      <span class="buff-slot-name">{said(slot.hint) || "An effect on your ship"}</span>
    </button>
  {/if}
{/snippet}

{#if legacy || order.length > 0}
  <div class="buff-bar" class:legacy-effects={legacy} style:--effect-counter={counterMask} role="group" aria-label="Effects on your ship">
    {#if legacy}
      {#each order as name (name)}
        <div class="effect-cell" class:system-effects={name === SYSTEM_EFFECTS_CHILD} transition:revealEffect={name}>
          {@render effect(name)}
        </div>
      {/each}
    {:else}
      {#each order as name (name)}
        {@render effect(name)}
      {/each}
    {/if}
  </div>
{/if}

{#if menu !== null}
  <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
  <div class="buff-menu-shade" use:portal onclick={() => (menu = null)} oncontextmenu={(event) => { event.preventDefault(); menu = null; }}></div>
  <div class="buff-menu" role="menu" use:portal style:left={`${menu.x}px`} style:top={`${menu.y}px`}
    tabindex="-1" onkeydown={(event) => { if (event.key === "Escape") menu = null; }}>
    {#each menuSources(menu.slot) as source, index (source.itemID)}
      <button type="button" class="buff-menu-item" role="menuitem" aria-haspopup="menu" aria-expanded={menu.open === index}
        onclick={() => { if (menu !== null) menu = { ...menu, open: menu.open === index ? null : index }; }}>
        {source.name || "—"} <span aria-hidden="true">›</span>
      </button>
      {#if menu.open === index}
        <div class="buff-menu-sub" role="menu">
          <button type="button" class="buff-menu-item" role="menuitem" onclick={() => pickShowInfo(source.itemID)}>Show info</button>
          {#each sourceActions(source.itemID) as action (action.id)}
            <button type="button" class="buff-menu-item" role="menuitem" disabled={action.unavailable !== null}
              title={action.unavailable ?? undefined} onclick={() => void pickAction(source.itemID, action)}>
              {action.label}
            </button>
          {/each}
        </div>
      {/if}
    {/each}
  </div>
{/if}

{#if tip !== null && order.includes(tip.slot)}
  {@const slot = buffSlotOf(tip.slot)}
  {#if slot !== null}
    {@const rows = hintRows(tip.slot)}
    <div class="buff-tip" id="buff-slot-hint" role="tooltip" use:portal use:placeBuffHint={tip.anchor}>
      <strong class="buff-tip-caption">{said(slot.hint) || "An effect on your ship"}</strong>
      {#each rows as row, index (index)}
        {#if row.fullRowText !== null}
          <span class="buff-tip-full">{row.fullRowText}</span>
        {:else}
          <span class="buff-tip-value">{row.col1}</span>
          <span class="buff-tip-name" class:wide={!row.col3}>{row.col2}</span>
          {#if row.col3}<span class="buff-tip-time">{row.col3}</span>{/if}
        {/if}
      {/each}
    </div>
  {/if}
{/if}
