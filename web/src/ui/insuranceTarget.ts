// InsuranceSvc.Insure(invItem) from an item's menu (menusvc OfferInsureItem: "Insure"): the insurance window asked to start
// its Insure for that ship - InsAskAcceptTerms, then the terms - once it has read the pilot's ships. One request at a time.
import { writable } from "svelte/store";

const asked = writable<number | null>(null);

export const insuranceTarget = {
  /** Ask the insurance window to start insuring this ship. */
  ask(itemID: number): void {
    asked.set(itemID);
  },
  /** The ship asked for, if any. */
  requests: { subscribe: asked.subscribe },
  /** Take the request (it is cleared). */
  take(): number | null {
    let id: number | null = null;
    asked.update((current) => { id = current; return null; });
    return id;
  },
};
