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
