import { siteKinds, type SiteKind } from "./sensorSites.ts";

const overlay = "companion-play-sensorSuiteEnabled";
const filter = "companion.ui.sensorSite.";
type SettingsStore = Pick<Storage, "getItem" | "setItem">;
function localSettings(): SettingsStore | null {
  try { return localStorage; } catch { return null; }
}

/** The overlay and its site filters are character settings. Showing the compass is a separate HUD option. */
export function sensorPreferences(characterID?: number, storage: SettingsStore | null = localSettings()) {
  const scoped = (key: string) => characterID ? key + "." + characterID : key;
  const read = (key: string) => {
    // Read the older profile-wide preference until this pilot changes it.
    try { return storage?.getItem(scoped(key)) ?? storage?.getItem(key); } catch { return null; }
  };
  let enabled = read(overlay) !== "false";
  const hidden = new Set<SiteKind>(siteKinds.filter(kind => read(filter + kind) === "0"));
  const listeners = new Set<() => void>();
  function changed(key: string, value: string) {
    try { storage?.setItem(scoped(key), value); } catch { /* The current flight still has its settings. */ }
    for (const update of listeners) update();
  }
  return {
    get enabled() { return enabled; },
    toggleOverlay() {
      enabled = !enabled;
      changed(overlay, String(enabled));
    },
    includes: (kind: SiteKind) => !hidden.has(kind),
    toggle(kind: SiteKind) {
      if (!hidden.delete(kind)) hidden.add(kind);
      changed(filter + kind, hidden.has(kind) ? "0" : "1");
    },
    subscribe(update: () => void) {
      listeners.add(update);
      return () => { listeners.delete(update); };
    },
  };
}

export type SensorPreferences = ReturnType<typeof sensorPreferences>;
