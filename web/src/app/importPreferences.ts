// Browser preferences belong to the companion, regardless of the local world's implementation.
// Only move settings owned by this application. Plug-in data and other same-origin keys stay put.
const legacyGroups = new Set(`
  abyss autopilot autopilot_waypoints bookmarkExpiryByFolder bookmarkFolderAndSubfolder
  bookmarkSubfolderDefaultFolder BrowserHullSettings BrowserModuleSettings char character
  compare_onlyShowDifferent contacts contracts corpMembersOnline corporationApplications
  fitting fitting_rigCB fleet fwWarzoneMap hypernet jobBoard lastHullFilterString locations
  mail market miningScanSortGroupsBy mobile notifications paintLibraryPanel_showNames
  paintTool_selectedStructure play prefs probescanning quickbar search
  ship_restrictions_hide_restricted_ships ship_restrictions_show_unlocked_ships_only
  skillEditorCatalogueCombo skillPlanCareerPathID SkillPlanContentsHideTrained skillPlansPanel
  skillsTopPanel starMap suppress ui unseenInventoryItems useFittingNameForShips user viewedWrecks
`.trim().split(/\s+/));
const legacyPanels = /^evejs-(?:play-(?:window|window-flags|subwin|customCmds|overview[\w-]*|sensorSuiteEnabled)|desktop-window-flags|hypernet-(?:confirm|winners)|preview-skins|skin-material-info)(?::|$)/;
const legacyWeb = /^evejs-web-(?:character|desktop|flying-distances|global-windows?|hangar-prefs|known-accounts|known-characters|online-pilots|sound|transport|user-ui)(?::|$)/;

function preference(key: string) {
  if (key.startsWith("evejs.") && legacyGroups.has(key.split(/[.:]/, 2)[1] ?? "")) return "companion" + key.slice(5);
  if (legacyPanels.test(key)) return "companion" + key.slice(5);
  if (legacyWeb.test(key) || key.startsWith("evejs-web:overview-")) return "companion" + key.slice(9);
  return null;
}

type BrowserStore = Pick<Storage, "length" | "key" | "getItem" | "setItem" | "removeItem">;
const marker = "companion.preferencesImported.v1";

function move(store: BrowserStore, from: string, to: string) {
  const value = store.getItem(from);
  if (value === null || store.getItem(to) !== null) return;
  store.setItem(to, value);
  if (store.getItem(to) === value && store.getItem(from) === value) store.removeItem(from);
}

/** Run before modules read their settings, including the first shortcut and login lookups.
 * Snapshot the names before moving them. A quota error can be retried on the next load. */
export function importPreferences(store: BrowserStore) {
  if (store.getItem(marker) === "1") return;
  const keys = Array.from({ length: store.length }, (_, i) => store.key(i));
  for (const key of keys) {
    if (!key) continue;
    const next = preference(key);
    if (next) move(store, key, next);
  }
  store.setItem(marker, "1");
}

/** Tab credentials never go through localStorage or into the settings migration. */
export function importTabSession(tab: BrowserStore) {
  for (const suffix of ["session", "account_tokens"]) {
    const old = "evejs_web_poc_" + suffix;
    const current = "companion_" + suffix;
    if (tab.getItem(current) !== null) tab.removeItem(old);
    else move(tab, old, current);
  }
}

if (typeof window !== "undefined") {
  try { importPreferences(window.localStorage); } catch { /* Storage may be restricted. */ }
  try { importTabSession(window.sessionStorage); } catch { /* The session can still run in memory. */ }
}
