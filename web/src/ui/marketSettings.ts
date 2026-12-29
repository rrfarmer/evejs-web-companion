// The market windows' settings of the pilot's account (the client's settings.user.ui), kept in the browser: what the lists
// leave out, the ticker, how the window is divided. A change is counted, so that the windows that show a setting read it
// again.

import { createSignal, readonlySignal } from "../store/signals.ts";

const changes = createSignal(0);
/** Counts the settings changed while the page is open. */
export const marketSettingsChanged = readonlySignal(changes);

const keyOf = (accountID: number | null | undefined, key: string): string => `companion.user.${accountID ?? 0}.market.${key}`;

/** A setting as kept, of the same kind as `own`, which stands where nothing is kept. */
export function marketSetting<T extends string | number | boolean>(accountID: number | null | undefined, key: string, own: T): T {
  let kept: string | null = null;
  try { kept = globalThis.localStorage?.getItem(keyOf(accountID, key)) ?? null; } catch { /* nothing kept */ }
  if (kept === null) return own;
  if (typeof own === "boolean") return (kept === "1") as T;
  if (typeof own === "number") return (kept !== "" && Number.isFinite(Number(kept)) ? Number(kept) : own) as T;
  return kept as T;
}

export function keepMarketSetting(accountID: number | null | undefined, key: string, value: string | number | boolean | null): void {
  try {
    if (value === null) globalThis.localStorage?.removeItem(keyOf(accountID, key));
    else globalThis.localStorage?.setItem(keyOf(accountID, key), typeof value === "boolean" ? (value ? "1" : "0") : String(value));
  } catch { /* lasts the window */ }
  changes.update((count) => count + 1);
}
