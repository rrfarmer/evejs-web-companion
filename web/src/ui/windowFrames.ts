// What each desktop window's frame is in the client (carbonui Window): its icon (default_iconNum), whether its header is the
// small one, whether its content fills the frame, and which of the window actions it offers (default_isLockable,
// default_isCollapseable, default_isLightBackgroundConfigurable). Window._construct_header: DefaultWindowHeader 48 high with
// the 32 px icon and an 18 px caption, SmallWindowHeader 32 high with a 12 px one and no icon.

import { clientTexture } from "./skillGroupIcons.ts";
import type { TabID } from "./tabs.ts";

const W = "res:/UI/Texture/WindowIcons/";
const ICONS: Partial<Record<TabID, string>> = {
  capitalNavigation: `${W}capitalNavigation.png`,
  moonScan: "res:/UI/Texture/Icons/moonscan.png",
  shipConfig: `${W}fitting.png`,
  fitting: `${W}fitting.png`, fittingManagement: `${W}fittingManagement.png`, provisioning: `${W}fittingManagement.png`,
  reprocessing: `${W}Reprocess.png`, insurance: `${W}insurance.png`, repairShop: `${W}repairshop.png`, lpStore: `${W}lpstore.png`,
  securityOffice: `${W}concord.png`, market: `${W}market.png`, marketOrders: `${W}marketOrders.png`, industry: `${W}Industry.png`,
  shipTree: `${W}isis.png`, contracts: `${W}contracts.png`, createContract: `${W}contracts.png`, assets: `${W}assets.png`,
  compare: `${W}comparetool.png`, agents: `${W}agent.png`, finder: `${W}theAgency.png`, journal: `${W}journal.png`,
  paintTool: `${W}paint_tool.png`, shipSkinr: `${W}paint_tool.png`, locationSearch: `${W}peopleandplaces.png`,
  searchResults: `${W}peopleandplaces.png`, skills: `${W}skills.png`, planets: `${W}planets.png`, fleet: `${W}fleet.png`,
  fleetComposition: `${W}fleet.png`, fleetBroadcastSettings: `${W}fleet.png`, fleetAdvertEditor: `${W}fleet.png`,
  fleetJoinRequests: `${W}fleet.png`, fleetSetupSave: `${W}fleet.png`, fleetSetupList: `${W}fleet.png`, watchlist: `${W}fleet.png`,
  miningLedger: `${W}miningLedger.png`, moonMining: `${W}moonDrillScheduler.png`, structureBrowser: `${W}structureBrowser.png`,
  accessGroups: `${W}accessGroups.png`, mail: `${W}evemail.png`, contacts: `${W}peopleandplaces.png`, locations: `${W}locations.png`,
  channels: `${W}chatchannels.png`, wallet: `${W}wallet.png`, corpWallet: `${W}wallet.png`, redeem: `${W}redeemingQueue.png`,
  characterSheet: `${W}charactersheet.png`, corporation: `${W}corporation.png`, memberDetails: `${W}corporation.png`,
  medalDesigner: `${W}corporationdecorations.png`, routeWindow: `${W}settings.png`, log: `${W}log.png`, help: `${W}help.png`,
  omegaUpsell: `${W}upsell.png`, notepad: `${W}notepad.png`, calculator: `${W}calculator.png`, pointerWindow: `${W}UIHelper.png`,
  calendar: `${W}calendar.png`, settings: `${W}settings.png`, inventory: `${W}items.png`, metenoxTransfer: `${W}items.png`,
  jobBoard: `${W}loudspeaker_Icon58.png`,
  auraGuidance: "res:/UI/Texture/classes/careerPortal/aura/aura_icon_32x32.png",
};
/** Window.default_iconNum where the window names none. */
const OTHER = `${W}other.png`;

/** The windows with the 32 px header: the widgets, and the chat, whose header is its channels' tabs. */
const SMALL: ReadonlySet<TabID> = new Set<TabID>(["drones", "watchlist", "scanner", "chat", "miningScan", "systemLocations", "fpsMonitor"]);
/** default_apply_content_padding False: the window's own panels reach its frame. */
const UNPADDED: ReadonlySet<TabID> = new Set<TabID>(["market", "corporation", "shipSkinr", "omegaUpsell"]);

const FIXED: ReadonlySet<TabID> = new Set<TabID>(["finder"]);
const NOT_COLLAPSIBLE: ReadonlySet<TabID> = new Set<TabID>(["finder", "fitting", "characterSheet"]);
const PLAIN_BACKGROUND: ReadonlySet<TabID> = new Set<TabID>(["jobBoard"]);

export type WindowFrameKind = "default" | "bare" | "small";

export const windowIcon = (id: TabID): string => clientTexture(ICONS[id] ?? OTHER);
export const windowFrame = (id: TabID): WindowFrameKind => (SMALL.has(id) ? "small" : UNPADDED.has(id) ? "bare" : "default");
/** The window actions this window offers in its More menu. */
export const windowActions = (id: TabID): { lock: boolean; light: boolean; collapse: boolean } => ({
  lock: !FIXED.has(id), light: !PLAIN_BACKGROUND.has(id), collapse: !NOT_COLLAPSIBLE.has(id),
});
