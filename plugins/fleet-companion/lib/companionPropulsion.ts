// What the fleet companion's prop mod may do while hostiles are on the grid.
//
// `decidePropulsion` (fleetCompanionLoop.ts) owns WHEN to burn; `propulsion.ts`
// owns which module and the scram / floor rules, and is shared with the
// drone-boat block. This file owns the one thing neither does: the choice of
// KIND against what the rats shoot with. Pure -- the caller reads the grid.

import type { CompanionLadderMemory, FleetCompanionObservation } from "./fleetCompanionLoop.ts";
import type { PropulsionModule } from "../../../web/src/plugin-api/flying.ts";
import type { PropsBecause } from "./companionTrace.ts";
import { isHostile } from "../../../web/src/plugin-api/flying.ts";

/** The readout words, plain ASCII. */
export const MWD_STAYS_OFF_WHY = "Hostiles on grid: the microwarpdrive stays off (it blooms the signature).";
export const MISSILE_ORBIT_WHY = "Missile rats here: keeping the afterburner on while orbiting.";
export const PROPS_IN_WARP_WHY = "Aligning or in warp: the prop mod does not help. Standing the prop mod down.";

/**
 * How far past the follow range the commander has to get before a companion
 * holding formation lights its prop mod to catch up.
 *
 * The drone boat's number (`PROP_GAP_M`, nav/droneBoatLadder.ts) and its
 * reasoning: the burner is for closing a real gap, and a few hundred metres of
 * drift behind a commander who is about to stop anyway is not one. Keep-at-range
 * closes a small gap at the hull's own speed for nothing.
 */
export const KEEP_UP_LIGHT_BEHIND_M = 5_000;
/**
 * Back inside this much of the follow range, a burner lit to catch up is stood
 * down. The gap to `KEEP_UP_LIGHT_BEHIND_M` is the hysteresis: a companion that
 * caught up is not re-lit by the next few hundred metres of drift.
 */
export const KEEP_UP_STOP_BEHIND_M = 1_000;
/**
 * A commander moving faster than this ship's own top speed without its prop mod
 * will pull away for as long as it keeps moving, so the burner lights at once
 * rather than waiting for the gap. Once lit, it stays lit until the commander
 * drops below this share of that top speed, so a commander cruising at about
 * the companion's own speed does not flip the burner every cycle.
 */
export const KEEP_UP_STAND_DOWN_SPEED_SHARE = 0.9;

/**
 * The capacitor a TRAVEL burn needs to light, and the one it is stood down
 * under. A travel burn is the one burn whose capacitor is needed somewhere
 * else: these fits are not cap stable, and what a companion lands with is what
 * runs its repairer and hardeners when the site shoots back. So travel keeps
 * half the capacitor in hand to light (the level the clear-grid rep-up already
 * treats as "enough to start a repairer again",
 * `CLEAR_GRID_REPAIR_CAP_FLOOR` + `CLEAR_GRID_REPAIR_CAP_RESUME_GAP`) and stops
 * burning once it is down to 40 per cent; the gap is the hysteresis.
 *
 * ⚠ TRAVEL ONLY. Closing on rung 8's hold and the missile orbit are burns made
 * IN the fight, where speed is itself part of the tank; they keep the shared
 * policy's own floor. A flee is exempt too: getting out is the tank then.
 */
export const TRAVEL_PROPS_CAP_LIGHT_AT = 0.5;
export const TRAVEL_PROPS_CAP_STOP_BELOW = 0.4;

/** What the keep-up test reads off the grid for a companion holding formation. */
export interface KeepUpInputs {
  /** Surface metres past the follow range (negative inside it); null when the commander cannot be measured. */
  readonly behindM: number | null;
  /** The commander's speed in m/s; null when its motion was not reported. */
  readonly commanderSpeedMps: number | null;
  /** This ship's top speed with no prop mod running; null until one has been seen. */
  readonly baseSpeedMps: number | null;
  /** Whether a prop mod is cycling right now: the hysteresis turns on it. */
  readonly burning: boolean;
}

/**
 * Whether a companion holding formation on its commander needs the burner.
 *
 * - "outpaced": the commander is faster than this ship makes without its prop
 *   mod, so it would only fall further behind.
 * - "falling-behind": the gap past the follow range is beyond
 *   `KEEP_UP_LIGHT_BEHIND_M` (still beyond `KEEP_UP_STOP_BEHIND_M` once lit).
 * - "keeping-up": neither; keep-at-range closes what is left at the hull's own speed.
 * - "unknown": the commander could not be measured. Nothing is lit on a guess
 *   (the drone boat's rule: a null gap never decides), and a lit burner is stood
 *   down, which is always the safe half.
 */
export type KeepUp = "outpaced" | "falling-behind" | "keeping-up" | "unknown";

export function keepUpWithCommander(inputs: KeepUpInputs): KeepUp {
  const { behindM, commanderSpeedMps, baseSpeedMps, burning } = inputs;
  if (behindM === null) {
    return "unknown";
  }
  if (commanderSpeedMps !== null && baseSpeedMps !== null && baseSpeedMps > 0) {
    // Lit: stays lit while the commander is near our own top speed, even back
    // inside the range, or it would fall behind again as soon as it stood down.
    // Unlit: lights only once the commander is actually past the range.
    const outpaced = burning
      ? commanderSpeedMps >= baseSpeedMps * KEEP_UP_STAND_DOWN_SPEED_SHARE
      : commanderSpeedMps > baseSpeedMps && behindM > 0;
    if (outpaced) {
      return "outpaced";
    }
  }
  return behindM > (burning ? KEEP_UP_STOP_BEHIND_M : KEEP_UP_LIGHT_BEHIND_M) ? "falling-behind" : "keeping-up";
}

/**
 * Whether the capacitor can pay for a travel burn. Null is unreadable and does
 * not gate, the fail-open rule `nav/propulsion.ts` follows. The operator's own
 * `capacitorFloor` wins where it is higher.
 */
export function travelCapAllows(capacitorRatio: number | null, burning: boolean, capFloor: number): boolean {
  if (capacitorRatio === null) {
    return true;
  }
  const floor = Math.max(capFloor, burning ? TRAVEL_PROPS_CAP_STOP_BELOW : TRAVEL_PROPS_CAP_LIGHT_AT);
  return capacitorRatio >= floor;
}

/** What `decidePropulsion` read to answer "burn?", before any module is picked. */
export interface PropsWanting {
  /** The chat override: `props on` / `props off`, null when nobody said either. */
  readonly held: boolean | null;
  /** `flight auto` with rung 8's own order standing: the burner is rung 8's. */
  readonly ownHold: boolean;
  /** `closingOnTheHold`. */
  readonly closing: boolean;
  /** `orbitingAgainstMissiles`. */
  readonly missileOrbit: boolean;
  /** `isUnderWay`. */
  readonly travel: boolean;
  /**
   * The keep-up answer when the travel is the formation follow on the commander
   * (`keepUpWithCommander`); null for any other travel (a route, an approach, a
   * heading of its own), which burns as it always did. Optional: absent is null.
   */
  readonly keepUp?: KeepUp | null;
  /** `travelCapAllows`: false refuses a travel burn. Optional: absent is true. */
  readonly travelCap?: boolean;
  /**
   * Aligning for a warp, or already in WARP mode by the snapshot: a prop mod
   * shortens neither (align time is mass and agility), so nothing but the chat
   * word lights one. Optional: absent is false.
   */
  readonly aligning?: boolean;
}

/**
 * The ONE cause of the burn decision (companionTrace.ts `PropsBecause`).
 *
 * ⚠ THE SAME PRECEDENCE AS `wantBurn`, SO THE CODE CANNOT DISAGREE WITH THE
 * DECISION: the chat override first; then, while rung 8's order stands, closing
 * or the missile orbit and NOTHING else (travel is not asked); otherwise closing
 * or travel. Closing and the missile orbit both true records "closing" -- it is
 * the one that would light the burner on its own -- and the readout says both.
 *
 * Travel itself is then asked two more things, in this order: whether the
 * formation follow needs to catch up at all ("caught-up" when not), and whether
 * the capacitor can pay for it ("cap-saved" when not). Neither touches the chat
 * override, closing or the missile orbit above it.
 */
export function propsBecause(wanting: PropsWanting): PropsBecause {
  if (wanting.held === true) return "held-on";
  if (wanting.held === false) return "held-off";
  if (wanting.aligning === true) return "aligning";
  if (wanting.closing) return "closing";
  if (wanting.ownHold) return wanting.missileOrbit ? "missile-orbit" : "none";
  if (!wanting.travel) return "none";
  const keepUp = wanting.keepUp ?? null;
  if (keepUp === "keeping-up" || keepUp === "unknown") return "caught-up";
  if (wanting.travelCap === false) return "cap-saved";
  if (keepUp === "outpaced") return "outpaced";
  if (keepUp === "falling-behind") return "falling-behind";
  return "travel";
}

/** Whether `because` wants the burner lit. */
export function propsWanted(because: PropsBecause): boolean {
  return because !== "none" && because !== "held-off" && because !== "caught-up" && because !== "cap-saved" &&
    because !== "aligning";
}

/** Kilometres to one decimal, for the readout. */
function km(metres: number): string {
  return `${(Math.max(0, metres) / 1000).toFixed(1)} km`;
}

/**
 * The readout for lighting the prop mod. Plain ASCII. `behindM` is the gap past
 * the follow range, said only for the formation follow.
 */
export function propsLightWhy(because: PropsBecause, missileOrbit: boolean, behindM: number | null = null): string {
  switch (because) {
    case "held-on":
      return "A commander said props on in chat. Lighting the prop mod.";
    case "closing":
      return missileOrbit
        ? "Closing in on the target, and missile rats are here. Lighting the prop mod."
        : "Closing in on the target. Lighting the prop mod.";
    case "missile-orbit":
      return MISSILE_ORBIT_WHY;
    case "outpaced":
      return "The commander is faster than this ship without its prop mod. Lighting the prop mod to keep up.";
    case "falling-behind":
      return behindM === null
        ? "Falling behind the commander. Lighting the prop mod to catch up."
        : `Falling behind the commander, ${km(behindM)} past follow range. Lighting the prop mod to catch up.`;
    default:
      return "Travelling. Lighting the prop mod.";
  }
}

/**
 * Why nothing wants the burner, for the stop sentence. "Not travelling" was the
 * sentence for all four once; a pilot in position on a rat is not "not
 * travelling any more", it has arrived.
 */
export type PropsStopCause =
  | "held-off" | "on-station" | "formation" | "caught-up" | "cap-saved" | "aligning" | "not-travelling";

/** The readout for standing the prop mod down. Plain ASCII. */
export function propsStopWhy(cause: PropsStopCause): string {
  switch (cause) {
    case "held-off":
      return "A commander said props off in chat. Standing the prop mod down.";
    case "on-station":
      return "In position on the target. Standing the prop mod down.";
    case "formation":
      return "Holding formation with hostiles on grid. Standing the prop mod down.";
    case "caught-up":
      return "Keeping up with the commander without it. Standing the prop mod down.";
    case "cap-saved":
      return "Capacitor is low: saving it for the tank. Standing the prop mod down.";
    case "aligning":
      return PROPS_IN_WARP_WHY;
    case "not-travelling":
      return "Not travelling any more. Standing the prop mod down.";
  }
}

/**
 * Whether any hostile on this grid is KNOWN to shoot missiles.
 *
 * ⚠ KNOWN, NOT PRESUMED. A hostile whose type facts were never read, or whose
 * `missile` is null, is not a missile rat here: an unreadable grid gets the
 * conservative table row (afterburner only while closing), never the orbit
 * burn, because that burn costs capacitor for a benefit only missile rats give.
 */
export function missileRatsOnGrid(obs: FleetCompanionObservation): boolean {
  if (obs.hostileOnGrid !== true) {
    return false;
  }
  const facts = obs.ratCombatByTypeID ?? null;
  if (facts === null) {
    return false;
  }
  for (const entity of obs.snapshot?.entities ?? []) {
    if (!isHostile(entity)) continue;
    const typeID = entity.typeID ?? null;
    if (typeID !== null && facts[typeID]?.missile === true) {
      return true;
    }
  }
  return false;
}

/**
 * Whether the burn is wanted for the orbit itself: `flight auto`, the
 * positioning rung's order standing, and a missile rat on grid. Missile damage
 * falls with the target's speed, with no floor, so an orbit flown at speed is
 * part of the defence.
 */
export function orbitingAgainstMissiles(
  obs: FleetCompanionObservation,
  memory: CompanionLadderMemory,
): boolean {
  return memory.flightMode === "auto" && memory.combatPosition.hold !== null && missileRatsOnGrid(obs);
}

export interface GridProps {
  /** What to hand `decidePropulsionModule`. */
  readonly modules: readonly PropulsionModule[];
  /** A running module the policy above no longer sees and must be stood down; null when none. */
  readonly standDown: PropulsionModule | null;
}

/**
 * The prop mods the companion may use right now.
 *
 * ⚠ ONLY AN AFTERBURNER MAY BE LIT WITH HOSTILES ON GRID. A microwarpdrive
 * blooms the signature radius, which NPC missiles read with no floor and NPC
 * turrets mostly shrug off; an afterburner does not bloom. A `kind` of null
 * (the SDE read did not arrive) is treated as the microwarpdrive, the same
 * fail-safe `propulsion.ts` uses for a scram. Nothing here changes
 * `propulsion.ts`: the list handed to it is narrowed, and a disallowed module
 * that is already cycling is reported as `standDown` because the policy cannot
 * stop what it was not shown.
 *
 * ⚠ `hostileOnGrid` IS THREE-STATE AND ONLY `true` RESTRICTS. False and null
 * leave the rack exactly as it was.
 *
 * ⚠ A COMMANDER'S `props on` / `props off` BEATS THIS. `propsHeld` non-null
 * returns the whole rack: `props on` means the commander chose to burn, even a
 * microwarpdrive, and `props off` already stops whatever is lit.
 */
export function propsOnThisGrid(
  fitted: readonly PropulsionModule[],
  activeModuleIDs: ReadonlySet<number>,
  obs: FleetCompanionObservation,
  memory: CompanionLadderMemory,
): GridProps {
  if (obs.hostileOnGrid !== true || memory.propsHeld !== null) {
    return { modules: fitted, standDown: null };
  }
  return {
    modules: fitted.filter((module) => module.kind === "afterburner"),
    standDown: fitted.find((module) => module.kind !== "afterburner" && activeModuleIDs.has(module.itemID)) ?? null,
  };
}
