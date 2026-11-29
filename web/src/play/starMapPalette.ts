// The map palette's filter navigation (mapView/controls/mapViewFilterNav.py, mapView/categories/const.py): the
// category buttons along the map's foot in the controller's groups, and a category's filter buttons, each with the
// pointer name helpPointer gives it (pointerConst GetUniqueMapGroupBtn, GetUniqueMapFilter). Names and labels are the
// installed 3698585 client's own (Gridcheck, unit 13905: GetMapPointersByName, 13 categories and 101 filters).
import type { StarMapColorMode } from "../bridge/starMapFilters.ts";

export type MapCategoryID = "favorites" | "corporation" | "factional_warfare" | "insurgencies" | "services" | "planets"
  | "geography" | "statistics" | "industry" | "npc_activity" | "sovereignty" | "personal" | "mining" | "gm";

/** MapViewColorModeController.get_visible_categories: favorites, GROUP_CONTENT, GROUP_STATISTICS (GM for GMs only). */
export const MAP_CATEGORY_GROUPS: readonly (readonly MapCategoryID[])[] = [
  ["favorites"],
  ["corporation", "factional_warfare", "insurgencies", "services", "planets", "mining"],
  ["geography", "statistics", "industry", "npc_activity", "sovereignty", "personal"],
  // controller.get_visible_categories: the GM category in a group of its own last, for a session with ROLE_GML
  ["gm"],
];

/** CATEGORY_LABELS. */
export const MAP_CATEGORY_LABELS: Readonly<Record<MapCategoryID, string>> = {
  favorites: "UI/Map/MapPallet/categoryFavorites", corporation: "UI/Map/MapPallet/categoryCorporation",
  factional_warfare: "UI/Map/MapPallet/categoryFW", insurgencies: "UI/Map/MapPallet/insurgencies",
  services: "UI/Map/MapPallet/categoryServices", planets: "UI/Map/MapPallet/categoryPlanets",
  geography: "UI/Map/MapPallet/categoryGeography", statistics: "UI/Map/MapPallet/categoryStatistics",
  industry: "UI/Map/MapPallet/categoryIndustry", npc_activity: "UI/Map/MapPallet/categoryNpcActivity",
  sovereignty: "UI/Map/MapPallet/categorySovereignty", personal: "UI/Map/MapPallet/cateogryPersonal",
  gm: "UI/Map/MapPallet/categoryGM", mining: "UI/Map/MapPallet/categoryMining",
};

/** A color mode as pointerConst names it: a STARMODE number, or (mode, argument) as Python prints the tuple. */
const mode = (id: number, arg?: number) => (arg === undefined ? String(id) : `(${id}, ${arg})`);

/** CATEGORY_FILTERS: each category's filters in its getter's order. */
export const MAP_CATEGORY_FILTERS: Readonly<Record<Exclude<MapCategoryID, "favorites">, readonly string[]>> = {
  corporation: [mode(13), mode(24), mode(25), mode(26), mode(27), mode(33)],
  // STARMODE_FILTER_FACWAR_ENEMY, then GetOccupierFWFactions (a frozenset: iterated in faction ID order)
  factional_warfare: [mode(30, -1), mode(30, 500001), mode(30, 500002), mode(30, 500003), mode(30, 500004), mode(31), mode(32), mode(117)],
  insurgencies: [mode(107), mode(108), mode(109)],
  services: [mode(69), mode(72), mode(75), mode(77), mode(82), mode(86), mode(83), mode(88)],
  // planetConst.PLANET_TYPES
  planets: [11, 2063, 13, 12, 2014, 2015, 2016, 2017, 30889, 73911].map((typeID) => mode(48, typeID)),
  mining: [mode(111), mode(116), mode(112), mode(113), mode(114), mode(115), mode(118)],
  geography: [mode(0), mode(1), mode(3), mode(10), mode(22), mode(91), mode(104), mode(105)],
  statistics: [mode(7), mode(12), mode(4), mode(5), mode(17), mode(6), mode(18), mode(11)],
  industry: [mode(53), mode(54), mode(55), mode(56), mode(57), mode(59), mode(60), mode(61), mode(62), mode(63), mode(65), mode(90)],
  npc_activity: [mode(19), mode(29), mode(50), mode(92), mode(93), mode(94), mode(119)],
  sovereignty: [mode(2), mode(45), mode(36, -3), mode(37), mode(38), mode(39), mode(40), mode(41), mode(42), mode(110)],
  personal: [mode(16), mode(8), mode(20), mode(47), mode(14), mode(15), mode(49), mode(35), mode(106)],
  gm: [mode(51), mode(100), mode(101), mode(102), mode(103)],
};

/** The filters' names as helpPointer labels them ("Map Filter: ..."), from the installed client. */
export const MAP_FILTER_NAMES: Readonly<Record<string, string>> = {
  "2": "All Factions and Alliances", "(30, -1)": "All Militias", "(30, 500003)": "Amarr Empire", "103": "Anomalies GM",
  "33": "Asset Wraps", "12": "Average Docked Pilots (last 30min)", "7": "Average Pilots in Space (last 30min)",
  "35": "Avoidance Systems", "45": "Based on Standings", "104": "Bounty Payout Adjustment", "118": "Bulwark Mining Sites",
  "(30, 500001)": "Caldari State", "113": "Class I Ore", "114": "Class II Ore", "115": "Class III Ore", "69": "Clone Bay",
  "63": "Copy Cost Index", "57": "Copy jobs started (last 24h)", "108": "Corruption", "22": "Cynosural Fields",
  "29": "DED Agent Site Report", "19": "DED Deadspace Report", "27": "Deliveries", "92": "EDENCOM Fortresses",
  "93": "EDENCOM Minor Victory Systems", "(36, -3)": "Empire & Pirate Factions", "18": "Escape Pods Destroyed (last 24h)",
  "6": "Escape Pods Destroyed (last hour)", "(30, 500004)": "Gallente Federation", "100": "Ice Belts GM", "25": "Impounded",
  "51": "Incursions GM", "39": "Industry Index", "75": "Insurance", "107": "Insurgencies", "105": "Interference",
  "65": "Invention System Cost Modifier", "59": "Invention jobs started (last 24h)", "53": "Jobs started (last 24h)",
  "4": "Jumps (last hour)", "60": "Manufacturing Cost Index", "72": "Manufacturing Facilities",
  "54": "Manufacturing jobs started (last 24h)", "91": "Metaliminal Storms", "38": "Military Index", "86": "Militia Office",
  "32": "Militia Ships Destroyed (last 24h)", "31": "Militia Ships Destroyed (last hour)", "(30, 500002)": "Minmatar Republic",
  "16": "My Assets", "15": "My Available Agents", "20": "My Cargo Illegality", "13": "My Corp Members", "14": "My Fleet Members",
  "106": "My Jump Clones", "49": "My Planetary Industry Colonies", "24": "Offices", "111": "Ore Anomalies",
  "101": "Ore Anomalies GM", "112": "Ore Distribution", "116": "Phased Fields", "11": "Pirate and Police Ships Destroyed (last 24h)",
  "(48, 2016)": "Planet (Barren)", "(48, 13)": "Planet (Gas)", "(48, 12)": "Planet (Ice)", "(48, 2015)": "Planet (Lava)",
  "(48, 2014)": "Planet (Oceanic)", "(48, 2063)": "Planet (Plasma)", "(48, 73911)": "Planet (Scorched Barren)",
  "(48, 30889)": "Planet (Shattered)", "(48, 2017)": "Planet (Storm)", "(48, 11)": "Planet (Temperate)",
  "47": "Planet Scan Range", "26": "Property", "110": "Raidable Skyhooks", "90": "Reaction Cost Modifier",
  "40": "Recent Sovereignty Changes", "3": "Region", "82": "Repair Facilities", "83": "Reprocessing Facilities",
  "62": "Research Material Efficiency Cost Index", "61": "Research Time Efficiency Cost Index",
  "56": "Research material efficiency jobs started (last 24h)", "55": "Research time efficiency jobs started (last 24h)",
  "119": "SARO Black Sites", "50": "Sansha Incursions", "77": "Science Facilities", "88": "Security Offices",
  "1": "Security Status", "17": "Ships Destroyed (last 24h)", "5": "Ships Destroyed (last hour)", "102": "Signatures GM",
  "41": "Sovereignty Gain", "42": "Sovereignty Loss", "0": "Star Color", "10": "Station Count", "37": "Strategic Index",
  "109": "Suppression", "8": "Systems I've Visited", "94": "Triglavian Minor Victory Systems", "117": "Warzone Status",
};

/** The category names as helpPointer labels them ("Map Filter Category: ..."). */
export const MAP_CATEGORY_NAMES: Readonly<Record<Exclude<MapCategoryID, "gm">, string>> = {
  favorites: "Favorites", corporation: "Corporation", factional_warfare: "Factional Warfare", insurgencies: "Insurgencies",
  services: "Services", planets: "Planets", geography: "Geography", statistics: "Statistics", industry: "Industry",
  npc_activity: "Activity", sovereignty: "Sovereignty", personal: "Personal", mining: "Mining",
};

export const mapCategoryPointerName = (category: MapCategoryID): string => `unique_ui_map_cat_btn_${category}`;
export const mapFilterPointerName = (filter: string): string => `unique_ui_map_filter_btn_${filter}`;

/** The filters the companion's star map draws, by their color mode. */
export const MAP_FILTER_COLOR_MODES: Readonly<Record<string, StarMapColorMode>> = {
  "(36, -3)": "empire", "1": "security", "3": "region", "35": "avoidance", "10": "stationcount", "7": "pilotsspace", "12": "pilotsdocked", "4": "jumps1h", "5": "shipkills1h", "17": "shipkills24h", "31": "militiakills1h", "32": "militiakills24h", "6": "podkills1h", "18": "podkills24h",
  "11": "factionkills", "8": "visited", "16": "assets", "113": "orelow", "114": "oremid", "115": "orehigh", "2": "factions", "118": "bulwarks", "20": "cargoillegal", "47": "piscan", "112": "oreavail", "19": "dungeons", "29": "dungeonagents", "110": "skyhooks", "0": "starcolor", "45": "sovstandings", "40": "sovchange", "41": "sovgain", "42": "sovloss", "105": "interference", "104": "bounty", "107": "insurgency", "108": "corruption", "109": "suppression", "92": "edencomfortress", "93": "edencomvictories", "94": "trigvictories", "91": "storms", "117": "designations", "(30, -1)": "militias", "(30, 500003)": "militia500003", "(30, 500001)": "militia500001", "(30, 500002)": "militia500002", "(30, 500004)": "militia500004", "37": "devstrategic", "38": "devmilitary", "39": "devindustry", "24": "corpoffices", "25": "corpimpounded", "26": "corpproperty", "27": "corpdeliveries", "33": "corpwraps", "49": "colonies", "22": "cynos", "50": "incursion", "51": "incursiongm", "100": "icebeltsgm", "101": "oreanomaliesgm", "102": "signaturesgm", "103": "anomaliesgm", "13": "corpmembers", "14": "fleet", "15": "agents", "106": "jumpclones", "(48, 11)": "planet11", "(48, 2063)": "planet2063", "(48, 13)": "planet13", "(48, 12)": "planet12", "(48, 2014)": "planet2014", "(48, 2015)": "planet2015", "(48, 2016)": "planet2016", "(48, 2017)": "planet2017", "(48, 30889)": "planet30889", "(48, 73911)": "planet73911", "69": "svccloning", "72": "svcfactory", "73": "svcfitting", "75": "svcinsurance", "77": "svclaboratory",
  "82": "svcrepair", "83": "svcreprocessing", "86": "svcnavy", "88": "svcsecurity", "53": "jobsall", "54": "jobs1", "55": "jobs3", "56": "jobs4", "57": "jobs5", "59": "jobs8", "60": "costindex1", "61": "costindex3", "62": "costindex4", "63": "costindex5", "65": "costindex8",
  "90": "costindex9", "111": "ore", "116": "phased", "119": "convoys",
};
export const MAP_COLOR_MODE_FILTER: Readonly<Record<StarMapColorMode, string>> = {
  empire: "(36, -3)", security: "1", region: "3", avoidance: "35", stationcount: "10", pilotsspace: "7", pilotsdocked: "12", jumps1h: "4", shipkills1h: "5", shipkills24h: "17", militiakills1h: "31", militiakills24h: "32", podkills1h: "6", podkills24h: "18", factionkills: "11", visited: "8", assets: "16", orelow: "113", oremid: "114", orehigh: "115", factions: "2", bulwarks: "118", cargoillegal: "20", piscan: "47", oreavail: "112", dungeons: "19", dungeonagents: "29", skyhooks: "110", starcolor: "0", sovstandings: "45", sovchange: "40", sovgain: "41", sovloss: "42", interference: "105", bounty: "104", insurgency: "107", corruption: "108", suppression: "109", edencomfortress: "92", edencomvictories: "93", trigvictories: "94", storms: "91", designations: "117", militias: "(30, -1)", militia500003: "(30, 500003)", militia500001: "(30, 500001)", militia500002: "(30, 500002)", militia500004: "(30, 500004)", devstrategic: "37", devmilitary: "38", devindustry: "39", corpoffices: "24", corpimpounded: "25", corpproperty: "26", corpdeliveries: "27", corpwraps: "33", colonies: "49", cynos: "22", incursion: "50", incursiongm: "51", icebeltsgm: "100", oreanomaliesgm: "101", signaturesgm: "102", anomaliesgm: "103", corpmembers: "13", fleet: "14", agents: "15", jumpclones: "106", planet11: "(48, 11)", planet2063: "(48, 2063)", planet13: "(48, 13)", planet12: "(48, 12)", planet2014: "(48, 2014)", planet2015: "(48, 2015)", planet2016: "(48, 2016)", planet2017: "(48, 2017)", planet30889: "(48, 30889)", planet73911: "(48, 73911)", svccloning: "69", svcfactory: "72", svcfitting: "73", svcinsurance: "75", svclaboratory: "77", svcrepair: "82",
  svcreprocessing: "83", svcnavy: "86", svcsecurity: "88", jobsall: "53", jobs1: "54", jobs3: "55", jobs4: "56", jobs5: "57", jobs8: "59", costindex1: "60", costindex3: "61", costindex4: "62", costindex5: "63", costindex8: "65", costindex9: "90", ore: "111", phased: "116", convoys: "119",
};
