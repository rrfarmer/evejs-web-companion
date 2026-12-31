import { formatTemplate, plainText } from "../bridge/clientWords.ts";
import { helpPointerLinksFromDrop, helpPointerUrl, parseHelpPointerUrl } from "../bridge/helpPointerLink.ts";
import { LINK_DRAG_TYPE } from "../bridge/skillPlanLink.ts";
import { clientTexture } from "../ui/skillGroupIcons.ts";
import { HUD_TARGETS, SCANNER_TARGETS } from "./legacyHudPointers.ts";
import { MODULE_SLOT_TARGETS, moduleSlotPointers } from "./legacyModulePointers.ts";
import type { ClientStore } from "../store/clientStore.ts";
import { EVE_MENU, NEOCOM_DEFAULT } from "./neocom.ts";
import { AGENCY_GROUPS, agencyPath } from "../ui/agencyContentGroups.ts";
import { MAP_CATEGORY_FILTERS, MAP_CATEGORY_NAMES, MAP_FILTER_NAMES, mapCategoryPointerName, mapFilterPointerName } from "./starMapPalette.ts";
import { CHARACTER_SHEET_POINTERS, CHAT_POINTERS, CONTRACT_POINTERS, CORPORATION_POINTERS, FITTING_POINTERS, FLEET_POINTERS, INDUSTRY_ACTIVITY_POINTERS, INDUSTRY_LOCATION_POINTERS, INDUSTRY_TAB_POINTERS, INVENTORY_POINTERS, LOBBY_POINTERS, MARKET_POINTERS, neocomPointerName, SKILLS_POINTERS, STAR_MAP_POINTERS, STATION_POINTERS, visiblePointerTarget, WALLET_POINTERS, type UiPointerTarget } from "./uiPointer.ts";

const industryParent = neocomPointerName("industry");
const contractsParent = neocomPointerName("contracts");
const corporationParent = neocomPointerName("corporation");
const fleetParent = neocomPointerName("fleet");
const characterSheetParent = neocomPointerName("charactersheet");
const skillsParent = neocomPointerName("skills");
const mapParent = neocomPointerName("map");
const menuOnlyPointers = new Set([industryParent, contractsParent, corporationParent, fleetParent]);
const extraNeocomPointers = new Set([...menuOnlyPointers, characterSheetParent]);
const extraNeocomEntries = EVE_MENU.flatMap(group => group.items)
  .flatMap(({ id, label, icon }) => id !== null && extraNeocomPointers.has(neocomPointerName(id)) ? [{ id, label, icon }] : []);
export const NEOCOM_POINTERS: readonly UiPointerTarget[] = [
  ...[...NEOCOM_DEFAULT, ...extraNeocomEntries].map(item => ({
    name: neocomPointerName(item.id), label: item.label, icon: item.icon,
  })),
  { name: skillsParent, label: "Skills" },
];
const tabIcon = clientTexture("res:/UI/Texture/Classes/HelpPointer/tabFlat.png");
const buttonIcon = clientTexture("res:/UI/Texture/Classes/HelpPointer/buttonFlat.png");
const starMap = STAR_MAP_POINTERS;
const starMapPointers: readonly UiPointerTarget[] = [
  { name: starMap.layout, label: "Map - Change Layout", parent: mapParent },
  { name: starMap.current, label: "Map - Focus Current Location", parent: mapParent },
  { name: starMap.home, label: "Map - Focus Home Station", parent: mapParent },
  { name: starMap.colors, label: "Map - Legend - Filter Visualization", parent: mapParent,
    icon: clientTexture("res:/UI/Texture/Icons/44_32_4.png") },
  { name: starMap.abstract, label: "Map - Toggle 2D Layout", parent: mapParent },
  { name: starMap.jumpRange, label: "Map - Toggle Jump Range Visualization" },
  { name: starMap.dataView, label: "Map - Toggle Persistent Data View", parent: starMap.abstract },
];
const skills = SKILLS_POINTERS;
const skillPointers: readonly UiPointerTarget[] = [
  { name: skills.plans, label: "Skill Plans", icon: tabIcon, parent: skillsParent },
  { name: skills.catalogue, label: "Skill Catalogue", icon: tabIcon },
  { name: skills.certified, label: "Certified Plans", icon: buttonIcon, parent: skills.plans },
  { name: skills.personal, label: "Personal Plans", icon: buttonIcon, parent: skills.plans },
  { name: skills.corporation, label: "Corporation Plans", icon: buttonIcon, parent: skills.plans },
  { name: skills.queue, label: "Training Queue", parent: skillsParent },
  { name: skills.applyPoints, label: "Apply skill points", parent: skillsParent,
    icon: clientTexture("res:/UI/Texture/classes/skilltrading/marketSkillinjector.png") },
];
const fleet = FLEET_POINTERS;
const fleetPointers: readonly UiPointerTarget[] = [
  { name: fleet.finder, label: "Find Fleets", icon: tabIcon, parent: fleetParent },
  { name: fleet.finderSettings, label: "Fleet Finder Settings", parent: fleet.finder },
  { name: fleet.roster, label: "My Fleet", icon: tabIcon, parent: fleetParent },
  { name: fleet.history, label: "Fleet History / Broadcasts", icon: tabIcon, parent: fleetParent },
  { name: fleet.historyFilter, label: "Fleet History Filter", parent: fleet.history },
  { name: fleet.respawn, label: "Active Recloners / Respawn", icon: tabIcon, parent: fleetParent },
  { name: fleet.settings, label: "Fleet Settings", parent: fleetParent,
    icon: clientTexture("res:/UI/Texture/eveicon/system_icons/more_vertical_16px.png") },
  { name: fleet.broadcastToggle, label: "Show/Hide fleet broadcasts", parent: fleetParent },
  { name: fleet.broadcastIcons, label: "Fleet Broadcasting Icons", parent: fleet.broadcastToggle },
  { name: fleet.broadcastScope, label: "Fleet Broadcast scope" },
  { name: fleet.needArmor, label: "Broadcast: Need Armor", parent: fleet.broadcastToggle,
    icon: clientTexture("res:/UI/Texture/classes/Fleet/Broadcast/32/needArmor.png") },
  { name: fleet.needShield, label: "Broadcast: Need Shield", parent: fleet.broadcastToggle,
    icon: clientTexture("res:/UI/Texture/classes/Fleet/Broadcast/32/needShield.png") },
];
const chat = CHAT_POINTERS;
const chatPointers: readonly UiPointerTarget[] = [
  { name: chat.local, label: "Local Chat Channel", icon: tabIcon },
  { name: chat.corp, label: "Corporation Chat Channel", icon: tabIcon },
  { name: chat.corpSettings, label: "Corporation Chat Settings", parent: chat.corp },
  { name: chat.corpMotd, label: "Reload Corporation Chat MOTD", parent: chat.corpSettings },
  { name: chat.fleet, label: "Fleet Chat Channel", icon: tabIcon },
  { name: chat.fleetSettings, label: "Fleet Chat Settings", parent: chat.fleet },
  { name: chat.fleetMotd, label: "Reload Fleet Chat MOTD", parent: chat.fleetSettings },
  { name: chat.channels, label: "Open Channel Window" },
  { name: chat.create, label: "Chat Channels - Create", parent: chat.channels,
    icon: clientTexture("res:/UI/Texture/Classes/HelpPointer/buttonFlat.png") },
];
const corp = CORPORATION_POINTERS;
const corporationPointers: readonly UiPointerTarget[] = [
  { name: corp.corporation, label: "Corporation Tab", icon: tabIcon, parent: corporationParent },
  { name: corp.alliance, label: "Alliances", icon: tabIcon, parent: corporationParent },
  { name: corp.admin, label: "Corporation Administration", icon: tabIcon, parent: corporationParent },
  { name: corp.home, label: "My Corporation", parent: corp.corporation },
  { name: corp.applications, label: "My Corp Applications", parent: corp.corporation },
  { name: corp.bulletins, label: "Corporation Bulletins", parent: corp.corporation },
  { name: corp.projects, label: "Corporation Projects", parent: corp.corporation },
  { name: corp.recruitSearch, label: "Find New Corporation", parent: corp.corporation },
  { name: corp.freelance, label: "Corporation - Freelance Jobs", parent: corp.corporation },
  { name: corp.assets, label: "Corporation - Assets", parent: corp.admin },
  { name: corp.recruitAds, label: "Corporation Ads", parent: corp.admin },
  { name: corp.brand, label: "Brand Management ", parent: corp.admin },
];
const sheet = CHARACTER_SHEET_POINTERS;
const characterSheetTabs: readonly UiPointerTarget[] = ([
  [sheet.character, "Character Sheet - Character", sheet.expand],
  [sheet.interactions, "Character Sheet - Interactions", sheet.expand],
  [sheet.pilotServices, "Pilot Services", sheet.expand],
  [sheet.personalization, "Character Sheet - Personalization", sheet.expand],
  [sheet.skins, "Character Sheet - SKINs", sheet.personalization],
  [sheet.emblems, "Character Sheet - Emblems", sheet.personalization],
  [sheet.home, "Home Station", sheet.character],
  [sheet.implants, "Augmentations", sheet.character],
  [sheet.jumpClones, "Jump Clones", sheet.character],
  [sheet.expert, "Expert Systems", sheet.character],
  [sheet.decorations, "Decorations", sheet.character],
  [sheet.titles, "Titles", sheet.decorations],
  [sheet.standings, "Standings", sheet.interactions],
  [sheet.killRights, "Kill Rights", sheet.interactions],
  [sheet.securityStatus, "Security Status", sheet.interactions],
  [sheet.combatLog, "Combat Log", sheet.interactions],
  [sheet.combatFilter, "Show Kills/Losses", sheet.combatLog],
] as const).map(([name, label, parent]) => ({ name, label, icon: tabIcon, parent }));
const fittingStats: readonly UiPointerTarget[] = ([
  [FITTING_POINTERS.capacitor, "Capacitor"],
  [FITTING_POINTERS.defense, "Defense"],
  [FITTING_POINTERS.drones, "Drones"],
  [FITTING_POINTERS.navigation, "Navigation"],
  [FITTING_POINTERS.offense, "Offense"],
  [FITTING_POINTERS.targeting, "Targeting"],
] as const).map(([name, label]) => ({ name, label: `Fitting - ${label} Panel`, parent: FITTING_POINTERS.stats }));
const industryTabs: readonly UiPointerTarget[] = ([
  [INDUSTRY_TAB_POINTERS.blueprints, "Blueprints"],
  [INDUSTRY_TAB_POINTERS.facilities, "Facilities"],
  [INDUSTRY_TAB_POINTERS.jobs, "Jobs"],
  [INDUSTRY_TAB_POINTERS.research, "Research"],
] as const).map(([name, label]) => ({ name, label: `Industry - ${label}`, icon: tabIcon, parent: industryParent }));
const industryActivities: readonly UiPointerTarget[] = ([
  [INDUSTRY_ACTIVITY_POINTERS.manufacturing, "Manufacturing", "manufacturing"],
  [INDUSTRY_ACTIVITY_POINTERS.copying, "Copying", "copying"],
  [INDUSTRY_ACTIVITY_POINTERS.research_material, "Material efficiency research", "researchMaterial"],
  [INDUSTRY_ACTIVITY_POINTERS.research_time, "Time efficiency research", "researchTime"],
  [INDUSTRY_ACTIVITY_POINTERS.invention, "Invention", "invention"],
] as const).map(([name, label, asset]) => ({
  name, label: `Industry - ${label}`, icon: clientTexture(`res:/UI/Texture/classes/Industry/activity/${asset}.png`), parent: industryParent,
}));
const marketQuotePointers = ([
  [MARKET_POINTERS.buyers, "Buyers", "Quantity column"],
  [MARKET_POINTERS.sellers, "Sellers", "Quantity"],
] as const).flatMap(([ids, side, quantity]) => [
  { name: ids.list, label: `Market - ${side}`, parent: MARKET_POINTERS.data },
  { name: ids.jumps, label: `Market - ${side} - Jumps column`, parent: ids.list },
  { name: ids.qty, label: `Market - ${side} - ${quantity}`, parent: ids.list },
  { name: ids.price, label: `Market - ${side} - Price column`, parent: ids.list },
]);
export const INTERFACE_POINTERS: readonly UiPointerTarget[] = [
  ...WALLET_POINTERS,
  ...HUD_TARGETS,
  ...SCANNER_TARGETS,
  { name: "unique_UI_systemEffects", label: "System Effects" },
  { name: LOBBY_POINTERS.undock, label: "Undock Button", icon: buttonIcon },
  { name: LOBBY_POINTERS.corvette, label: "Board my Corvette", icon: buttonIcon },
  { name: LOBBY_POINTERS.services, label: "Station Services" },
  { name: LOBBY_POINTERS.agents, label: "Station Services - Agents", icon: tabIcon },
  { name: LOBBY_POINTERS.guests, label: "Station Services - Guests", icon: tabIcon },
  { name: LOBBY_POINTERS.offices, label: "Offices", icon: tabIcon },
  { name: LOBBY_POINTERS.hangars, label: "Station Services - Hangars", icon: tabIcon },
  { name: INVENTORY_POINTERS.stackAll, label: "Inventory Stack All", parent: neocomPointerName("inventory") },
  { name: INVENTORY_POINTERS.viewMode, label: "Change Inventory View",
    icon: clientTexture("res:/UI/Texture/eveicon/system_icons/grid_view_16px.png"), parent: neocomPointerName("inventory") },
  { name: CONTRACT_POINTERS.search, label: "Contract Search", icon: tabIcon, parent: contractsParent },
  { name: CONTRACT_POINTERS.options, label: "Show/Hide more contract search options", parent: CONTRACT_POINTERS.search },
  { name: CONTRACT_POINTERS.availability, label: "Contract Availability Setting", parent: CONTRACT_POINTERS.options },
  ...corporationPointers,
  ...chatPointers,
  ...fleetPointers,
  ...skillPointers,
  ...starMapPointers,
  { name: sheet.expand, label: "Expand/Collapse Character Sheet", parent: characterSheetParent,
    icon: clientTexture("res:/UI/Texture/Shared/DarkStyle/forward.png") },
  ...characterSheetTabs,
  { name: FITTING_POINTERS.equipment, label: "Fitting Tab", icon: tabIcon, parent: neocomPointerName("fitting") },
  { name: FITTING_POINTERS.personalization, label: "Personalization", icon: tabIcon, parent: neocomPointerName("fitting") },
  { name: FITTING_POINTERS.skins, label: "SKINs Browser", icon: tabIcon, parent: FITTING_POINTERS.personalization },
  { name: FITTING_POINTERS.simulate, label: "Simulate Ship", parent: FITTING_POINTERS.equipment },
  { name: FITTING_POINTERS.stats, label: "Ship Attributes and Statistics",
    icon: clientTexture("res:/UI/Texture/classes/Fitting/filterIconResources.png"), parent: FITTING_POINTERS.equipment },
  ...fittingStats,
  { name: FITTING_POINTERS.fighters, label: "Fitting - Fighters Panel" },
  ...industryTabs,
  ...industryActivities,
  { name: INDUSTRY_LOCATION_POINTERS.input, label: "Industry - Input material location" },
  { name: INDUSTRY_LOCATION_POINTERS.output, label: "Industry - Output location" },
  { name: MARKET_POINTERS.details, label: "Market - Details", icon: tabIcon, parent: neocomPointerName("market") },
  { name: MARKET_POINTERS.browseSettings, label: "Market - Browse settings",
    icon: clientTexture("res:/UI/Texture/eveicon/system_icons/tune_16px.png"), parent: neocomPointerName("market") },
  { name: MARKET_POINTERS.findInBrowse, label: "Market - Find type in Browse",
    icon: clientTexture("res:/UI/Texture/classes/MapView/focusIcon.png"), parent: MARKET_POINTERS.details },
  { name: MARKET_POINTERS.data, label: "Market Data", icon: tabIcon, parent: MARKET_POINTERS.details },
  { name: MARKET_POINTERS.history, label: "Market - Price History", icon: tabIcon, parent: MARKET_POINTERS.details },
  { name: MARKET_POINTERS.duration, label: "Market - Sell Order Duration" },
  ...marketQuotePointers,
];
// helpPointerSvc._load_agency_pointers: each available Agency tab (UI/Help/AgencyTabName) and each visible card under it
// (UI/Help/AgencyCardName), as the installed 3698585 client listed them (Gridcheck, unit 13905). pointerChains
// FindChainForPointer: the Neocom's Agency button, the tab, then each card down to the one asked for.
export const agencyTabPointerName = (contentGroupID: number): string => `unique_ui_agency_tab_${contentGroupID}`;
export const agencyCardPointerName = (contentGroupID: number): string => `unique_ui_agency_card_${contentGroupID}`;
const AGENCY_ENTRIES: readonly (readonly ["card" | "tab", number, string])[] = [
  ["card", 37, "Card - Abyssal Deadspace"],
  ["card", 28, "Card - Agent Finder"],
  ["card", 40, "Card - Asteroid Belts"],
  ["card", 89, "Card - Campaigns"],
  ["card", 21, "Card - Career Agents"],
  ["card", 84, "Card - Colony Resources"],
  ["card", 38, "Card - Combat Anomalies"],
  ["card", 39, "Card - Cosmic Signatures"],
  ["card", 25, "Card - Distribution Agents"],
  ["card", 65, "Card - Encounter Surveillance System"],
  ["card", 33, "Card - Epic Arcs"],
  ["card", 45, "Card - Escalations"],
  ["card", 35, "Card - Factional Warfare"],
  ["card", 47, "Card - Factional Warfare Agents"],
  ["card", 90, "Card - Factional Warfare Guide"],
  ["card", 46, "Card - Factional Warfare Systems"],
  ["card", 44, "Card - Filaments & Weather"],
  ["card", 41, "Card - Ice Belts"],
  ["card", 72, "Card - Incursions"],
  ["card", 79, "Card - Insurgency Systems"],
  ["card", 27, "Card - Locator Agents"],
  ["card", 85, "Card - Mercenary Dens"],
  ["card", 24, "Card - Mining Agents"],
  ["card", 22, "Card - Mission Agents"],
  ["card", 48, "Card - Ore Anomalies"],
  ["card", 71, "Card - Paragon Agents"],
  ["card", 87, "Card - Phased Fields"],
  ["card", 81, "Card - Pirate Insurgencies"],
  ["card", 82, "Card - Pirate Insurgency Guide"],
  ["card", 73, "Card - Pirate Strongholds"],
  ["card", 42, "Card - Planetary Industry"],
  ["card", 86, "Card - Planets"],
  ["card", 52, "Card - Project Discovery"],
  ["card", 26, "Card - R&D Agents"],
  ["card", 68, "Card - Register Fleet"],
  ["card", 23, "Card - Security Agents"],
  ["card", 51, "Card - Storyline Agents"],
  ["card", 63, "Card - Triglavian Space"],
  ["card", 64, "Card - Triglavian Space Filaments"],
  ["card", 83, "Card - Zarzakh"],
  ["tab", 11, "Tab - Agents & Missions"],
  ["tab", 62, "Tab - Corporation Dashboard"],
  ["tab", 12, "Tab - Encounters"],
  ["tab", 13, "Tab - Exploration"],
  ["tab", 67, "Tab - Fleet up!"],
  ["tab", 69, "Tab - Help Section"],
  ["tab", 14, "Tab - Resource Harvesting"],
  ["tab", 88, "Tab - Theaters of War"],
];
const agencyParent = neocomPointerName("agency");
const agencyTabIcon = clientTexture("res:/UI/Texture/classes/HelpPointer/tabFlat.png");
const agencyCardIcon = clientTexture("res:/UI/Texture/classes/HelpPointer/agencyCardFlat.png");
export const AGENCY_POINTERS: readonly UiPointerTarget[] = AGENCY_ENTRIES.map(([kind, id, label]) => {
  const path = agencyPath(id);
  const up = path.length >= 2 ? path[path.length - 2] ?? 1 : 1;
  const parent = kind === "tab" || up === 1 || !AGENCY_GROUPS[up] ? agencyParent
    : AGENCY_GROUPS[up]!.tab ? agencyTabPointerName(up) : agencyCardPointerName(up);
  return { name: kind === "tab" ? agencyTabPointerName(id) : agencyCardPointerName(id), label, parent,
    icon: kind === "tab" ? agencyTabIcon : agencyCardIcon };
});
// helpPointerSvc._load_skill_plans_pointers: each certified plan (UI/Help/SkillPlansName), its career path
// (UI/Help/SkillPlansCareer) and its career for a faction (UI/Help/SkillPlansFaction), as the installed 3698585 client
// listed them (Gridcheck, unit 13905). uniqueNameChains.GetSkillPlanPre: a plan under its faction or else its career,
// a faction under its career, a career under Certified Plans (unit 13906); a plan with no career has no chain.
export const skillPlanPointerName = (planID: number): string => `unique_ui_skill_plan_${planID}`;
export const skillCareerPointerName = (careerPathID: number): string => `unique_ui_skill_career_${careerPathID}`;
export const skillFactionPointerName = (careerPathID: number, factionID: number): string => `unique_ui_skill_faction_${careerPathID}_${factionID}`;
const SKILL_PLAN_ENTRIES: readonly (readonly [string, string, string | null])[] = [
  ["unique_ui_skill_faction_6_500003", "Faction Skill Plans: Amarr Empire - Enforcer", "unique_ui_skill_career_6"],
  ["unique_ui_skill_faction_4_500003", "Faction Skill Plans: Amarr Empire - Explorer", "unique_ui_skill_career_4"],
  ["unique_ui_skill_faction_7_500003", "Faction Skill Plans: Amarr Empire - Soldier", "unique_ui_skill_career_7"],
  ["unique_ui_skill_faction_6_500001", "Faction Skill Plans: Caldari State - Enforcer", "unique_ui_skill_career_6"],
  ["unique_ui_skill_faction_4_500001", "Faction Skill Plans: Caldari State - Explorer", "unique_ui_skill_career_4"],
  ["unique_ui_skill_faction_7_500001", "Faction Skill Plans: Caldari State - Soldier", "unique_ui_skill_career_7"],
  ["unique_ui_skill_faction_6_500004", "Faction Skill Plans: Gallente Federation - Enforcer", "unique_ui_skill_career_6"],
  ["unique_ui_skill_faction_4_500004", "Faction Skill Plans: Gallente Federation - Explorer", "unique_ui_skill_career_4"],
  ["unique_ui_skill_faction_7_500004", "Faction Skill Plans: Gallente Federation - Soldier", "unique_ui_skill_career_7"],
  ["unique_ui_skill_faction_6_500002", "Faction Skill Plans: Minmatar Republic - Enforcer", "unique_ui_skill_career_6"],
  ["unique_ui_skill_faction_4_500002", "Faction Skill Plans: Minmatar Republic - Explorer", "unique_ui_skill_career_4"],
  ["unique_ui_skill_faction_7_500002", "Faction Skill Plans: Minmatar Republic - Soldier", "unique_ui_skill_career_7"],
  ["unique_ui_skill_career_6", "Skill Plan Career: Enforcer", "unique_UI_skillplans_certified_tab"],
  ["unique_ui_skill_career_4", "Skill Plan Career: Explorer", "unique_UI_skillplans_certified_tab"],
  ["unique_ui_skill_career_5", "Skill Plan Career: Industrialist", "unique_UI_skillplans_certified_tab"],
  ["unique_ui_skill_career_7", "Skill Plan Career: Soldier", "unique_UI_skillplans_certified_tab"],
  ["unique_ui_skill_plan_33", "Skill Plan: AIR", null],
  ["unique_ui_skill_plan_34", "Skill Plan: AIR Amarr Enforcer", "unique_ui_skill_faction_6_500003"],
  ["unique_ui_skill_plan_42", "Skill Plan: AIR Amarr Explorer", "unique_ui_skill_faction_4_500003"],
  ["unique_ui_skill_plan_38", "Skill Plan: AIR Amarr Soldier", "unique_ui_skill_faction_7_500003"],
  ["unique_ui_skill_plan_35", "Skill Plan: AIR Caldari Enforcer", "unique_ui_skill_faction_6_500001"],
  ["unique_ui_skill_plan_43", "Skill Plan: AIR Caldari Explorer", "unique_ui_skill_faction_4_500001"],
  ["unique_ui_skill_plan_39", "Skill Plan: AIR Caldari Soldier", "unique_ui_skill_faction_7_500001"],
  ["unique_ui_skill_plan_36", "Skill Plan: AIR Gallente Enforcer", "unique_ui_skill_faction_6_500004"],
  ["unique_ui_skill_plan_44", "Skill Plan: AIR Gallente Explorer", "unique_ui_skill_faction_4_500004"],
  ["unique_ui_skill_plan_40", "Skill Plan: AIR Gallente Soldier", "unique_ui_skill_faction_7_500004"],
  ["unique_ui_skill_plan_47", "Skill Plan: AIR Industrialist - Entrepreneur", "unique_ui_skill_career_5"],
  ["unique_ui_skill_plan_46", "Skill Plan: AIR Industrialist - Producer", "unique_ui_skill_career_5"],
  ["unique_ui_skill_plan_37", "Skill Plan: AIR Minmatar Enforcer", "unique_ui_skill_faction_6_500002"],
  ["unique_ui_skill_plan_45", "Skill Plan: AIR Minmatar Explorer", "unique_ui_skill_faction_4_500002"],
  ["unique_ui_skill_plan_41", "Skill Plan: AIR Minmatar Soldier", "unique_ui_skill_faction_7_500002"],
  ["unique_ui_skill_plan_26", "Skill Plan: Alpha Miner", "unique_ui_skill_career_5"],
  ["unique_ui_skill_plan_10", "Skill Plan: Amarr Bounty Hunter", "unique_ui_skill_faction_6_500003"],
  ["unique_ui_skill_plan_6", "Skill Plan: Amarr Militia Fighter", "unique_ui_skill_faction_7_500003"],
  ["unique_ui_skill_plan_15", "Skill Plan: Amarr Mission Runner", "unique_ui_skill_faction_6_500003"],
  ["unique_ui_skill_plan_16", "Skill Plan: Amarr Pirate", "unique_ui_skill_faction_7_500003"],
  ["unique_ui_skill_plan_19", "Skill Plan: Amarr Treasure Hunter", "unique_ui_skill_faction_4_500003"],
  ["unique_ui_skill_plan_11", "Skill Plan: Caldari Bounty Hunter", "unique_ui_skill_faction_6_500001"],
  ["unique_ui_skill_plan_22", "Skill Plan: Caldari Militia Fighter", "unique_ui_skill_faction_7_500001"],
  ["unique_ui_skill_plan_13", "Skill Plan: Caldari Mission Runner", "unique_ui_skill_faction_6_500001"],
  ["unique_ui_skill_plan_28", "Skill Plan: Caldari Pirate", "unique_ui_skill_faction_7_500001"],
  ["unique_ui_skill_plan_21", "Skill Plan: Caldari Treasure Hunter", "unique_ui_skill_faction_4_500001"],
  ["unique_ui_skill_plan_20", "Skill Plan: Gallente Bounty Hunter", "unique_ui_skill_faction_6_500004"],
  ["unique_ui_skill_plan_17", "Skill Plan: Gallente Militia Fighter", "unique_ui_skill_faction_7_500004"],
  ["unique_ui_skill_plan_23", "Skill Plan: Gallente Mission Runner", "unique_ui_skill_faction_6_500004"],
  ["unique_ui_skill_plan_9", "Skill Plan: Gallente Pirate", "unique_ui_skill_faction_7_500004"],
  ["unique_ui_skill_plan_8", "Skill Plan: Gallente Treasure Hunter", "unique_ui_skill_faction_4_500004"],
  ["unique_ui_skill_plan_30", "Skill Plan: Hauler", "unique_ui_skill_career_5"],
  ["unique_ui_skill_plan_14", "Skill Plan: Manufacturer", "unique_ui_skill_career_5"],
  ["unique_ui_skill_plan_18", "Skill Plan: Minmatar Bounty Hunter", "unique_ui_skill_faction_6_500002"],
  ["unique_ui_skill_plan_4", "Skill Plan: Minmatar Militia Fighter", "unique_ui_skill_faction_7_500002"],
  ["unique_ui_skill_plan_24", "Skill Plan: Minmatar Mission Runner", "unique_ui_skill_faction_6_500002"],
  ["unique_ui_skill_plan_12", "Skill Plan: Minmatar Pirate", "unique_ui_skill_faction_7_500002"],
  ["unique_ui_skill_plan_31", "Skill Plan: Minmatar Treasure Hunter", "unique_ui_skill_faction_4_500002"],
  ["unique_ui_skill_plan_25", "Skill Plan: Omega Miner", "unique_ui_skill_career_5"],
  ["unique_ui_skill_plan_27", "Skill Plan: Salvager", "unique_ui_skill_career_5"],
];
const skillPlanIcon = clientTexture("res:/UI/Texture/classes/HelpPointer/skillCardFlat.png");
export const SKILL_PLAN_POINTERS: readonly UiPointerTarget[] = SKILL_PLAN_ENTRIES.map(([name, label, parent]) => ({
  name, label, ...(parent ? { parent } : {}), ...(name.startsWith("unique_ui_skill_plan_") ? { icon: skillPlanIcon } : {}),
}));
// helpPointerSvc action pointers (GetActionLabelPathsByElementName): every Selected Item button, listed docked or in
// space, as the installed 3698585 client listed them (Gridcheck, unit 13905). They have no chain.
const SELECTED_ITEM_ENTRIES: readonly (readonly [string, string])[] = [
  ["selectedItemOpenCargo", "Access"],
  ["selectedItemAccessCustomOffice", "Access Customs Office"],
  ["selectedConfigureMercenaryDen", "Access Mercenary Den"],
  ["selectedItemAccessOrbitalSkyhookOffice", "Access Orbital Skyhook Office"],
  ["selectedItemActivateTraceGate", "Activate Gate"],
  ["selectedItemActivateGate", "Activate Gate"],
  ["selectedItemAlignTo", "Align to"],
  ["selectedItemApproach", "Approach"],
  ["selectedItemBoardShip", "Board Ship"],
  ["selectedItemBoardStructure", "Board Structure"],
  ["selectedItemDock", "Dock"],
  ["selectedItemOpenSovHubConfigWindow", "Edit Structure and Upgrades"],
  ["selectedItemEngageTarget", "Engage Target"],
  ["selectedItemEnterWormhole", "Enter Wormhole"],
  ["selectedItemExitPlanetMode", "Exit Planetary Industry"],
  ["selectedItemJump", "Jump"],
  ["selectedItemJumpThroughToSystem", "Jump Through"],
  ["selectedItemKeepAtRange", "Keep at Range"],
  ["selectedItemLaunchDrones", "Launch Drones"],
  ["selectedItemLockTarget", "Lock Target"],
  ["selectedItemResetCamera", "Look At My Ship"],
  ["selectedItemLookAt", "Look at"],
  ["selectedItemMine", "Mine"],
  ["selectedItemAccessDropbox", "Open Cargo Deposit"],
  ["selectedItemOpenMoonMaterialBay", "Open Moon Material Bay"],
  ["selectedItemOrbit", "Orbit"],
  ["selectedItemReadNews", "Read News"],
  ["selectedItemReturnAndOrbit", "Return and Orbit"],
  ["selectedItemReturnToDroneBay", "Return to Drone Bay"],
  ["selectedItemSalvage", "Salvage"],
  ["selectedItemScoopToDroneBay", "Scoop to Drone Bay"],
  ["selectedItemShowInfo", "Show Info"],
  ["selectedItemStartConversation", "Start Conversation"],
  ["selectedItemTowableStartTow", "Start Guidance"],
  ["selectedItemTowableStopTow", "Stop Guidance"],
  ["selectedItemSetInterest", "Track"],
  ["selectedItemUnLockTarget", "Unlock Target"],
  ["selectedItemViewInPlanetMode", "View Planetary Industry"],
  ["selectedItemMoonminingPoint", "Warp to Mining Point Within {...}"],
  ["selectedItemWarpTo", "Warp to Within"],
  ["selectedItemShipcasterJump", "{...}"],
];
export const SELECTED_ITEM_POINTERS: readonly UiPointerTarget[] = SELECTED_ITEM_ENTRIES.map(([name, label]) => ({ name, label }));
/** The Selected Item window's buttons by the page's action key: their native element names. */
export const SELECTED_ITEM_POINTER_BY_ACTION: Readonly<Record<string, string>> = {
  activateGate: "selectedItemActivateGate", align: "selectedItemAlignTo", approach: "selectedItemApproach",
  board: "selectedItemBoardShip", boardStructure: "selectedItemBoardStructure", cargo: "selectedItemOpenCargo", dock: "selectedItemDock",
  enterWormhole: "selectedItemEnterWormhole", info: "selectedItemShowInfo", jump: "selectedItemJump",
  jumpThrough: "selectedItemJumpThroughToSystem",
  keep: "selectedItemKeepAtRange", lock: "selectedItemLockTarget", look: "selectedItemLookAt",
  moonPoint: "selectedItemMoonminingPoint", orbit: "selectedItemOrbit", planet: "selectedItemViewInPlanetMode",
  track: "selectedItemSetInterest", unlock: "selectedItemUnLockTarget", warp: "selectedItemWarpTo",
};
// helpPointerSvc.GetMapPointersByName: the map palette's 13 category buttons and 101 filter buttons, as the installed
// 3698585 client labels them (Gridcheck, unit 13905); a filter's chain is its category's button, a category's the map.
export const MAP_FILTER_POINTERS: readonly UiPointerTarget[] = [
  ...(Object.keys(MAP_CATEGORY_NAMES) as (keyof typeof MAP_CATEGORY_NAMES)[]).map((category) => ({
    name: mapCategoryPointerName(category), label: `Map Filter Category: ${MAP_CATEGORY_NAMES[category]}`, parent: mapParent,
  })),
  ...(Object.entries(MAP_CATEGORY_FILTERS) as [keyof typeof MAP_CATEGORY_FILTERS, readonly string[]][]).flatMap(([category, filters]) =>
    filters.map((filter) => ({
      name: mapFilterPointerName(filter), label: `Map Filter: ${MAP_FILTER_NAMES[filter] ?? filter}`,
      // the GM category's button is shown to GMs alone: its filters chain to the map
      parent: category === "gm" ? mapParent : mapCategoryPointerName(category),
    }))),
];
export const UI_POINTER_TARGETS = [...NEOCOM_POINTERS, ...SELECTED_ITEM_POINTERS, ...INTERFACE_POINTERS, ...AGENCY_POINTERS, ...STATION_POINTERS, ...SKILL_PLAN_POINTERS, ...MAP_FILTER_POINTERS, ...MODULE_SLOT_TARGETS];
export const UI_POINTER_BY_NAME = new Map(UI_POINTER_TARGETS.map(target => [target.name, target]));
export const STATION_POINTER_LINK_LABEL = "UI/Help/PointerWndStationServicesLongName";

/** The recipient's module supplies a slot link's label when the link opens. */
export function currentUiPointer(name: string, store: ClientStore): UiPointerTarget | undefined {
  const target = UI_POINTER_BY_NAME.get(name);
  if (!target || !("flag" in target)) return target;
  return moduleSlotPointers(store.fitting.get(), store.flight.get().status?.shipID,
    store.names.get().resolved, store.words.get().templates).get(name);
}

export function resolveUiPointer(target: UiPointerTarget): HTMLElement | null {
  const node = visiblePointerTarget(target.name);
  if (node) return node;
  if (target.name === mapParent) {
    const button = document.querySelector<HTMLElement>(`.fly-neocom .nc-buttons [data-ui-pointer="${mapParent}"]`);
    if (button && getComputedStyle(button).visibility === "hidden") {
      const overflow = document.querySelector<HTMLElement>(".fly-neocom .nc-overflow:not([hidden])");
      if (overflow) return overflow;
    }
    return document.querySelector<HTMLElement>(".fly-neocom .neocom .eve");
  }
  if (menuOnlyPointers.has(target.name)) return document.querySelector<HTMLElement>(".fly-neocom .neocom .eve");
  if (!target.parent) return null;
  const parent = UI_POINTER_BY_NAME.get(target.parent);
  return parent ? resolveUiPointer(parent) : null;
}

export function dragUiPointerLinks(event: DragEvent, names: readonly string[], store: ClientStore) {
  const stationTemplate = store.words.get().templates[STATION_POINTER_LINK_LABEL];
  const links = names.flatMap(name => {
    const target = currentUiPointer(name, store);
    if (!target) return [];
    const label = target.linkLabel ?? target.label;
    const text = STATION_POINTERS.includes(target)
      ? stationTemplate
        ? plainText(formatTemplate(stationTemplate, { serviceName: label }, { nameOf: () => "" }))
        : `Station Service: ${label}`
      : label;
    return [{ url: helpPointerUrl(name), text }];
  });
  if (!links.length || !event.dataTransfer) return;
  event.dataTransfer.effectAllowed = "copyMove";
  event.dataTransfer.setData(LINK_DRAG_TYPE, JSON.stringify(links.length === 1 ? links[0] : links));
}

export function droppedUiPointerLinks(data: DataTransfer): string[] {
  try {
    const links = helpPointerLinksFromDrop(JSON.parse(data.getData(LINK_DRAG_TYPE)));
    return links.flatMap(link => {
      const name = parseHelpPointerUrl(link.url);
      return name && UI_POINTER_BY_NAME.has(name) ? [name] : [];
    });
  } catch {
    return [];
  }
}
