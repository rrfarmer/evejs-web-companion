import { ACTIVATE_GATE_LABEL, gateCallFor, isWarpGate, TYPE_ABYSS_ENTRANCE_GATE } from "../bridge/gateActivation.ts";
import { JUMP_BRIDGE_GROUP, liveBridgeLink, type JumpBridgeSlim } from "../bridge/jumpBridgePanel.ts";
import { isFlexStructure } from "../bridge/structureBrowserFilters.ts";
import { ACTION } from "./spaceRadialActions.ts";

export const JUMP_USING_BRIDGE = "UI/Inflight/JumpUsingBridge";
export const TRAVEL = {
  dock: { key: "dock", path: ACTION.dock, label: "Dock", icon: "dock", radial: 9 },
  stargate: { key: "jump", path: ACTION.jump, label: "Jump", icon: "jump_to", radial: 39 },
  bridge: { key: "jump", path: JUMP_USING_BRIDGE, label: "Jump Through Jump Gate", icon: "jump_to", radial: 39 },
  gate: { key: "activateGate", path: ACTIVATE_GATE_LABEL, label: "Activate Gate", icon: "jump_to", radial: 39 },
} as const;

type Travel = keyof typeof TRAVEL;
interface Destination {
  itemID: number;
  kind: string;
  groupID: number | null;
  typeID: number | null;
  categoryID: number | null;
  isSelf: boolean;
  isMoribund?: boolean;
  jumpBridge?: JumpBridgeSlim;
}

/** A disabled or unlinked Ansiblex still occupies the Jump slot. It cannot become a dock. */
export function travelKind(target: Destination): Travel | null {
  if (target.isSelf || target.isMoribund) return null;
  const { kind, typeID, groupID, categoryID } = target;
  if (groupID === JUMP_BRIDGE_GROUP || typeID === 35841) return "bridge";
  if (isWarpGate(groupID, typeID)) return "gate";
  if (kind === "stargate" || groupID === 10) return "stargate";
  if (typeID !== null && isFlexStructure(typeID)) return null;
  if (kind === "station" || groupID === 15 || kind === "structure" || categoryID === 65) return "dock";
  return null;
}

interface TravelCheck {
  flying: boolean;
  warping: boolean;
  warpingToTarget: boolean;
  structureState?: unknown;
  shipAllowed?: boolean;
}
const offlineStates = new Set([0, 1, 2, 115, 116]);

/** Structure state and bridge service power are independent. The structure
 * stays online during a service outage, and its destination remains linked. */
export function travelOffer(kind: Travel, target: Destination, check: TravelCheck): "hidden" | "disabled" | "ready" {
  if (!check.flying) return "hidden";
  if (kind === "bridge") {
    const state = check.structureState;
    if (!target.jumpBridge?.targetSystemID || typeof state !== "number" || !Number.isSafeInteger(state) || offlineStates.has(state))
      return "hidden";
    if (!liveBridgeLink(target.jumpBridge) || (check.warping && !check.warpingToTarget) || !check.shipAllowed) return "disabled";
  }
  if (kind === "gate" && target.typeID !== TYPE_ABYSS_ENTRANCE_GATE && !gateCallFor(target.typeID, target.itemID)) return "disabled";
  if ((kind === "gate" || kind === "dock") && check.warping) return "hidden";
  return "ready";
}

/** Read each gate type's local restrictionTypeList once. The view asks for
 * availability every frame, and stale results must not enable a different hull. */
export function bridgeShipCheck(read: (typeID: number) => Promise<readonly number[] | null>, clock = Date.now) {
  const rules = new Map<number, ReadonlySet<number>>();
  const retry = new Map<number, number>();
  return (gate: number | null, hull: number | null): boolean => {
    if (!gate || !hull) return false;
    const exclusions = rules.get(gate);
    if (exclusions) return !exclusions.has(hull);
    if ((retry.get(gate) ?? 0) <= clock()) {
      retry.set(gate, Infinity);
      void read(gate).then(rows => {
        if (rows) rules.set(gate, new Set(rows));
      }).catch(() => {}).finally(() => { retry.set(gate, clock() + 15_000); });
    }
    return false;
  };
}
