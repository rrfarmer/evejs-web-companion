// menusvc.ShowInIndustryWindow (an item menu's Use Blueprint / Use Formula: Industry.OpenOrShowBlueprint): the industry
// window asked to show that blueprint in its view once it has read the pilot's blueprints. One request at a time.
import { writable } from "svelte/store";

const asked = writable<number | null>(null);

export const industryBlueprintTarget = {
  /** Ask the industry window to show this blueprint. */
  ask(itemID: number): void {
    asked.set(itemID);
  },
  /** The blueprint asked for, if any. */
  requests: { subscribe: asked.subscribe },
  /** Take the request (it is cleared). */
  take(): number | null {
    let id: number | null = null;
    asked.update((current) => { id = current; return null; });
    return id;
  },
};
