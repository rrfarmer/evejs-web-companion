// The Neocom: the client's bar down the left edge, its default buttons in the client's order
// (neocomConst.RAWDATA_NEOCOMDEFAULT) with the client's own window icons, the EVE menu at the top and the
// EVE-time clock at the bottom. A button opens its window where the play page has one, and says so where not yet.

import { clientTexture } from "./window.ts";
import { CHAT_POINTERS, neocomPointerName } from "./uiPointer.ts";
import { shortcutOf } from "./shortcutKeys.ts";
import { hideLabelShortcutTooltip, showLabelShortcutTooltip, tooltipDue, showSkillTrainingTooltip, type SkillTrainingTip, type TooltipValue } from "./labelShortcutTooltip.ts";
import { playUiEvent } from "./uiAudio.ts";
import { ContextMenu, type ContextEntry } from "./contextMenu.ts";
import { WalletBalancePopup, type WalletBalanceUpdate } from "./walletBalancePopup.ts";
import type { SkillsState } from "../store/types.ts";
import type { JobBoardMode } from "../bridge/jobBoardMode.ts";

/**
 * ButtonSkills' state: the level in training's progress (SkillController.GetTrainingProgressForCurrLevel - the points
 * made in the level over the level's points), or not training. null while the queue is not known.
 */
export type NeocomSkillState = { training: true; progress: number } | { training: false } | null;

/** The skill queue's head as ButtonSkills reads it (skillqueue.GetActiveSkillTypeID), at the browser time `now`. */
export function neocomSkillState(sk: SkillsState, now = Date.now()): NeocomSkillState {
  const q = sk.queue;
  if (!q) return null;
  const head = q.active ? q.entries[0] : undefined;
  if (!head || head.startTimeMs === null || head.endTimeMs === null) return { training: false };
  const at = now + sk.clockOffsetMs;
  if (at >= head.endTimeMs) return { training: true, progress: 1 };
  const row = sk.skills?.find((r) => r.typeID === head.typeID);
  const floor = head.toLevel > 1 ? (row?.levelSkillPoints[head.toLevel - 2] ?? 0) : 0;
  const ceiling = head.destinationSP;
  // the points made: from the level's start points at the queue's rate (time-scaled where no rate came)
  const span = head.endTimeMs - head.startTimeMs;
  const sp = head.skillPointsPerMinute > 0
    ? head.startSP + head.skillPointsPerMinute * Math.max(0, at - head.startTimeMs) / 60000
    : head.startSP + (ceiling - head.startSP) * (span > 0 ? Math.max(0, at - head.startTimeMs) / span : 0);
  const progress = ceiling > floor ? Math.max(0, Math.min(1, (Math.min(sp, ceiling) - floor) / (ceiling - floor))) : 0;
  return { training: true, progress };
}

/**
 * BaseNeocomButton.LoadTooltipPanel: a button with a command (btnData.cmdName) AddCommandTooltip - the command's name
 * bold beside its shortcut, its detailed description under them (wrapWidth 200, secondary) -, one without it its
 * label (AddLabelMedium); GetTooltipPointer POINT_LEFT_2, the panel to the button's right. Read from the live client
 * (gridcheck: neocom mainBtnDataRoot / charSheetBtnDataRoot children, commandMap.GetCommandByName): name, description.
 */
const NEOCOM_TOOLTIPS: Readonly<Record<string, { cmd: string | null; name: string; description: string }>> = {
  achievements: { cmd: "OpenAchievementsWindow", name: "Achievements", description: "View your achievements, claim rewards, and discover what else there is to accomplish." },
  agency: { cmd: "OpenAgencyNew", name: "The Agency", description: "Find activities to suit your interests" },
  jobboard: { cmd: "OpenJobBoardWindow", name: "Opportunities", description: "Discover new opportunities and track your ongoing activities" },
  journal: { cmd: "OpenJournal", name: "Journal", description: "Read mission information" },
  // ButtonEveMenu.LoadTooltipPanel: AddCommandTooltip(OpenEveMenu) - none while its panel is open (native-neocom-tooltips-14577b)
  eveMenu: { cmd: "OpenEveMenu", name: "Neocom Menu", description: "Access more Neocom options or add shortcuts to them" },
  mail: { cmd: "OpenMail", name: "Mail", description: "Send and receive mail" },
  inventory: { cmd: "OpenInventory", name: "Inventory", description: "Access your cargo hold, hangars, and other local inventories" },
  assets: { cmd: "OpenAssets", name: "Personal Assets", description: "Locate your personal assets across New Eden" },
  wallet: { cmd: "OpenWallet", name: "Wallet", description: "" },
  market: { cmd: "OpenMarket", name: "Regional Market", description: "Visit the regional market to buy and sell assets" },
  shipTree: { cmd: "CmdToggleShipTree", name: "Ship Tree", description: "Browse each faction's ships using the Ship Tree" },
  fitting: { cmd: "OpenFitting", name: "Fitting", description: "Fit your ship or structure with different equipment, or personalize its appearance" },
  map: { cmd: "CmdToggleMap", name: "Map", description: "View star and solar system maps in many information modes" },
  projectDiscovery: { cmd: "ToggleProjectDiscovery", name: "Project Discovery", description: "CONCORD research project" },
  charactersheet: { cmd: "OpenCharactersheet", name: "Character Sheet", description: "Manage your Augmentations, Clones, Pilot's Services, Standings and more" },
  // ButtonChat.LoadTooltipPanel: AddCommandTooltip(OpenChannels) - UI/Neocom/ChatChannelsBtn, Tooltips/Neocom/ChatChannels_description (g241)
  log: { cmd: "OpenLog", name: "Log and Messages", description: "" },
  // ButtonReward (loginRewards): OpenLoginRewardWindow, Daily Login Campaigns (the live client, gridcheck g291 / g292)
  loginRewards: { cmd: "OpenLoginRewardWindow", name: "Daily Login Campaigns", description: "Log in daily during active campaigns to receive your rewards" },
  channels: { cmd: "OpenChannels", name: "Chat Channels", description: "Browse available chat channels or create your own channel" },
  // the EVE menu's Calendar (groupSocial): OpenCalendar, no description, no shortcut (the live client, g297)
  calendar: { cmd: "OpenCalendar", name: "Calendar", description: "" },
};
/** tooltipHandler: a panel after the generic delay, the renew time (a fifth) while one shows or just closed. */
type NeocomTipDetails = () => Promise<readonly TooltipValue[]>;
let tipRequest = 0;

function neocomTipOn(el: HTMLElement, id: string, blinkHint = "", details: NeocomTipDetails | null = null): void {
  const t = NEOCOM_TOOLTIPS[id];
  if (!t) return;
  const request = ++tipRequest;
  // BaseNeocomButton.LoadTooltipPanel: a blink hint (btnData.GetBlinkHint) under the command, AddLabelMedium width 200 in
  // THEME_ALERT
  const hint = blinkHint ? blinkHint.split("\n").map((text) => ({ text, color: "rgb(243, 144, 88)" })) : [];
  tooltipDue(el, () => {
    // ButtonReward.LoadTooltipPanel: its description AddLabelMedium (wrapWidth 200) in (0.6, 0.6, 0.6, 1), not the
    // command tooltip's secondary colour
    const desc = t.description ? [id === "loginRewards" ? { text: t.description, color: "rgb(153, 153, 153)" } : t.description] : [];
    const show = (rows: readonly TooltipValue[]) => {
      if (request !== tipRequest || !el.isConnected) return;
      if (t.cmd) showLabelShortcutTooltip(el, t.name, shortcutOf(t.cmd), [...desc, ...rows, ...hint], "left");
      else showLabelShortcutTooltip(el, "", "", [t.name, ...rows, ...hint], "left", true);
    };
    if (details) void details().then(show, () => show([]));
    else show([]);
  });
}
function neocomTipOff(): void {
  tipRequest++;
  hideLabelShortcutTooltip();
}

export interface NeocomButton { id: string; label: string; icon: string }
interface NeocomWindow {
  id: string;
  label?: string;
  minimized: boolean;
  click(): void;
  toggle(): void;
  close(): void;
}
interface TemporaryWindowGroup {
  label: string;
  icon: string;
  windows: readonly NeocomWindow[];
}
export interface ChatRailEntry { channel: string; label: string; select: () => void }

const icon = (name: string) => clientTexture(`res:/UI/Texture/WindowIcons/${name}.png`);

// RAWDATA_NEOCOMDEFAULT puts Achievements first (BTNTYPE_ACHIEVEMENTS, type 25).
export const NEOCOM_DEFAULT: readonly NeocomButton[] = [
  { id: "achievements", label: "Achievements", icon: icon("achievements") },
  { id: "agency", label: "Agency", icon: icon("agentfinder") },
  { id: "jobboard", label: "Opportunities", icon: icon("opportunities") },
  { id: "mail", label: "EVE Mail", icon: icon("evemail") },
  { id: "inventory", label: "Inventory", icon: icon("items") },
  { id: "assets", label: "Assets", icon: icon("assets") },
  { id: "wallet", label: "Wallet", icon: icon("wallet") },
  { id: "market", label: "Regional Market", icon: icon("market") },
  // the Ship Tree ButtonWindow between Market and Fitting (CmdToggleShipTree, ISIS.png; the live client, gridcheck g267)
  { id: "shipTree", label: "Ship Tree", icon: icon("isis") },
  { id: "fitting", label: "Fitting", icon: icon("fitting") },
  { id: "map", label: "Map", icon: icon("map") },
  { id: "projectDiscovery", label: "Project Discovery", icon: icon("projectdiscovery") },
  { id: "help", label: "EVE Help", icon: icon("help") },
  // ButtonChat's chatchannel.png, then the Log and Messages ButtonWindow (LoggerWindow, OpenLog, log.png) - the live
  // client, gridcheck g250 / g251
  { id: "chat", label: "Chat", icon: icon("chatchannel") },
  { id: "log", label: "Log and Messages", icon: icon("log") },
];

/**
 * The EVE menu (neocomRawData.GetEveMenuRawData, neocomConst's RAWDATA_EVEMENU_GROUP_*, btnDataRaw's labels and
 * icons): its groups in the client's order, each with the commands it holds; a command the play page has a window
 * for carries that window's id, the rest are listed and say they are not there yet. Read natively with the Neocom created
 * (docked-eve-menu.py, 14548): Industry is industry, planetary industry, my mercenary dens, mining ledger - no mining
 * scan results; Ship fitting, ship tree, fitting management; Utilities notepad, compare tool, log and messages,
 * structure browser, calculator, pointer window.
 */
export interface EveMenuGroup { label: string; icon: string; items: readonly { id: string | null; label: string; icon: string }[] }
/** The EVE menu group's btnData id (neocomRawData: groupActivities, groupFinance ... groupParagonServices, groupUtilities). */
export const eveMenuGroupID = (g: EveMenuGroup): string => `group${g.label.replace(/\s+/g, "")}`;
export const EVE_MENU: readonly EveMenuGroup[] = [
  { label: "Activities", icon: icon("directoryActivities"), items: [
    { id: "jobboard", label: "Opportunities", icon: icon("opportunities") },
    { id: "agency", label: "The Agency", icon: icon("theAgency") },
    { id: "map", label: "Map", icon: icon("map") },
    { id: "journal", label: "Journal", icon: icon("journal") },
    { id: "projectDiscovery", label: "Project Discovery", icon: icon("projectdiscovery") },
    { id: "theatersOfWar", label: "Theaters of War", icon: clientTexture("res:/UI/Texture/eveicon/product_icons/theaters_of_war_product_64px.png") },
    { id: "bountyOffice", label: "Bounty Office", icon: icon("bountyoffice") },
    { id: "pvpFilamentEvents", label: "The Proving Grounds", icon: icon("provingGrounds") },
  ] },
  { label: "Finance", icon: icon("directoryMarket"), items: [
    { id: "market", label: "Regional Market", icon: icon("market") },
    { id: "marketorders", label: "Market Orders", icon: icon("marketOrders") },
    { id: "wallet", label: "Wallet", icon: icon("wallet") },
    { id: "contracts", label: "Contracts", icon: icon("contracts") },
    { id: "multibuy", label: "Multibuy", icon: clientTexture("res:/UI/Texture/classes/MultiSell/multiBuy.png") },
    { id: "hyperNet", label: "HyperNet Relay", icon: clientTexture("res:/UI/Texture/WindowIcons/hypernet.png") },
  ] },
  { label: "Industry", icon: icon("directoryIndustry"), items: [
    { id: "industry", label: "Industry", icon: icon("industry") },
    { id: "planets", label: "Planetary Industry", icon: icon("planets") },
    { id: "mercenaryDens", label: "My Mercenary Dens", icon: clientTexture("res:/UI/Texture/eveicon/product_icons/mercenary_den_product_icon_64px.png") },
    { id: "miningLedger", label: "Mining Ledger", icon: icon("miningLedger") },
  ] },
  { label: "Inventory", icon: icon("directoryInventory"), items: [
    { id: "inventory", label: "Inventory", icon: icon("items") },
    { id: "assets", label: "Personal Assets", icon: icon("assets") },
  ] },
  { label: "Personal", icon: icon("directoryPersonal"), items: [
    { id: "charactersheet", label: "Character Sheet", icon: icon("charactersheet") },
    { id: "locations", label: "Locations", icon: icon("locations") },
  ] },
  { label: "Ship", icon: icon("directoryShip"), items: [
    { id: "fitting", label: "Fitting", icon: icon("fitting") },
    { id: "shipTree", label: "Ship Tree", icon: icon("isis") },
    { id: "fittingmanagement", label: "Fitting Management", icon: clientTexture("res:/UI/Texture/WindowIcons/fittingManagement.png") },
  ] },
  { label: "Social", icon: icon("directorySocial"), items: [
    { id: "contacts", label: "Contacts", icon: icon("peopleandplaces") },
    { id: "channels", label: "Chat Channels", icon: icon("chatchannels") },
    { id: "fleet", label: "Fleet", icon: icon("fleet") },
    { id: "mail", label: "Mail", icon: icon("evemail") },
    { id: "corporation", label: "Corporation", icon: icon("corporation") },
    { id: "calendar", label: "Calendar", icon: icon("calendar") },
    { id: "accessGroups", label: "Access Lists", icon: clientTexture("res:/UI/Texture/WindowIcons/accessGroups.png") },
  ] },
  { label: "Paragon Services", icon: clientTexture("res:/UI/Texture/eveicon/feature_icons/paragon_folder_64px.png"), items: [
    { id: "shipSkinr", label: "Ship SKINR", icon: icon("paint_tool") },
    { id: "achievements", label: "Achievements", icon: icon("achievements") },
  ] },
  { label: "Utilities", icon: icon("directoryUtilities"), items: [
    { id: "notepad", label: "Notepad", icon: icon("notepad") },
    { id: "compare", label: "Compare Tool", icon: icon("comparetool") },
    { id: "log", label: "Log and Messages", icon: icon("log") },
    { id: "structureBrowser", label: "Structure Browser", icon: icon("structureBrowser") },
    { id: "calculator", label: "Calculator", icon: clientTexture("res:/UI/Texture/WindowIcons/calculator.png") },
    { id: "pointerWindow", label: "Pointer Window", icon: icon("UIHelper") },
  ] },
];

/** fuzzy.levenshtein (the client's fuzzy package). */
function levenshtein(left: string, right: string): number {
  if (left === right) return 0;
  if (!left) return right.length;
  if (!right) return left.length;
  let current = Array.from({ length: right.length + 1 }, (_, i) => i);
  for (let r = 1; r <= left.length; r++) {
    const previous = current;
    current = [r, ...new Array<number>(right.length).fill(0)];
    for (let c = 1; c <= right.length; c++) {
      current[c] = Math.min(previous[c - 1]! + (left[r - 1] === right[c - 1] ? 0 : 1), previous[c]! + 1, current[c - 1]! + 1);
    }
  }
  return current[right.length]!;
}

/**
 * PanelEveMenu.GetFilterFunctionButtons: every search word must match some label word that starts with its letter, by
 * the Levenshtein distance (under 3) between the word's prefix of the search word's length and the search word; the
 * score is the sum of each search word's best distance, sorted by score, then by the lower-cased label.
 */
export function eveMenuFilter<T extends { label: string }>(commands: readonly T[], filter: string): T[] {
  const searchWords = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const scored: [number, string, T][] = [];
  for (const cmd of commands) {
    const labelLower = cmd.label.toLowerCase();
    const labelWords = labelLower.split(/\s+/).filter(Boolean);
    let total = 0;
    let all = true;
    for (const word of searchWords) {
      let best = -1;
      for (const lw of labelWords) {
        if (lw[0] !== word[0]) continue;
        const dist = levenshtein(lw.slice(0, word.length), word);
        if (dist < 3 && (best === -1 || dist < best)) best = dist;
      }
      if (best === -1) { all = false; break; }
      total += best;
    }
    if (all) scored.push([total, labelLower, cmd]);
  }
  scored.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  return scored.map((s) => s[2]);
}

/** btnDataNode.IsBlinkingEnabled / _SetBlink: settings.char.ui 'neoblinkByID', a button's blinking on unless set off. */
const BLINK_KEY = "companion.play.neoblinkByID";
function blinkSettings(): Record<string, boolean> {
  try { return JSON.parse(localStorage.getItem(BLINK_KEY) ?? "{}") as Record<string, boolean>; } catch { return {}; }
}
export function isBlinkEnabled(id: string): boolean { return blinkSettings()[id] !== false; }
/** neocomUtil.IsBlinkingEnabled: the Neocom's own switch for all its buttons (Disable all button blinking). */
const BLINK_ALL_KEY = "companion.play.neoblinkAll";
function isAllBlinkEnabled(): boolean { try { return localStorage.getItem(BLINK_ALL_KEY) !== "off"; } catch { return true; } }
/** neocom_light_background_setting (CharSettingBool 'neocom_light_background_enabled', on by default): the Neocom's and its
 * panels' BlurredSceneUnderlay with the light background - natively saturation 0.85, effectOpacity 1 on; 0.30, 0.75 off
 * (native-eve-menu-14559), the page's --win-backdrop-light / --win-backdrop. Drawn by .nc-nolight on the document. */
const LIGHT_KEY = "companion.play.neocomLightBackground";
function isLightBackground(): boolean { try { return localStorage.getItem(LIGHT_KEY) !== "off"; } catch { return true; } }
function applyLightBackground(on: boolean): void {
  try { localStorage.setItem(LIGHT_KEY, on ? "on" : "off"); } catch { /* storage off */ }
  document.documentElement.classList.toggle("nc-nolight", !on);
}
export const NEOCOM_POSITION_CHANGED = "companion:neocom-position-changed";

/** neocom_align_setting (SetAlignRight / SetAlignLeft): the Neocom at the desktop's left (TOLEFT, the default) or right
 * (TORIGHT), its resize line on the other side; drawn by .nc-right on the document. */
const ALIGN_KEY = "companion.play.neocomAlign";
function isAlignedRight(): boolean { try { return localStorage.getItem(ALIGN_KEY) === "right"; } catch { return false; } }
function applyAlignRight(right: boolean): void {
  try { localStorage.setItem(ALIGN_KEY, right ? "right" : "left"); } catch { /* storage off */ }
  document.documentElement.classList.toggle("nc-right", right);
  dispatchEvent(new Event(NEOCOM_POSITION_CHANGED));
}
/** settings.char.ui 'neocomAutoHideActive' (SetAutoHideOn / SetAutoHideOff), off by default. */
const AUTOHIDE_KEY = "companion.play.neocomAutohide";
function isAutoHideActive(): boolean { try { return localStorage.getItem(AUTOHIDE_KEY) === "on"; } catch { return false; } }
function setAutoHideActive(on: boolean): void { try { localStorage.setItem(AUTOHIDE_KEY, on ? "on" : "off"); } catch { /* storage off */ } }
/** neocom_width_setting (32 .. 72, 48) and settings.char.ui 'neocomSizeLocked' (Lock / Unlock Neocom). */
const WIDTH_KEY = "companion.play.neocomWidth";
const LOCK_KEY = "companion.play.neocomLocked";
function neocomWidth(): number {
  try { const w = Number(localStorage.getItem(WIDTH_KEY)); return w >= 32 && w <= 72 ? Math.round(w) : 48; } catch { return 48; }
}
function applyNeocomWidth(w: number): void {
  const width = Math.max(32, Math.min(72, Math.round(w)));
  document.documentElement.style.setProperty("--nc-w", `${width}px`);
  try { localStorage.setItem(WIDTH_KEY, String(width)); } catch { /* storage off */ }
  dispatchEvent(new Event(NEOCOM_POSITION_CHANGED));
}
function isSizeLocked(): boolean { try { return localStorage.getItem(LOCK_KEY) === "on"; } catch { return false; } }
function setSizeLocked(on: boolean): void {
  try { localStorage.setItem(LOCK_KEY, on ? "on" : "off"); } catch { /* storage off */ }
  document.documentElement.classList.toggle("nc-locked", on);
}
/** neocomUtil.GetSideOffset: (width, 0) with the Neocom on the left, (0, width) on the right - what Window.UpdatePosition
 * pushes a window at the desktop's left or right edge by. */
export function neocomSideOffset(): { left: number; right: number } {
  const w = neocomWidth();
  return isAlignedRight() ? { left: 0, right: w } : { left: w, right: 0 };
}
/** settings.char.ui 'neocomButtonRawData': the Neocom's main buttons in order (null: the default list). */
const BUTTONS_KEY = "companion.play.neocomButtons";
/** BtnDataNodeGroup (AddNewGroup): a folder of buttons on the Neocom - btnID 'group_<label>', its label, its abbreviation. */
export interface NeocomGroup { group: string; label: string; abbrev: string; ids: string[]; icon?: string }
export type NeocomEntry = string | NeocomGroup;
const isGroup = (e: NeocomEntry): e is NeocomGroup => typeof e !== "string";
const entryKey = (e: NeocomEntry): string => (isGroup(e) ? e.group : e);
/** The list without the id, at the top or in a group. */
function withoutID(list: readonly NeocomEntry[], id: string): NeocomEntry[] {
  return list.filter((e) => e !== id).map((e) => (isGroup(e) ? { ...e, ids: e.ids.filter((x) => x !== id) } : e));
}
function keptButtons(): NeocomEntry[] | null {
  try {
    const v = JSON.parse(localStorage.getItem(BUTTONS_KEY) ?? "null") as unknown;
    if (!Array.isArray(v)) return null;
    return v.flatMap((x): NeocomEntry[] => {
      if (typeof x === "string") return [x];
      const g = x as Partial<NeocomGroup> | null;
      return g && typeof g.group === "string" && typeof g.label === "string" && Array.isArray(g.ids)
        ? [{ group: g.group, label: g.label, abbrev: typeof g.abbrev === "string" ? g.abbrev : "", ids: g.ids.filter((i): i is string => typeof i === "string"), ...(typeof g.icon === "string" ? { icon: g.icon } : {}) }] : [];
    });
  } catch { return null; }
}
function keepButtons(ids: readonly NeocomEntry[] | null): void {
  try { if (ids) localStorage.setItem(BUTTONS_KEY, JSON.stringify(ids)); else localStorage.removeItem(BUTTONS_KEY); } catch { /* storage off */ }
}
/** neocomIconColorSettings: settings 'neocom_icon_color_<btnID>' - 0 the default (white), 1 .. 12 the hues HSB((n - 1) / 12,
 * 0.75, 1) (get_neocom_icon_color). */
const ICON_COLORS_KEY = "companion.play.neocomIconColors";
function iconColors(): Record<string, number> {
  try { const v = JSON.parse(localStorage.getItem(ICON_COLORS_KEY) ?? "{}") as unknown; return v && typeof v === "object" ? (v as Record<string, number>) : {}; } catch { return {}; }
}
export function iconColorID(id: string): number { const n = iconColors()[id]; return typeof n === "number" && n >= 1 && n <= 12 ? n : 0; }
function setIconColorID(id: string, n: number): void {
  try { const all = iconColors(); if (n) all[id] = n; else delete all[id]; localStorage.setItem(ICON_COLORS_KEY, JSON.stringify(all)); } catch { /* storage off */ }
}
/** Color().SetHSB(h, 0.75, 1.0): the hue's colour as CSS rgb. */
export function iconColorCss(n: number): string | null {
  if (!n) return null;
  const h = (n - 1) / 12, s = 0.75, v = 1;
  const i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
  const [r, g, b] = ([[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]] as const)[i % 6]!;
  return `rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)})`;
}
/** A button's or row's icon in its colour (the icon as a mask over the colour), or the plain icon where it has none. */
function tintIcon(host: HTMLElement, id: string): void {
  const img = host.querySelector<HTMLImageElement>(":scope > img");
  const span = host.querySelector<HTMLElement>(":scope > .nc-tint");
  const url = img?.getAttribute("src") ?? span?.dataset.src;
  if (!url) return;
  const color = iconColorCss(iconColorID(id));
  if (color) {
    const tint = span ?? document.createElement("span");
    tint.className = "nc-tint";
    tint.dataset.src = url;
    tint.style.setProperty("--tex", `url("${url}")`);
    tint.style.setProperty("--tint", color);
    if (img) img.replaceWith(tint);
  } else if (span) {
    const plain = document.createElement("img");
    plain.src = url;
    plain.alt = "";
    span.replaceWith(plain);
  }
}
function setAllBlinkEnabled(on: boolean): void { try { localStorage.setItem(BLINK_ALL_KEY, on ? "on" : "off"); } catch { /* storage off */ } }
function setBlinkEnabled(id: string, on: boolean): void {
  try { const all = blinkSettings(); all[id] = on; localStorage.setItem(BLINK_KEY, JSON.stringify(all)); } catch { /* storage off */ }
}

const EVE_MENU_FOOTER = [
  { id: "newEdenStore", label: "New Eden Store", icon: icon("NES") },
  { id: "plexVault", label: "PLEX Vault", icon: clientTexture("res:/UI/Texture/Plex/plex_128_gradient_white.png") },
  { id: "omegaUpsell", label: "Omega Subscription", icon: icon("upsell") },
  { id: "help", label: "EVE Help", icon: icon("help") },
  { id: "auraGuidance", label: "Aura Guidance (beta)", icon: clientTexture("res:/UI/Texture/classes/careerPortal/aura/aura_neocom_64.png") },
  { id: "settings", label: "Settings", icon: icon("settings") },
  { id: "logoff", label: "Log off", icon: icon("logOut") },
  { id: "quitGame", label: "Quit Game", icon: icon("quitGame") },
];

export class Neocom {
  readonly root = document.createElement("nav");
  private readonly clock = document.createElement("div");
  /** ButtonCharacterIcon (charSheetBtn): the pilot's portrait filling a 48 x 48 button under the EVE button. */
  private readonly portrait = document.createElement("img");
  /** Each button's ButtonIndicator, by its id. */
  private readonly indicators = new Map<string, HTMLElement>();
  /** The buttons by id, for their blink. */
  private readonly buttons = new Map<string, HTMLElement>();
  /** The group button (its key) a window's node sits in on the bar, where it is grouped and not a bar button of its own. */
  private readonly groupOf = new Map<string, string>();
  private readonly walletPopup = new WalletBalancePopup(() => {
    const button = this.buttons.get("wallet");
    return button && button.style.visibility !== "hidden" ? button : this.portrait;
  });
  private windowStates: ReadonlyMap<string, "open" | "active"> = new Map();
  /** The open windows' own buttons rebuilt (set up with the buttons). */
  private refreshTemps: () => void = () => {};
  /**
   * btnDataNode's blink: SetBlinkingOn - NUM_BLINKS 3 (each neocomSvc blink pulse, BLINK_INTERVAL 1 s, BlinkOnce: the
   * icon's glow 0 -> 2 and back, ANIM_WAVE), hasNewActivity for 8 s and the blink hint; hovering ends the blinks and the
   * new activity (SetBlinkingOff, SetHasNewActivityOff), leaving clears the hint (ClearBlinkHint). _UpdateHighlightState:
   * active > important (blinking / new activity / a hint) > open > normal; important is 2 x 16 THEME_ALERT.
   */
  private readonly blinks = new Map<string, { left: number; newUntil: number; hint: string }>();
  private pulseTimer: ReturnType<typeof setInterval> | null = null;
  /** The EVE menu's entries and the window ids under each (a group: its children). */
  private menuEntries: { el: HTMLElement; ids: string[]; sub: boolean }[] = [];
  /** The buttons CheckOverflow hid. */
  private overflowIDs: string[] = [];
  /** A client yes / no question by its dialog name (flow.askDialog); without it a question is taken as Yes. */
  ask: ((dialog: string, fallback: string) => Promise<boolean>) | null = null;
  /** The client's word for a label path where the page has it (flow.requestWords); else the page's own. */
  word: (label: string, own: string) => string = (_label, own) => own;
  /** The button's window while it is open: whether minimised, and its Minimize / Maximize and Close (the page's windows). */
  windowMenu: ((id: string) => { minimized: boolean; toggle: () => void; close: () => void } | null) | null = null;
  temporaryWindowGroup: (id: string) => TemporaryWindowGroup | null = () => null;
  /**
   * HasUnseenItems (btnData.GetItemCount, e.g. BtnDataNodeAchievements: the unclaimed rewards): important for as long as
   * there are any, the hint (GetUnseenItemsHint) in the tooltip; OnBadgeCountChanged blinks the button as they come.
   */
  private readonly unseen = new Map<string, string>();
  private readonly counts = new Map<string, number>();
  private readonly chatRows = new Map<string, HTMLButtonElement>();
  private chatUnread: ReadonlySet<string> = new Set();

  setChatUnread(unread: ReadonlySet<string>, stackShown: boolean): void {
    this.chatUnread = unread;
    const count = stackShown ? 0 : unread.size;
    if (!count) this.blinks.delete("chat");
    if (this.counts.get("chat") !== count) {
      this.buttons.get("chat")?.setAttribute("data-unread-count", String(count));
      this.setUnseen("chat", count ? "Unread chat" : null, count);
    }
    for (const [channel, row] of this.chatRows) this.paintChatRow(row, channel);
  }

  private paintChatRow(row: HTMLButtonElement, channel: string): void {
    const unread = this.chatUnread.has(channel);
    row.classList.toggle("nc-pe-new", unread);
    row.dataset.unread = String(unread);
    if (unread) row.setAttribute("aria-label", `${row.title}, unread`);
    else row.removeAttribute("aria-label");
    row.querySelector<HTMLElement>(".nc-ind")!.dataset.state = unread ? "important" : "";
  }

  /**
   * `count` (GetItemCount) where the button keeps one: btnDataNode.OnBadgeCountChanged blinks the button on each change
   * while there are unseen items, and ButtonIndicator.SetCounterValue shows the count's banner when it rises.
   */
  setUnseen(id: string, hint: string | null, count?: number): void {
    const had = this.unseen.has(id);
    if (hint) this.unseen.set(id, hint); else this.unseen.delete(id);
    // (the first count is the button's at its making: ButtonIndicator(value=...) shows no banner)
    const known = this.counts.has(id);
    const prev = this.counts.get(id) ?? 0;
    if (count !== undefined) this.counts.set(id, count);
    const changed = count !== undefined && count !== prev;
    if (hint && (!had || changed)) this.blink(id);
    if (count !== undefined && known && count > prev) this.showCount(id, count);
    this.paintIndicators();
  }
  /**
   * ButtonIndicator._ShowValueBanner: 3 s after the count rose, a tab with it (EveLabelMedium in TextColor.HIGHLIGHT,
   * left 4, label width + 8) slides out of the indicator's line over 0.3 s on buttonIndicatorBG (cornerSize 4) in
   * the state's background colour at 0.4 over black 0.3; 5 s later it slides back in over 0.6 s. The Neocom's list
   * clips, so the tab is the page body's, placed at the line.
   */
  private showCount(id: string, n: number): void {
    const text = n < 1000 ? String(n) : n < 1e6 ? `${Math.floor(n / 100) / 10}K` : `${Math.floor(n / 1e5) / 10}M`;
    setTimeout(() => {
      if ((this.counts.get(id) ?? 0) < n) return;
      const ind = this.indicators.get(id);
      if (!ind || !ind.isConnected || ind.dataset.state !== "important") return;
      const r = ind.getBoundingClientRect();
      if (!r.height) return;
      const tab = document.createElement("div");
      tab.className = "nc-count";
      tab.textContent = text;
      tab.style.left = `${r.right}px`;
      tab.style.top = `${r.top + r.height / 2 - 8}px`;
      document.body.appendChild(tab);
      requestAnimationFrame(() => requestAnimationFrame(() => tab.classList.add("on")));
      setTimeout(() => { tab.classList.remove("on"); tab.classList.add("off"); setTimeout(() => tab.remove(), 700); }, 5300);
    }, 3000);
  }
  /** neocomSvc.Blink(wndID, hint): the button for that window blinks. */
  blink(id: string, hint = ""): void {
    // GetBtnData looks through the Neocom's own roots first, the EVE menu's last (eveMenuBtnDataRoot): a window there
    // only (Calendar, in Social) blinks its node, and the EVE menu button pulses while any child blinks (IsBlinking:
    // _IsAnyChildBlinking; ProcessNeocomBlinkPulse -> BlinkOnce)
    if (!this.buttons.has(id) && !EVE_MENU.some((g) => g.items.some((i) => i.id === id))) return;
    // SetBlinkingOn: nothing while the button's blinking is switched off (Disable Button Blink)
    if (!isBlinkEnabled(id) || !isAllBlinkEnabled()) return;
    const was = this.blinks.get(id);
    if (was && was.left > 0) return;
    this.blinks.set(id, { left: 3, newUntil: Date.now() + 8000, hint: hint || was?.hint || "" });
    this.paintIndicators();
    if (!this.pulseTimer) this.pulseTimer = setInterval(() => this.pulse(), 1000);
  }
  private pulse(): void {
    const now = Date.now();
    // OverflowButton.ProcessNeocomBlinkPulse: a hidden button blinking makes the overflow button BlinkOnce - its
    // DUSKY_ORANGE fill 0 -> 0.5 -> 0 over BLINK_INTERVAL
    const ov = this.root.querySelector<HTMLElement>(".nc-overflow");
    if (ov && !ov.hidden && this.overflowIDs.some((id) => (this.blinks.get(id)?.left ?? 0) > 0)) {
      ov.classList.remove("nc-ov-blink"); void ov.offsetWidth; ov.classList.add("nc-ov-blink");
    }
    for (const [id, b] of this.blinks) {
      if (b.left > 0) {
        // the node's parent blinks with it (IsBlinking: _IsAnyChildBlinking): a grouped window's group button, else the EVE button
        const g = this.groupOf.get(id);
        const el = this.buttons.get(id) ?? (g ? this.buttons.get(g) : undefined) ?? this.root.querySelector<HTMLElement>(".eve");
        // PanelEntryBase.BlinkOnce: the entry's blinkSprite (panelEntryBG in COLORTYPE_UIHILIGHT) 0 -> 1.5 -> 0
        if (!this.buttons.has(id)) for (const m of this.menuEntries) if (m.ids.includes(id) && m.el.isConnected) { m.el.classList.remove("nc-pe-blink"); void m.el.offsetWidth; m.el.classList.add("nc-pe-blink"); }
        if (el) { el.classList.remove("nc-blink"); void el.offsetWidth; el.classList.add("nc-blink"); }
        b.left -= 1;
      }
      if (b.left <= 0 && now >= b.newUntil && !b.hint) this.blinks.delete(id);
    }
    this.paintIndicators();
    if (![...this.blinks.values()].some((b) => b.left > 0 || now < b.newUntil) && this.pulseTimer) { clearInterval(this.pulseTimer); this.pulseTimer = null; }
  }
  /** The window ids whose nodes sit under a parent button: a group's grouped windows, the EVE button's EVE menu windows. */
  private childrenOf(id: string): string[] {
    if (id === "eveMenu") return [...this.blinks.keys(), ...this.unseen.keys()].filter((c) => !this.buttons.has(c) && !this.groupOf.has(c));
    return [...this.groupOf].filter(([, g]) => g === id).map(([c]) => c);
  }
  /** hasNewActivity: SetHasNewActivityOn sets the parents' too, for the same 8 s. */
  private hasNew(id: string): boolean {
    const b = this.blinks.get(id);
    if (b && Date.now() < b.newUntil) return true;
    return this.childrenOf(id).some((c) => !this.buttons.has(c) && this.hasNew(c));
  }
  private important(id: string): boolean {
    // _UpdateHighlightState: HasAnyChildUnseenItems / IsBlinking (any child) / HasAnyChildNewActivity make a parent important
    if (id === "eveMenu" || this.groupOf.size && [...this.groupOf.values()].includes(id)) {
      if (this.childrenOf(id).some((c) => !this.buttons.has(c) && this.important(c))) return true;
    }
    if (this.unseen.has(id)) return true;
    const b = this.blinks.get(id);
    return !!b && (b.left > 0 || Date.now() < b.newUntil || !!b.hint);
  }
  private paintIndicators(): void {
    for (const [id, ind] of this.indicators) {
      // BtnDataNodeChat.IsOpen is always True: the chat button keeps the open line (natively highlightState 2, 2 x 8 SILVER_GREY)
      const w = this.windowStates.get(id) ?? (id === "chat" ? "open" : undefined);
      const state = w === "active" ? "active" : this.important(id) ? "important" : (w ?? "");
      if (ind.dataset.state !== state) ind.dataset.state = state;
      // BaseNeocomButton.UpdateNewActivityState: the newActivityFill at 0.3 while hasNewActivity
      (id === "eveMenu" ? this.root.querySelector<HTMLElement>(".eve") : this.buttons.get(id))?.classList.toggle("nc-new", this.hasNew(id));
    }
    // the EVE menu's entries (PanelEntryBase.buttonIndicator, CENTERRIGHT): important while their node - or for a group
    // any child (HasAnyChildNewActivity) - blinks; only the nodes GetBtnData finds there (the windows the Neocom has
    // no button of its own for)
    for (const m of this.menuEntries) {
      const ind = m.el.querySelector<HTMLElement>(".nc-ind");
      const state = m.ids.some((id) => !this.buttons.has(id) && this.important(id)) ? "important" : "";
      if (ind && ind.dataset.state !== state) ind.dataset.state = state;
      // newActivityFill (DUSKY_ORANGE, padBottom 1): 0.4 while the node's own new activity lasts (a group has none)
      const own = m.sub && m.ids.length === 1 && !this.buttons.has(m.ids[0]!) ? this.blinks.get(m.ids[0]!) : undefined;
      m.el.classList.toggle("nc-pe-new", !!own && Date.now() < own.newUntil);
    }
  }
  /** ButtonSkills (skillsBtn): its gauges and its icon. */
  private readonly skills = document.createElement("button");
  private skillState: NeocomSkillState = null;
  private skillAnimating = false;
  private planRatio: number | null = null;
  /**
   * SkillGauge.PlayCompletionAnimation (OnSkillLevelsTrained): the skill ring and its checkmark - scaled to 0.7 and faded
   * out over 0.3 s; LEAFY_GREEN, full size again, the arc's start 1 -> 0 over 0.4 s and its end 1 -> 0 from 0.2 s over
   * 0.4 s (a sweep round and away); 0.3 s on the ring whole, scaled 0.7 -> 1 (ANIM_OVERSHOT, 0.4 s); the checkmark
   * (checkmark.png 42 x 37) masked and faded in over 0.3 s; 1 s held; all faded out over 0.3 s, the checkmark gone, the
   * ring CRYO_BLUE on its value again, faded in over 0.6 s.
   */
  playSkillCompletion(): void { this.playGaugeCompletion("skill"); }
  /** SkillPlanGauge._PlayCompletionAnimation (OnTrackedSkillPlanCompleted): 0.15 s, then BaseGauge's, in COPPER_OXIDE_GREEN, no checkmark. */
  playPlanCompletion(): void { setTimeout(() => this.playGaugeCompletion("plan"), 150); }
  private readonly gaugeAnimating = new Set<string>();
  private playGaugeCompletion(which: "skill" | "plan"): void {
    const ring = this.skills.querySelector<SVGCircleElement>(which === "skill" ? ".nc-sk-skill" : ".nc-sk-plan");
    if (!ring || this.gaugeAnimating.has(which)) return;
    this.gaugeAnimating.add(which);
    if (which === "skill") this.skillAnimating = true;
    const C = 2 * Math.PI * (which === "skill" ? 11 : 18);
    const withCheck = which === "skill";
    let check = this.skills.querySelector<HTMLImageElement>(".nc-sk-check");
    if (!check) {
      check = document.createElement("img");
      check.className = "nc-sk-check";
      check.alt = "";
      check.src = clientTexture("res:/UI/Texture/classes/Skills/checkmark.png");
      this.skills.append(check);
    }
    const ck = check;
    Object.assign(ring.style, { transformBox: "fill-box", transformOrigin: "center" });
    const arc = (start: number, end: number) => { ring.style.strokeDasharray = `${Math.max(0, end - start) * C} 1000`; ring.style.strokeDashoffset = `${-start * C}`; };
    const ease = "cubic-bezier(0.3333, 0, 0.6667, 1)";
    ring.animate([{ transform: "scale(1)", opacity: 1 }, { transform: "scale(0.7)", opacity: 0 }], { duration: 300, easing: ease, fill: "forwards" });
    setTimeout(() => {
      for (const a of ring.getAnimations()) a.cancel();
      ring.style.stroke = which === "skill" ? "rgb(141, 193, 105)" : "rgb(65, 89, 49)";
      ring.style.opacity = "1";
      arc(1, 1);
      const t0 = performance.now();
      const step = () => {
        const t = (performance.now() - t0) / 1000;
        const start = 1 - Math.min(1, t / 0.4), end = 1 - Math.min(1, Math.max(0, t - 0.2) / 0.4);
        arc(start, end);
        if (t < 0.6) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
      setTimeout(() => {
        arc(0, 1);
        ring.animate([{ transform: "scale(0.7)" }, { transform: "scale(1)" }], { duration: 400, easing: "cubic-bezier(0.34, 1.56, 0.64, 1)" });
        setTimeout(() => {
          if (withCheck) ck.animate([{ opacity: 0, clipPath: "inset(0 100% 0 0)" }, { opacity: 1, clipPath: "inset(0 0 0 0)" }], { duration: 300, easing: ease, fill: "forwards" });
          setTimeout(() => {
            ring.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: ease, fill: "forwards" });
            ck.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: ease, fill: "forwards" });
            setTimeout(() => {
              for (const a of [...ring.getAnimations(), ...ck.getAnimations()]) a.cancel();
              ck.style.opacity = "0";
              ring.style.stroke = "";
              ring.style.strokeDashoffset = "";
              ring.style.opacity = "";
              this.gaugeAnimating.delete(which);
              if (which === "skill") this.skillAnimating = false;
              this.setSkills(this.skillState, this.planRatio);
              ring.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600, easing: ease });
            }, 300);
          }, 1300);
        }, 400);
      }, 900);
    }, 300);
  }
  /** What the Skills tooltip shows of the skill in training, read as the tooltip opens. */
  skillTip: (() => Promise<SkillTrainingTip | null>) | null = null;
  walletTip: NeocomTipDetails | null = null;
  /** The EVE menu's panels, on the page's body. */
  private menuParts: HTMLElement[] = [];
  private readonly listeners = new AbortController();
  /** Takes the EVE menu's panels off the page. */
  walletBalanceUpdate(change: WalletBalanceUpdate): void { this.walletPopup.add(change); }
  dispose(): void {
    this.walletPopup.dispose();
    this.listeners.abort();
    for (const el of this.menuParts) el.remove();
    if (this.pulseTimer) clearInterval(this.pulseTimer);
  }
  private indicator(id: string): HTMLElement {
    const ind = document.createElement("span");
    ind.className = "nc-ind";
    this.indicators.set(id, ind);
    return ind;
  }
  /** The portrait the character sheet button shows (photo.GetPortrait), or none while the pilot is not known. */
  /**
   * ButtonIndicator.SetHighlightState for the windows the buttons open: HighlightState.open (the window there, a
   * 2 x 8 SILVER_GREY bar) or active (the window in front, 2 x 16 THEME_ACCENT); none otherwise.
   */
  setWindowStates(states: ReadonlyMap<string, "open" | "active">): void {
    this.windowStates = states;
    this.refreshTemps();
    // a window brought up ends its button's blink (the client's CheckContinueBlinking on opening it)
    for (const [id, st] of states) if (st === "active" && this.blinks.has(id)) this.blinks.delete(id);
    this.paintIndicators();
  }
  /**
   * ButtonSkills._UpdateGaugesAndIcon: in training, the black bgGauge (12 wide, 0.6) under a TUNGSTEN_GREY 0.1 skill
   * plan ring (no plan tracked: full) and the level's progress in CRYO_BLUE inside it, no icon; not training, the plan
   * ring full in THEME_ALERT at 0.6 round warningIcon.png (pauseIcon.png when every training slot is used - not read
   * here). Radii from the 48 button: 20 for the plan and bg rings, 13 for the skill ring (UpdateGaugeRadius); the
   * DonutSegment line lies inside its radius, starting at the top, clockwise.
   */
  setSkills(state: NeocomSkillState, planRatio: number | null = null): void {
    this.skillState = state;
    this.planRatio = planRatio;
    const el = this.skills;
    el.dataset.state = state === null ? "" : state.training ? "training" : "idle";
    const ring = el.querySelector<SVGCircleElement>(".nc-sk-skill");
    if (ring && !this.skillAnimating) ring.style.strokeDasharray = `${(state?.training ? state.progress : 0) * 2 * Math.PI * 11} 1000`;
    // _UpdateSkillPlanGauge: a skill in training and a plan tracked - the plan ring is GetProgressRatio of it in
    // TUNGSTEN_GREY (additive); otherwise full (TUNGSTEN_GREY 0.1 training, THEME_ALERT 0.6 idle)
    const plan = el.querySelector<SVGCircleElement>(".nc-sk-plan");
    const tracked = !!state?.training && planRatio !== null;
    el.dataset.plan = tracked ? "tracked" : "";
    if (plan && !this.gaugeAnimating.has("plan")) plan.style.strokeDasharray = tracked ? `${Math.max(0, Math.min(1, planRatio as number)) * 2 * Math.PI * 18} 1000` : "";
  }
  /**
   * photo.GetPortrait: the image server's picture, and GetPortraitDefaultIcon's silhouette (`fallback`) where it gives none - a
   * picture that fails to load falls back to it rather than showing broken.
   */
  /**
   * ButtonSkills._GetTexturePath with nothing training: pauseIcon.png where every training slot of the account is used by its
   * other characters (skillqueue.IsAllCharacterTrainingSlotsUsed), warningIcon.png otherwise; the gauges the same.
   */
  setSkillsPaused(paused: boolean): void {
    const icon = this.skills.querySelector<HTMLImageElement>("img.nc-sk-icon");
    if (!icon) return;
    const src = clientTexture(paused ? "res:/UI/Texture/classes/Skills/pauseIcon.png" : "res:/UI/Texture/classes/Skills/warningIcon.png");
    if (icon.getAttribute("src") !== src) icon.src = src;
    this.skills.dataset.paused = paused ? "1" : "";
  }
  setPortrait(url: string | null, fallback: string | null = null): void {
    this.portrait.onerror = fallback && url !== fallback ? () => { this.portrait.onerror = null; this.portrait.src = fallback; } : null;
    if (url) this.portrait.src = url; else this.portrait.removeAttribute("src");
    this.portrait.style.visibility = url ? "" : "hidden";
  }

  // BtnDataNode.IsButtonInScope. Preserve unavailable pins in the saved layout.
  private readonly unavailable = new Set(["hyperNet", "projectDiscovery", "bountyOffice"]);
  private refreshAvailability = () => {};

  private setAvailable(id: string, available: boolean): void {
    if (available === !this.unavailable.has(id)) return;
    if (available) this.unavailable.delete(id);
    else this.unavailable.add(id);
    for (const { el, ids, sub } of this.menuEntries) {
      if (sub && ids.includes(id)) el.style.display = available ? "" : "none";
    }
    this.refreshAvailability();
  }

  setProjectDiscoveryAvailable(available: boolean): void {
    this.setAvailable("projectDiscovery", available);
  }
  setBountyOfficeAvailable(available: boolean): void {
    this.setAvailable("bountyOffice", available);
  }

  setHyperNetAvailable(available: boolean): void {
    this.setAvailable("hyperNet", available);
  }

  constructor(open: (id: string, from?: "button") => void, chatEntries?: () => readonly ChatRailEntry[], jobBoardMode: JobBoardMode = "full") {
    const { signal } = this.listeners;
    this.root.className = "neocom";
    this.root.innerHTML = `<div class="eve" title="EVE Menu"></div><div class="nc-buttons"></div><div class="nc-fill"></div>`;
    const list = this.root.querySelector(".nc-buttons")!;
    // the EVE menu (PanelEveMenu): a panel the desktop's height beside the Neocom - its groups' entries (48 high,
    // the icon at 8, the label 12 after it in TUNGSTEN_GREY, a caret at the right), a group's commands in a panel
    // beside it (PanelGroup) while the group's entry is under the mouse; a click on a command opens it and closes
    // the menu, as does a click elsewhere or the EVE button again
    const menu = document.createElement("div");
    menu.className = "eve-menu";
    menu.hidden = true;
    const sub = document.createElement("div");
    sub.className = "eve-menu-sub";
    sub.hidden = true;
    // (the menu draws over the windows, as the client's panels do: it lives on the page's body, placed beside the
    // Neocom when it opens - the Neocom's own layer is under the windows')
    const close = () => { menu.hidden = true; sub.hidden = true; };
    // PanelBase.EntryAnimation, each time a panel is shown: its rows 100 / rows ms apart (.nc-entering in play.css)
    const enter = (panel: HTMLElement) => {
      const rows = [...panel.querySelectorAll<HTMLElement>(".eve-menu-main .eve-menu-entry, .eve-menu-main .eve-menu-spacer")];
      const list = rows.length ? rows : [...panel.querySelectorAll<HTMLElement>(":scope > .eve-menu-entry")];
      list.forEach((row, i) => row.style.setProperty("--nc-entry-delay", `${(i * 100) / list.length}ms`));
      panel.classList.remove("nc-entering");
      void panel.offsetWidth;
      panel.classList.add("nc-entering");
    };
    const entry = (label: string, iconUrl: string, group: boolean) => {
      const el = document.createElement("button");
      el.className = "eve-menu-entry" + (group ? " group" : "");
      el.innerHTML = `<img src="${iconUrl}" alt=""><span></span><span class="nc-ind"></span>`;
      el.querySelector("span")!.textContent = label;
      return el;
    };
    const boardAvailable = jobBoardMode !== "disabled";
    // PanelEntryBase.GetMenu: the button data's menu (a command: its blink switch - btnDataNode.GetMenu; a group in the EVE
    // menu: none), Pin To Neocom where CanPinToNeocom (not the New Eden Store while its own button shows), then Icon Color
    // (not for the footer's ids, get_veto_tags) - natively (native-eve-menu-14557): a group Pin To Neocom, Icon Color; a
    // group's command Disable Button Blink, Pin To Neocom, Icon Color; the footer Disable Button Blink, Pin To Neocom, the New
    // Eden Store Disable Button Blink only. The page's Neocom has no pinning or icon colours: those two are shown greyed.
    const rowMenu = new ContextMenu();
    // neocomSvc.CheckPanelPosition (PANEL_SHOWONSIDE) for a panel off a bar button: beside the bar (left of it when it is on
    // the right), its top at the button's top, or - where that would pass the desktop's foot - its foot at the button's foot
    // (natively the overflow panel at the button's top where it fits: native-eve-menu-14575)
    const placeBeside = (panel: HTMLElement, button: HTMLElement) => {
      const r = button.getBoundingClientRect();
      const bar = this.root.getBoundingClientRect();
      const h = panel.offsetHeight;
      const top = r.top + h > innerHeight ? r.bottom - h : r.top;
      panel.style.top = `${Math.max(0, top)}px`;
      panel.style.left = isAlignedRight() ? `${bar.left - panel.offsetWidth}px` : `${bar.right}px`;
    };
    let menuAt = { x: 0, y: 0 };
    // NeocomButtonColorPicker.LoadTooltipPanel: UI/Mail/Select Color over a ColorPanel of the twelve hues in six columns, its
    // clear button (UI/SystemMenu/ResetSettings/Clear) back to the default; a pick kept and the icons drawn in it
    const openColorPanel = (id: string) => {
      document.querySelector(".nc-color-panel")?.remove();
      const box = document.createElement("div");
      box.className = "nc-color-panel";
      const caption = document.createElement("div");
      caption.className = "nc-color-caption";
      caption.textContent = this.word("UI/Mail/Select Color", "Select Color");
      const grid = document.createElement("div");
      grid.className = "nc-color-grid";
      const current = iconColorID(id);
      const pick = (n: number) => {
        box.remove();
        setIconColorID(id, n);
        renderButtons();
        for (const host of document.querySelectorAll<HTMLElement>(`.eve-menu-entry[data-nc-row="${id}"]`)) tintIcon(host, id);
      };
      for (let n = 1; n <= 12; n++) {
        const sw = document.createElement("button");
        sw.type = "button";
        sw.className = "nc-color-swatch" + (n === current ? " selected" : "");
        sw.style.background = iconColorCss(n)!;
        sw.dataset.color = String(n);
        sw.addEventListener("click", () => pick(n));
        grid.appendChild(sw);
      }
      const clear = document.createElement("button");
      clear.type = "button";
      clear.className = "nc-color-clear";
      clear.title = this.word("UI/SystemMenu/ResetSettings/Clear", "Clear");
      clear.innerHTML = `<img src="${clientTexture("res:/UI/Texture/eveicon/system_icons/close_16px.png")}" alt="">`;
      clear.addEventListener("click", () => pick(0));
      grid.appendChild(clear);
      box.append(caption, grid);
      box.style.left = `${menuAt.x}px`;
      box.style.top = `${menuAt.y}px`;
      box.addEventListener("mousedown", (e) => e.stopPropagation());
      box.addEventListener("click", (e) => e.stopPropagation());
      const away = (e: MouseEvent) => { if (!box.contains(e.target as Node)) { box.remove(); document.removeEventListener("mousedown", away, true); } };
      document.addEventListener("mousedown", away, true);
      document.body.appendChild(box);
    };
    // NeocomGroupNamePopup: a 320 x 230 window (UI/Neocom/NeocomGroup) - the name (UI/Neocom/NeocomGroupName, 30 at most) and
    // the abbreviation (UI/Neocom/NeocomGroupNameAbbrev, 2 at most), Confirm (return in either) and Cancel
    const askGroupName = (label: string, abbrev: string, done: (label: string, abbrev: string) => void) => {
      document.querySelector(".nc-group-popup")?.remove();
      const box = document.createElement("div");
      box.className = "nc-group-popup";
      box.setAttribute("role", "dialog");
      const head = document.createElement("div");
      head.className = "nc-group-popup-head";
      head.textContent = this.word("UI/Neocom/NeocomGroup", "Neocom Group");
      const field = (caption: string, value: string, max: number) => {
        const wrap = document.createElement("label");
        wrap.className = "nc-group-popup-field";
        const cap = document.createElement("span");
        cap.textContent = caption;
        const input = document.createElement("input");
        input.type = "text";
        input.maxLength = max;
        input.value = value;
        wrap.append(cap, input);
        return { wrap, input };
      };
      const name = field(this.word("UI/Neocom/NeocomGroupName", "Group name"), label, 30);
      const abbr = field(this.word("UI/Neocom/NeocomGroupNameAbbrev", "Abbreviation"), abbrev, 2);
      const buttons = document.createElement("div");
      buttons.className = "nc-group-popup-buttons";
      const ok = document.createElement("button");
      ok.type = "button";
      ok.className = "primary";
      ok.textContent = this.word("UI/Common/Confirm", "Confirm");
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.textContent = this.word("UI/Commands/Cancel", "Cancel");
      buttons.append(ok, cancel);
      box.append(head, name.wrap, abbr.wrap, buttons);
      const confirm = () => { box.remove(); done(name.input.value.trim(), abbr.input.value.trim()); };
      ok.addEventListener("click", confirm);
      cancel.addEventListener("click", () => box.remove());
      box.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); confirm(); }
        else if (e.key === "Escape") { e.preventDefault(); box.remove(); }
      });
      box.addEventListener("click", (e) => e.stopPropagation());
      box.addEventListener("mousedown", (e) => e.stopPropagation());
      document.body.appendChild(box);
      name.input.focus();
    };
    // the Neocom's main buttons: the kept list, else the default one (set up with the buttons below)
    const currentButtons = (): NeocomEntry[] => keptButtons() ?? NEOCOM_DEFAULT.map((b) => b.id);
    let renderButtons: () => void = () => {};
    // an EVE menu group pinned: a Neocom group with its id, label and icon and its commands (the job board where it is on);
    // dropped (OnBtnDataDropped) without those the Neocom already has; one already there replaced
    const pinGroup = (gid: string, at: number | null, dedupe: boolean) => {
      const g = EVE_MENU.find((x) => eveMenuGroupID(x) === gid);
      if (!g) return;
      const list = currentButtons().filter((e) => entryKey(e) !== gid);
      const have = new Set(list.flatMap((e) => (isGroup(e) ? e.ids : [e])));
      const ids = g.items.flatMap((i) => (i.id && !(i.id === "jobboard" && jobBoardMode === "disabled") && !(i.id === "journal" && jobBoardMode !== "without-missions") && !(dedupe && have.has(i.id)) ? [i.id] : []));
      list.splice(at === null ? list.length : Math.min(at, list.length), 0, { group: gid, label: g.label, abbrev: "", ids, icon: g.icon });
      keepButtons(list);
      renderButtons();
    };
    // NeocomContainer.AutoHideThread: every 50 ms, the bar under the mouse, a Neocom panel open or a context menu up keeps
    // it; a second without any of them hides it (HideNeocom: left to 3 - width over 0.7 s, 3 px left showing); the mouse on
    // that strip (OnResizeLineMouseEnter) or the EVE menu opening unhides it (UnhideNeocom: back over 0.2 s, the thread again)
    const autoHide = (() => {
      let timer: ReturnType<typeof setInterval> | null = null;
      let since = 0;
      let over = false;
      const hidden = () => this.root.classList.contains("nc-hidden");
      const panelOpen = () => !menu.hidden || !sub.hidden || rowMenu.isOpen || this.menuParts.some((p) => p !== menu && p !== sub && !p.hidden);
      const tick = () => {
        if (!isAutoHideActive()) { stop(); return; }
        if (over || panelOpen()) { since = Date.now(); return; }
        if (Date.now() - since > 1000) { this.root.classList.add("nc-hidden"); stop(); }
      };
      const start = () => { stop(); since = Date.now(); timer = setInterval(tick, 50); };
      const stop = () => { if (timer) clearInterval(timer); timer = null; };
      const unhide = () => {
        if (!hidden()) return;
        this.root.classList.remove("nc-hidden");
        if (isAutoHideActive()) start();
      };
      this.root.addEventListener("mouseenter", () => { over = true; unhide(); }, { signal });
      this.root.addEventListener("mouseleave", () => { over = false; }, { signal });
      signal.addEventListener("abort", stop);
      return { start, stop, unhide };
    })();
    if (isAutoHideActive()) queueMicrotask(() => this.root.classList.add("nc-hidden"));
    document.documentElement.classList.toggle("nc-nolight", !isLightBackground());
    document.documentElement.classList.toggle("nc-right", isAlignedRight());
    document.documentElement.classList.toggle("nc-locked", isSizeLocked());
    if (neocomWidth() !== 48) applyNeocomWidth(neocomWidth());
    // OnResizerDrag: the width from the mouse - its x with the Neocom on the left, the desktop's width less it on the
    // right - kept within 32 .. 72; OnReisizeLineMouseDown does nothing while the Neocom is locked
    const resizeLine = document.createElement("div");
    resizeLine.className = "nc-resize";
    this.root.appendChild(resizeLine);
    resizeLine.addEventListener("mousedown", (down) => {
      if (down.button !== 0 || isSizeLocked()) return;
      down.preventDefault();
      down.stopPropagation();
      const move = (e: MouseEvent) => applyNeocomWidth(isAlignedRight() ? innerWidth - e.clientX : e.clientX);
      const up = () => { document.removeEventListener("mousemove", move, true); document.removeEventListener("mouseup", up, true); };
      document.addEventListener("mousemove", move, true);
      document.addEventListener("mouseup", up, true);
    }, { signal });
    const notYet = "Not in the play page yet";
    const rowEntries = (kind: "group" | "command" | "footer", id: string | null): ContextEntry[] => {
      const entries: ContextEntry[] = [];
      if (kind !== "group" && id) {
        const on = isBlinkEnabled(id);
        entries.push({ label: on ? "Disable Button Blink" : "Enable Button Blink", path: on ? "UI/Neocom/ConfigBlinkOff" : "UI/Neocom/ConfigBlinkOn", run: () => {
          setBlinkEnabled(id, !on);
          if (on && this.blinks.delete(id)) this.paintIndicators();
        } });
      }
      // AddButtonToRoot(btnData, -1): the command to the end of the Neocom's buttons (one already there moved), the EVE
      // menu keeping its entry
      // a group row: AddButtonToRoot(its btnData) - the EVE menu group to the end of the Neocom as a group of its commands
      if (kind === "group" && id) entries.push({ label: "Pin To Neocom", path: "UI/Neocom/PinToNeocom", run: () => pinGroup(id, null, false) });
      else if (id !== "newEdenStore") entries.push({ label: "Pin To Neocom", path: "UI/Neocom/PinToNeocom", run: id ? () => {
        const ids = withoutID(currentButtons(), id);
        keepButtons([...ids, id]);
        renderButtons();
      } : undefined, disabled: id ? null : notYet });
      if (kind !== "footer") entries.push(id ? { label: "Icon Color", path: "UI/Neocom/IconColorMenu", run: () => openColorPanel(id) } : { label: "Icon Color", path: "UI/Neocom/IconColorMenu", disabled: notYet });
      return entries;
    };
    // The Neocom bar's buttons (BaseNeocomButton.GetMenu: the button data's menu - Unpin From Neocom for a removable
    // button, its blink switch - then Icon Color where colourable). Natively (native-eve-menu-14558b): a window button
    // Unpin From Neocom, Disable Button Blink, Icon Color (the Agency's with a divider before Icon Color, EVE Help's without
    // it); the character sheet Disable Button Blink; the skills and the login rewards Disable Button Blink, Icon Color; the
    // chat Open Channels, Icon Color (the page's chat button keeps its own panel). GM: Blink! (ROLE_PROGRAMMER) is left out.
    const buttonEntries = (id: string): (ContextEntry | null)[] => {
      const entries: (ContextEntry | null)[] = [];
      // ButtonWindow.GetMenu with its one window open: the window's Minimize (Maximize when minimised), then the button's,
      // then Close (natively: Minimize, -, [GM: Blink!,] Disable Button Blink, Icon Color, -, Close)
      const windows = this.temporaryWindowGroup(id)?.windows ?? [];
      if (windows.length > 1) {
        const path = "/Carbon/UI/Commands/CmdCloseAllWindows";
        return [{ label: this.word(path, "Close All Windows"), path, run: () => windows.forEach(window => window.close()) }];
      }
      const wm = windows[0] ?? this.windowMenu?.(id) ?? null;
      if (wm) {
        entries.push(wm.minimized
          ? { label: this.word("/Carbon/UI/Controls/Window/Maximize", "Maximize"), path: "/Carbon/UI/Controls/Window/Maximize", run: wm.toggle }
          : { label: this.word("/Carbon/UI/Controls/Window/Minimize", "Minimize"), path: "/Carbon/UI/Controls/Window/Minimize", run: wm.toggle });
        entries.push(null);
      }
      // btnDataNode.Remove: off the Neocom's buttons (the EVE menu keeps its entry)
      if (id !== "charactersheet" && id !== "skills" && id !== "loginRewards" && !this.windowStates.has(id)) entries.push({ label: "Unpin From Neocom", path: "UI/Neocom/UnpinFromNeocom", run: () => {
        keepButtons(withoutID(currentButtons(), id));
        renderButtons();
      } });
      const on = isBlinkEnabled(id);
      entries.push({ label: on ? "Disable Button Blink" : "Enable Button Blink", path: on ? "UI/Neocom/ConfigBlinkOff" : "UI/Neocom/ConfigBlinkOn", run: () => {
        setBlinkEnabled(id, !on);
        if (on && this.blinks.delete(id)) this.paintIndicators();
      } });
      if (id === "agency") entries.push(null);
      if (id !== "charactersheet" && id !== "help") entries.push({ label: "Icon Color", path: "UI/Neocom/IconColorMenu", run: () => openColorPanel(id) });
      if (wm) entries.push(null, { label: this.word("/Carbon/UI/Common/Close", "Close"), path: "/Carbon/UI/Common/Close", run: wm.close });
      return entries;
    };
    const wireButtonMenu = (button: HTMLElement, id: string) => {
      button.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        event.stopPropagation();
        neocomTipOff();
        menuAt = { x: event.clientX, y: event.clientY };
        rowMenu.open(event.clientX, event.clientY, buttonEntries(id));
      });
    };
    // ButtonEveMenu.GetMenu = neocomSvc.GetMenu: Lock Neocom, Disable Light Background, Create group, Turn Autohide On, Align
    // Right, Disable all button blinking, Reset buttons (and, for ROLEMASK_ELEVATEDPLAYER, Reload / Toggle Insider - left out)
    const eveButtonEntries = (): (ContextEntry | null)[] => {
      const all = isAllBlinkEnabled();
      return [
        isSizeLocked()
          ? { label: "Unlock Neocom", path: "UI/Neocom/UnlockNeocom", run: () => setSizeLocked(false) }
          : { label: "Lock Neocom", path: "UI/Neocom/LockNeocom", run: () => setSizeLocked(true) },
        isLightBackground()
          ? { label: "Disable Light Background", path: "/Carbon/UI/Controls/Window/DisableLightBackground", run: () => applyLightBackground(false) }
          : { label: "Enable Light Background", path: "/Carbon/UI/Controls/Window/EnableLightBackground", run: () => applyLightBackground(true) },
        null,
        // BtnDataNodeRoot.AddNewGroup: NeocomGroupNamePopup, then a group at the end (its label the name, else Button Group)
        { label: "Create group", path: "UI/Neocom/CreateNewGroup", run: () => askGroupName("", "", (label, abbrev) => {
          const list = currentButtons();
          const name = label || this.word("UI/Neocom/ButtonGroup", "Button Group");
          let key = `group_${name}`;
          for (let n = 2; list.some((e) => entryKey(e) === key); n++) key = `group_${name}_${n}`;
          keepButtons([...list, { group: key, label: name, abbrev, ids: [] }]);
          renderButtons();
        }) },
        null,
        isAutoHideActive()
          ? { label: "Turn Autohide Off", path: "UI/Neocom/AutohideOff", run: () => { setAutoHideActive(false); autoHide.stop(); autoHide.unhide(); } }
          : { label: "Turn Autohide On", path: "UI/Neocom/AutohideOn", run: () => { setAutoHideActive(true); autoHide.start(); } },
        isAlignedRight()
          ? { label: "Align Left", path: "UI/Neocom/AlignLeft", run: () => { close(); applyAlignRight(false); } }
          : { label: "Align Right", path: "UI/Neocom/AlignRight", run: () => { close(); applyAlignRight(true); } },
        { label: all ? "Disable all button blinking" : "Enable all button blinking", path: all ? "UI/Neocom/ConfigAllBlinkOff" : "UI/Neocom/ConfigAllBlinkOn", run: () => {
          setAllBlinkEnabled(!all);
          if (all && this.blinks.size) { this.blinks.clear(); this.paintIndicators(); }
        } },
        // ResetNeocomButtons: AskRestartNeocomButtons (YESNO), then neocomButtonRawData cleared and the width back to 48
        { label: "Reset buttons", path: "UI/Neocom/ResetButtons", run: () => {
          void (this.ask?.("AskRestartNeocomButtons", "Are you sure you want to reset the Neocom buttons?") ?? Promise.resolve(true)).then((yes) => {
            if (!yes) return;
            keepButtons(null);
            applyNeocomWidth(48);
            renderButtons();
          });
        } },
      ];
    };
    const wireRowMenu = (row: HTMLElement, kind: "group" | "command" | "footer", id: string | null) => {
      row.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        event.stopPropagation();
        menuAt = { x: event.clientX, y: event.clientY };
        rowMenu.open(event.clientX, event.clientY, rowEntries(kind, id));
      });
      // a command dragged from the EVE menu onto the bar (NeocomContainer.OnDragEnter / OnDropData -> OnBtnDataDropped:
      // AddButtonToRoot at the index of the button under it, or last), the drop line shown meanwhile
      if (id && id !== "newEdenStore") row.addEventListener("mousedown", (down) => {
        if (down.button !== 0) return;
        const move = (e: MouseEvent) => showDropLine(dropIndexAt(e.clientX, e.clientY));
        const up = (e: MouseEvent) => {
          document.removeEventListener("mousemove", move, true);
          document.removeEventListener("mouseup", up, true);
          const at = dropIndexAt(e.clientX, e.clientY);
          showDropLine(null);
          if (at === null) return;
          close();
          // OnBtnDataDropped: a group dropped comes without the commands the Neocom has already
          if (kind === "group") { pinGroup(id, at, true); return; }
          const ids = withoutID(currentButtons(), id);
          ids.splice(Math.min(at, ids.length), 0, id);
          keepButtons(ids);
          renderButtons();
        };
        document.addEventListener("mousemove", move, true);
        document.addEventListener("mouseup", up, true);
      });
    };
    // PanelEveMenu.ConstructMainCont: the search field (NeoComeSearchField, PanelEntryBase.default_height 48 high, hint
    // UI/Search/SearchForFunction, focused when the menu opens and cleared on focus) above main (the groups and the
    // footer) and function_container (the filter's commands, hidden until a filter is typed)
    const search = document.createElement("input");
    search.className = "eve-menu-search";
    search.type = "text";
    search.placeholder = "Search for function";
    search.setAttribute("aria-label", "Search for function");
    const main = document.createElement("div");
    main.className = "eve-menu-main";
    const functions = document.createElement("div");
    functions.className = "eve-menu-functions";
    functions.hidden = true;
    menu.append(search, main, functions);
    // CollectCommands: each group's commands, then the footer's (the page's ones with a window; ConstructFunctionButtons
    // skips a command uicore.cmd has none for)
    const commands: { id: string; label: string; icon: string }[] = [];
    for (const g of EVE_MENU) for (const item of g.items) {
      if (!item.id || item.id === "jobboard" && !boardAvailable || item.id === "journal" && jobBoardMode !== "without-missions") continue;
      commands.push({ id: item.id, label: item.label, icon: item.icon });
    }
    for (const item of EVE_MENU_FOOTER) commands.push(item);
    let selection = 0;
    const rows = () => [...functions.children].filter((c) => (c as HTMLElement).style.display !== "none") as HTMLElement[];
    const paintSelection = () => rows().forEach((r, i) => r.classList.toggle("selected", i === selection));
    const runFilter = () => {
      const filter = search.value.trim().toLowerCase();
      if (!filter) { main.hidden = false; functions.hidden = true; return; }
      main.hidden = true;
      functions.hidden = false;
      sub.hidden = true;
      functions.replaceChildren();
      for (const cmd of eveMenuFilter(commands, filter)) {
        const row = entry(cmd.label, cmd.icon, false);
        row.dataset.ncRow = cmd.id;
        tintIcon(row, cmd.id);
        if (this.unavailable.has(cmd.id)) row.style.display = "none";
        wireRowMenu(row, EVE_MENU_FOOTER.some((i) => i.id === cmd.id) ? "footer" : "command", cmd.id);
        row.addEventListener("click", () => { close(); open(cmd.id); });
        functions.appendChild(row);
      }
      paintSelection();
    };
    search.addEventListener("input", runFilter);
    search.addEventListener("focus", () => { search.value = ""; runFilter(); });
    search.addEventListener("keydown", (event) => {
      if (functions.hidden) return;
      // MoveFilterSelectionDown / Up (Up may leave nothing selected, at -1); ExecFilter on return: the selected row, or the first
      if (event.key === "ArrowDown") { selection = Math.min(selection + 1, rows().length - 1); paintSelection(); event.preventDefault(); }
      else if (event.key === "ArrowUp") { if (selection >= 0) selection -= 1; paintSelection(); event.preventDefault(); }
      else if (event.key === "Enter") {
        const list = rows();
        const pick = selection >= 0 && selection < list.length ? list[selection] : list[0];
        if (pick) { event.preventDefault(); pick.click(); }
      }
    });
    for (const g of EVE_MENU) {
      const el = entry(g.label, g.icon, true);
      const gid = eveMenuGroupID(g);
      el.dataset.ncRow = gid;
      tintIcon(el, gid);
      wireRowMenu(el, "group", gid);
      this.menuEntries.push({ el, ids: g.items.flatMap((i) => (i.id ? [i.id] : [])), sub: false });
      const show = () => {
        sub.replaceChildren();
        this.menuEntries = this.menuEntries.filter((m) => !m.sub);
        for (const item of g.items) {
          if (item.id === "jobboard" && !boardAvailable || item.id === "journal" && jobBoardMode !== "without-missions") continue;
          const c = entry(item.label, item.icon, false);
          if (item.id) { c.dataset.ncRow = item.id; tintIcon(c, item.id); }
          if (item.id) {
            const id = item.id;
            c.dataset.uiPointer = neocomPointerName(id);
            if (this.unavailable.has(id)) c.style.display = "none";
            this.menuEntries.push({ el: c, ids: [id], sub: true });
            // PanelEntryBase.OnMouseExit: SetHasNewActivityOff, ClearBlinkHint, SetBlinkingOff
            c.addEventListener("mouseleave", () => { neocomTipOff(); if (!this.buttons.has(id) && this.blinks.delete(id)) this.paintIndicators(); });
            // PanelEntryBase.LoadTooltipPanel: the command tooltip and the blink hint in THEME_ALERT
            c.addEventListener("mouseenter", () => neocomTipOn(c, id, this.buttons.has(id) ? "" : this.blinks.get(id)?.hint ?? ""));
          }
          if (item.id === null) { c.disabled = true; c.title = "Not in the play page yet"; }
          else { wireRowMenu(c, "command", item.id); c.addEventListener("click", () => { close(); open(item.id!); }); }
          sub.appendChild(c);
        }
        this.paintIndicators();
        sub.style.top = `${el.getBoundingClientRect().top}px`;
        sub.hidden = false;
        // CheckPanelPosition (PANEL_SHOWONSIDE): beside the trigger - at the EVE menu's right with the Neocom on the left,
        // at the group entry's left less the panel's width with it on the right (natively 8 over the menu: 2080 for 2300)
        sub.style.left = isAlignedRight() ? `${el.getBoundingClientRect().left - sub.offsetWidth}px` : `${menu.getBoundingClientRect().right}px`;
        enter(sub);
      };
      el.addEventListener("mouseenter", show);
      el.addEventListener("click", show);
      main.appendChild(el);
    }
    const footer = document.createElement("div");
    footer.className = "eve-menu-footer";
    for (const item of EVE_MENU_FOOTER) {
      const button = entry(item.label, item.icon, false);
      wireRowMenu(button, "footer", item.id);
      button.addEventListener("mouseenter", () => { sub.hidden = true; });
      button.addEventListener("focus", () => { sub.hidden = true; });
      button.addEventListener("click", () => { close(); open(item.id); });
      footer.appendChild(button);
      if (item.id === "omegaUpsell") {
        const spacer = document.createElement("div");
        spacer.className = "eve-menu-spacer";
        footer.appendChild(spacer);
      }
    }
    main.appendChild(footer);
    document.body.appendChild(menu);
    document.body.appendChild(sub);
    const chatPanel = document.createElement("div");
    chatPanel.className = "eve-menu-sub nc-chat-panel";
    chatPanel.setAttribute("role", "group");
    chatPanel.setAttribute("aria-label", "Chat channels");
    chatPanel.hidden = true;
    let chatTrigger: HTMLElement | null = null;
    let chatContext = false;
    const closeChat = (focus = false) => {
      chatPanel.hidden = true;
      this.chatRows.clear();
      chatTrigger?.setAttribute("aria-expanded", "false");
      if (focus) chatTrigger?.focus();
      chatTrigger = null;
    };
    const showChat = (trigger: HTMLElement, context?: MouseEvent) => {
      const toggle = chatTrigger === trigger && chatContext === Boolean(context);
      closeChat();
      close();
      const fromOverflow = panel.contains(trigger);
      if (!fromOverflow) panel.hidden = true;
      neocomTipOff();
      if (toggle) return;
      chatTrigger = trigger;
      chatContext = Boolean(context);
      const directory: ChatRailEntry = { channel: "", label: chatContext ? "Open Channels" : NEOCOM_TOOLTIPS.channels!.name, select: () => open("channels") };
      const rows = chatContext ? [directory] : [directory, ...(chatEntries?.() ?? [])];
      chatPanel.replaceChildren(...rows.map((row, index) => {
        const button = entry(row.label, index === 0 ? icon("chatchannels") :
          clientTexture("res:/UI/Texture/eveicon/system_icons/chat_bubble_16px.png"), false);
        if (index === 0) button.dataset.uiPointer = CHAT_POINTERS.channels;
        if (index > 0) {
          button.classList.add("nc-chat-channel");
          button.title = row.label;
          this.chatRows.set(row.channel, button);
          this.paintChatRow(button, row.channel);
        }
        button.addEventListener("click", () => {
          if (fromOverflow) { panel.hidden = true; overflow.focus(); }
          closeChat(!fromOverflow);
          row.select();
        });
        return button;
      }));
      const rect = trigger.getBoundingClientRect();
      const pointer = context && (context.clientX !== 0 || context.clientY !== 0) ? context : null;
      chatPanel.hidden = false;
      // ButtonChat.ToggleNeocomPanel: a PanelGroup placed by CheckPanelPosition (placeBeside); off the overflow panel's row
      // beside that row, and a right-click menu at the pointer, as before
      if (pointer || fromOverflow) {
        chatPanel.style.left = `${Math.max(0, Math.min(pointer?.clientX ?? rect.right, innerWidth - chatPanel.offsetWidth))}px`;
        chatPanel.style.top = `${Math.max(0, Math.min(pointer?.clientY ?? rect.top, innerHeight - chatPanel.offsetHeight))}px`;
      } else placeBeside(chatPanel, trigger);
      trigger.setAttribute("aria-expanded", "true");
      chatPanel.querySelector("button")?.focus();
    };
    document.body.appendChild(chatPanel);
    this.menuParts = [menu, sub, chatPanel];
    const eveButton = this.root.querySelector<HTMLElement>(".eve")!;
    // ButtonEveMenu is a BaseNeocomButton on the EVE menu's root node: its ButtonIndicator, newActivityFill and blink
    eveButton.append(this.indicator("eveMenu"));
    eveButton.addEventListener("mouseenter", () => { if (menu.hidden) neocomTipOn(eveButton, "eveMenu"); });
    eveButton.addEventListener("mouseleave", neocomTipOff);
    eveButton.addEventListener("mousedown", neocomTipOff);
    this.root.querySelector(".eve")!.addEventListener("contextmenu", (e) => {
      const event = e as MouseEvent;
      event.preventDefault();
      event.stopPropagation();
      rowMenu.open(event.clientX, event.clientY, eveButtonEntries());
    });
    this.root.querySelector(".eve")!.addEventListener("click", (e) => {
      closeChat();
      e.stopPropagation(); menu.hidden = !menu.hidden; sub.hidden = true;
      const r = this.root.getBoundingClientRect();
      menu.style.left = isAlignedRight() ? `${r.left - menu.offsetWidth}px` : `${r.right}px`; menu.style.top = `${r.top}px`; menu.style.height = `${r.height}px`;
      if (!menu.hidden) { autoHide.unhide(); selection = 0; search.value = ""; runFilter(); search.focus(); enter(menu); }
    });
    menu.addEventListener("click", (e) => e.stopPropagation());
    sub.addEventListener("click", (e) => e.stopPropagation());
    document.addEventListener("click", () => { close(); closeChat(); }, { signal });
    document.addEventListener("contextmenu", () => closeChat(), { signal });
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || chatPanel.hidden) return;
      event.preventDefault();
      event.stopPropagation();
      closeChat(true);
    }, { capture: true, signal });
    const wireChatTrigger = (button: HTMLButtonElement) => {
      button.setAttribute("aria-expanded", "false");
      button.addEventListener("click", (event) => { event.stopPropagation(); showChat(button); });
      button.addEventListener("contextmenu", (event) => { event.preventDefault(); event.stopPropagation(); showChat(button, event); });
    };
    // ButtonCharacterIcon: first under the EVE button (the live client, gridcheck g250: charSheetBtn at 48, its charPic
    // 48 x 48, OpenCharactersheet); ButtonSkills follows it
    const sheet = document.createElement("button");
    sheet.className = "nc-btn nc-portrait";
    sheet.dataset.uiPointer = neocomPointerName("charactersheet");
    sheet.setAttribute("aria-label", "Character Sheet");
    this.portrait.alt = "";
    this.portrait.style.visibility = "hidden";
    sheet.append(this.portrait, this.indicator("charactersheet"));
    // its blink, new activity and indicator are its own (ButtonCharacterIcon on the char sheet root's node), not the EVE button's
    this.buttons.set("charactersheet", sheet);
    sheet.addEventListener("click", () => { neocomTipOff(); open("charactersheet"); });
    sheet.addEventListener("mouseenter", () => neocomTipOn(sheet, "charactersheet"));
    sheet.addEventListener("mouseleave", neocomTipOff);
    wireButtonMenu(sheet, "charactersheet");
    list.appendChild(sheet);
    // ButtonSkills: under the portrait (the live client, gridcheck g265: skillsBtn at 96, 48 x 48, OpenSkillsWindow)
    const skills = this.skills;
    skills.className = "nc-btn nc-skills";
    skills.dataset.uiPointer = neocomPointerName("skills");
    skills.setAttribute("aria-label", "Skills");
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 48 48");
    svg.setAttribute("class", "nc-sk-gauges");
    for (const [cls, r, w] of [["nc-sk-bg", 14, 12], ["nc-sk-plan", 18, 4], ["nc-sk-skill", 11, 4]] as const) {
      const c = document.createElementNS(svgNS, "circle");
      c.setAttribute("class", cls);
      c.setAttribute("cx", "24"); c.setAttribute("cy", "24"); c.setAttribute("r", String(r));
      c.setAttribute("stroke-width", String(w));
      c.setAttribute("transform", "rotate(-90 24 24)");
      svg.append(c);
    }
    const warn = document.createElement("img");
    warn.className = "nc-sk-icon";
    warn.alt = "";
    warn.src = clientTexture("res:/UI/Texture/classes/Skills/warningIcon.png");
    skills.append(svg, warn, this.indicator("skills"));
    // ButtonSkills is a BaseNeocomButton on the skills root's node: its blink (the base BlinkOnce - the warning / pause icon's glow and
    // blinkSprite; ShouldBlinkIcon is never called), new-activity fill and indicator its own, not the EVE button's
    this.buttons.set("skills", skills);
    this.setSkills(null);
    skills.addEventListener("click", () => { neocomTipOff(); open("skills"); });
    // ButtonSkillsTooltipPanel (LoadStandardSpacingOld, cells 8 apart): AddLabelShortcut(Skills, OpenSkillsWindow), then
    // with no skill in training UI/Neocom/NoSkillHint in THEME_ALERT and NoSkillHintSubtext (the live client, gridcheck
    // g266: 282 x 102, the lines at 16 / 42 / 68). In training it goes on to the tracked plan's gauge, Skill in Training,
    // the skill bar with the time left and the skill's description - not on the page yet: the label row alone.
    skills.addEventListener("mouseenter", () => tooltipDue(skills, () => {
      // a skill in training: ButtonSkillsTooltipPanel's own rows (the page's data through skillTip)
      // (the queue not known yet, as right after the page loads: asked too, the label alone only where it has none)
      if ((this.skillState === null || this.skillState.training) && this.skillTip) {
        const ask = this.skillTip;
        void ask().then((t) => {
          if (!skills.matches(":hover")) return;
          if (t) showSkillTrainingTooltip(skills, "Skills", shortcutOf("OpenSkillsWindow"), t);
          else showPlain();
        }).catch(() => showPlain());
        return;
      }
      showPlain();
    }));
    const showPlain = () => {
      const idle = this.skillState !== null && !this.skillState.training;
      showLabelShortcutTooltip(skills, "Skills", shortcutOf("OpenSkillsWindow"), idle
        ? [{ text: "You have no skills in training!", color: "rgb(243, 144, 88)" }, "Click to find Skill Plans or Skills to train"] : [], "left", true);
    };
    skills.addEventListener("mouseleave", neocomTipOff);
    wireButtonMenu(skills, "skills");
    list.appendChild(skills);
    const makeButton = (b: NeocomButton): HTMLElement => {
      const el = document.createElement("button");
      el.className = "nc-btn";
      el.dataset.uiPointer = neocomPointerName(b.id);
      el.setAttribute("aria-label", b.label);
      el.innerHTML = `<img src="${b.icon}" alt="">`;
      tintIcon(el, b.id);
      el.append(this.indicator(b.id));
      this.buttons.set(b.id, el);
      if (b.id === "chat") wireChatTrigger(el);
      // ButtonWindow.OnClickCommand: a bar button's click toggles its window (open says it came from the bar)
      else {
        wireButtonMenu(el, b.id);
        el.addEventListener("click", (event) => {
          neocomTipOff();
          const group = this.temporaryWindowGroup(b.id);
          if (group) { event.stopPropagation(); toggleTemporaryWindowGroup(el, b.id, group); }
          else open(b.id, "button");
        });
      }
      el.addEventListener("mouseenter", () => {
        const bl = this.blinks.get(b.id);
        // GetBlinkHint: the blink hint, then the unseen items' hint under it
        if (b.id !== "chat" || chatPanel.hidden) neocomTipOn(el, b.id === "chat" ? "channels" : b.id,
          [bl?.hint ?? "", this.unseen.get(b.id) ?? ""].filter(Boolean).join("\n"), b.id === "wallet" ? this.walletTip : null);
        if (bl) { bl.left = 0; bl.newUntil = 0; this.paintIndicators(); }
      });
      el.addEventListener("mouseleave", () => {
        neocomTipOff();
        const bl = this.blinks.get(b.id);
        if (bl) { bl.hint = ""; if (!this.important(b.id)) this.blinks.delete(b.id); this.paintIndicators(); }
      });
      return el;
    };
    // fixedButtonCont (the live client, g291): over the clock, between two 1 px lines in white 0.2 - AURA guidance, Daily
    // Login Campaigns (gift.png) and the Aurum store; here the one the page has a window for. Under it the 30 high
    // ResourceLoadingIndicator's place.
    // NeocomContainer.CheckOverflow: the buttons whose foot passes the button container's height hidden, and then the
    // OverflowButton (20 high, padBottom 1, over the fixed buttons: caret_right 16 in SILVER_GREY, white under the
    // mouse) shown; a click (SOUND_BUTTON_CLICK) toggles PanelOverflow beside it - a PanelGroup of the hidden buttons
    const overflow = document.createElement("button");
    overflow.className = "nc-overflow";
    overflow.setAttribute("aria-label", "More");
    overflow.hidden = true;
    overflow.innerHTML = `<img src="${clientTexture("res:/UI/Texture/eveicon/system_icons/caret_right_16px.png")}" alt="">`;
    const panel = document.createElement("div");
    panel.className = "eve-menu-sub nc-overflow-panel";
    panel.hidden = true;
    document.body.appendChild(panel);
    this.menuParts.push(panel);
    const defaults = new Map(NEOCOM_DEFAULT.map((b) => [b.id, b]));
    // a pinned EVE menu command: its entry's label and icon
    const pinnable = new Map<string, NeocomButton>();
    for (const g of EVE_MENU) for (const item of g.items) if (item.id) pinnable.set(item.id, { id: item.id, label: item.label, icon: item.icon });
    for (const item of EVE_MENU_FOOTER) pinnable.set(item.id, item);
    const mainIDs = new Set<string>();
    const mainEls: HTMLElement[] = [];
    const check = () => {
      const listEl = list as HTMLElement;
      const h = listEl.clientHeight;
      const hidden: string[] = [];
      for (const [id, el] of this.buttons) {
        if (!mainIDs.has(id) || el.parentElement !== listEl) continue;
        const out = el.offsetTop - listEl.offsetTop + el.offsetHeight > h + 0.5;
        el.style.visibility = out ? "hidden" : "";
        if (out) hidden.push(id);
      }
      overflow.hidden = hidden.length === 0;
      this.overflowIDs = hidden;
      if (!hidden.length) panel.hidden = true;
    };
    overflow.addEventListener("click", (e) => {
      closeChat();
      e.stopPropagation();
      void playUiEvent("ui_button_soft4_play");
      if (!panel.hidden) { panel.hidden = true; return; }
      panel.replaceChildren();
      for (const id of this.overflowIDs) {
        const b = defaults.get(id) ?? pinnable.get(id);
        if (!b || this.unavailable.has(id)) continue;
        const c = document.createElement("button");
        c.className = "eve-menu-entry";
        c.dataset.uiPointer = neocomPointerName(id);
        c.innerHTML = `<img src="${b.icon}" alt=""><span></span>`;
        c.querySelector("span")!.textContent = b.label;
        if (id === "chat") wireChatTrigger(c);
        else c.addEventListener("click", () => { panel.hidden = true; open(id); });
        panel.appendChild(c);
      }
      panel.hidden = false;
      placeBeside(panel, overflow);
    });
    document.addEventListener("click", () => { panel.hidden = true; }, { signal });
    const observer = new ResizeObserver(check);
    observer.observe(list as HTMLElement);
    signal.addEventListener("abort", () => observer.disconnect(), { once: true });
    // the main buttons from the kept list: each a default button or a pinned EVE menu command (the job board only where
    // it is on), the overflow checked again
    // the main buttons in their order on the bar, and where a drop at (x, y) lands: the index of the button under it, the
    // end over the rest of the bar, none off it (OnButtonDragEnter / OnNeocomTaskbarMouseEnter)
    const placed = () => [...list.children].filter((c): c is HTMLElement => c instanceof HTMLElement && !!c.dataset.ncId && mainIDs.has(c.dataset.ncId));
    const dropIndexAt = (x: number, y: number): number | null => {
      const r = this.root.getBoundingClientRect();
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) return null;
      const els = placed();
      const i = els.findIndex((el) => { const b = el.getBoundingClientRect(); return y >= b.top && y < b.bottom; });
      return i >= 0 ? i : els.length;
    };
    // dropIndicatorLine: grey 0.7 at 0.3, the bar's width, at the top of the button it goes before
    const dropLine = document.createElement("div");
    dropLine.className = "nc-drop-line";
    dropLine.hidden = true;
    this.root.appendChild(dropLine);
    const showDropLine = (index: number | null) => {
      if (index === null) { dropLine.hidden = true; return; }
      const els = placed();
      const rr = this.root.getBoundingClientRect();
      const ref = els[index];
      const last = els[els.length - 1];
      const top = ref ? ref.getBoundingClientRect().top : last ? last.getBoundingClientRect().bottom : rr.top;
      dropLine.style.top = `${top - rr.top}px`;
      dropLine.hidden = false;
    };
    // BaseNeocomButton dragged (not while the Neocom is locked): it swaps with the button whose slot it passes
    // (_CheckSwitch / _GetButtonByXCoord), the order kept when it is let go (OnButtonDragEnd)
    const wireButtonDrag = (el: HTMLElement) => {
      el.addEventListener("mousedown", (down) => {
        if (down.button !== 0 || isSizeLocked()) return;
        let dragging = false;
        let target: HTMLElement | null = null;
        const move = (e: MouseEvent) => {
          if (!dragging && Math.abs(e.clientY - down.clientY) < 4) return;
          if (!dragging) { dragging = true; el.classList.add("nc-dragging"); neocomTipOff(); }
          const els = placed();
          const first = els[0]?.getBoundingClientRect().top ?? 0;
          const size = el.getBoundingClientRect().height || 48;
          const at = Math.max(0, Math.min(els.length - 1, Math.floor((e.clientY - first) / size)));
          const now = els.indexOf(el);
          // _CheckSwitch: over a group (and not a group itself) the button goes into it when let go, not past it
          const over = els[at];
          for (const g of els) g.classList.toggle("nc-drop-target", g === over && g !== el && !!g.dataset.ncGroup && !el.dataset.ncGroup);
          if (over && over !== el && over.dataset.ncGroup && !el.dataset.ncGroup) { target = over; return; }
          target = null;
          if (at !== now) {
            const ref = els[at]!;
            list.insertBefore(el, at > now ? ref.nextSibling : ref);
          }
        };
        const up = () => {
          document.removeEventListener("mousemove", move, true);
          document.removeEventListener("mouseup", up, true);
          if (!dragging) return;
          el.classList.remove("nc-dragging");
          for (const g of placed()) g.classList.remove("nc-drop-target");
          const byKey = new Map(currentButtons().map((x) => [entryKey(x), x] as const));
          let next = placed().map((x) => byKey.get(x.dataset.ncId!)).filter((x): x is NeocomEntry => x !== undefined);
          // OnButtonDragEnd -> AddToFolder: the button moved into the group it was let go over
          if (target) {
            const id = el.dataset.ncId!;
            const key = target.dataset.ncId!;
            next = withoutID(next, id).map((x) => (isGroup(x) && x.group === key ? { ...x, ids: [...x.ids, id] } : x));
            keepButtons(next);
            renderButtons();
            return;
          }
          keepButtons(next);
          // the click that ends a drag opens nothing
          el.addEventListener("click", (c) => { c.stopImmediatePropagation(); c.preventDefault(); }, { capture: true, once: true });
        };
        document.addEventListener("mousemove", move, true);
        document.addEventListener("mouseup", up, true);
      });
    };
    // ButtonGroup: folder.png, its abbreviation under it (EveLabelMedium in SILVER_GREY, 6 up from the foot); a click
    // toggles its PanelGroup beside it (ToggleNeocomPanel, PANEL_SHOWONSIDE) - a row per button in it; its menu Unpin From
    // Neocom (the group and its buttons) and Edit (NeocomGroupNamePopup with its name and abbreviation)
    const groupPanel = document.createElement("div");
    groupPanel.className = "eve-menu-sub nc-group-panel";
    groupPanel.hidden = true;
    document.body.appendChild(groupPanel);
    this.menuParts.push(groupPanel);
    groupPanel.addEventListener("click", (e) => e.stopPropagation());
    document.addEventListener("click", () => { groupPanel.hidden = true; }, { signal });
    let groupOpen: string | null = null;
    const toggleTemporaryWindowGroup = (anchor: HTMLElement, id: string, group: TemporaryWindowGroup): void => {
      if (group.windows.length < 2) { group.windows[0]?.click(); return; }
      if (!groupPanel.hidden && groupOpen === id) { groupPanel.hidden = true; return; }
      close();
      groupOpen = id;
      groupPanel.replaceChildren();
      for (const window of group.windows) {
        const row = entry(window.label || group.label, group.icon, false);
        row.dataset.ncWindow = window.id;
        row.addEventListener("click", () => { groupPanel.hidden = true; window.click(); });
        groupPanel.appendChild(row);
      }
      groupPanel.hidden = false;
      placeBeside(groupPanel, anchor);
      enter(groupPanel);
    };
    const makeGroupButton = (g: NeocomGroup): HTMLElement => {
      const el = document.createElement("button");
      el.className = "nc-btn nc-group";
      el.setAttribute("aria-label", g.label);
      el.title = g.label;
      el.innerHTML = `<img src="${g.icon ?? clientTexture("res:/ui/Texture/WindowIcons/folder.png")}" alt=""><span class="nc-group-abbrev"></span>`;
      tintIcon(el, g.group);
      el.querySelector("span")!.textContent = g.abbrev;
      el.append(this.indicator(g.group));
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        neocomTipOff();
        if (!groupPanel.hidden && groupOpen === g.group) { groupPanel.hidden = true; return; }
        close();
        groupOpen = g.group;
        groupPanel.replaceChildren();
        for (const id of g.ids) {
          const b = defaults.get(id) ?? pinnable.get(id);
          if (!b || this.unavailable.has(id)) continue;
          const c = entry(b.label, b.icon, false);
          c.addEventListener("click", () => { groupPanel.hidden = true; open(id); });
          groupPanel.appendChild(c);
        }
        if (!groupPanel.childElementCount) {
          const empty = document.createElement("div");
          empty.className = "nc-group-empty";
          empty.textContent = this.word("UI/Neocom/GroupEmpty", "Group is empty");
          groupPanel.appendChild(empty);
        }
        groupPanel.hidden = false;
        placeBeside(groupPanel, el);
        enter(groupPanel);
      });
      el.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        event.stopPropagation();
        rowMenu.open(event.clientX, event.clientY, [
          { label: "Unpin From Neocom", path: "UI/Neocom/UnpinFromNeocom", run: () => { keepButtons(currentButtons().filter((x) => entryKey(x) !== g.group)); renderButtons(); } },
          { label: "Edit", path: "UI/Neocom/Edit", run: () => askGroupName(g.label, g.abbrev, (label, abbrev) => {
            keepButtons(currentButtons().map((x) => (isGroup(x) && x.group === g.group ? { ...x, label: label || x.label, abbrev } : x)));
            renderButtons();
          }) },
        ]);
      });
      return el;
    };
    renderButtons = () => {
      for (const el of mainEls.splice(0)) el.remove();
      for (const id of mainIDs) { this.buttons.delete(id); this.indicators.delete(id); }
      mainIDs.clear();
      this.groupOf.clear();
      for (const item of currentButtons()) if (isGroup(item)) for (const c of item.ids) if (!this.groupOf.has(c)) this.groupOf.set(c, item.group);
      groupPanel.hidden = true;
      for (const item of currentButtons()) {
        if (isGroup(item)) {
          if (mainIDs.has(item.group)) continue;
          const el = makeGroupButton(item);
          el.dataset.ncId = item.group;
          el.dataset.ncGroup = "1";
          wireButtonDrag(el);
          this.buttons.set(item.group, el);
          mainIDs.add(item.group);
          mainEls.push(el);
          list.appendChild(el);
          continue;
        }
        const id = item;
        const b = defaults.get(id) ?? pinnable.get(id);
        if (!b || mainIDs.has(id) || (id === "jobboard" && !boardAvailable)) continue;
        const el = makeButton(b);
        el.dataset.ncId = id;
        if (this.unavailable.has(id)) el.style.display = "none";
        wireButtonDrag(el);
        mainIDs.add(id);
        mainEls.push(el);
        list.appendChild(el);
      }
      this.refreshTemps();
      this.paintIndicators();
      requestAnimationFrame(check);
    };
    // neocomSvc.OnWindowOpened -> ConstructWindowButtonData: a window open whose button is nowhere on the Neocom gets one at
    // the end of the bar (BTNTYPE_WINDOW, its caption and icon, open); OnWindowClosed -> RemoveWindowButton takes it away
    const tempEls: HTMLElement[] = [];
    // in the order the windows were opened (each one appended as it comes)
    let tempOrder: string[] = [];
    this.refreshTemps = () => {
      if (groupPanel.querySelector("[data-nc-window]")) groupPanel.hidden = true;
      for (const el of tempEls.splice(0)) {
        const id = el.dataset.ncTemp!;
        if (this.buttons.get(id) === el) this.buttons.delete(id);
        el.remove();
      }
      const onBar = new Set(currentButtons().flatMap((e) => (isGroup(e) ? e.ids : [e])));
      tempOrder = tempOrder.filter((id) => this.windowStates.has(id));
      for (const id of this.windowStates.keys()) if (!tempOrder.includes(id)) tempOrder.push(id);
      for (const id of tempOrder) {
        if (onBar.has(id) || id === "auraGuidance" || id === "newEdenStore" || id === "chat" || id === "charactersheet" || id === "skills" || id === "loginRewards") continue;
        const group = this.temporaryWindowGroup(id);
        const b = group ? { id, label: group.label, icon: group.icon } : defaults.get(id) ?? pinnable.get(id);
        if (!b) continue;
        const el = makeButton(b);
        if (group) {
          el.title = b.label;
          const count = group.windows.length;
          if (count > 1) {
            const badge = document.createElement("span");
            badge.className = "nc-window-count";
            badge.textContent = String(count);
            el.appendChild(badge);
          }
        }
        el.classList.add("nc-temp");
        el.dataset.ncTemp = id;
        tempEls.push(el);
        list.appendChild(el);
      }
      this.paintIndicators();
    };
    this.refreshAvailability = () => {
      groupPanel.hidden = panel.hidden = true;
      for (const el of mainEls) {
        if (el.dataset.ncId) el.style.display = this.unavailable.has(el.dataset.ncId) ? "none" : "";
      }
      if (!functions.hidden) runFilter();
      requestAnimationFrame(check);
    };
    renderButtons();
    requestAnimationFrame(check);
    const fixed = document.createElement("div");
    fixed.className = "nc-fixed";
    const rewards = document.createElement("button");
    rewards.className = "nc-btn";
    rewards.setAttribute("aria-label", "Daily Login Campaigns");
    rewards.innerHTML = `<img src="${icon("gift")}" alt="">`;
    rewards.append(this.indicator("loginRewards"));
    this.buttons.set("loginRewards", rewards);
    wireButtonMenu(rewards, "loginRewards");
    rewards.addEventListener("click", () => { neocomTipOff(); open("loginRewards"); });
    // ButtonReward.LoadTooltipPanel replaces the base one: its label and description only, no blink / unseen hint
    rewards.addEventListener("mouseenter", () => neocomTipOn(rewards, "loginRewards"));
    rewards.addEventListener("mouseleave", neocomTipOff);
    // fixedButtonDataRoot (native-eve-menu-14558b): AURA guidance (a ButtonWindow), the login rewards (ButtonReward), the New
    // Eden Store (a ButtonWindow) - each a square of the Neocom's width between the two lines (UpdateFixedButtons)
    const footerItem = (id: string) => EVE_MENU_FOOTER.find((i) => i.id === id)!;
    const aura = makeButton(footerItem("auraGuidance"));
    const store = makeButton(footerItem("newEdenStore"));
    fixed.append(aura, rewards, store);
    const loading = document.createElement("div");
    loading.className = "nc-loading";
    // ResourceLoadingIndicator (30 high, TOBOTTOM): idle, loadingWheel_full.png 48 x 48 centred at 0.1 in COLORTYPE_UIHILIGHTGLOW
    // over its black 0.2 fill (the spinning wheel at 0, the download / load / queue bars hidden - the page streams no client
    // resources, so they stay so); its tooltip Tooltips/Neocom/ResourceLoadingIndicator in bold (native-eve-menu-14576)
    const wheel = document.createElement("span");
    wheel.className = "nc-loading-wheel";
    wheel.style.setProperty("--tex", `url("${clientTexture("res:/UI/Texture/loadingWheel_full.png")}")`);
    loading.appendChild(wheel);
    loading.addEventListener("mouseenter", () => tooltipDue(loading, () => showLabelShortcutTooltip(loading, this.word("Tooltips/Neocom/ResourceLoadingIndicator", "Resource loading"), "", [], "left")));
    loading.addEventListener("mouseleave", neocomTipOff);
    this.root.append(overflow, fixed, loading);
    this.clock.className = "nc-clock";
    this.root.appendChild(this.clock);
    // ClockButton.LoadTooltipPanel: AddCommandTooltip(OpenCalendar) - Calendar, no shortcut by default - then the EVE time
    // as FormatDateTime(dateFormat='full') in a plain AddLabelMedium (the live client, gridcheck g231: 144 x 76,
    // "2026.11.23 18:52" at 16,42)
    const clockTip = () => {
      const d = new Date();
      const two = (n: number) => String(n).padStart(2, "0");
      const when = `${d.getUTCFullYear()}.${two(d.getUTCMonth() + 1)}.${two(d.getUTCDate())} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
      showLabelShortcutTooltip(this.clock, "Calendar", shortcutOf("OpenCalendar"), [when], "left", true);
    };
    // ClockButton (a WrapperButton): OnMouseEnter SOUND_BUTTON_HOVER and the hover fill (play.css)
    this.clock.addEventListener("mouseenter", () => { void playUiEvent("ui_button_soft1_play"); tooltipDue(this.clock, clockTip); });
    this.clock.addEventListener("mouseleave", neocomTipOff);
    // ClockButton.OnClick: PlaySound(SOUND_BUTTON_CLICK), then OpenCalendar
    this.clock.addEventListener("click", () => { neocomTipOff(); void playUiEvent("ui_button_soft4_play"); open("calendar"); });
    const tick = () => {
      const d = new Date();
      this.clock.textContent = `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
    };
    // InGameClock._update_clock: CLOCK_LABEL_TEXT '<b>%2.2i:%2.2i</b>' of the EVE time, every CLOCK_UPDATE_SLEEP_TIME_MS 5000
    tick();
    setInterval(tick, 5_000);
  }
}
