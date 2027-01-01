import type { SystemGraph, SystemEdge } from "./routeSolver.ts";

export interface StargateAccess {
  readonly restricted: ReadonlySet<number>;
  /** Only the pilot's actual system can open a restricted system's exits. */
  readonly inside: number | null;
  readonly exitGateID: number | null;
}

export function sameAccess(left: StargateAccess, right: StargateAccess) {
  return left.inside === right.inside && left.exitGateID === right.exitGateID &&
    (left.restricted === right.restricted || left.restricted.size === right.restricted.size &&
      [...left.restricted].every(id => right.restricted.has(id)));
}

export function gateAllowed(access: StargateAccess, from: number, gateID: number): boolean {
  if (access.inside === from) return access.exitGateID === null || gateID === access.exitGateID;
  return !access.restricted.has(from);
}

/** ClientPathfinderService.CreatePathfinderCore considers the two directions
 * separately. Keep the original graph for Show Info, menus and the overview.
 * One-way structure links are added after this step. */
export function gatesForRoute(graph: SystemGraph, access: StargateAccess): SystemGraph {
  if (!access.restricted.size && access.exitGateID === null) return graph;
  const exits = new Map<number, readonly SystemEdge[]>();
  let edgeCount = graph.edgeCount;
  const restricted = new Set(access.restricted);
  if (access.inside !== null && access.exitGateID !== null) restricted.add(access.inside);
  for (const from of restricted) {
    if (access.inside === from && access.exitGateID === null) continue;
    const all = graph.neighbors(from);
    const allowed = all.filter(edge => gateAllowed(access, from, edge.gateID));
    exits.set(from, allowed);
    edgeCount -= all.length - allowed.length;
  }
  return { ...graph, edgeCount, neighbors: id => exits.get(id) ?? graph.neighbors(id) };
}
