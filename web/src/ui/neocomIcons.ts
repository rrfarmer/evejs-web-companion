// THE NEOCOM'S GLYPHS (goal R74) — one icon per panel, as SVG path data.
//
// WHY ICONS AT ALL. The launcher rail was a column of text buttons, which is
// legible but costs ~11rem of permanent width and reads as a navigation menu.
// EVE's Neocom is a narrow strip of glyphs: it gives the desktop back its width,
// and — the part that actually matters in play — a shape is recognised faster
// than a word once it has been learnt, which is what a rail you hit hundreds of
// times a session needs.
//
// ⚠ AN ICON IS NEVER THE ONLY LABEL. Every button keeps the panel's real name as
// its accessible name and its tooltip, and the rail can be widened to show the
// names inline. A glyph is an accelerator for someone who already knows the app;
// it must never be the only way to find out what a button does.
//
// WHY HAND-AUTHORED RATHER THAN AN ICON PACK. A pack is a dependency, a build
// step and a licence for ~26 glyphs that each need to read at 20px against a
// dark panel. These are deliberately crude — two or three primitives each, all
// stroked, no fills — because at this size detail turns to mud, and because a
// set drawn to one rule looks like a set.
//
// Every path is authored in a 24x24 box and stroked by the component (round caps
// and joins), so a one-point "path" like `M12 12h.01` renders as a DOT. That
// trick is used for eyes, studs and indicator lights throughout.

import { allTabs, isFlightTool, isPluginTab, type CoreTabID, type TabID } from "./tabs.ts";

/** One glyph: the primitives to stroke, in a 24x24 box. */
export type NeocomGlyph = readonly string[];

/**
 * The glyph for every tab.
 *
 * ⚠ KEYED BY CoreTabID AND EXHAUSTIVE BY CONSTRUCTION. `Record<CoreTabID, …>` makes a
 * new tab a TYPE ERROR here rather than a button that silently renders an empty
 * box in the rail — which is exactly the failure a hand-maintained icon map
 * invites, and it is caught at compile time rather than by someone noticing a
 * gap in the strip.
 */
export const NEOCOM_GLYPHS: Readonly<Record<CoreTabID, NeocomGlyph>> = {
  provisioning: ["M12 3 4 18l8-3 8 3-8-15Z", "M8 21h8"],
  // --- in space ---
  flight: ["M12 3l7 17-7-4-7 4z"],
  mining: ["M3 3l7 7", "M11 12l4-3 6 2-1 7-7 1z"],
  reprocessing: ["M4 6h10l-3-3", "M20 18H10l3 3", "M14 6l-3 3", "M10 18l3-3"],
  insurance: ["M12 3l7 3v6c0 4-4 7-7 9-3-2-7-5-7-9V6z", "m9 12 2 2 4-4"],
  repairShop: ["M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z", "M8 12h8m-4-4v8"],
  securityOffice: ["M12 3l7 3v6c0 4-4 7-7 9-3-2-7-5-7-9V6z", "M12 8v8m-4-4h8"],
  characterRecustomization: ["M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z", "M5 20c0-4 3-7 7-7s7 3 7 7"],
  lpStore: ["M12 3l2.6 5.3 5.9.9-4.2 4.1 1 5.8-5.3-2.7-5.3 2.7 1-5.8-4.2-4.1 5.9-.9z"],
  // Drones: three small craft flying out from a hull, in a wedge.
  drones: ["M12 4l3 4-3 2-3-2z", "M5 13l2.5 3.5L5 19", "M19 13l-2.5 3.5L19 19"],
  // Shots fired: a burst leaving a muzzle. Not a target and not a weapon — the
  // combat LOG is about hits landing, which is what the impact marks are.
  shots: ["M3 12h7", "M13 7l3 5-3 5", "M18 5l2 2", "M18 19l2-2", "M20 12h1"],
  // Equipment: three fitted slots with a power line running through them. Not
  // the Fitting glyph — this window reads and powers gear, it never refits.
  equipment: ["M4 7h16", "M4 12h16", "M4 17h16", "M8 4v16", "M16 4v16"],
  scanner: ["M21 12a9 9 0 1 1-9-9", "M12 12l7-3", "M12 12h.01"],
  miningScan: ["M3 15l6-8 6 8-6 5z", "M13 7a7 7 0 0 1 8 6", "M15 3a11 11 0 0 1 8 7"],
  moonScan: ["M20 16a9 9 0 1 1-12-12 9 9 0 0 0 12 12Z", "M14 5h7m-3.5-3.5v7"],
  miningLedger: ["M5 3h14v18H5z", "M8 16v-3m4 3V9m4 7v-5"],
  moonMining: ["M20 15a8 8 0 1 1-11-11 8 8 0 0 0 11 11Z"],
  autoMoonMiner: ["M20 15a8 8 0 1 1-11-11 8 8 0 0 0 11 11Z"],
  moonMaterialBay: ["M4 14v5h16v-5M12 4v10m-4-4 4 4 4-4"],
  metenoxTransfer: ["M4 12h15m-5-5 5 5-5 5"],
  metenoxFuel: ["M5 4h11v16H5z", "M7 7h7v5H7z"],
  structureBrowser: ["M12 3l8 5v8l-8 5-8-5V8z", "M4 8l8 5 8-5M12 13v8"],
  accessGroups: ["M5 4h14v16H5z", "M8 9l1 1 2-2m-3 6 1 1 2-2M13 9h3m-3 5h3"],
  help: ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", "M9.5 9a2.5 2.5 0 1 1 4.2 1.8c-1 .9-1.7 1.2-1.7 2.7m0 3h.01"],
  auraGuidance: ["M3 4h18v13h-8l-5 4v-4H3z", "M7 9h10m-10 4h7"],
  newEdenStore: ["M4 8h16v13H4z", "M8 9V6a4 4 0 0 1 8 0v3"],
  projectDiscovery: ["M9 3h6m-5 0v7l-5 8a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-8V3", "M8 15h8"],
  pvpFilamentEvents: ["M4 4h6l10 10-6 6L4 10zM13 7l3-3h4v4l-3 3", "m6 16 2 2-4 2z"],
  omegaUpsell: ["M4 19h5v-2a6 6 0 1 1 6 0v2h5"],
  plexCheckout: ["M12 3l8 5v8l-8 5-8-5V8z", "M8 12h8M12 8v8"],

  // --- docked ---
  fitting: ["M12 3l6 6v9H6V9z", "M9 12h.01M15 12h.01M12 16h.01"],
  travel: ["M4 20l6-7 3 3 7-9", "M20 7h-4M20 7v4"],

  // --- automation ---
  bots: ["M7 8h10v9H7z", "M12 5v3", "M10 12h.01M14 12h.01"],
  botBuilder: ["M4 5h7v5H4z", "M13 5h7v5h-7z", "M8 14h8v5H8z"],
  // A shelf of saved bots: the frame is the library, the two ragged lines are
  // rows in it. Deliberately NOT a bot head — that is `bots`, the built-in
  // launchers; this panel is the catalogue and the roster.
  botManager: ["M4 5h16v14H4z", "M8 10h8M8 14h5"],
  // The plugins window: a plug, two pins into a socket.
  pluginManager: ["M9 3v5M15 3v5", "M6 8h12v4a6 6 0 0 1-12 0z", "M12 18v3"],

  // --- goods and money ---
  inventory: ["M4 8l8-4 8 4v8l-8 4-8-4z", "M4 8l8 4 8-4M12 12v8"],
  market: ["M12 4v16", "M6 8h12", "M6 8l-2 5h4zM18 8l-2 5h4z"],
  marketOrders: ["M5 4h14v16H5z", "M8 8h8M8 12h8M8 16h5"],
  industry: ["M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8", "M12 2v3M12 19v3M2 12h3M19 12h3"],
  academyShips: ["M12 3 3 20l9-3 9 3z", "M12 3v14"],
  shipTree: ["M4 12h6l4-6h6m-10 6 4 6h6", "M2 12h2m16-6h2m-2 12h2"],
  contracts: ["M6 3h8l4 4v14H6z", "M14 3v4h4", "M9 13h6M9 17h6"],
  createContract: ["M6 3h8l4 4v14H6z", "M14 3v4h4", "M12 11v8M8 15h8"],
  multiContractsWnd: ["M6 4h12v15H6z", "M3 7v15h12", "M9 9h6m-6 4h6"],
  jobBoard: ["M4 7h16v12H4z", "M9 7V4h6v3", "M4 12h16"],
  journal: ["M6 4h13v16H6z", "M9 4v16", "M12 8h4", "M12 12h4"],
  mercenaryDens: ["M3 12l9-7 9 7-9 7z", "M9 12h6"],
  paintTool: ["M5 19l4-1 10-10-3-3L6 15z", "M14 6l3 3"],
  shipSkinr: ["M5 19l4-1 10-10-3-3L6 15z", "M14 6l3 3"],
  hyperNet: ["M12 3l9 9-9 9-9-9z", "M7 12h10M12 7v10"],
  locationSearch: ["M10 4a6 6 0 1 0 0 12a6 6 0 1 0 0-12", "M15 15l5 5"],
  searchResults: ["M10 4a6 6 0 1 0 0 12a6 6 0 1 0 0-12", "M15 15l5 5"],
  achievements: ["M8 4h8v5a4 4 0 0 1-8 0z", "M8 6H5v2a3 3 0 0 0 3 3M16 6h3v2a3 3 0 0 1-3 3M12 13v5m-4 2h8"],
  assets: ["M4 14h7v6H4z", "M13 14h7v6h-7z", "M8.5 7h7v6h-7z"],
  wallet: ["M4 7h16v11H4z", "M4 7l12-3v3", "M17 13h.01"],
  corpWallet: ["M6 9h12v3H6z", "M6 14h12v4H6z", "M8 6h8"],
  redeem: ["M4 9h16v4H4z", "M6 13h12v7H6z", "M12 9v11", "M12 9c-2-4-6-4-5-1M12 9c2-4 6-4 5-1"],
  loginRewards: ["M4 6h16v14H4z", "M4 10h16", "M8 4v4M16 4v4", "M9 15l2 2 4-4"],

  // --- career ---
  agents: ["M11 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6", "M6 21a5 5 0 0 1 10 0", "M16 3h5v4h-5z"],
  finder: ["M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14", "M16.5 16.5L21 21"],
  theatersOfWar: ["M12 3l7 3v5c0 4-2.5 7.5-7 10-4.5-2.5-7-6-7-10V6z", "M8 15l8-7", "M12 8l4 4"],
  skills: ["M5 20v-4M10 20v-8M15 20v-12M20 20v-16"],
  planets: ["M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12", "M3 14c6 3.5 12 3.5 18 0"],
  // Planetary Industry: a small world over a row of three, the whole roster's
  // colonies rather than one planet.
  // A building: the corporation.
  corporation: ["M4 21V9l8-5 8 5v12z", "M9 21v-6h6v6", "M8 11h2M14 11h2"],
  characterSheet: ["M5 3h14v18H5z", "M12 8a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5", "M8 18a4 4 0 0 1 8 0"],

  // --- people ---
  fleet: ["M12 3l4 8-4-2-4 2z", "M6 13l3 7-3-1.5-3 1.5z", "M18 13l3 7-3-1.5-3 1.5z"],
  fleetComposition: ["M12 3l4 8-4-2-4 2z", "M6 13l3 7-3-1.5-3 1.5z", "M18 13l3 7-3-1.5-3 1.5z"],
  fleetBroadcastSettings: ["M5 6h14M5 12h14M5 18h14", "M9 4v4M15 10v4M11 16v4"],
  fleetAdvertEditor: ["M5 4h14v16H5z", "M8 8h8M8 12h8M8 16h4"],
  fleetJoinRequests: ["M5 4h14v16H5z", "M8 9h8M8 13h8M8 17h4"],
  fleetSetupSave: ["M5 4h12l2 2v14H5z", "M8 4v6h7V4M8 20v-6h8v6"],
  fleetSetupList: ["M5 4h14v16H5z", "M8 8h8M8 12h8M8 16h5"],
  // Watch List: an eye, the members watched.
  watchlist: ["M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z", "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6"],
  mail: ["M4 6h16v12H4z", "M4 7.5l8 6 8-6"],
  // Contacts: two heads, the address book's people.
  contacts: ["M9 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6", "M3 19a6 6 0 0 1 12 0", "M16 6a2.5 2.5 0 1 1 0 5", "M17 14a5 5 0 0 1 4 5"],
  // Locations: a pin, the bookmarks' places.
  locations: ["M12 21s-6-5.5-6-10a6 6 0 0 1 12 0c0 4.5-6 10-6 10z", "M12 8.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4"],
  chat: ["M4 5h16v10H9l-5 4z"],
  channels: ["M3 4h14v10H8l-5 4z", "M19 8h2v10h-5l-3 3v-3h-2"],
  activity: ["M6 17h12l-1.5-2v-4a4.5 4.5 0 0 0-9 0v4z", "M10 20h4"],

  // --- the app itself ---
  settings: ["M5 7h14M5 12h14M5 17h14", "M9 7h.01M15 12h.01M11 17h.01"],
  memberDetails: ["M5 3h14v18H5z", "M12 8a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5", "M8 18a4 4 0 0 1 8 0"],
  medalDesigner: ["M8 3h8l-1 8-3 4-3-4z", "M9 15l-2 6 5-2 5 2-2-6"],
  // The route window, contextual too: a list of places and an arrow along it.
  routeWindow: ["M4 6h10M4 12h10M4 18h6", "M19 5v14", "M16 16l3 3 3-3"],
  // The mission tracker: a list with a tick against its first line.
  missionTracker: ["M4 7l2 2 4-4", "M13 7h7M4 13h16M4 18h12"],
  log: ["M5 4h14v16H5z", "M8 9h8M8 13h8M8 17h5"],
  notepad: ["M6 3h9l3 3v15H6z", "M9 9h6M9 13h6M9 17h4"],
  calculator: ["M5 3h14v18H5z", "M8 7h8M8 12h2m4 0h2M8 16h2m4 0h2"],
  pointerWindow: ["M4 4h16v16H4z", "m8 16 4-8 4 8m-6-3h4"],
  fittingManagement: ["M5 4h14v16H5z", "M8 8h8M8 12h8M8 16h5"],
  calendar: ["M4 5h16v15H4z", "M4 9h16", "M8 3v4M16 3v4"],
  // The compare tool: two columns side by side, a line between them.
  compare: ["M4 6h6v13H4z", "M14 6h6v13h-6z", "M12 3v18"],
};

// A plugin tab that registered no glyph still gets a box, never an empty button.
const PLUGIN_FALLBACK_GLYPH: NeocomGlyph = ["M5 5h14v14H5z", "M12 9v6M9 12h6"];

/**
 * The glyph for a tab: core's from the table, a plugin's from what it
 * registered (tabs.ts `registerTab`).
 */
export function neocomGlyph(id: TabID): NeocomGlyph {
  if (id === "capitalNavigation") return NEOCOM_GLYPHS.routeWindow;
  if (id === "shipConfig") return NEOCOM_GLYPHS.fitting;
  if (isFlightTool(id)) return id === "systemLocations" ? NEOCOM_GLYPHS.locations : NEOCOM_GLYPHS.log;
  if (!isPluginTab(id)) return NEOCOM_GLYPHS[id];
  return allTabs().find((tab) => tab.id === id)?.glyph ?? PLUGIN_FALLBACK_GLYPH;
}

/**
 * The initials shown on the portrait tile when there is no picture to show —
 * and there never is: nothing in this client, the BFF or the gateway serves a
 * character portrait, so the tile is the ONLY state, not a fallback for a
 * missing one. It is styled as a deliberate plate for that reason.
 *
 * Up to two initials from the character's name, so "Rada Farmer" reads "RF" and
 * a single-word name reads its first letter. Empty for an empty name rather
 * than a placeholder glyph that would imply a pilot we do not have.
 */
export function portraitInitials(name: string | null | undefined): string {
  if (typeof name !== "string") {
    return "";
  }
  const words = name.trim().split(/\s+/).filter((word) => word.length > 0);
  if (words.length === 0) {
    return "";
  }
  const first = words[0]?.[0] ?? "";
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}

/**
 * EVE time — UTC, `HH:MM`, the clock every player in the game reads to agree on
 * when something happens.
 *
 * ⚠ UTC, NOT LOCAL, AND THAT IS THE ENTIRE POINT. A local clock in this corner
 * would be worse than no clock: it looks exactly like the one thing a player
 * expects (EVE time) while quietly reporting something else, and fleet times are
 * always quoted in EVE time. The offset is taken from the Date itself rather
 * than by subtracting a guess.
 */
export function eveClock(now: Date): string {
  const hours = String(now.getUTCHours()).padStart(2, "0");
  const minutes = String(now.getUTCMinutes()).padStart(2, "0");
  return `${hours}:${minutes}`;
}

/**
 * A wallet balance shortened to fit a rail about three characters wide.
 *
 * ⚠ IT IS SHORTENED, SO IT MUST NEVER READ AS EXACT. The Wallet panel is where
 * the real figure lives; this is a glance, and the button's accessible name
 * carries the full amount so nothing is lost to someone who needs it.
 *
 * The client's own short amount (contractutils.FmtISKWithDescription, justDesc):
 * from ten thousand up, the amount in thousands, millions, billions or
 * trillions, CUT (not rounded) to two decimals and shown with both
 * (`decimalPlaces=2`, `useGrouping`); below that, the whole amount. So
 * 9,999,207,418 is 9.99B, never 10.0B, and the hangar's cards say the same
 * (app/hangar.ts formatIskCompact). The client writes the word ("Billion");
 * the rail has room for its letter.
 *
 * Works on the DECIMAL STRING, never through Number: an ISK balance routinely
 * exceeds 2^53, and a wallet that silently rounded at the top end would be
 * wrong precisely for the players who care most.
 */
export function shortIsk(value: string | null | undefined): string {
  if (typeof value !== "string") {
    return "—";
  }
  const match = /^(-?)(\d+)(?:\.\d+)?$/.exec(value.trim());
  if (!match) {
    return "—";
  }
  const sign = match[1] ?? "";
  const digits = BigInt(match[2] ?? "0").toString();
  const units = [
    { power: 12, from: 13, suffix: "T" },
    { power: 9, from: 10, suffix: "B" },
    { power: 6, from: 7, suffix: "M" },
    { power: 3, from: 5, suffix: "K" },
  ];
  for (const { power, from, suffix } of units) {
    if (digits.length >= from) {
      const whole = BigInt(digits.slice(0, digits.length - power)).toLocaleString("en-US");
      const cents = digits.slice(digits.length - power, digits.length - power + 2);
      return `${sign}${whole}.${cents}${suffix}`;
    }
  }
  return `${sign}${BigInt(digits).toLocaleString("en-US")}`;
}
