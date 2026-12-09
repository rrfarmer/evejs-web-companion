import { isListValue, readDictEntry, readDictPairs, readKeyVal, unwrapLong, type JsonValue } from "./wire.ts";
import { SECURITY_STATUS_COLORS } from "./systemSecurity.ts";

export const MAP_COLOR_MODES = {
  empire: { label: "UI/Map/MapPallet/cbStarsByEmpireFactions", fallback: "Empire Factions", group: null },
  // MapFilterSecurityStatus (STARMODE_SECURITY): every known system by its security, from the static map
  security: { label: "UI/Map/MapPallet/cbStarsSecurity", fallback: "Security Status", group: null },
  // MapFilterActualColor (STARMODE_REAL): every known system in its sun's color (mapcommon SUN_DATA)
  starcolor: { label: "UI/Map/MapPallet/cbStarsActual", fallback: "Star Color", group: null },
  // MapFilterRegion (STARMODE_REGION): every known system in its region's color
  region: { label: "UI/Map/MapPallet/cbStarsRegion", fallback: "Region", group: null },
  // MapFilterAvoidance (STARMODE_AVOIDANCE): the pilot's own avoidance list, its constellations and regions as systems
  avoidance: { label: "UI/Map/MapPallet/cbStarsAdvoidance", fallback: "Avoidance Systems", group: null },
  // MapFilterStationCount (STARMODE_STATIONCOUNT): map.GetStationCount as a heatmap
  // MapFilterNumPilotsInSpace (STARMODE_PLAYERCOUNT) and Docked (STARMODE_PLAYERDOCKED): machoNet cluster statistics
  pilotsspace: { label: "UI/Map/MapPallet/cbStarsPilots30Min", fallback: "Average Pilots in Space (last 30min)", group: null },
  pilotsdocked: { label: "UI/Map/MapPallet/cbStarsPilotsDocked", fallback: "Average Docked Pilots (last 30min)", group: null },
  stationcount: { label: "UI/Map/MapPallet/cbStarsStationCount", fallback: "Station Count", group: null },
  // the statistics heatmaps over map.GetHistory (mapFilterJumps, mapFilterKills, mapFilterPodKills, mapFilterFactionKills)
  jumps1h: { label: "UI/Map/MapPallet/cbStarsJumps", fallback: "Jumps (last hour)", group: null },
  shipkills1h: { label: "UI/Map/MapPallet/cbStarsDestroyed", fallback: "Ships Destroyed (last hour)", group: null },
  shipkills24h: { label: "UI/Map/MapPallet/cbStarsDestroyed24H", fallback: "Ships Destroyed (last 24h)", group: null },
  // MapFilterMilitiaKillsLastHour and Last24Hours: mapHistoryStatFacWarKills (5)
  militiakills1h: { label: "UI/Map/MapPallet/cbStarsMilitiaDestroyed1H", fallback: "Militia Ships Destroyed (last hour)", group: null },
  militiakills24h: { label: "UI/Map/MapPallet/cbStarsMilitiaDestroyed24H", fallback: "Militia Ships Destroyed (last 24h)", group: null },
  podkills1h: { label: "UI/Map/MapPallet/cbStarsPoded1H", fallback: "Escape Pods Destroyed (last hour)", group: null },
  podkills24h: { label: "UI/Map/MapPallet/cbStarsPoded24H", fallback: "Escape Pods Destroyed (last 24h)", group: null },
  factionkills: { label: "UI/Map/MapPallet/cbStarsNPCDestroyed", fallback: "Pirate and Police Ships Destroyed (last 24h)", group: null },
  // the industry cost index heatmaps over map.GetIndustryCostModifier (mapFilterCostIndex)
  costindex1: { label: "UI/Map/MapPallet/cbStarsByManufacturingIndustryCostModifier", fallback: "Manufacturing Cost Index", group: null },
  costindex3: { label: "UI/Map/MapPallet/cbStarsByResearchTimeIndustryCostModifier", fallback: "Research Time Efficiency Cost Index", group: null },
  costindex4: { label: "UI/Map/MapPallet/cbStarsByResearchMaterialIndustryCostModifier", fallback: "Research Material Efficiency Cost Index", group: null },
  costindex5: { label: "UI/Map/MapPallet/cbStarsByCopyIndustryCostModifier", fallback: "Copy Cost Index", group: null },
  costindex8: { label: "UI/Map/MapPallet/cbStarsByInventionIndustryCostModifier", fallback: "Invention System Cost Modifier", group: null },
  costindex9: { label: "UI/Map/MapPallet/cbStarsByReactionIndustryCostModifier", fallback: "Reaction Cost Modifier", group: null },
  // the industry jobs heatmaps over map.GetIndustryJobsOverLast24Hours (mapFilterJobs24Hours)
  jobsall: { label: "UI/Map/MapPallet/cbStarsByJobsStartedLast24Hours", fallback: "Jobs started (last 24h)", group: null },
  jobs1: { label: "UI/Map/MapPallet/cbStarsByManufacturingJobsStartedLast24Hours", fallback: "Manufacturing jobs started (last 24h)", group: null },
  jobs3: { label: "UI/Map/MapPallet/cbStarsByResearchTimeJobsStartedLast24Hours", fallback: "Research time efficiency jobs started (last 24h)", group: null },
  jobs4: { label: "UI/Map/MapPallet/cbStarsByResearchMaterialJobsStartedLast24Hours", fallback: "Research material efficiency jobs started (last 24h)", group: null },
  jobs5: { label: "UI/Map/MapPallet/cbStarsByCopyJobsStartedLast24Hours", fallback: "Copy jobs started (last 24h)", group: null },
  jobs8: { label: "UI/Map/MapPallet/cbStarsByInventionJobsStartedLast24Hours", fallback: "Invention jobs started (last 24h)", group: null },
  // MapFilterPlanets (STARMODE_PLANETTYPE, the planet type its item): each system's planets of the type
  planet11: { label: "", fallback: "Planet (Temperate)", group: null },
  planet2063: { label: "", fallback: "Planet (Plasma)", group: null },
  planet13: { label: "", fallback: "Planet (Gas)", group: null },
  planet12: { label: "", fallback: "Planet (Ice)", group: null },
  planet2014: { label: "", fallback: "Planet (Oceanic)", group: null },
  planet2015: { label: "", fallback: "Planet (Lava)", group: null },
  planet2016: { label: "", fallback: "Planet (Barren)", group: null },
  planet2017: { label: "", fallback: "Planet (Storm)", group: null },
  planet30889: { label: "", fallback: "Planet (Shattered)", group: null },
  planet73911: { label: "", fallback: "Planet (Scorched Barren)", group: null },
  // the station service heatmaps over map.GetStationInfo (mapFilterServices _MapFilterService)
  svccloning: { label: "UI/Map/MapPallet/cbStarsClone", fallback: "Clone Bay", group: null },
  svcfactory: { label: "UI/Map/MapPallet/cbStarsFactory", fallback: "Manufacturing Facilities", group: null },
  svcfitting: { label: "UI/Map/MapPallet/cbStarsFitting", fallback: "Fitting", group: null },
  svcinsurance: { label: "UI/Map/MapPallet/cbStarsInsurance", fallback: "Insurance", group: null },
  svclaboratory: { label: "UI/Map/MapPallet/cbStarsLaboratory", fallback: "Science Facilities", group: null },
  svcrepair: { label: "UI/Map/MapPallet/cbStarsRepair", fallback: "Repair Facilities", group: null },
  svcnavy: { label: "UI/Map/MapPallet/cbStarsMilitia", fallback: "Militia Office", group: null },
  svcreprocessing: { label: "UI/Map/MapPallet/cbStarsRefinery", fallback: "Reprocessing Plant", group: null },
  svcsecurity: { label: "UI/Map/MapPallet/StarmodeSecurityOffices", fallback: "Security Offices", group: null },
  // the corporation asset filters over corpmgr.GetAssetInventory(corpid, which) (mapFilterCorpAssets)
  corpoffices: { label: "UI/Map/MapPallet/cbStarsCorpOffices", fallback: "Offices", group: null },
  corpimpounded: { label: "UI/Map/MapPallet/cbStarsCorpImpounded", fallback: "Impounded", group: null },
  corpproperty: { label: "UI/Map/MapPallet/cbStarsCorpProperty", fallback: "Property", group: null },
  corpdeliveries: { label: "UI/Map/MapPallet/cbStarsCorpDeliveries", fallback: "Deliveries", group: null },
  corpwraps: { label: "UI/Corporations/Assets/AssetSafety", fallback: "Asset Safety", group: null },
  // the development index filters over devIndexManager.GetAllDevelopmentIndices (mapFilterDevIndex)
  devstrategic: { label: "UI/Map/MapPallet/cbStarsByDevIdxStrategic", fallback: "Strategic Index", group: null },
  devmilitary: { label: "UI/Map/MapPallet/cbStarsByDevIdxMilitary", fallback: "Military Index", group: null },
  devindustry: { label: "UI/Map/MapPallet/cbStarsByDevIdxIndustry", fallback: "Industry Index", group: null },
  // MapFilterAllMilitias (STARMODE_MILITIA, the occupier faction its item, -1 every militia): the warzones' occupied systems
  militias: { label: "UI/Map/MapPallet/cbModeMilitias", fallback: "All Militias", group: null },
  militia500003: { label: "", fallback: "Amarr Empire", group: null },
  militia500001: { label: "", fallback: "Caldari State", group: null },
  militia500002: { label: "", fallback: "Minmatar Republic", group: null },
  militia500004: { label: "", fallback: "Gallente Federation", group: null },
  // MapFilterSystemDesignations (STARMODE_SYSTEM_DESIGNATIONS): the map tags' frontline, second line, back line and bulwarks
  designations: { label: "UI/Map/MapPallet/cbStarsBySystemDesignation", fallback: "System Designations", group: null },
  // MapFilterRoamingWeather (STARMODE_ROAMING_WEATHER): map.GetAllRoamingWeatherSystems, the metaliminal storms' systems
  storms: { label: "UI/Map/MapPallet/cbStarsRoamingWeather", fallback: "Metaliminal Storms", group: null },
  // the EDENCOM and Triglavian binary filters over the map service's system lists (mapFilterEDENCOMFortress etc.)
  edencomfortress: { label: "UI/Map/StarModeHandler/EDENCOMFortresses", fallback: "EDENCOM Fortresses", group: null },
  edencomvictories: { label: "UI/Map/StarModeHandler/EDENCOMMinorVictories", fallback: "EDENCOM Minor Victories", group: null },
  trigvictories: { label: "UI/Map/StarModeHandler/TriglavianMinorVictories", fallback: "Triglavian Minor Victories", group: null },
  // the insurgency filters over insurgencySolarsystem.GetAllVisibleCampaigns and the gateway's corruption and suppression
  insurgency: { label: "UI/PirateInsurgencies/dashboardCaption", fallback: "Insurgencies", group: null },
  corruption: { label: "UI/Map/MapPallet/corruption", fallback: "Corruption", group: null },
  suppression: { label: "UI/Map/MapPallet/suppression", fallback: "Suppression", group: null },
  // MapFilterDynamicBounty (STARMODE_DYNAMIC_BOUNTY): dynamicResourceCacheMgr.GetDBSMapData against its settings
  bounty: { label: "UI/Map/MapPallet/cbDynamicBounty", fallback: "Dynamic Bounty", group: null },
  // MapFilterInterference (STARMODE_SYSTEM_INTERFERENCE): solarsystemInterferenceMgr.GetAllInterferenceBands
  interference: { label: "UI/Map/MapPallet/SolarSystemInterference", fallback: "Interference", group: null },
  // the sovereignty change filters over map.GetRecentSovActivity (mapFilterSovChanges)
  sovchange: { label: "UI/Map/MapPallet/cbStarsByRecientSovChanges", fallback: "Recent Sovereignty Changes", group: null },
  sovgain: { label: "UI/Map/MapPallet/cbStarsBySovGain", fallback: "Sovereignty Gain", group: null },
  sovloss: { label: "UI/Map/MapPallet/cbStarsBySovLoss", fallback: "Sovereignty Loss", group: null },
  // MapFilterSovStandings (STARMODE_SOV_STANDINGS): each known system by the standings toward its faction
  sovstandings: { label: "UI/Map/MapPallet/cbStarsByStandings", fallback: "Standings", group: null },
  // MapFilterVulnerableSkyhooks (STARMODE_VULNERABLE_SKYHOOKS): the systems with skyhooks open to theft soon
  skyhooks: { label: "UI/Map/StarModeHandler/TheftVulnerableSkyhooks", fallback: "Theft Vulnerable Skyhooks", group: null },
  // MapFilterDungeons (STARMODE_DUNGEONS) and MapFilterDungeonAgents (STARMODE_DUNGEONSAGENTS): the deadspace reports
  dungeons: { label: "UI/Map/MapPallet/cbStarsDedDeadspace", fallback: "Deadspace Complexes", group: null },
  dungeonagents: { label: "UI/Map/MapPallet/cbStarsDedAgents", fallback: "Deadspace Agents", group: null },
  // MapFilterOreAvailability (STARMODE_ORE_AVAILABILITY): each system's asteroid belts, with no ore type chosen
  oreavail: { label: "UI/Map/MapPallet/cbOreAvailability", fallback: "Ore Availability", group: null },
  // MapFilterPIScanRange (STARMODE_PISCANRANGE 47): the systems in planet scan range of the pilot's
  piscan: { label: "UI/Map/MapPallet/cbStarsPIScanRange", fallback: "Planet Scan Range", group: null },
  // MapFilterCargoIllegality (STARMODE_CARGOILLEGALITY 20): in 3698585 it never draws a system (see flow.starMapActivity)
  cargoillegal: { label: "UI/Map/MapPallet/cbStarsCargoLeagal", fallback: "My Cargo Illegality", group: null },
  // MapFilterBulwarkMiningSites (STARMODE_BULWARK_MINING_SITES 118): the systems with bulwark mining sites
  bulwarks: { label: "UI/Map/MapPallet/BulwarkMiningSites", fallback: "Bulwark Sites", group: null },
  // MapFilterFaction (STARMODE_FACTION 2): every system by its sovereignty holder, alliances kept
  factions: { label: "UI/Map/MapPallet/cbModeFactions", fallback: "All Factions and Alliances", group: null },
  // MapFilterOreAvailabilityLowEnd, MidRange and HighEnd (STARMODE_ORE_AVAILABILITY_LOW 113, MID 114, HIGH 115): the
  // systems with the ore the side panel's OreAvailabilityWidget selects, and where it may appear in anomalies
  orelow: { label: "UI/Map/MapPallet/cbOreAvailabilityLowEnd", fallback: "Class I Ore", group: null },
  oremid: { label: "UI/Map/MapPallet/cbOreAvailabilityMidRange", fallback: "Class II Ore", group: null },
  orehigh: { label: "UI/Map/MapPallet/cbOreAvailabilityHighEnd", fallback: "Class III Ore", group: null },
  // MapFilterMyColonies (STARMODE_MYCOLONIES): planetSvc.GetMyPlanets, the pilot's colonies by system
  colonies: { label: "UI/Map/MapPallet/cbStarsMyColonies", fallback: "My Colonies", group: null },
  // MapFilterCynosuralFields (STARMODE_CYNOSURALFIELDS): map.GetBeaconCount and structureDirectory.GetSolarSystemsWithBeacons
  cynos: { label: "UI/Map/MapPallet/cbStarsCynosuarl", fallback: "Cynosural Fields", group: null },
  // MapFilterIncursion (STARMODE_INCURSION): map.GetSystemsInIncursions, staging and participating systems
  incursion: { label: "UI/Map/MapPallet/cbStarsIncursion", fallback: "Sansha Incursions", group: null },
  // STARMODE_INCURSIONGM (51, the GM category): mapViewColorHandler.ColorStarsByIncursionsGM over map.GetSystemsInIncursions
  incursiongm: { label: "UI/Map/MapPallet/cbStarsIncursionGM", fallback: "Incursions GM", group: null },
  // The GM category's site filters (BaseMapFilterAnalog; name_unlocalized, no label): MapFilterIceBelts (STARMODE_ICEBELTS 100),
  // MapFilterAsteroidBelts (STARMODE_ASTEROIDBELTS 101), MapFilterSignatures (STARMODE_SIGNATURES 102), MapFilterAnomalies
  // (STARMODE_ANOMALIES 103)
  icebeltsgm: { label: "", fallback: "Ice Belts GM", group: null },
  oreanomaliesgm: { label: "", fallback: "Ore Anomalies GM", group: null },
  signaturesgm: { label: "", fallback: "Signatures GM", group: null },
  anomaliesgm: { label: "", fallback: "Anomalies GM", group: null },
  // MapFilterMyCorpMembers (STARMODE_FRIENDS_CORP): map.GetMyExtraMapInfo, members by system, a heatmap
  corpmembers: { label: "UI/Map/MapPallet/cbStarsCorpMembers", fallback: "My Corp Members", group: null },
  // MapFilterMyFleetMembers (STARMODE_FRIENDS_FLEET): the fleet composition by system
  fleet: { label: "UI/Map/MapPallet/cbStarsFleetMembers", fallback: "My Fleet Members", group: null },
  // MapFilterMyAgents (STARMODE_FRIENDS_AGENT): the agents the pilot can use, by count, red to yellow to green
  agents: { label: "UI/Map/MapPallet/cbStarsMyAgents", fallback: "My Available Agents", group: null },
  // MapFilterJumpClones (STARMODE_JUMP_CLONES): the pilot's jump clones in stations and structures, by count
  jumpclones: { label: "UI/Map/MapPallet/cbStarsMyJumpClones", fallback: "My Jump Clones", group: null },
  // MapFilterMyAssets (STARMODE_ASSETS): the pilot's stations with things (invCache ListStations), by item count
  assets: { label: "UI/Map/MapPallet/cbStarsMyAssets", fallback: "My Assets", group: null },
  // MapFilterVisited (STARMODE_VISITED): map.GetSolarSystemVisits
  visited: { label: "UI/Map/MapPallet/cbStarsIVisited", fallback: "Systems I've Visited", group: null },
  ore: { label: "UI/Map/MapPallet/cbOreAnomalies", fallback: "Ore Anomalies", group: "mining" },
  phased: { label: "UI/Map/MapPallet/PhasedFields", fallback: "Phased Fields", group: "mining" },
  convoys: { label: "UI/Map/StarModeHandler/VanguardNemesisConvoys", fallback: "Vanguard Nemesis Convoys", group: "npc" },
} as const;
export type StarMapColorMode = keyof typeof MAP_COLOR_MODES;
export type StarMapActivityMode = Exclude<StarMapColorMode, "empire" | "security" | "region" | "starcolor">;
/** The color modes drawn from the static map alone: nothing is read for them. */
export const STATIC_MAP_COLOR_MODES: ReadonlySet<StarMapColorMode> = new Set(["empire", "security", "region", "starcolor"]);

/** mapcommon SUN_DATA: each sun type's color (SUN_WHITE, SUN_BLUE ... SUN_PURPLE), the MapFilterActualColor star color. */
export const SUN_TYPE_COLORS: Readonly<Record<number, readonly [number, number, number]>> = {
  // SUN_BLUE (0.6, 0.95, 1)
  9: [0.6, 0.95, 1],
  3801: [0.6, 0.95, 1],
  45034: [0.6, 0.95, 1],
  45046: [0.6, 0.95, 1],
  56083: [0.6, 0.95, 1],
  56085: [0.6, 0.95, 1],
  56097: [0.6, 0.95, 1],
  56098: [0.6, 0.95, 1],
  73909: [0.6, 0.95, 1],
  // SUN_BLUE_BRIGHT (0.8, 0.98, 1)
  3796: [0.8, 0.98, 1],
  56084: [0.8, 0.98, 1],
  // SUN_YELLOW (1, 1, 0.5)
  6: [1, 1, 0.5],
  3802: [1, 1, 0.5],
  45030: [1, 1, 0.5],
  45041: [1, 1, 0.5],
  45047: [1, 1, 0.5],
  56082: [1, 1, 0.5],
  56086: [1, 1, 0.5],
  // SUN_PINK (1, 0.85, 0.9)
  3797: [1, 0.85, 0.9],
  3799: [1, 0.85, 0.9],
  45036: [1, 0.85, 0.9],
  45038: [1, 0.85, 0.9],
  // SUN_RED (1, 0.6, 0.6)
  8: [1, 0.6, 0.6],
  45033: [1, 0.6, 0.6],
  // SUN_WHITE (1, 1, 1)
  10: [1, 1, 1],
  3803: [1, 1, 1],
  45035: [1, 1, 1],
  45042: [1, 1, 1],
  // SUN_ORANGE (1, 0.8, 0.6)
  7: [1, 0.8, 0.6],
  3800: [1, 0.8, 0.6],
  45031: [1, 0.8, 0.6],
  45032: [1, 0.8, 0.6],
  45039: [1, 0.8, 0.6],
  45040: [1, 0.8, 0.6],
  // SUN_ORANGE_BRIGHT (1, 0.75, 0.65)
  3798: [1, 0.75, 0.65],
  45037: [1, 0.75, 0.65],
  // SUN_PURPLE (0.75, 0.25, 0.75)
  78350: [0.75, 0.25, 0.75],
};

/** MapFilterActualColor._GetStarColor: (0.8, 0, 0) for a Triglavian system (factionTriglavian 500026), else its sun's color. */
export function sunColor(factionID: number, sunTypeID: number | null | undefined): readonly [number, number, number] | null {
  if (factionID === 500026) return [0.8, 0, 0];
  return sunTypeID == null ? null : SUN_TYPE_COLORS[sunTypeID] ?? null;
}

/** A heatmap filter's class settings (BaseMapFilterHeatmap and its subclass), and where its data comes from. */
export interface HeatmapSettings {
  readonly minAmount: number;
  readonly maxAmount: number;
  /** use_data_set_min_max_values: the data set's own range narrows the defaults. */
  readonly useDataSet: boolean;
  /** SCALING_TYPE_LINEAR or SCALING_TYPE_LOGARITHMIC. */
  readonly scaling: "linear" | "logarithmic";
  /** map.GetHistory(stat, hours) and the entry's amount (value1 - value2 is the ship kills' value), where it is read so. */
  readonly history?: { readonly stat: number; readonly hours: number; readonly amount: "value1" | "value2" | "value3" | "value1-value2" };
  /** map.GetIndustryJobsOverLast24Hours(activityID, null for every activity): each system's jobs started. */
  readonly jobsActivity?: number | null;
  /** the map's static planets: each system's planets of this type (mapViewData planetCountByType). */
  readonly planetType?: number;
  /** corpmgr.GetAssetInventory(corpid, which): each system's stations holding the corporation's things of the kind. */
  readonly corpAssets?: string;
  /** map.GetMyExtraMapInfo: each solar system's corporation members (rows of characterID and locationID). */
  readonly corpMembers?: boolean;
  /** mapSvc.GetInfoOnPilotsBySolarSystemIDs: each system's pilots in space or docked. */
  readonly pilots?: "space" | "docked";
  /** map.GetStationInfo: each system's stations offering this station service (const.stationService*). */
  readonly stationService?: number;
  /** map.GetIndustryCostModifier(activityID): each system's cost index, a fraction. */
  readonly costIndexActivity?: number;
  /** percentage: the range is in percent and the amounts fractions (the range divided by 100). */
  readonly percentage?: boolean;
  /** default_scaling_enabled False: every system the fixed size factor 0.5. */
  readonly fixedSize?: boolean;
}
/** Each heatmap mode's settings (mapFilterStationCount, mapFilterJumps, mapFilterKills, mapFilterPodKills, mapFilterFactionKills). */
export const HEATMAP_MODES: Readonly<Partial<Record<StarMapColorMode, HeatmapSettings>>> = {
  stationcount: { minAmount: 1, maxAmount: 100, useDataSet: true, scaling: "linear" },
  // _MapFilterNumPilots: 1 to 500, logarithmic, SUNSET
  pilotsspace: { minAmount: 1, maxAmount: 500, useDataSet: false, scaling: "logarithmic", pilots: "space" },
  // MapFilterCorpOffices: 1 to 50, linear
  corpoffices: { minAmount: 1, maxAmount: 50, useDataSet: false, scaling: "linear", corpAssets: "offices" },
  // MapFilterMyCorpMembers: 1 to 500, logarithmic
  corpmembers: { minAmount: 1, maxAmount: 500, useDataSet: false, scaling: "logarithmic", corpMembers: true },
  pilotsdocked: { minAmount: 1, maxAmount: 500, useDataSet: false, scaling: "logarithmic", pilots: "docked" },
  jumps1h: { minAmount: 1, maxAmount: 1000, useDataSet: false, scaling: "logarithmic", history: { stat: 1, hours: 1, amount: "value1" } },
  shipkills1h: { minAmount: 1, maxAmount: 500, useDataSet: false, scaling: "logarithmic", history: { stat: 3, hours: 1, amount: "value1-value2" } },
  shipkills24h: { minAmount: 1, maxAmount: 500, useDataSet: false, scaling: "logarithmic", history: { stat: 3, hours: 24, amount: "value1-value2" } },
  militiakills1h: { minAmount: 1, maxAmount: 500, useDataSet: false, scaling: "logarithmic", history: { stat: 5, hours: 1, amount: "value1-value2" } },
  militiakills24h: { minAmount: 1, maxAmount: 500, useDataSet: false, scaling: "logarithmic", history: { stat: 5, hours: 24, amount: "value1-value2" } },
  podkills1h: { minAmount: 1, maxAmount: 1000, useDataSet: false, scaling: "logarithmic", history: { stat: 3, hours: 1, amount: "value3" } },
  podkills24h: { minAmount: 1, maxAmount: 1000, useDataSet: false, scaling: "logarithmic", history: { stat: 3, hours: 24, amount: "value3" } },
  factionkills: { minAmount: 1, maxAmount: 20000, useDataSet: false, scaling: "logarithmic", history: { stat: 3, hours: 24, amount: "value2" } },
  // MapFilterJobs24Hours and its activities: logarithmic, 1 to 1000 (all, manufacturing) or 1 to 500
  jobsall: { minAmount: 1, maxAmount: 1000, useDataSet: false, scaling: "logarithmic", jobsActivity: null },
  jobs1: { minAmount: 1, maxAmount: 1000, useDataSet: false, scaling: "logarithmic", jobsActivity: 1 },
  jobs3: { minAmount: 1, maxAmount: 500, useDataSet: false, scaling: "logarithmic", jobsActivity: 3 },
  jobs4: { minAmount: 1, maxAmount: 500, useDataSet: false, scaling: "logarithmic", jobsActivity: 4 },
  jobs5: { minAmount: 1, maxAmount: 500, useDataSet: false, scaling: "logarithmic", jobsActivity: 5 },
  jobs8: { minAmount: 1, maxAmount: 500, useDataSet: false, scaling: "logarithmic", jobsActivity: 8 },
  // MapFilterPlanets: the base heatmap's 1 to 100, narrowed to the data set, linear
  planet11: { minAmount: 1, maxAmount: 100, useDataSet: true, scaling: "linear", planetType: 11 },
  planet2063: { minAmount: 1, maxAmount: 100, useDataSet: true, scaling: "linear", planetType: 2063 },
  planet13: { minAmount: 1, maxAmount: 100, useDataSet: true, scaling: "linear", planetType: 13 },
  planet12: { minAmount: 1, maxAmount: 100, useDataSet: true, scaling: "linear", planetType: 12 },
  planet2014: { minAmount: 1, maxAmount: 100, useDataSet: true, scaling: "linear", planetType: 2014 },
  planet2015: { minAmount: 1, maxAmount: 100, useDataSet: true, scaling: "linear", planetType: 2015 },
  planet2016: { minAmount: 1, maxAmount: 100, useDataSet: true, scaling: "linear", planetType: 2016 },
  planet2017: { minAmount: 1, maxAmount: 100, useDataSet: true, scaling: "linear", planetType: 2017 },
  planet30889: { minAmount: 1, maxAmount: 100, useDataSet: true, scaling: "linear", planetType: 30889 },
  planet73911: { minAmount: 1, maxAmount: 100, useDataSet: true, scaling: "linear", planetType: 73911 },
  // _MapFilterService: the base heatmap's 1 to 100, narrowed to the data set (use_data_set_min_max_values), linear
  svccloning: { minAmount: 1, maxAmount: 100, useDataSet: true, scaling: "linear", stationService: 10 },
  svcfactory: { minAmount: 1, maxAmount: 100, useDataSet: true, scaling: "linear", stationService: 14 },
  svcfitting: { minAmount: 1, maxAmount: 100, useDataSet: true, scaling: "linear", stationService: 17 },
  svcinsurance: { minAmount: 1, maxAmount: 100, useDataSet: true, scaling: "linear", stationService: 21 },
  svclaboratory: { minAmount: 1, maxAmount: 100, useDataSet: true, scaling: "linear", stationService: 15 },
  svcrepair: { minAmount: 1, maxAmount: 100, useDataSet: true, scaling: "linear", stationService: 13 },
  svcnavy: { minAmount: 1, maxAmount: 100, useDataSet: true, scaling: "linear", stationService: 26 },
  svcreprocessing: { minAmount: 1, maxAmount: 100, useDataSet: true, scaling: "linear", stationService: 5 },
  svcsecurity: { minAmount: 1, maxAmount: 100, useDataSet: true, scaling: "linear", stationService: 27 },
  // _MapFilterCostIndex: 0 to 25 percent, scaling off, the industry activity
  costindex1: { minAmount: 0, maxAmount: 25, useDataSet: false, scaling: "linear", percentage: true, fixedSize: true, costIndexActivity: 1 },
  costindex3: { minAmount: 0, maxAmount: 25, useDataSet: false, scaling: "linear", percentage: true, fixedSize: true, costIndexActivity: 3 },
  costindex4: { minAmount: 0, maxAmount: 25, useDataSet: false, scaling: "linear", percentage: true, fixedSize: true, costIndexActivity: 4 },
  costindex5: { minAmount: 0, maxAmount: 25, useDataSet: false, scaling: "linear", percentage: true, fixedSize: true, costIndexActivity: 5 },
  costindex8: { minAmount: 0, maxAmount: 25, useDataSet: false, scaling: "linear", percentage: true, fixedSize: true, costIndexActivity: 8 },
  costindex9: { minAmount: 0, maxAmount: 25, useDataSet: false, scaling: "linear", percentage: true, fixedSize: true, costIndexActivity: 9 },
};
/** mapViewLegendConst scaling_linear and scaling_logarithmic. */
// mapViewLegendConst SCALING_METHOD_BY_TYPE: scaling_linear, scaling_logarithmic, scaling_ease_in_exponential (base 2)
const SCALING = { linear: (value: number) => value, logarithmic: (value: number) => (value === 1 ? 1 : 1 - 2 ** (-10 * value)),
  exponential: (value: number) => (2 ** value - 1) / (2 - 1) };
export type HeatmapScaling = keyof typeof SCALING;
/** SCALING_TYPE_LINEAR 1, SCALING_TYPE_LOGARITHMIC 2, SCALING_TYPE_EXPONENTIAL 3 (the settings panel's options). */
export const HEATMAP_SCALINGS: readonly { readonly id: number; readonly scaling: HeatmapScaling; readonly label: string; readonly fallback: string }[] = [
  { id: 1, scaling: "linear", label: "UI/Map/MapPallet/settingScalingLinear", fallback: "Linear" },
  { id: 2, scaling: "logarithmic", label: "UI/Map/MapPallet/settingScalingLogarithmic", fallback: "Logarithmic" },
  { id: 3, scaling: "exponential", label: "UI/Map/MapPallet/settingScalingExponential", fallback: "Exponential" },
];
/** A heatmap filter's own settings (mapFilterSettings: minAmount, maxAmount, colorRange, scalingType, scalingEnabled),
 * each the filter's default where unset. */
export interface HeatmapUserSettings {
  readonly minAmount?: number;
  readonly maxAmount?: number;
  readonly colorRange?: number;
  readonly scaling?: HeatmapScaling;
  readonly scalingEnabled?: boolean;
}
const heatHexRgb = (hex: string): [number, number, number] => { const n = parseInt(hex.slice(-6), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
/** mapViewLegendConst HEATMAP_RANGE_BY_ID (the colors' rgb; Color.HextoRGBA takes the last six digits) and HEATMAP_NAMES_BY_ID. */
export const HEATMAP_COLOR_RANGES: readonly { readonly id: number; readonly name: string; readonly fallback: string; readonly stops: readonly (readonly [number, number, number])[]; readonly minColor: readonly [number, number, number]; readonly maxColor: readonly [number, number, number] }[] = [
  { id: 1, name: "UI/Map/MapPallet/settingColorRangeSunset", fallback: "Sunset", stops: ["#FFB837", "#FF0000"].map(heatHexRgb), minColor: heatHexRgb("#755419"), maxColor: heatHexRgb("#5C1112") },
  { id: 2, name: "UI/Map/MapPallet/settingColorRangeNeon", fallback: "Neon", stops: ["#FF4BED", "#7CA3F4", "#0DFFEB"].map(heatHexRgb), minColor: heatHexRgb("#5E2E70"), maxColor: heatHexRgb("#28605B") },
  { id: 3, name: "UI/Map/MapPallet/settingColorRangeJester", fallback: "Jester", stops: ["#8A37FF", "#27B982", "#2EE960"].map(heatHexRgb), minColor: heatHexRgb("#4f2787"), maxColor: heatHexRgb("#104C1F") },
  { id: 4, name: "UI/Map/MapPallet/settingColorRangeDeuter", fallback: "Deuter", stops: ["#00B2FF", "#FF0026"].map(heatHexRgb), minColor: heatHexRgb("#0F3C4F"), maxColor: heatHexRgb("#5D0714") },
  { id: 5, name: "UI/Map/MapPallet/settingColorRangePhoton", fallback: "Photon", stops: ["#1D3C50", "#58A7BF", "#FFFFFF"].map(heatHexRgb), minColor: heatHexRgb("#7C7C7C"), maxColor: heatHexRgb("#1E343D") },
  { id: 6, name: "UI/Map/MapPallet/settingColorRangeViridis", fallback: "Viridis", stops: ["#006245", "#6FB80D", "#F8E41C"].map(heatHexRgb), minColor: heatHexRgb("#15332A"), maxColor: heatHexRgb("#635E29") },
];
/** get_heatmap_color_range_by_id: the range, Sunset for an unknown one. */
export function heatmapColorRange(id: number | undefined): (typeof HEATMAP_COLOR_RANGES)[number] {
  return HEATMAP_COLOR_RANGES.find((range) => range.id === id) ?? HEATMAP_COLOR_RANGES[0]!;
}

/**
 * BaseMapFilterHeatmap._PrepareStandardColorData with the filter's default settings and COLOR_RANGE_SUNSET: the range
 * is the class's minimum and maximum, narrowed to the data set's own where use_data_set_min_max_values; each row's
 * star size factor is filter_utils.GetStarSizeByDataValue (2 x (STAR_SIZE_FACTOR_BASE 0.2 + scaling(x) x
 * (STAR_SIZE_FACTOR_MAX 1 - 0.2)), the amount clamped to [min, 1.5 max]) and its color the curve #FFB837 to #FF0000 at
 * scaling((amount - min) / max(1, max - min)), or the range's min or max color outside a range narrower than the data's.
 */
export function heatmapRows(rows: readonly StarMapActivity[], settings: HeatmapSettings = HEATMAP_MODES.stationcount!, user: HeatmapUserSettings = {}): { min: number; max: number; entries: Map<number, { size: number; rgb: [number, number, number] }>; absMin?: number; absMax?: number; rangeMin?: number; rangeMax?: number } {
  const entries = new Map<number, { size: number; rgb: [number, number, number] }>();
  // no data: the legend keeps the class range (the data set has none to narrow it to)
  if (!rows.length) return settings.useDataSet ? { min: 0, max: 0, entries } : { min: settings.minAmount, max: settings.maxAmount, entries };
  const amounts = rows.map((row) => row.count);
  // _update_min_max_values: the absolute range becomes the data's, and the setting is kept within it
  const absMin = settings.useDataSet ? Math.min(...amounts) : settings.minAmount;
  const absMax = settings.useDataSet ? Math.max(...amounts) : settings.maxAmount;
  // the filter's own minAmount and maxAmount (the settings panel's), kept within the absolute range
  let min = Math.max(user.minAmount ?? settings.minAmount, absMin), max = Math.min(user.maxAmount ?? settings.maxAmount, absMax);
  // range_min and range_max: the data's (in percent for a percentage filter)
  const rangeMin = Math.min(...amounts) * (settings.percentage ? 100 : 1), rangeMax = Math.max(...amounts) * (settings.percentage ? 100 : 1);
  // percentage: the amounts are fractions, so the range is taken out of percent (abs_* stay as they are)
  if (settings.percentage) { min /= 100; max /= 100; }
  const scale = SCALING[user.scaling ?? settings.scaling];
  // the filter's color range (colorRange, default COLOR_RANGE_SUNSET) and size scaling (scalingEnabled)
  const colorRange = heatmapColorRange(user.colorRange);
  const fixedSize = user.scalingEnabled === undefined ? settings.fixedSize === true : !user.scalingEnabled;
  const minColor = [...colorRange.minColor] as [number, number, number], maxColor = [...colorRange.maxColor] as [number, number, number];
  for (const row of rows) {
    const clamped = Math.max(min, Math.min(max * 1.5, row.count));
    const range = max - min;
    const size = fixedSize ? 0.5 : range ? 2 * (0.2 + scale((clamped - min) / range) * 0.8) : 2 * 0.5;
    let rgb: [number, number, number];
    if (row.count < min && min !== absMin) rgb = minColor;
    else if (row.count > max && max !== absMax) rgb = maxColor;
    else {
      const t = Math.max(0, Math.min(1, max !== 0 ? scale((row.count - min) / Math.max(1, max - min)) : 0));
      rgb = colorCurveAt(colorRange.stops, t);
    }
    entries.set(row.systemID, { size, rgb });
  }
  return { min, max, entries, absMin, absMax, rangeMin, rangeMax };
}

/**
 * MapFilterVisited._ConstructDataBySolarSystemID: the visits sorted by their last time; each system's color value its
 * place in that order over the count (BaseMapFilterColorRange's default INTENSITY_COLORRANGE, (1, 0.7, 0) to (1, 0, 0),
 * keyed linearly), its size factor GetStarSizeByDataValue(visits, the most visits) = 2 x (0.2 + visits / most x 0.8).
 */
/**
 * BaseMapFilterScalar._PrepareStandardColorData: each system's size factor 2 x (0.2 + x 0.8) with x its amount
 * between the data's least and most (filter_utils.GetStarSizeByDataValue, 2 x 0.5 where they are one), and its color
 * at amount / most on INTENSITY_COLORRANGE (1, 0.7, 0) to (1, 0, 0).
 */
export function scalarRows(rows: readonly StarMapActivity[], colors: readonly (readonly [number, number, number])[] = INTENSITY_COLORRANGE): Map<number, { size: number; rgb: [number, number, number] }> {
  const entries = new Map<number, { size: number; rgb: [number, number, number] }>();
  if (!rows.length) return entries;
  const amounts = rows.map((row) => row.count);
  const most = Math.max(...amounts), least = Math.min(...amounts), range = most - least;
  for (const row of rows) {
    const size = range ? 2 * (0.2 + ((row.count - least) / range) * 0.8) : 2 * 0.5;
    const t = most !== 0 ? row.count / most : 0;
    entries.set(row.systemID, { size, rgb: colorCurveAt(colors, t) });
  }
  return entries;
}

/** mapFilterConst INTENSITY_COLORRANGE and MIN_MAX_COLORRANGE (their rgb). */
export const INTENSITY_COLORRANGE = [[1, 0.7, 0], [1, 0, 0]] as const;
export const MIN_MAX_COLORRANGE = [[1, 0, 0], [1, 1, 0], [0, 1, 0]] as const;

/** mapFilterConst BASE3_COLORRANGE (its rgb): MapFilterIncursion colors staging with the first, participants the last. */
export const BASE3_COLORRANGE = [[1, 0.9686274509803922, 0.7372549019607844], [0.996078431372549, 0.7686274509803922, 0.30980392156862746],
  [0.8509803921568627, 0.37254901960784315, 0.054901960784313725]] as const;

/**
 * MapFilterIncursion.GetColorAndHintForIncursionSystem: a staging system (scene type staging or incursionStaging) at
 * size factor 3 x STAR_SIZE_FACTOR_MAX in BASE3_COLORRANGE[0], every other system of the incursion at 1.5 x in [-1].
 */
export function incursionRows(rows: readonly StarMapActivity[]): Map<number, { size: number; rgb: [number, number, number] }> {
  const entries = new Map<number, { size: number; rgb: [number, number, number] }>();
  for (const row of rows) {
    const color = row.staging ? BASE3_COLORRANGE[0] : BASE3_COLORRANGE[2];
    entries.set(row.systemID, { size: row.staging ? 3 : 1.5, rgb: [color[0], color[1], color[2]] });
  }
  return entries;
}

/** mapFilterConst COLOR_GREEN, COLOR_ORANGE and COLOR_RED (their rgb). */
export const COLOR_GREEN = [0.2, 1, 1] as const, COLOR_ORANGE = [1, 0.4, 0] as const, COLOR_RED = [1, 0, 0] as const;

/** The filters whose GetLegend is AbsoluteLegendDefinition entries: each entry's label and color. */
/**
 * One AbsoluteLegendDefinition entry: its label (with the template's arguments), or an owner's name (cfg.eveowners,
 * get_faction_name) and, after " - ", a second label; the fallback where the words are not to hand.
 */
export interface EntryLegendItem {
  readonly label: string;
  readonly fallback: string;
  readonly rgb: readonly [number, number, number];
  readonly args?: Readonly<Record<string, number | string>>;
  readonly owner?: number;
  readonly then?: { readonly label: string; readonly fallback: string };
}
export const ENTRY_LEGENDS: Partial<Record<StarMapColorMode, readonly EntryLegendItem[]>> = {
  incursion: [
    { label: "UI/Map/StarModeHandler/incursionStageing", fallback: "Staging system", rgb: BASE3_COLORRANGE[0] },
    { label: "UI/Map/StarModeHandler/incursionPraticipant", fallback: "Participating system", rgb: BASE3_COLORRANGE[2] },
  ],
  cynos: [
    { label: "UI/Map/StarModeHandler/cynoActiveFields", fallback: "Active cynosural fields", rgb: COLOR_GREEN },
    { label: "UI/Map/StarModeHandler/cynoActiveGenerators", fallback: "Active cynosural beacons", rgb: COLOR_ORANGE },
    { label: "UI/Map/StarModeHandler/cynoActiveFieldsGenerators", fallback: "Active fields and beacons", rgb: COLOR_RED },
  ],
};

/**
 * MapFilterCynosuralFields: a system with fleet beacons (cyno fields) and a beacon structure at SIZE_BOTH_PRESENT 0.75
 * in COLOR_RED, fields alone at SIZE_MODULE_PRESENT 0.5 in COLOR_GREEN, a beacon structure alone at SIZE_CYNO_PRESENT
 * 0.5 in COLOR_ORANGE; the amount the fields plus one for a structure.
 */
export function cynoActivities(fields: ReadonlyMap<number, number>, structures: ReadonlySet<number>): StarMapActivity[] {
  return [...new Set([...fields.keys(), ...structures])].flatMap((systemID) => {
    const modules = fields.get(systemID) ?? 0, structure = structures.has(systemID) ? 1 : 0;
    const entry = modules > 0 && structure > 0 ? { size: 0.75, rgb: COLOR_RED } : modules > 0 ? { size: 0.5, rgb: COLOR_GREEN }
      : structure > 0 ? { size: 0.5, rgb: COLOR_ORANGE } : null;
    // (value: the module count, for the hint: cynoActiveFieldsGeneratorsNumber, FieldsNumber or GeneratorNumber)
    return entry ? [{ systemID, count: modules + structure, value: modules, entry }] : [];
  });
}

/**
 * sovSvc.GetIndexLevel: a military or industrial index against devIndexUtil.GetDevIndexLevels' level ceilings (each level
 * devIndexDecayRate 100000 x devIndexDecayTime 96 wide, six of them), the strategic index (claimedFor days in seconds)
 * against GetTimeIndexLevels (7, 21, 35, 65 and 100 days); at or past the last ceiling level 5.
 */
export function devIndexLevel(value: number, strategic: boolean): number {
  const levels = strategic ? [7, 21, 35, 65, 100].map((days) => days * 86400) : [1, 2, 3, 4, 5, 6].map((n) => n * 100000 * 96);
  if (value >= levels[levels.length - 1]!) return 5;
  const level = levels.findIndex((ceiling) => value < ceiling);
  return level < 0 ? 5 : level;
}

/**
 * _MapFilterDevIndex: each system at an index level above nought, its size factor GetStarSizeByDataValue(level - 1, 4)
 * and its color at (level - 1) / 4 on the scalar curve (INTENSITY_COLORRANGE).
 */
export function devIndexActivities(levels: ReadonlyMap<number, number>): StarMapActivity[] {
  return [...levels].flatMap(([systemID, level]) => {
    if (level <= 0) return [];
    const x = (level - 1) / 4;
    return [{ systemID, count: level, entry: { size: 2 * (0.2 + x * 0.8), rgb: colorCurveAt(INTENSITY_COLORRANGE, x) } }];
  });
}

/** _MapFilterDevIndex.GetLegend: 5 to 1, each at its place on the curve. */
const DEV_INDEX_LEGEND = [5, 4, 3, 2, 1].map((level) => ({ label: "", fallback: String(level), rgb: colorCurveAt(INTENSITY_COLORRANGE, (level - 1) / 4) }));
ENTRY_LEGENDS.devstrategic = DEV_INDEX_LEGEND;
ENTRY_LEGENDS.devmilitary = DEV_INDEX_LEGEND;
ENTRY_LEGENDS.devindustry = DEV_INDEX_LEGEND;

/** enlistmentUtil.GetFactionColor (fwwarzone dashboard FACTION_ID_TO_COLOR, eveColor): each warfare faction's color. */
export const FW_FACTION_COLORS: Readonly<Record<number, readonly [number, number, number]>> = {
  500001: [0, 0xac / 255, 0xd1 / 255], 500004: [0x40 / 255, 0xaa / 255, 0x5e / 255], 500002: [0xfe / 255, 0x37 / 255, 0x43 / 255],
  500003: [0xe7 / 255, 0xb8 / 255, 0x15 / 255], 500011: [1, 0xe1 / 255, 0xb0 / 255], 500010: [0xe5 / 255, 0x45 / 255, 0],
};

/**
 * MapFilterAllMilitias: each occupied system of the faction asked (every faction for -1) with a victory point state, its size
 * factor GetStarSizeByDataValue(score, the occupier's highest score, at least 1) and its occupier's color.
 */
export function militiaActivities(systems: readonly { readonly systemID: number; readonly occupierID: number; readonly score: number; readonly threshold?: number }[], factionID: number): StarMapActivity[] {
  const picked = systems.filter((row) => factionID === -1 || row.occupierID === factionID);
  const most = new Map<number, number>();
  for (const row of picked) most.set(row.occupierID, Math.max(row.score, most.get(row.occupierID) ?? 1));
  return picked.flatMap((row) => {
    const rgb = FW_FACTION_COLORS[row.occupierID];
    if (!rgb) return [];
    const max = most.get(row.occupierID) ?? 1;
    return [{ systemID: row.systemID, count: row.score, owner: row.occupierID, threshold: row.threshold, entry: { size: 2 * (0.2 + (row.score / max) * 0.8), rgb } }];
  });
}

// MapFilterAllMilitias.GetLegend: FWStarHint, then the four empires (every militia) or the one faction
const MILITIA_FACTIONS: readonly [number, string][] = [[500003, "Amarr Empire"], [500001, "Caldari State"], [500002, "Minmatar Republic"], [500004, "Gallente Federation"]];
ENTRY_LEGENDS.militias = MILITIA_FACTIONS.map(([id, name]) => ({ label: "", fallback: name, rgb: FW_FACTION_COLORS[id]!, owner: id }));
/** An entry legend's own title where it is not the filter's name (AbsoluteLegendDefinition's caption). */
export const ENTRY_LEGEND_CAPTIONS: Partial<Record<StarMapColorMode, { readonly label: string; readonly fallback: string }>> = { militias: { label: "UI/Map/StarMap/StarMode/FWStarHint", fallback: "Militia occupancy" } };
for (const [id, name] of MILITIA_FACTIONS) ENTRY_LEGEND_CAPTIONS[`militia${id}` as StarMapColorMode] = ENTRY_LEGEND_CAPTIONS.militias;
for (const [id, name] of MILITIA_FACTIONS) ENTRY_LEGENDS[`militia${id}` as StarMapColorMode] = [{ label: "", fallback: name, rgb: FW_FACTION_COLORS[id]! }];

/** mapFilterFwSystemDesignations colorForFactionSystemDesignation, in its order: each empire's frontline, second line, back line, bulwark. */
export const DESIGNATION_COLORS: readonly (readonly [number, string, readonly [number, number, number]])[] = [
  [500003, "FL", [225 / 255, 190 / 255, 18 / 255]],
  [500003, "SL", [159 / 255, 107 / 255, 6 / 255]],
  [500003, "BL", [98 / 255, 58 / 255, 2 / 255]],
  [500003, "bulwark", [60 / 255, 51 / 255, 36 / 255]],
  [500001, "FL", [5 / 255, 213 / 255, 236 / 255]],
  [500001, "SL", [2 / 255, 136 / 255, 185 / 255]],
  [500001, "BL", [6 / 255, 63 / 255, 125 / 255]],
  [500001, "bulwark", [24 / 255, 44 / 255, 80 / 255]],
  [500004, "FL", [41 / 255, 241 / 255, 91 / 255]],
  [500004, "SL", [0 / 255, 181 / 255, 121 / 255]],
  [500004, "BL", [0 / 255, 102 / 255, 85 / 255]],
  [500004, "bulwark", [28 / 255, 58 / 255, 56 / 255]],
  [500002, "FL", [255 / 255, 28 / 255, 51 / 255]],
  [500002, "SL", [167 / 255, 6 / 255, 36 / 255]],
  [500002, "BL", [103 / 255, 15 / 255, 32 / 255]],
  [500002, "bulwark", [65 / 255, 27 / 255, 38 / 255]],
];

/**
 * MapFilterSystemDesignations: each occupied system in its adjacency state, then each bulwark (its system's faction),
 * at STAR_SIZE_FACTOR_STANDARD in its faction and designation's color (white for one with none, as eveColor.WHITE).
 */
export function designationActivities(designations: readonly (readonly [number, number, string])[], bulwarks: readonly { readonly systemID: number; readonly factionID: number }[]): StarMapActivity[] {
  const color = (factionID: number, state: string) => DESIGNATION_COLORS.find(([f, s]) => f === factionID && s === state)?.[2] ?? [1, 1, 1] as const;
  const entries = new Map<number, StarMapActivity>();
  for (const [systemID, factionID, state] of designations) entries.set(systemID, { systemID, count: 1, owner: factionID, designation: state, entry: { size: 0.5, rgb: color(factionID, state) } });
  for (const { systemID, factionID } of bulwarks) entries.set(systemID, { systemID, count: 1, owner: factionID, designation: "bulwark", entry: { size: 0.5, rgb: color(factionID, "bulwark") } });
  return [...entries.values()];
}

// MapFilterSystemDesignations.GetLegend: legendLabelSecurityStatus, then "faction - designation" for each color
// (cfg.eveowners name; _GetDesignationName: UI/Common/Bulwark, else fwwarzone ADJACENCY_TO_LABEL_TEXT)
export const DESIGNATION_WORDS: Readonly<Record<string, { label: string; fallback: string }>> = {
  FL: { label: "UI/FactionWarfare/frontlines/frontline", fallback: "Frontline" },
  SL: { label: "UI/FactionWarfare/frontlines/secondline", fallback: "Command Operations" },
  BL: { label: "UI/FactionWarfare/frontlines/backline", fallback: "Rearguard" },
  bulwark: { label: "UI/Common/Bulwark", fallback: "Bulwark" },
};
ENTRY_LEGENDS.designations = DESIGNATION_COLORS.map(([factionID, state, rgb]) => ({ label: "", rgb, owner: factionID, then: DESIGNATION_WORDS[state],
  fallback: `${({ 500003: "Amarr Empire", 500001: "Caldari State", 500004: "Gallente Federation", 500002: "Minmatar Republic" } as Record<number, string>)[factionID]} - ${({ FL: "Frontline", SL: "Command Operations", BL: "Rearguard", bulwark: "Bulwark" } as Record<string, string>)[state]}` }));
ENTRY_LEGEND_CAPTIONS.designations = { label: "UI/Map/MapPallet/legendLabelSecurityStatus", fallback: "Security Status" };

/** mapFilterConst COLOR_YELLOW (its rgb). */
export const COLOR_YELLOW = [1, 1, 0] as const;
/** mapFilterConst COLOR_WHITE, COLOR_GRAY and COLOR_PURPLE (their rgb). */
export const COLOR_WHITE = [1, 1, 1] as const, COLOR_GRAY = [0.5, 0.5, 0.5] as const, COLOR_PURPLE = [0.5, 0.25, 0.75] as const;

/**
 * mapViewColorHandler.GetColorAndHintForIncursionSystemGm (1030 to 1048), by the system's tale scene type
 * (talecommon/const.py: headquarters 1, assault 2, vanguard 3, staging 4, incursionStaging 8, the light, medium and
 * heavy infestations 9 to 11, incursionFinalEncounter 12): its size (STAR_SIZE_FACTOR_MAX 1.0), colour and the
 * client's own English word for the hint, after the distribution's name; null for any other scene type (no entry).
 */
export function incursionGmEntry(sceneType: number): { readonly size: number; readonly rgb: readonly [number, number, number]; readonly word: string } | null {
  if (sceneType === 4) return { size: 1, rgb: COLOR_GREEN, word: "Staging" };
  if (sceneType === 3) return { size: 0.5, rgb: COLOR_YELLOW, word: "Vanguard" };
  if (sceneType === 2) return { size: 0.5, rgb: COLOR_ORANGE, word: "Assault" };
  if (sceneType === 1) return { size: 0.5, rgb: COLOR_RED, word: "HeadQuarters" };
  if (sceneType === 8 || sceneType === 9) return { size: 0.75, rgb: COLOR_WHITE, word: "Staging" };
  if (sceneType === 10 || sceneType === 11) return { size: 0.5, rgb: COLOR_GRAY, word: "Incursion Spread" };
  if (sceneType === 12) return { size: 0.5, rgb: COLOR_PURPLE, word: "Incursion Final Encounter" };
  return null;
}
/** The GM site filters' colours: MapFilterIceBelts Color.AQUA, MapFilterAsteroidBelts and MapFilterAnomalies Color.GREEN,
 * MapFilterSignatures BaseMapFilter's Color.RED (carbonui/util/color.py). */
export const GM_SITE_COLORS = { icebeltsgm: [0, 1, 1], oreanomaliesgm: [0, 0.5, 0], anomaliesgm: [0, 0.5, 0], signaturesgm: [1, 0, 0] } as const;
/**
 * BaseMapFilterAnalog: a system with n sites at STAR_SIZE_AFFECTED x n ** 0.5 (a size factor over STAR_SIZE_AFFECTED 60),
 * in the filter's colour with its brightness (HSV value) set to 0.5 + 0.5 x min(1, 0.5 x n) (Color.SetBrightness); the
 * amount and the hint (BaseMapFilter.GetHintAffected, str(GetNumInstances)) n. A system with no site is not affected.
 */
export function gmSiteActivities(counts: ReadonlyMap<number, number>, rgb: readonly [number, number, number]): StarMapActivity[] {
  const top = Math.max(...rgb);
  return [...counts].flatMap(([systemID, n]) => {
    if (!(n > 0)) return [];
    const brightness = 0.5 + 0.5 * Math.min(1, 0.5 * n);
    const lit = rgb.map((c) => (top > 0 ? (c / top) * brightness : brightness)) as unknown as [number, number, number];
    return [{ systemID, count: n, entry: { size: Math.sqrt(n), rgb: lit } }];
  });
}
// ColorStarsByIncursionsGM's legend: staging, vanguard, assault and HQ by their labels, staging again in white, and its
// two English entries
ENTRY_LEGENDS.incursiongm = [
  { label: "UI/Map/StarModeHandler/incursionStageing", fallback: "Staging system", rgb: COLOR_GREEN },
  { label: "UI/Map/StarModeHandler/incursionVanguard", fallback: "Vanguard system", rgb: COLOR_YELLOW },
  { label: "UI/Map/StarModeHandler/incursionAssault", fallback: "Assault system", rgb: COLOR_ORANGE },
  { label: "UI/Map/StarModeHandler/incursionHQ", fallback: "Headquarter system", rgb: COLOR_RED },
  { label: "UI/Map/StarModeHandler/incursionStageing", fallback: "Staging system", rgb: COLOR_WHITE },
  { label: "", fallback: "Incursion Spread", rgb: COLOR_GRAY },
  { label: "", fallback: "Incursion Final Encounter", rgb: COLOR_PURPLE },
];

/**
 * MapFilterRoamingWeather: each storm system by its scene type, a storm's centre (onionHeadquarters 100) at 2 x
 * STAR_SIZE_FACTOR_MAX in COLOR_RED, a system one jump out (onionJump1 101) at 1.5 x in COLOR_ORANGE, the rest at 1 x in
 * COLOR_YELLOW; a system in two storms keeps red over all, and orange over all but a centre.
 */
export function stormActivities(rows: readonly { readonly systemID: number; readonly sceneType: number }[]): StarMapActivity[] {
  const entries = new Map<number, StarMapActivity>();
  for (const { systemID, sceneType } of rows) {
    const held = entries.get(systemID)?.entry?.rgb;
    if (held === COLOR_RED || (held === COLOR_ORANGE && sceneType !== 100)) continue;
    const entry = sceneType === 100 ? { size: 2, rgb: COLOR_RED } : sceneType === 101 ? { size: 1.5, rgb: COLOR_ORANGE } : { size: 1, rgb: COLOR_YELLOW };
    entries.set(systemID, { systemID, count: 1, entry });
  }
  return [...entries.values()];
}

// MapFilterRoamingWeather.GetLegend: the name, then one unlabelled gradient yellow, orange, red
ENTRY_LEGENDS.storms = [COLOR_YELLOW, COLOR_ORANGE, COLOR_RED].map((rgb) => ({ label: "", fallback: "", rgb }));

/** MapFilterInsurgencyCorruption: eveColor.WHITE to #9EFF00; MapFilterInsurgencySuppression: WHITE to CRYO_BLUE #58A7BF. */
const CORRUPTION_COLORRANGE = [[1, 1, 1], [0x9e / 255, 1, 0]] as const;
const SUPPRESSION_COLORRANGE = [[1, 1, 1], [0x58 / 255, 0xa7 / 255, 0xbf / 255]] as const;

/**
 * MapFilterInsurgency: each system a visible campaign covers at size factor 1 in its pirate faction's color
 * (pirateinsurgency dashboard GetFactionColor: FACTION_ID_TO_COLOR, the Angel Cartel #FFE1B0 and the Guristas #E54500);
 * the legend each participating faction.
 */
export function insurgencyActivities(campaigns: readonly { readonly factionID: number | null; readonly coveredSystemIDs: readonly number[] }[],
  stages?: ReadonlyMap<number, { readonly corruption: number | null; readonly suppression: number | null }>): StarMapActivity[] {
  const entries = new Map<number, StarMapActivity>();
  for (const campaign of campaigns) {
    const rgb = campaign.factionID === null ? undefined : FW_FACTION_COLORS[campaign.factionID];
    if (!rgb) continue;
    for (const systemID of campaign.coveredSystemIDs) entries.set(systemID, { systemID, count: 1, owner: campaign.factionID ?? undefined, stages: stages?.get(systemID), entry: { size: 1, rgb } });
  }
  return [...entries.values()];
}
ENTRY_LEGENDS.insurgency = [{ label: "", fallback: "Angel Cartel", rgb: FW_FACTION_COLORS[500011]!, owner: 500011 }, { label: "", fallback: "Guristas Pirates", rgb: FW_FACTION_COLORS[500010]!, owner: 500010 }];
// MapFilterInsurgencyCorruption and Suppression.GetLegend: 5 to 1 at 1.0 to 0 on their own curves
// (the lists here, not SCALAR_COLOR_LISTS: that is declared further down and not yet set while this runs)
for (const [mode, colors] of [["corruption", CORRUPTION_COLORRANGE], ["suppression", SUPPRESSION_COLORRANGE]] as const) {
  ENTRY_LEGENDS[mode] = [5, 4, 3, 2, 1].map((stage) => ({ label: "", fallback: String(stage), rgb: colorCurveAt(colors, (stage - 1) / 4) }));
}

/** agencyConst ESS_LOW, ESS_MEDIUM, ESS_HIGH and ESS_EQUILIBRIUM (Color.WHITE) payout colors. */
const ESS_LOW = [0xf8 / 255, 0x16 / 255, 0x22 / 255] as const, ESS_MEDIUM = [1, 0x8a / 255, 0] as const;
const ESS_HIGH = [0x5c / 255, 0xe0 / 255, 0x3f / 255] as const, ESS_EQUILIBRIUM = [1, 1, 1] as const;

/** eveCommonUtils.lerp_color: start + (end - start) x value / maximum, each channel. */
function lerpColor(value: number, maximum: number, start: readonly [number, number, number], end: readonly [number, number, number]): [number, number, number] {
  const t = maximum === 0 ? 0 : value / maximum;
  return [start[0] + (end[0] - start[0]) * t, start[1] + (end[1] - start[1]) * t, start[2] + (end[2] - start[2]) * t];
}

/** agencyUtil.GetESSBountyColor. */
export function essBountyColor(min: number, max: number, eq: number, output: number): [number, number, number] {
  if (eq <= output && output <= max) return lerpColor(Math.max(output - eq, 0), Math.max(max - eq, 0), ESS_EQUILIBRIUM, ESS_HIGH);
  if (min <= output && output <= eq / 2) return lerpColor(Math.max(output - eq, 0), Math.max(max - eq, 0), ESS_LOW, ESS_MEDIUM);
  return lerpColor(output, max, ESS_MEDIUM, ESS_EQUILIBRIUM);
}

/**
 * MapFilterDynamicBounty: each system's bounty output against the settings' minOutput, maxOutput and equilibriumValue:
 * distance = (output - min) / (max - min) clamped to 0..1; size GetStarSizeByDataValue(output, max, min) x distance ^ 3
 * at or under the equilibrium (^ 0 above); color GetESSBountyColor with its alpha x distance (here the color scaled by it,
 * the star map drawing no alpha).
 */
export function bountyActivities(outputs: ReadonlyMap<number, number>, min: number, max: number, eq: number): StarMapActivity[] {
  return [...outputs].map(([systemID, output]) => {
    const distance = Math.min(Math.max(0, (output - min) * 100 / (max - min) / 100), 1);
    const range = max - min;
    const base = range ? 2 * (0.2 + ((output - min) / range) * 0.8) : 2 * 0.5;
    const size = base * distance ** (output <= eq ? 3 : 0);
    const [r, g, b] = essBountyColor(min, max, eq, output);
    return { systemID, count: Math.round(output * 1000) / 10, entry: { size, rgb: [r * distance, g * distance, b * distance] as const } };
  });
}

/** mapFilterInterference _GetValueForInterferenceBand: the bands low, medium and high (solarsysteminterference const L, M, H). */
export const INTERFERENCE_BAND_VALUES: Readonly<Record<string, number>> = { L: 1, M: 50, H: 100 };
// MapFilterInterference.GetLegend: High at 1.0, Medium at 0.5, Low at 0.01 on the scalar curve (INTENSITY_COLORRANGE)
ENTRY_LEGENDS.interference = [
  { label: "UI/InfoWindow/InterferenceHigh", fallback: "High", rgb: colorCurveAt(INTENSITY_COLORRANGE, 1) },
  { label: "UI/InfoWindow/InterferenceMedium", fallback: "Medium", rgb: colorCurveAt(INTENSITY_COLORRANGE, 0.5) },
  { label: "UI/InfoWindow/InterferenceLow", fallback: "Low", rgb: colorCurveAt(INTENSITY_COLORRANGE, 0.01) },
];

/** mapFilterConst NEG_NEU_POS_3RANGE (its rgb): loss, change, gain. */
export const NEG_NEU_POS_3RANGE = [[0.9882352941176471, 0.5529411764705883, 0.34901960784313724], [1, 1, 0.7490196078431373],
  [0.5686274509803921, 0.8117647058823529, 0.3764705882352941]] as const;
/** mapcommon SOV_CHANGES_SOV_GAIN 1, SOV_CHANGES_SOV_LOST 2, SOV_CHANGES_ALL 15. */
export const SOV_CHANGE_MODES = { sovchange: 15, sovgain: 1, sovloss: 2 } as const;

/**
 * mapFilterSovChanges.GetSovChangeList and _MapFilterSovChanges: each recent activity row without a station, a gain where
 * the mode has the gain bit and the row an owner, else a loss where it has the loss bit and the row an old owner; each
 * system its count of changes, size GetStarSizeByDataValue(count, the most), color by the mode (gain NEG_NEU_POS_3RANGE[2],
 * loss [0], every change [1]).
 */
export function sovChangeActivities(rows: readonly { readonly systemID: number; readonly ownerID: number | null; readonly oldOwnerID: number | null; readonly stationID: number | null }[], mode: number): StarMapActivity[] {
  // each system's changes in the activity's order: a gain (sovereigntySovGained, its new owner) where the mode has the
  // gain bit and the row an owner, else a loss (sovereigntySovLost, its old owner) where it has the loss bit
  const changes = new Map<number, { readonly gained: boolean; readonly ownerID: number }[]>();
  for (const row of rows) {
    if (row.stationID !== null) continue;
    const change = (mode & 1) && row.ownerID !== null ? { gained: true, ownerID: row.ownerID }
      : (mode & 2) && row.oldOwnerID !== null ? { gained: false, ownerID: row.oldOwnerID } : null;
    if (!change) continue;
    const list = changes.get(row.systemID) ?? [];
    list.push(change);
    changes.set(row.systemID, list);
  }
  const most = Math.max(0, ...[...changes.values()].map((list) => list.length));
  const rgb = mode === 1 ? NEG_NEU_POS_3RANGE[2] : mode === 2 ? NEG_NEU_POS_3RANGE[0] : NEG_NEU_POS_3RANGE[1];
  return [...changes].map(([systemID, list]) => ({ systemID, count: list.length, sovChanges: list,
    entry: { size: most ? 2 * (0.2 + (list.length / most) * 0.8) : 2 * 0.5, rgb } }));
}
// the legends: every change with sovereigntySovChanges in [1]; gain and loss one unlabelled entry in their color
ENTRY_LEGENDS.sovchange = [{ label: "UI/Map/StarModeHandler/sovereigntySovChanges", fallback: "Sovereignty changes", rgb: NEG_NEU_POS_3RANGE[1] }];
ENTRY_LEGENDS.sovgain = [{ label: "", fallback: "", rgb: NEG_NEU_POS_3RANGE[2] }];
ENTRY_LEGENDS.sovloss = [{ label: "", fallback: "", rgb: NEG_NEU_POS_3RANGE[0] }];

/** mapFilterConst COLOR_STANDINGS_GOOD, NEUTRAL and BAD (their rgb). */
export const COLOR_STANDINGS_GOOD = [0, 1, 0] as const, COLOR_STANDINGS_NEUTRAL = [0.25, 0.25, 0.25] as const, COLOR_STANDINGS_BAD = [1, 0, 0] as const;

/**
 * starMapSvc.GetColorByStandings: good for the session's own alliance; else the highest of the pilot's, its corporation's
 * and its alliance's contact standings toward the faction that is not nought, good above nought, bad below, neutral at none.
 */
export function standingsColor(factionID: number, allianceID: number | null, standings: readonly (ReadonlyMap<number, number>)[]): readonly [number, number, number] {
  if (allianceID !== null && factionID === allianceID) return COLOR_STANDINGS_GOOD;
  const set = standings.map((map) => map.get(factionID) ?? 0).filter((value) => value !== 0);
  const standing = set.length ? Math.max(...set) : 0;
  return standing === 0 ? COLOR_STANDINGS_NEUTRAL : standing > 0 ? COLOR_STANDINGS_GOOD : COLOR_STANDINGS_BAD;
}

// MapFilterSovStandings.GetLegend: good, neutral, bad standings
ENTRY_LEGENDS.sovstandings = [
  { label: "UI/Map/StarModeHandler/factionGoodStandings", fallback: "Good standings", rgb: COLOR_STANDINGS_GOOD },
  { label: "UI/Map/StarModeHandler/factionNeutralStandings", fallback: "Neutral standings", rgb: COLOR_STANDINGS_NEUTRAL },
  { label: "UI/Map/StarModeHandler/factionBadStandings", fallback: "Bad standings", rgb: COLOR_STANDINGS_BAD },
];

/**
 * MapFilterVulnerableSkyhooks: each system with an upcoming window (filter_upcoming_vulnerable_skyhooks: start after now),
 * by the soonest start within two hours: under ten minutes STAR_SIZE_AFFECTED x 4 in COLOR_RED, under an hour x 3 in
 * COLOR_ORANGE, under two hours x 2 in COLOR_YELLOW; later, STAR_SIZE_AFFECTED in NEUTRAL_COLOR.
 */
export function skyhookActivities(starts: ReadonlyMap<number, readonly { readonly start: number; readonly planetID: number | null }[]>, nowMs: number): StarMapActivity[] {
  return [...starts].flatMap(([systemID, list]) => {
    const upcoming = list.filter((skyhook) => skyhook.start > nowMs);
    if (!upcoming.length) return [];
    const soonest = Math.min(...upcoming.map((skyhook) => skyhook.start)), wait = soonest - nowMs;
    const entry = wait < 10 * 60_000 ? { size: 4, rgb: COLOR_RED } : wait < 3_600_000 ? { size: 3, rgb: COLOR_ORANGE }
      : wait < 7_200_000 ? { size: 2, rgb: COLOR_YELLOW } : { size: 1, rgb: [0.5, 0.5, 0.5] as const };
    return [{ systemID, count: upcoming.length, entry, skyhooks: upcoming }];
  });
}
// MapFilterVulnerableSkyhooks.GetLegend: legendSkyhookLabel; in 1 hour red, in 2 hours orange, in 6 hours yellow
ENTRY_LEGENDS.skyhooks = [
  { label: "UI/Map/MapPallet/legendSkyHookIn1Hr", fallback: "Within 1 hour", rgb: COLOR_RED },
  { label: "UI/Map/MapPallet/legendSkyHookIn2Hr", fallback: "Within 2 hours", rgb: COLOR_ORANGE },
  { label: "UI/Map/MapPallet/legendSkyHookIn6Hr", fallback: "Within 6 hours", rgb: COLOR_YELLOW },
];
ENTRY_LEGEND_CAPTIONS.skyhooks = { label: "UI/Map/MapPallet/legendSkyhookLabel", fallback: "Vulnerable skyhooks" };

/**
 * MapFilterDungeons: map.GetDeadspaceComplexMap (or GetDeadspaceAgentsMap) rows of solarSystemID, dungeonID, difficulty
 * and name by system; each system's size GetStarSizeByDataValue(its count, the most) and color at (9 - its highest
 * difficulty, at least 1) / 9 on COLORCURVE_SECURITY (the filter's color list, keyed evenly).
 */
export function dungeonActivities(rows: readonly { readonly systemID: number; readonly difficulty: number | null; readonly name?: string }[]): StarMapActivity[] {
  const by = new Map<number, number[]>();
  const reports = new Map<number, { name: string; difficulty: number | null }[]>();
  for (const row of rows) {
    const list = by.get(row.systemID) ?? []; list.push(row.difficulty ?? 0); by.set(row.systemID, list);
    (reports.get(row.systemID) ?? reports.set(row.systemID, []).get(row.systemID)!).push({ name: row.name ?? "", difficulty: row.difficulty });
  }
  const most = Math.max(0, ...[...by.values()].map((list) => list.length));
  return [...by].map(([systemID, list]) => {
    const highest = list.reduce((acc, d) => (d ? Math.max(acc, d) : acc), 1);
    const size = most ? 2 * (0.2 + (list.length / most) * 0.8) : 2 * 0.5;
    return { systemID, count: list.length, dungeons: reports.get(systemID), entry: { size, rgb: colorCurveAt(SECURITY_STATUS_COLORS, (9 - highest) / 9) } };
  });
}
// MapFilterDungeons.GetLegend: DED difficulty 5 to 1 at 4/9 to 8/9; MapFilterDungeonAgents' the name alone
ENTRY_LEGENDS.dungeons = [5, 4, 3, 2, 1].map((difficulty) => ({ label: "UI/Map/StarModeHandler/dungeonDedLegendDiffaculty", args: { difficulty }, fallback: `DED ${difficulty}`, rgb: colorCurveAt(SECURITY_STATUS_COLORS, (9 - difficulty) / 9) }));

/**
 * MapFilterOreAvailability with no ore type chosen: every system the ore availability repository lists (a system with
 * consolidated ore types and at least one asteroid belt), its color at min(belts / 20, 1) on MIN_MAX_COLORRANGE and its
 * size lerp(45, 72, that) + STAR_SIZE_UNIMPORTANT, the client's lerp being (a + (b - a)) x t, that is 72 x t, so
 * 72 x t + 8 pixels (here a size factor over STAR_SIZE_AFFECTED 60).
 */
export function oreAvailabilityActivities(systems: Readonly<Record<string, { readonly oreTypes: readonly number[]; readonly belts: readonly unknown[] }>>): StarMapActivity[] {
  return Object.entries(systems).flatMap(([id, entry]) => {
    const systemID = Number(id), belts = entry.belts.length;
    if (!Number.isSafeInteger(systemID) || !entry.oreTypes.length || !belts) return [];
    const t = Math.min(belts / 20, 1);
    return [{ systemID, count: belts, entry: { size: (72 * t + 8) / 60, rgb: colorCurveAt(MIN_MAX_COLORRANGE, t) } }];
  });
}
// MapFilterOreAvailability.GetLegend: the name, then a gradient legendLabelAsteroidBelts over MIN_MAX_COLORRANGE
ENTRY_LEGENDS.oreavail = MIN_MAX_COLORRANGE.map((rgb, i) => ({ label: i === 0 ? "UI/Map/MapPallet/legendLabelAsteroidBelts" : "", fallback: i === 0 ? "Asteroid belts" : "", rgb }));

/** mapFilterConst BASE5_COLORRANGE (its rgb). */
export const BASE5_COLORRANGE = [[1, 1, 0.8313725490196079], [0.996078431372549, 0.8509803921568627, 0.5568627450980392],
  [0.996078431372549, 0.6, 0.1607843137254902], [0.8509803921568627, 0.37254901960784315, 0.054901960784313725],
  [0.9, 0.3058823529411765, 0.0235294117647059]] as const;
/** appConst.planetResourceScanningRanges (light years) and LIGHTYEAR (metres). */
export const PLANET_SCAN_RANGES = [9, 7, 5, 3, 1] as const;
export const LIGHTYEAR_METRES = 9460000000000000;
/**
 * MapFilterPIScanRange: each known system's distance in light years from the pilot's system; its proximity the last
 * index i of planetResourceScanningRanges with i >= 5 - Remote Sensing and range >= distance; each system with one
 * drawn at STAR_SIZE_FACTOR_STANDARD 0.5 and color proximity / 5 on BASE5_COLORRANGE. Remote Sensing 0 draws none.
 */
export function planetScanActivities(systems: readonly (readonly [number, number, number, number, ...unknown[]])[], fromSystemID: number, remoteSensing: number): StarMapActivity[] {
  const from = systems.find((row) => row[0] === fromSystemID);
  if (!from) return [];
  return systems.flatMap(([systemID, x, y, z]) => {
    const dist = Math.hypot(x - from[1], y - from[2], z - from[3]) / LIGHTYEAR_METRES;
    let proximity: number | null = null;
    PLANET_SCAN_RANGES.forEach((range, i) => { if (i >= 5 - remoteSensing && range >= dist) proximity = i; });
    if (proximity === null) return [];
    return [{ systemID, count: proximity, value: dist, entry: { size: 0.5, rgb: colorCurveAt(BASE5_COLORRANGE, proximity / 5) } }];
  });
}
// MapFilterPIScanRange.GetLegend: scanLegendDistance at each range, its color at i / 5
ENTRY_LEGENDS.piscan = PLANET_SCAN_RANGES.map((range, i) => ({ label: "UI/Map/StarModeHandler/scanLegendDistance", args: { range }, fallback: `${range.toFixed(1)} light years`, rgb: colorCurveAt(BASE5_COLORRANGE, i / 5) }));

/**
 * MapFilterBulwarkMiningSites: BulwarkMiningSitesTracker.get_sites, dungeonInstanceCacheMgr.GetBulwarkMiningSiteCounts (a
 * dict of each system's count) with the pilot's own system put in as [] where the answer lacks it; each system with a
 * truthy count affected, at STAR_SIZE_AFFECTED x 2 in its faction's FACTION_ID_TO_COLOR (FW_FACTION_COLORS), else WHITE.
 */
export function bulwarkActivities(counts: ReadonlyMap<number, number>, factionOf: ReadonlyMap<number, number>): StarMapActivity[] {
  return [...counts].flatMap(([systemID, count]) => count ? [{ systemID, count, entry: { size: 2, rgb: FW_FACTION_COLORS[factionOf.get(systemID) ?? 0] ?? [1, 1, 1] as const } }] : []);
}
// MapFilterBulwarkMiningSites.GetLegend: each of appConst.factionsEmpires (Amarr, Caldari, Gallente, Minmatar) by name
ENTRY_LEGENDS.bulwarks = [[500003, "Amarr Empire"], [500001, "Caldari State"], [500004, "Gallente Federation"], [500002, "Minmatar Republic"]]
  .map(([factionID, name]) => ({ label: "", fallback: name as string, rgb: FW_FACTION_COLORS[factionID as number] ?? [1, 1, 1], owner: factionID as number }));

/** mapFilterConst.py BASE11_COLORRANGE (moved from play/starMap.ts). */
const BASE11: [number, number, number][] = [
  [0.0, 0.40784313725490196, 0.21568627450980393], [0.10196078431372549, 0.596078431372549, 0.3137254901960784],
  [0.4, 0.7411764705882353, 0.38823529411764707], [1.0, 0.20000000000000007, 0.3842424242424244],
  [0.6509803921568628, 0.8509803921568627, 0.41568627450980394], [0.9, 0.3876136363636364, 0.36000000000000004],
  [0.8509803921568627, 0.9372549019607843, 0.5450980392156862], [0.9568627450980393, 0.42745098039215684, 0.2627450980392157],
  [0.9921568627450981, 0.6823529411764706, 0.3803921568627451], [0.996078431372549, 0.8784313725490196, 0.5450980392156862],
  [1.0, 1.0, 0.7490196078431373],
];
const hexRgb = (hex: string): [number, number, number] => [parseInt(hex.slice(0, 2), 16) / 255, parseInt(hex.slice(2, 4), 16) / 255, parseInt(hex.slice(4, 6), 16) / 255];
/** fwwarzone/client/dashboard/const.py FACTION_ID_TO_COLOR (appConst faction IDs). */
const FACTION_COLOR: Record<number, [number, number, number]> = {
  500001: hexRgb("00ACD1"), // Caldari State, CALDARI_BLUE
  500004: hexRgb("40AA5E"), // Gallente Federation, GALLENTE_GREEN
  500002: hexRgb("FE3743"), // Minmatar Republic, MINMATAR_RED
  500003: hexRgb("E7B815"), // Amarr Empire, AMARR_GOLD
  500011: hexRgb("FFE1B0"), // Angel Cartel, ANGEL_COLOR
  500010: hexRgb("E54500"), // Guristas Pirates, GURISTAS_COLOR
  500006: hexRgb("D3D0AD"), // CONCORD Assembly, CONCORD_COLOR
};
/** filter_utils.GetBase11ColorByID: FACTION_ID_TO_COLOR, else BASE11_COLORRANGE[id % 11]; no ID NEUTRAL_COLOR. */
export function starColour(factionID: number): [number, number, number] {
  if (!factionID) return [0.5, 0.5, 0.5];
  return FACTION_COLOR[factionID] ?? BASE11[factionID % 11]!;
}

/**
 * MapFilterFaction (STARMODE_FACTION 2): MapFilterFactionEmpire with exclude_players False. Each known system that is a
 * valid destination, its sovereignty holder starmap._GetFactionIDFromSolarSystem: the alliance in
 * GetAllianceSolarSystems (stationSvc.GetAllianceSystems rows), else the system's own factionID; none left out. Each drawn
 * at STAR_SIZE_FACTOR_STANDARD 0.5 in GetBase11ColorByID(holder) (the faction icon texture is not drawn here).
 */
export function factionSovActivities(systems: readonly (readonly [number, number, number, number, number, ...unknown[]])[], allianceOf: ReadonlyMap<number, number>): StarMapActivity[] {
  return systems.flatMap(([systemID, , , , factionID]) => {
    const holder = allianceOf.get(systemID) ?? factionID;
    return holder ? [{ systemID, count: holder, entry: { size: 0.5, rgb: starColour(holder) } }] : [];
  });
}

/** mining.client.ore_const ORE_VARIANTS_BY_BASE_TYPE: each base ore's variants, in order (SectionVariants: +5%, +10%, ...). */
export const ORE_VARIANTS_BY_BASE_TYPE: Readonly<Record<number, readonly number[]>> = {
  1230: [17470, 17471, 46689], 1228: [17463, 17464, 46687], 1224: [17459, 17460, 46686], 18: [17455, 17456, 46685],
  1227: [17867, 17868, 46684], 20: [17452, 17453, 46683], 1226: [17448, 17449, 46682], 1231: [17444, 17445, 46681],
  21: [17440, 17441, 46680], 1229: [17865, 17866, 46679], 1232: [17436, 17437, 46675], 19: [17466, 17467, 46688],
  1225: [17432, 17433, 46677], 1223: [17428, 17429, 46676], 22: [17425, 17426, 46678], 52316: [56627, 56628],
  11396: [17869, 17870], 74533: [74534, 74535, 74536], 74529: [74530, 74531, 74532], 74521: [74522, 74523, 74524],
  74525: [74526, 74527, 74528], 52315: [56629, 56630], 52306: [56625, 56626], 81975: [81976, 81977, 81978],
  82163: [82164, 82165, 82166], 81900: [81901, 81902, 81903], 82016: [82017, 82018, 82019], 82205: [82206, 82207, 82208],
};
/** mining.client.ore_const (appConst type IDs): each class's ore base types, in the widget's order. */
export type OreClass = "low_class" | "mid_class" | "high_class";
export const ORE_TYPE_IDS_BY_CLASS: Readonly<Record<OreClass, readonly number[]>> = {
  // typeKernite, Mordunium, Omber, Plagioclase, Pyroxeres, Scordite, Ytirium, Veldspar
  low_class: [20, 74521, 1227, 18, 1224, 1228, 74525, 1230],
  // typeDarkOchre, Gneiss, Griemeer, Hedbergite, Hemorphite, Hezorime, Jaspet, Kylixium, Nocxite, Rakovene, Talassonite
  mid_class: [1232, 1229, 81975, 21, 1231, 82163, 1226, 81900, 82016, 52315, 52306],
  // typeArkonor, Bezdnacine, Bistot, Crokite, Ducinium, Eifyrium, Mercoxit, Spodumain, Ueganite
  high_class: [22, 52316, 1223, 1225, 74533, 74529, 11396, 19, 82205],
};
export const PROSPECTED_ORES: readonly number[] = [82205, 82016, 81900, 82163, 81975];
export const K_SPACE_ORES: readonly number[] = [1230, 1228, 1224, 18, 1227, 20, 1226, 1231, 21, 1229, 1223, 22, 11396];
export const J_SPACE_ORES: readonly number[] = [22, 1223, 1229, 20, 1227, 1224];
export const HIGH_SEC_ANOMALY_ORES: readonly number[] = [1230, 1228, 1224, 18, 1227, 20];
export const LOW_SEC_ANOMALY_ORES: readonly number[] = [1225, 1232, 1229, 21, 1231, 1226];
export const NULL_SEC_ANOMALY_ORES: readonly number[] = [22, 1223, 1225, 1232, 1229, 20, 11396, 1227, 1224, ...PROSPECTED_ORES];
export const TRIGLAVIAN_ORES: readonly number[] = [52316, 52315, 19, 52306];
export const BORDER_ORES: readonly number[] = [74533, 74529, 74521, 74525];
export const ANOMALY_ORES: readonly number[] = [...HIGH_SEC_ANOMALY_ORES, ...LOW_SEC_ANOMALY_ORES, ...NULL_SEC_ANOMALY_ORES, ...TRIGLAVIAN_ORES, ...BORDER_ORES];
/** _MapFilterOreAvailabilityGroup._prepare_rare_ore_systems: the border ores' location lists. */
export const RARE_ORE_LOCATION_LISTS: readonly number[] = [4723, 4725, 4726];
/** each group filter's ore_group_id */
export const ORE_CLASS_OF_MODE: Partial<Record<StarMapColorMode, OreClass>> = { orelow: "low_class", oremid: "mid_class", orehigh: "high_class" };
/** eveColor.AURA_PURPLE (#956BEC), the group filters' COLOR_ANOMALY. */
export const COLOR_ANOMALY = [0x95 / 255, 0x6b / 255, 0xec / 255] as const;
/**
 * ore_availability controller: settings.char.ui map_view_ore_availability_filter_<group>_selected_ore_type_id, by
 * default the class's first ore. Kept in this browser's storage.
 */
export function selectedOreType(group: OreClass): number {
  try {
    const stored = Number(globalThis.localStorage?.getItem(`map_view_ore_availability_filter_${group}_selected_ore_type_id`));
    if (ORE_TYPE_IDS_BY_CLASS[group].includes(stored)) return stored;
  } catch { /* no storage */ }
  return ORE_TYPE_IDS_BY_CLASS[group][0]!;
}
export function setSelectedOreType(group: OreClass, typeID: number): void {
  try { globalThis.localStorage?.setItem(`map_view_ore_availability_filter_${group}_selected_ore_type_id`, String(typeID)); } catch { /* no storage */ }
}
/** OreAvailabilityWidget.update_warning: none for a k-space ore, else the first that fits. */
export function oreWarning(typeID: number): { label: string; fallback: string } | null {
  if (K_SPACE_ORES.includes(typeID)) return null;
  if (TRIGLAVIAN_ORES.includes(typeID)) return { label: "UI/Map/MapPallet/spOreWarningPochven", fallback: "This ore is only found in Pochven." };
  if (PROSPECTED_ORES.includes(typeID)) return { label: "UI/Map/MapPallet/spOreWarningProspectingArray", fallback: "This ore is found with an Ore Prospecting Array." };
  if (ANOMALY_ORES.includes(typeID)) return { label: "UI/Map/MapPallet/spOreWarningAnomalies", fallback: "This ore can't be found in asteroid belts and only appears in anomalies that have a chance of appearing in the highlighted area." };
  if (J_SPACE_ORES.includes(typeID)) return { label: "UI/Map/MapPallet/spOreWarningWormholes", fallback: "This ore is found in wormhole space." };
  return null;
}
/**
 * _MapFilterOreAvailabilityGroup with ore_type_id selected: a system the ore availability repository lists with that
 * ore present is the parent's (MapFilterOreAvailability: color min(belts / 20, 1) on MIN_MAX_COLORRANGE, size 72 x that
 * + 8); else, for an anomaly ore, IsPossibleAnomalySystem (a border ore: in lists 4723, 4725, 4726; a Triglavian system:
 * a Triglavian ore; else by security, at least 0.5 a high-sec anomaly ore, below 0 a null-sec one, between 0 and 0.5
 * exclusive a low-sec one) is drawn in COLOR_ANOMALY at STAR_SIZE_UNIMPORTANT x 2. The security here is each system's
 * own (the client asks securitySvc.get_modified_security_level).
 */
export function oreGroupActivities(
  belts: Readonly<Record<string, { readonly oreTypes: readonly number[]; readonly superTypes?: readonly number[]; readonly belts: readonly unknown[] }>>,
  systems: readonly (readonly [number, number, number, number, number, number, number, string?, (number | null)?, ...unknown[]])[],
  oreTypeID: number,
  rareSystems: ReadonlySet<number>,
): StarMapActivity[] {
  const anomaly = ANOMALY_ORES.includes(oreTypeID), border = BORDER_ORES.includes(oreTypeID);
  return systems.flatMap((row): StarMapActivity[] => {
    const systemID = row[0], factionID = row[4], security = row[8];
    const entry = belts[String(systemID)];
    const listed = entry && entry.oreTypes.length && entry.belts.length ? entry : null;
    let possible = false;
    if (!anomaly) possible = false;
    else if (border) possible = rareSystems.has(systemID);
    else if (factionID === 500026) possible = TRIGLAVIAN_ORES.includes(oreTypeID);
    else if (typeof security === "number") {
      possible = (security >= 0.5 && HIGH_SEC_ANOMALY_ORES.includes(oreTypeID)) || (security < 0 && NULL_SEC_ANOMALY_ORES.includes(oreTypeID))
        || (security > 0 && security < 0.5 && LOW_SEC_ANOMALY_ORES.includes(oreTypeID));
    }
    // ore_types_present: the super types (each consolidated type's group's lowest type ID)
    if (listed && (listed.superTypes ?? listed.oreTypes).includes(oreTypeID)) {
      const t = Math.min(listed.belts.length / 20, 1);
      return [{ systemID, count: listed.belts.length, anomaly: possible, entry: { size: (72 * t + 8) / 60, rgb: colorCurveAt(MIN_MAX_COLORRANGE, t) } }];
    }
    return possible ? [{ systemID, count: 0, anomaly: true, entry: { size: 16 / 60, rgb: COLOR_ANOMALY } }] : [];
  });
}
// _MapFilterOreAvailabilityGroup.GetLegend: the parent's gradient legendLabelAsteroidBelts, then legendLabelOreAnomalies
for (const mode of ["orelow", "oremid", "orehigh"] as const) {
  ENTRY_LEGENDS[mode] = [...MIN_MAX_COLORRANGE.map((rgb, i) => ({ label: i === 0 ? "UI/Map/MapPallet/legendLabelAsteroidBelts" : "", fallback: i === 0 ? "Asteroid belts" : "", rgb })),
    { label: "UI/Map/MapPallet/legendLabelOreAnomalies", fallback: "Ore anomalies", rgb: COLOR_ANOMALY }];
}

// MapFilterFactionEmpire, MapFilterRegion and MapFilterActualColor.GetLegend: AbsoluteLegendDefinition(GetName()) with
// no entries; MapViewLegend.update_legend shows its label alone (MapFilterSecurityStatus has its own entries, drawn
// in the security legend)
ENTRY_LEGENDS.empire = [];
ENTRY_LEGENDS.region = [];
ENTRY_LEGENDS.starcolor = [];

/** BaseMapFilterColorRange._ConstructColorCurve: the colors as linear keys at even times from 0 to 1. */
function colorCurveAt(colors: readonly (readonly [number, number, number])[], time: number): [number, number, number] {
  const t = Math.min(1, Math.max(0, time)) * (colors.length - 1);
  const i = Math.min(colors.length - 2, Math.floor(t)), f = t - i;
  const a = colors[i]!, b = colors[i + 1]!;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

/** Each scalar filter's color list (BaseMapFilterColorRange._GetDefaultColorList, MapFilterMyAgents' own). */
export const SCALAR_COLOR_LISTS: Partial<Record<StarMapColorMode, readonly (readonly [number, number, number])[]>> = {
  agents: MIN_MAX_COLORRANGE,
  // MapFilterInsurgencyCorruption: eveColor.WHITE to #9EFF00; MapFilterInsurgencySuppression: WHITE to CRYO_BLUE #58A7BF
  corruption: CORRUPTION_COLORRANGE,
  suppression: SUPPRESSION_COLORRANGE,
};

/**
 * eveCfg.CanUseAgent as the map's agents filter asks it (noL1Check, the pilot's skills): fac, coc and cac the
 * faction's, corporation's and agent's standings toward the pilot (rank x 10, 0 where there is none), each raised by
 * its standingUtil.GetStandingBonus (the skill's level x 0.4) where that is above nought.
 */
export function mapCanUseAgent(level: number, agentTypeID: number, standings: readonly [number, number, number], bonusOf: (standing: number) => number): boolean {
  const AURA = 11, RESEARCH = 4;
  if (agentTypeID === AURA) return true;
  if (level === 1 && agentTypeID !== RESEARCH) return true;
  const m = (level - 1) * 2 - 1;
  const [fac, coc, cac] = standings.map((standing) => {
    const bonus = bonusOf(standing);
    return bonus > 0 ? (1 - (1 - standing / 10) * (1 - bonus / 10)) * 10 : standing;
  }) as [number, number, number];
  if (Math.max(fac, coc, cac) >= m && Math.min(fac, coc, cac) > -2) return !(agentTypeID === RESEARCH && coc < m - 2);
  return false;
}

/** The scalar filters drawn through starMap.heat without a heatmap's settings. */
export const SCALAR_MAP_COLOR_MODES: ReadonlySet<StarMapColorMode> = new Set(["visited", "assets", "jumpclones", "agents", "fleet", "incursion", "incursiongm", "icebeltsgm", "oreanomaliesgm", "signaturesgm", "anomaliesgm", "cynos", "colonies", "corpimpounded", "corpproperty", "corpdeliveries", "corpwraps", "devstrategic", "devmilitary", "devindustry", "designations", "storms", "orelow", "oremid", "orehigh", "factions", "bulwarks", "cargoillegal", "piscan", "oreavail", "dungeons", "dungeonagents", "skyhooks", "sovstandings", "sovchange", "sovgain", "sovloss", "interference", "bounty", "insurgency", "corruption", "suppression", "edencomfortress", "edencomvictories", "trigvictories", "militias", "militia500003", "militia500001", "militia500002", "militia500004"]);

export function visitedRows(rows: readonly StarMapActivity[]): Map<number, { size: number; rgb: [number, number, number] }> {
  const entries = new Map<number, { size: number; rgb: [number, number, number] }>();
  const sorted = [...rows].sort((a, b) => ((a.lastDateTime ?? 0n) < (b.lastDateTime ?? 0n) ? -1 : (a.lastDateTime ?? 0n) > (b.lastDateTime ?? 0n) ? 1 : a.systemID - b.systemID));
  const most = Math.max(0, ...rows.map((row) => row.count));
  const divisor = sorted.length ? 1 / sorted.length : 1;
  sorted.forEach((row, i) => {
    const t = i * divisor;
    const size = most ? 2 * (0.2 + (row.count / most) * 0.8) : 2 * 0.5;
    entries.set(row.systemID, { size, rgb: [1, 0.7 * (1 - t), 0] });
  });
  return entries;
}

export interface StarMapActivity {
  readonly systemID: number;
  readonly count: number;
  /** A filter's own entry for the system (ConstructEntry: its size factor and color), where the filter makes one. */
  readonly entry?: { readonly size: number; readonly rgb: readonly [number, number, number] };
  /** Where the row is an incursion system: its tale scene type (talecommon/const.py sceneTypesByID). */
  readonly sceneType?: number;
  /** Where the row is an incursion system: whether it is the incursion's staging system. */
  readonly staging?: boolean;
  /** Where the row is an incursion system: its tale template's name message ID (the distribution's name). */
  readonly nameID?: number;
  /** MapFilterVulnerableSkyhooks: the system's upcoming theft windows, each its start (ms) and planet. */
  readonly skyhooks?: readonly { readonly start: number; readonly planetID: number | null }[];
  /** _MapFilterSovChanges: the system's recent sovereignty changes, each a gain (its new owner) or a loss (its old owner). */
  readonly sovChanges?: readonly { readonly gained: boolean; readonly ownerID: number }[];
  /** The last visit, as a FILETIME, where the row is a visited system. */
  readonly lastDateTime?: bigint;
  /** Null for a projected count. Exact sites keep their dungeon-name message IDs. */
  readonly dungeonNameIDs?: readonly number[] | null;
  /** A filter's own value for its hint (MapFilterPIScanRange: the distance in light years). */
  readonly value?: number;
  /** _MapFilterOreAvailabilityGroup.IsPossibleAnomalySystem for the selected ore (its hint's FoundInAnomaliesMapTooltip). */
  readonly anomaly?: boolean;
  /** The owner a filter's hint names (a militia's occupier, a designation's or an insurgency's faction). */
  readonly owner?: number;
  /** MapFilterSystemDesignations: the system's designation (FL, SL, BL or bulwark). */
  readonly designation?: string;
  /** MapFilterAllMilitias: the VictoryPointState threshold (isVulnerable: score >= it; isContested: score > 0). */
  readonly threshold?: number;
  /**
   * The places a filter's hint lists (MapFilterMyAssets: each station and its item count; MapFilterJumpClones: each
   * clone's name and its station or structure).
   */
  readonly places?: readonly { readonly locationID: number; readonly structure?: boolean; readonly count?: number; readonly name?: string; readonly cloneID?: number }[];
  /** MapFilterInsurgencies: the system's corruption and suppression stage (corruptionSuppressionSvc), for the hint. */
  readonly stages?: { readonly corruption: number | null; readonly suppression: number | null };
  /** MapFilterDungeons: each deadspace report of the system (its name, its DED difficulty). */
  readonly dungeons?: readonly { readonly name: string; readonly difficulty: number | null }[];
  /** MapFilterMyAgents: each usable agent of the system (its division's name message, its level). */
  readonly agents?: readonly { readonly agentID: number; readonly divisionNameID: number | null; readonly level: number }[];
  /** MapFilterMyCorpMembers: the pilots named in the system's hint. */
  readonly corporationMemberIDs?: readonly number[];
}

const number = (value: unknown) => Number(unwrapLong(value as JsonValue) ?? 0n);
const system = (id: number) => Number.isSafeInteger(id) && id >= 30000000 && id < 40000000;
const list = (value: JsonValue): readonly JsonValue[] | null => isListValue(value) ? value.items : Array.isArray(value) ? value : null;

/** The installed client's precise lists replace projected counts, including an empty list. */
export function oreActivities(counts: JsonValue, known: JsonValue, here: number | null): StarMapActivity[] {
  const data = new Map<number, StarMapActivity>();
  for (const [id, value] of readDictPairs(counts)) {
    const systemID = number(id), count = number(value);
    if (system(systemID) && count > 0 && Number.isSafeInteger(count)) data.set(systemID, { systemID, count, dungeonNameIDs: null });
  }
  // BaseCosmicAnomalyTracker inserts an empty list for the pilot's system
  // when the precise reply omits it.
  if (here !== null) data.delete(here);
  for (const [id, value] of readDictPairs(known)) {
    const systemID = number(id);
    if (!system(systemID)) continue;
    const sites = list(value);
    const count = sites?.length ?? number(value);
    if (count <= 0 || !Number.isSafeInteger(count)) { data.delete(systemID); continue; }
    data.set(systemID, { systemID, count, dungeonNameIDs: sites ? sites.map(site => number(readKeyVal(site, "dungeonNameID"))).filter(id => id > 0) : null });
  }
  return [...data.values()];
}

/** TaleMgr already filters active tales by template. Count each active tale by its system. */
export function convoyActivities(replies: readonly JsonValue[]): StarMapActivity[] {
  const counts = new Map<number, number>();
  const seen = new Set<number>();
  for (const reply of replies) {
    for (const tale of list(reply) ?? []) {
      const id = number(readDictEntry(tale, "tale_id"));
      const systemID = number(readDictEntry(tale, "solar_system_id"));
      if (!system(systemID) || id <= 0 || seen.has(id)) continue;
      seen.add(id);
      counts.set(systemID, (counts.get(systemID) ?? 0) + 1);
    }
  }
  return [...counts].map(([systemID, count]) => ({ systemID, count }));
}

/** security/client/const.py SECURITY_LEVELS in order, each its SECURITY_RANGES range (unclassified for wormholes and
 * Pochven), with system_security/const.py RANGE_TITLES, RANGE_DESCRIPTIONS and RANGE_ICONS (eveicon paths). */
export interface SecurityLevel {
  readonly id: "all_sec" | "safe_sec" | "high_sec" | "low_sec" | "null_sec" | "wormhole" | "pochven";
  readonly min: number;
  readonly max: number;
  readonly unclassified: boolean;
  readonly title: string;
  readonly description: string | null;
  readonly icon: string | null;
}
export const SECURITY_LEVELS: readonly SecurityLevel[] = [
  { id: "all_sec", min: -1, max: 1, unclassified: false, title: "UI/Map/Filters/Security/secRangeTitleAll", description: null, icon: null },
  { id: "safe_sec", min: 1, max: 1, unclassified: false, title: "UI/Map/Filters/Security/secRangeTitleSafeSec", description: "UI/Map/Filters/Security/secRangeDescriptionSafeSec", icon: "faction_logos/concord_logo" },
  { id: "high_sec", min: 0.45, max: 0.94999, unclassified: false, title: "UI/Map/Filters/Security/secRangeTitleHighSec", description: "UI/Map/Filters/Security/secRangeDescriptionHighSec", icon: "category_icons/high_sec" },
  { id: "low_sec", min: 0.0001, max: 0.44999, unclassified: false, title: "UI/Map/Filters/Security/secRangeTitleLowSec", description: "UI/Map/Filters/Security/secRangeDescriptionLowSec", icon: "category_icons/low_sec" },
  { id: "null_sec", min: -1, max: 0, unclassified: false, title: "UI/Map/Filters/Security/secRangeTitleNullSec", description: "UI/Map/Filters/Security/secRangeDescriptionNullSec", icon: "category_icons/null_sec" },
  { id: "wormhole", min: -1, max: -1, unclassified: true, title: "UI/Map/Filters/Security/secRangeTitleWormholes", description: "UI/Map/Filters/Security/secRangeDescriptionWormholes", icon: "category_icons/wormholes" },
  { id: "pochven", min: -1, max: -1, unclassified: true, title: "UI/Map/Filters/Security/secRangeTitlePochven", description: "UI/Map/Filters/Security/secRangeDescriptionPochven", icon: "faction_logos/triglavian_logo" },
];
/** appConst.factionTriglavian (idCheckers.IsTriglavianSystem: the system's factionID). */
const FACTION_TRIGLAVIAN = 500026;
/** SystemSecurityFilterController.is_colored: the level's range holds the rounded security, and null security leaves
 * out Pochven, Pochven is only the Triglavian systems, and the wormhole level colors none (ADDITIONAL_CONSTRAINT). */
export function securityLevelColors(levelID: SecurityLevel["id"], security: number, factionID: number): boolean {
  const level = SECURITY_LEVELS.find((each) => each.id === levelID) ?? SECURITY_LEVELS[0]!;
  const inRange = level.min <= security && security <= level.max;
  if (levelID === "null_sec") return inRange && factionID !== FACTION_TRIGLAVIAN;
  if (levelID === "pochven") return inRange && factionID === FACTION_TRIGLAVIAN;
  if (levelID === "wormhole") return false;
  return inRange;
}
