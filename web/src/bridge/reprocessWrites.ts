// Ore and items reprocessed at the refinery of where the pilot is docked, by the page itself (the plan's Phase 6b).
//
// Until 2026-10-14 this was one route of the BFF (POST /api/bridge/reprocessing/reprocess), which read where each
// item lay, made one call for each place on the refinery's object, and read the places again where an answer did
// not say what it had reprocessed.
//
// THE CALL, as the client makes it (reprocessing/ui/itemReprocessor.py, Reprocess 13 to 41 and _DoReprocess 70 to
// 71), from the reprocessing window's Reprocess (controller.py 78 to 82):
//
//   self.reprocessingSvc.GetReprocessingSvc().Reprocess(itemIDs, fromLocation, ownerID, outputLocationID,
//                                                       outputFlagID)
//
// on the refinery's object for where the pilot is docked, Moniker('reprocessingSvc', session.structureid or
// session.stationid); one call for each place the items lie in (the hangar's are of the station or structure, a
// hold's of the ship), the items a list; the output the window's combo names (reprocessingWnd.py 344 to 367): the
// hangar of where the pilot is docked with the pilot as its owner, a division of the corporation's office there with
// the corporation as its owner, or the place, owner and flag of the first of the items ("same as input"). The ship
// the pilot is in is never reprocessed (CannotReprocessActive, 43 to 46). It answers the items it reprocessed and
// what they made by type; the window goes by the first (controller.py 78 to 82) and shows the second.
//
// THE PAGE ASKS IT OF THE REFINERY BY ITS NAME, and names no object: the BFF binds the refinery of where the pilot
// is docked, as its route bound it (bridgeCallPolicy.js, PAGE_OBJECT_CALLS: "refinery").

import type { Ask } from "./ask.ts";
import { isListValue, unwrapLong, type JsonValue } from "./wire.ts";

/** inventorycommon/const.py: flagHangar. */
const FLAG_HANGAR = 4;

/** Where what is made goes: the place (the hangar of where the pilot is docked, unless another is chosen), its owner, and its flag. */
export interface RefineryOutput {
  readonly dockedAt: number;
  readonly ownerID: number;
  /** flagHangar where it is not given. */
  readonly flagID?: number;
}

/**
 * What the window's output combo holds (reprocessingWnd.py _CreateOutputCombo): the hangar of where the pilot is docked,
 * where the first of the items lies (None, None), or a division of the corporation's office there (officeID, flag).
 */
export type ReprocessTo = "hangar" | "input" | { readonly officeID: number; readonly flagID: number };

/** One place's answer: the items asked, the items it said it reprocessed (null where it did not say), and what they made by type. */
export interface RefineryOutcome {
  readonly asked: readonly number[];
  readonly said: ReadonlySet<number> | null;
  readonly made: ReadonlyMap<number, number>;
}

/** The items a Reprocess answered as reprocessed: the first of its two. Null where the answer is no such thing. */
export function reprocessedOf(answer: JsonValue): ReadonlySet<number> | null {
  const first = Array.isArray(answer) && answer.length === 2 ? answer[0] : null;
  const items: readonly JsonValue[] | null = isListValue(first) ? first.items : Array.isArray(first) ? first : null;
  if (items === null) return null;
  const ids = items.map((each) => Number(unwrapLong(each) ?? Number.NaN));
  return ids.every((id) => Number.isSafeInteger(id) && id > 0) ? new Set(ids) : null;
}

/** What a Reprocess answered as made, by type (outputByTypeID): the second of its two. Empty where there is none. */
export function madeOf(answer: JsonValue): ReadonlyMap<number, number> {
  const second = Array.isArray(answer) && answer.length === 2 ? answer[1] : null;
  const entries = second !== null && typeof second === "object" && !Array.isArray(second) ? (second as { entries?: unknown }).entries : null;
  const made = new Map<number, number>();
  for (const entry of Array.isArray(entries) ? entries as JsonValue[] : []) {
    if (!Array.isArray(entry)) continue;
    const typeID = Number(unwrapLong(entry[0] ?? null)), quantity = Number(unwrapLong(entry[1] ?? null));
    if (Number.isSafeInteger(typeID) && typeID > 0 && quantity > 0) made.set(typeID, (made.get(typeID) ?? 0) + quantity);
  }
  return made;
}

/**
 * Reprocesses the items, one call for each place they lie in (`places`: each item's place), the output the hangar
 * of where the pilot is docked, or what `output` gives for the first item of a place. The ship the pilot is in is refused before anything is asked, and an item of no
 * place known is asked of nobody. Answers, for each place asked, its outcome. Fails as a call fails.
 */
export async function reprocess(
  act: Ask,
  itemIDs: readonly number[],
  places: ReadonlyMap<number, number>,
  activeShipID: number | null,
  output: RefineryOutput | ((firstItemID: number) => RefineryOutput),
): Promise<readonly RefineryOutcome[]> {
  if (activeShipID !== null && itemIDs.includes(activeShipID)) {
    throw Object.assign(new Error("The ship you are flying cannot be reprocessed."), { code: "CannotReprocessActive" });
  }
  const byPlace = new Map<number, number[]>();
  for (const itemID of new Set(itemIDs)) {
    const place = places.get(itemID);
    if (place !== undefined) byPlace.set(place, [...(byPlace.get(place) ?? []), itemID]);
  }
  const outcomes: RefineryOutcome[] = [];
  for (const [place, asked] of byPlace) {
    const to = typeof output === "function" ? output(asked[0]!) : output;
    const answer = await act("reprocessingSvc", "Reprocess", [asked, place, to.ownerID, to.dockedAt, to.flagID ?? FLAG_HANGAR]);
    outcomes.push({ asked, said: reprocessedOf(answer), made: madeOf(answer) });
  }
  return outcomes;
}
