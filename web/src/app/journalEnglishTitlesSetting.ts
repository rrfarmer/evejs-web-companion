import { createSignal, readonlySignal } from "../store/signals.ts";

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function makeSetting(accountID: number, storage: StorageLike | null) {
  const key = `companion.user.${accountID}.AgentMissionsInEnglish`;
  let initial = false;
  try { initial = storage?.getItem(key) === "1"; } catch { /* Use the default. */ }
  const value = createSignal(initial);
  return {
    value: readonlySignal(value),
    set(next: boolean): void {
      value.set(next);
      try { storage?.setItem(key, next ? "1" : "0"); } catch { /* Keep the live choice. */ }
    },
  };
}

const persisted = new WeakMap<StorageLike, Map<number, ReturnType<typeof makeSetting>>>();
const volatile = new Map<number, ReturnType<typeof makeSetting>>();

export function journalEnglishTitlesSetting(accountID: number | null, storage: StorageLike | null) {
  let settings = storage === null ? volatile : persisted.get(storage);
  if (!settings) {
    settings = new Map();
    persisted.set(storage!, settings);
  }
  const id = accountID ?? 0;
  let preference = settings.get(id);
  if (!preference) {
    preference = makeSetting(id, storage);
    settings.set(id, preference);
  }
  return preference;
}
