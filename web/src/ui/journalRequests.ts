// The Journal asked for from elsewhere: the incursion info panel's title link
// (localsvc:method=ShowIncursionTab&constellationID=...&open=1, journal.ShowIncursionTab). PlayApp opens the window; the
// Journal takes the request and shows the incursions' global report.

import { createSignal, readonlySignal, type ReadableSignal } from "../store/signals.ts";

export interface JournalRequest { readonly n: number; readonly view: "incursionReport" }
const request = createSignal<JournalRequest | null>(null);
let serial = 0;
export const journalRequests: ReadableSignal<JournalRequest | null> = readonlySignal(request);

/** journal.ShowIncursionTab(open=1): the Journal opened on its incursions' global report. */
export function openIncursionReport(): void {
  request.set({ n: ++serial, view: "incursionReport" });
}

/** The Journal has taken the request. */
export function serveJournalRequest(n: number): void {
  if (request.get()?.n === n) request.set(null);
}
