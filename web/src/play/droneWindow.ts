import type { DronesState } from "../store/types.ts";

type DroneCounts = Pick<DronesState, "bay" | "inSpace" | "loaded" | "error">;

// DronesWindow.CheckCloseThread samples once per second. Missing reads cannot
// establish an empty bay. A ship can have drones in space and none in its bay.
export function droneWindowShouldClose(): (state: DroneCounts) => boolean {
  let empty = 0;
  return state => {
    empty = state.loaded && !state.error && state.bay?.length === 0 && state.inSpace?.length === 0 ? empty + 1 : 0;
    return empty >= 5;
  };
}

/** A launch, recall or group change can remove a row without mouseleave.
 * Only the row that owns the current hover may clear it. */
export function droneRowHover<Node extends { readonly isConnected: boolean; matches(selector: string): boolean }>(events: {
  highlight: (itemID: number) => void;
  unhighlight: (itemID: number) => void;
  delay: () => number;
  show: (node: Node, typeID: number, spaceID: number | null) => void;
  hide: () => void;
}) {
  let current: { node: Node; spaceID: number | null } | null = null;
  let pending: ReturnType<typeof setTimeout> | null = null;

  function dismiss() {
    if (pending !== null) clearTimeout(pending);
    pending = null;
    events.hide();
  }
  function leave(node: Node) {
    if (current?.node !== node) return;
    const { spaceID } = current;
    current = null;
    dismiss();
    if (spaceID !== null) events.unhighlight(spaceID);
  }
  function enter(node: Node, typeID: number | null, spaceID: number | null) {
    if (current) leave(current.node);
    current = { node, spaceID };
    if (spaceID !== null) events.highlight(spaceID);
    if (typeID === null) return;
    pending = setTimeout(() => {
      pending = null;
      if (!node.isConnected || !node.matches(":hover")) return leave(node);
      events.show(node, typeID, spaceID);
    }, events.delay());
  }
  return { enter, leave, dismiss };
}
