import type { FighterAbilitySlot } from "../bridge/dogma/fighters.ts";
import { abilityRestriction, cooldownRemaining, slotKey } from "../bridge/fighterAbilities.ts";
import type { FighterAbilityUse, FighterPanel, FighterTube, TubeTask } from "../bridge/fighterControls.ts";
import { HUD_TINTS, hudTint } from "./hudColors.ts";

export const FIGHTER_TRAY_HEIGHT = 266;
export interface FighterPosition { readonly x: number; readonly y: number }

/** The handle column takes 40 px. Each squadron occupies 80 px with a 6 px gap. */
export function fighterGeometry(tubes: number, desktop: { w: number; h: number },
  attached: { top: boolean; compass: boolean; offset: number } | null, saved: FighterPosition | null) {
  const width = 40 + 86 * Math.max(1, Math.min(5, tubes));
  const height = FIGHTER_TRAY_HEIGHT;
  const { w, h } = desktop;
  const start = w / 2 + (attached?.offset ?? 0) + (attached?.compass ? 100 : 84);
  // Keep end tubes reachable at small window sizes and prevent the tray covering the gauges.
  const available = attached ? w - start : w;
  const scale = Math.min(1, Math.max(1, available) / width, Math.max(1, h - (attached ? 10 : 0)) / height);
  const x = attached ? start : saved?.x ?? w / 2;
  const y = attached ? attached.top ? 10 : h - 10 - scale * height : saved?.y ?? h / 2 - 60;
  return {
    width, height, scale,
    x: Math.max(0, Math.min(x, w - width * scale)),
    y: Math.max(0, Math.min(y, h - height * scale)),
  };
}

export function fighterPosition(raw: string | null): FighterPosition | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    if (Number.isFinite(value?.x) && Number.isFinite(value?.y)) return { x: value.x, y: value.y };
  } catch { /* use the middle of the screen */ }
  return null;
}

/** The scene decides when the task is complete. Reaching the end of the dial cannot release a tube. */
export function tubeProgress(timing: FighterTube["timing"], now: number): number | null {
  if (!timing || !Number.isFinite(now) || now <= 0) return null;
  const [start, end] = timing;
  if (!(end > start)) return null;
  return Math.max(0, Math.min(1, (now - start) / (end - start)));
}

export function fighterInSpace(task: TubeTask) {
  return task === "INSPACE" || task === "RECALLING" || task === "LANDING";
}

/** A roster can outlive its ball during landing, boarding or a system change. */
export function squadronOnGrid(shipID: number | null, tube: FighterTube, scene: {
  ship: { itemID: number } | null;
  entities: readonly { itemID: number; typeID: number | null; categoryID: number | null; isMoribund?: boolean }[];
} | null): boolean {
  const squad = tube.squadron;
  return !!shipID && !!squad && fighterInSpace(tube.task) && scene?.ship?.itemID === shipID &&
    scene.entities.some(e => e.itemID === squad.itemID && e.typeID === squad.typeID && e.categoryID === 87 && !e.isMoribund);
}

/** Menu actions belong to the assignment they were built for, including an empty launch tube. */
export function sameTube(panel: FighterPanel, shipID: number | null, tube: FighterTube): boolean {
  if (!shipID || !panel.inSpace || panel.shipID !== shipID) return false;
  const now = panel.tubes.find(t => t.flag === tube.flag);
  return now?.task === tube.task && now.squadron?.itemID === tube.squadron?.itemID &&
    now.squadron?.typeID === tube.squadron?.typeID;
}

interface FighterTelemetry {
  readonly shield: number | null;
  readonly distance: number;
  readonly speed: number;
  readonly damageTick: number | undefined;
}

export function fighterDistance(meters: number): string {
  const m = Math.max(0, meters);
  if (m < 10_000) return Math.trunc(m).toLocaleString("en-US") + " m";
  if (m < 1e10) return Math.trunc(m / 1000).toLocaleString("en-US") + " km";
  return (m / 149_597_870_700).toFixed(1) + " AU";
}

export const fighterVelocity = (v: number) => Math.trunc(v).toLocaleString("en-US") + " m/s";

/** SquadronInfoLabel.LoopText starts afresh on deployment. A launch or
 * landing in a different tube must not reset this squadron's three seconds. */
export function watchFighterMotion(
  sample: () => Pick<FighterTelemetry, "speed" | "distance"> | null,
  show: (value: string) => void,
): () => void {
  let distanceNext = false;
  let timer: ReturnType<typeof setTimeout>;
  const read = () => {
    const current = sample();
    show(!current ? "Unknown" : distanceNext ? fighterDistance(current.distance) : fighterVelocity(current.speed));
    distanceNext = !distanceNext;
    // Wait a full three seconds from this sample, including after a late frame.
    timer = setTimeout(read, 3000);
  };
  read();
  return () => clearTimeout(timer);
}

export interface FighterReading extends FighterTelemetry {
  readonly membersAtHit: number;
}

/** A squadron keeps its ball when a member dies. The size notice can arrive
 * before the next damage sample. Never move that member's wound onto a survivor. */
export function fighterReading(size: number, live: FighterTelemetry | null, previous?: FighterReading | null): FighterReading | null {
  if (!live) return null;
  const sameHit = live.damageTick !== undefined && previous?.damageTick === live.damageTick;
  const membersAtHit = sameHit ? previous.membersAtHit : size;
  return { ...live, membersAtHit, shield: size === membersAtHit ? live.shield : null };
}

/** The health line spans 265 degrees at radius 30. A missing fighter leaves an unlit dash.
 * Damage applies to the last live fighter. Zero shield is a valid reading. */
export function fighterDashes(count: number, maximum: number | undefined, deployed: boolean, shield: number | null) {
  const size = Math.min(64, Math.max(Math.trunc(count), Math.trunc(maximum ?? 0)));
  if (!size) return [];
  const gap = 265 / (size * 7);
  const healthy = deployed ? "inSpace" : "inTube";
  return Array.from({ length: size }, (_, i) => {
    const role = i >= count ? "missing"
      : !deployed || shield === null || shield >= 0.99 || i !== count - 1 ? healthy
      : shield < 0.33 ? "critical" : shield < 0.67 ? "damaged" : "grazed";
    return { color: role === "missing" ? "#000" : HUD_TINTS[role], tint: hudTint(role), start: 138 + gap * (i * 7 + .5), span: gap * 6 };
  });
}

export interface FighterPlan {
  readonly module: boolean;
  readonly stop: boolean;
  readonly groups: readonly (readonly FighterAbilityUse[])[];
  readonly blocked: {
    readonly dialog: NonNullable<ReturnType<typeof abilityRestriction>>;
    readonly fighterTypeID: number;
    readonly abilityNameID: number | null;
  } | null;
}

/** ShipUI.OnF routes the key between the two racks. A detached tray shares the key with the
 * carrier only when included in navigation, or if there are no deployed fighters selected. */
export function fighterRackPlan(p: FighterPanel, detached: boolean, family: "high" | "mid" | "low", slot: number,
  active: boolean | null, now: number, security: number | null = null): FighterPlan {
  const selected = p.tubes.filter(t => fighterInSpace(t.task) && t.squadron && p.selected.has(t.squadron.itemID));
  const ship = detached && (!selected.length || p.shipSelected);
  let blocked: FighterPlan["blocked"] = null;
  const candidates = selected.flatMap(t => {
    const squad = t.squadron;
    if (t.task !== "INSPACE" || !squad) return [];
    const spec = p.slots.get(squad.typeID)?.[slot];
    const state = p.abilities.get(slotKey(squad.itemID, slot));
    if (!spec?.targetMode || !state) return [];
    const cooling = cooldownRemaining(state, now) > 0;
    // An unavailable start must not open the point picker or prevent other
    // squadrons from stopping. A running ability can always be stopped.
    const dialog = !state.cycle && abilityRestriction(spec, security);
    if (dialog) {
      if (family === "high" && !state.pending && !cooling && state.charges !== 0) {
        blocked ??= { dialog, fighterTypeID: squad.typeID, abilityNameID: spec.displayNameID ?? null };
      }
      return [];
    }
    return [{ id: squad.itemID, spec, state, cooling }];
  });
  // ShipFighterState counts a pending start as active for this decision.
  // Skip the pending squadron itself when building the order below.
  const stop = candidates.every(c => !!c.state.cycle || !!c.state.pending || c.cooling);
  const module = ship && active !== null && (stop || !active);
  // SquadronsUI.OnF batches by the argument the service needs. Different
  // abilities can take the same argument, e.g. an afterburner and an MWD.
  const modes: Record<NonNullable<FighterAbilitySlot["targetMode"]>, FighterAbilityUse[]> = {
    untargeted: [], itemTargeted: [], pointTargeted: [],
  };
  if (family === "high" && !(ship && stop && active === false)) {
    for (const { id, spec, state, cooling } of candidates) {
      if (!spec.targetMode || state.pending || !!state.cycle !== stop || (!stop && (cooling || state.charges === 0))) continue;
      modes[spec.targetMode].push({ id, spec });
    }
  }
  const groups = Object.values(modes).filter(group => group.length);
  // Deactivation never takes a target, even for mixed target modes.
  return { module, stop, blocked: module || groups.length ? null : blocked, groups: stop && groups.length ? [groups.flat()] : groups };
}
