import { BOARDING_DISTANCE } from "../bridge/flex.ts";
import type { ContextEntry } from "./contextMenu.ts";
import type { RadialOption } from "./radialMenu.ts";

export const ACTION = {
  approach: "UI/Inflight/ApproachObject",
  align: "UI/Inflight/AlignTo",
  warp: "UI/Inflight/Submenus/WarpToWithin",
  orbit: "UI/Inflight/OrbitObject",
  keep: "UI/Inflight/Submenus/KeepAtRange",
  lock: "UI/Inflight/LockTarget",
  unlock: "UI/Inflight/UnlockTarget",
  cancel: "UI/Inflight/CancelLockTarget",
  board: "UI/Inflight/BoardShip",
  boardStructure: "UI/Inflight/BoardStructure",
  boardPrevious: "UI/Inflight/HUDOptions/BoardPreviousShipFromFlex",
  eject: "UI/Inflight/EjectFromShip",
  dock: "UI/Inflight/DockInStation",
  jump: "UI/Inflight/Jump",
  hold: "UI/Commands/OpenCargoHold",
  release: "UI/Inflight/HUDOptions/ReleaseControl",
  stop: "UI/Inflight/StopMyShip",
  stopPod: "UI/Inflight/StopMyCapsule",
} as const;

export type ObjectMenu = ReadonlyMap<string, ContextEntry>;

/** The object's own actions take precedence over entries on its moon mining point.
 * A moon's ordinary Warp must never resolve to a warp to its mining beacon. */
export function objectMenu(entries: readonly (ContextEntry | null)[]): ObjectMenu {
  const actions = new Map<string, ContextEntry>();
  for (const item of entries) {
    if (item?.path && !item.disabled && !actions.has(item.path)) actions.set(item.path, item);
  }
  const moon = actions.get("UI/Inflight/MoonMiningPoint");
  for (const item of moon?.sub ?? []) {
    if (item?.path && !item.disabled && !actions.has(item.path)) actions.set(item.path, item);
  }
  return actions;
}

/** CelestialChecker.OfferBoardShip uses the ball's interactive flag. An empty
 * hull can still belong to a pilot. Ownership alone does not identify a crew. */
export function canBoardInSpace(target: {
  categoryID: number | null;
  isSelf: boolean;
  isInteractive?: boolean;
  characterID?: number | null;
}, distance: number, flying: boolean, warping: boolean): boolean {
  return flying && !warping && target.categoryID === 6 && !target.isSelf &&
    !(target.isInteractive ?? !!target.characterID) && distance >= 0 && distance <= BOARDING_DISTANCE;
}

interface MovementTarget {
  groupID: number | null;
  categoryID: number | null;
  kind: string;
}

export function keepRestricted(target: MovementTarget): boolean {
  return target.categoryID === 25 || target.kind === "asteroid" ||
    [711, 101, 12, 340, 448, 15, 10, 649, 186].includes(target.groupID ?? -1);
}

/** CelestialChecker.OfferApproachObject, OfferAlignTo, OfferOrbitObject,
 * OfferKeepAtRange and SessionChecker.isInWarpRange. Approach and warp can
 * both be available above 150 km. Align replaces Approach when it drops out. */
export function movementOffers(target: MovementTarget,
  distance: number, ship: boolean, maneuver: boolean, warping: boolean) {
  const group = target.groupID ?? -1;
  const celestial = group === 7 || group === 8 || group === 9;
  const known = Number.isFinite(distance) && distance >= 0;
  const approach = known && maneuver && !celestial && !warping && distance < 10_000_000;
  const warp = known && ship && !warping && distance > 150_000;
  return { celestial, approach, keep: approach && !keepRestricted(target), warp, align: warp && !approach };
}

export function lockAction(menu: ObjectMenu): string {
  if (menu.has(ACTION.unlock)) return ACTION.unlock;
  if (menu.has(ACTION.cancel)) return ACTION.cancel;
  return ACTION.lock;
}

interface RangeChoice {
  ranges: readonly number[];
  defaultRange: number;
  run: (metres: number) => void;
}

/** PrepareRadialMenuOptions chooses by localization path, never by translated
 * text. Check that same path again on release. A lock finishing, a pilot boarding,
 * or a range change while the wheel is open must not turn into a different order. */
export function radialCommand(menu: ObjectMenu, refresh: () => ObjectMenu | undefined) {
  return (path: string, fallback: string, icon: string, choice?: RangeChoice): RadialOption => {
    const entry = menu.get(path);
    const label = choice ? fallback : entry?.label ?? fallback;
    if (!entry?.run) return { label, icon, disabled: true };
    if (choice) {
      const { ranges, defaultRange, run } = choice;
      return {
        label, icon, ranges, defaultRange,
        run: metres => {
          if (refresh()?.get(path)?.run) run(metres ?? defaultRange);
        },
      };
    }
    return { label, icon, run: () => refresh()?.get(path)?.run?.() };
  };
}
