import { ATTRIBUTE_FIGHTER_SQUADRON_MAX_SIZE, TUBE_COUNT_ATTRIBUTE_BY_CLASS } from "../bridge/dogma/fighters.ts";
import type { FighterPanel, FighterTube, TubeTask } from "../bridge/fighterControls.ts";

export type FighterTypes = Readonly<Record<number, Readonly<Record<number, number>>>>;
export const FIGHTER_TYPES = Symbol("fighterTypes");
export const FIGHTER_ATTRIBUTES = [ATTRIBUTE_FIGHTER_SQUADRON_MAX_SIZE, 2270, 2212, 2213, 2214, 2740, 2741, 2742];
export const FIGHTER_TASKS: Record<TubeTask, string> = {
  EMPTY: "Empty", LOADING: "Loading", READY: "Ready", UNLOADING: "Unloading", LAUNCHING: "Launching",
  INSPACE: "In space", RECALLING: "Returning", LANDING: "Landing", REFUELLING: "Refuelling",
};

/** The bay and the flight controls use one set of type names, slot sizes and roles. */
export function fighterTypesKey(panel?: Pick<FighterPanel, "tubes" | "stock"> | null): string {
  if (!panel) return "";
  const ids = new Set(panel.stock?.map(s => s.typeID));
  for (const tube of panel.tubes) if (tube.squadron) ids.add(tube.squadron.typeID);
  return [...ids].sort((a, b) => a - b).join(",");
}

const classes = [
  { name: "Light", icon: "iconFighterLight", hull: "light", structure: "standupLight", flags: [2212, 2740], order: 1 },
  { name: "Support", icon: "iconFighterMedium", hull: "support", structure: "standupSupport", flags: [2213, 2741], order: 2 },
  { name: "Heavy", icon: "iconFighterHeavy", hull: "heavy", structure: "standupHeavy", flags: [2214, 2742], order: 0 },
] as const;

function groupOf(attrs: FighterTypes[number] | undefined) {
  return attrs && classes.find(group => group.flags.some(flag => attrs[flag]));
}

export function fighterMenuOrder(attrs: FighterTypes[number] | undefined): number {
  return groupOf(attrs)?.order ?? 3;
}

/** FighterInvCont counts assigned squadrons, including the ones outside.
 * The two sets of slot attributes are additive. Reserve stacks never take a slot. */
export function squadronSlots(tubes: readonly FighterTube[], types: FighterTypes,
  hull: Readonly<Record<number, number | null>> | undefined) {
  const slots = (key: string) => Math.trunc(hull?.[TUBE_COUNT_ATTRIBUTE_BY_CLASS[key]!] ?? 0);
  const assigned = tubes.flatMap(t => t.squadron ? [groupOf(types[t.squadron.typeID])] : []);
  return classes.flatMap(group => {
    const total = slots(group.hull) + slots(group.structure);
    if (total <= 0) return [];
    const used = assigned.includes(undefined) ? null : assigned.filter(g => g === group).length;
    return [{ name: group.name, icon: group.icon, total, used }];
  });
}

export type GaugeTarget = "bay" | { readonly flag: number; readonly zone: "space" | "tube" };
type Roster = Pick<FighterPanel, "shipID" | "inSpace" | "structure" | "error" | "busy" | "loading" | "tubes">;

export function fighterDragSource(panel: Roster, tube: FighterTube) {
  const { squadron, task, flag } = tube;
  if (!panel.shipID || !squadron || panel.busy || panel.error || panel.loading ||
      task !== "READY" && (task !== "INSPACE" || !panel.inSpace)) return null;
  return { shipID: panel.shipID, inSpace: panel.inSpace, structure: panel.structure, flag, task,
    itemID: squadron.itemID, typeID: squadron.typeID };
}

/** Drag a squadron between the two ends of its own tube. Returning the
 * ready portrait to inventory unloads to the fighter bay, never to cargo. */
export function fighterDragOrder(panel: Roster, source: ReturnType<typeof fighterDragSource>, target: GaugeTarget) {
  if (!source || source.shipID !== panel.shipID || source.inSpace !== panel.inSpace || source.structure !== panel.structure) return null;
  const tube = panel.tubes.find(t => t.flag === source.flag);
  const now = tube && fighterDragSource(panel, tube);
  if (!now || now.itemID !== source.itemID || now.typeID !== source.typeID || now.task !== source.task) return null;
  if (target === "bay") return now.task === "READY" ? "unload" : null;
  if (!panel.inSpace || target.flag !== now.flag) return null;
  if (target.zone === "space" && now.task === "READY") return "launch";
  if (target.zone === "tube" && now.task === "INSPACE") return "recall";
  return null;
}
