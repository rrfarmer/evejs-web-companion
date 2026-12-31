import type { Session } from "../app/sessions.ts";
import { formatTemplate, plainText, type TemplateArguments } from "../bridge/clientWords.ts";
import { sessionPlace } from "../bridge/sessionPlace.ts";
import { ENTRY_LEGEND_CAPTIONS, ENTRY_LEGENDS, HEATMAP_MODES, heatmapRows, MAP_COLOR_MODES, ORE_CLASS_OF_MODE, ORE_TYPE_IDS_BY_CLASS, oreWarning, SCALAR_MAP_COLOR_MODES, selectedOreType, setSelectedOreType, STATIC_MAP_COLOR_MODES, type OreClass, type StarMapColorMode } from "../bridge/starMapFilters.ts";
import { nameKey } from "../store/names.ts";
import { DESIGNATION_WORDS, ORE_VARIANTS_BY_BASE_TYPE, PROSPECTED_ORES } from "../bridge/starMapFilters.ts";
import { SECURITY_LEVELS, type SecurityLevel } from "../bridge/starMapFilters.ts";
import { HEATMAP_COLOR_RANGES, HEATMAP_SCALINGS, heatmapColorRange, type HeatmapUserSettings } from "../bridge/starMapFilters.ts";
import { clientTexture } from "../ui/skillGroupIcons.ts";
import { SECURITY_STATUS_COLORS } from "../bridge/systemSecurity.ts";
import * as api from "../app/api.ts";
import { defaultCloneIdentity } from "../bridge/pythonRandom.ts";
import { typePictureUrl } from "../ui/typeIcons.ts";
import { openJobBoardBrowse } from "../ui/jobBoardRequests.ts";
// the filters' hint labels (GetSystemHint, ConstructEntry hintFunc)
const SOVEREIGNTY_HINT = "UI/Map/StarModeHandler/factionSovereignty", REGION_HINT = "UI/Map/StarModeHandler/regionNameEntry";
const ORE_AVAILABILITY_HINT = "UI/Map/MapPallet/filterTooltipOreAvailability", PROSPECTING_HINT = "UI/Map/OreProspectingArrayMapTooltip";
const ANOMALIES_HINT = "UI/Map/FoundInAnomaliesMapTooltip", SCAN_HINT = "UI/Map/StarModeHandler/scanHintDistance";
const BULWARK_HINT = "UI/Map/MapPallet/filterBulwarkMiningSiteHint", JUMPS_HINT = "UI/Fleet/FleetRegistry/NumberOfJumps";
const RECORDS_HINT = "UI/Map/ColorModeHandler/NumRecordsFound", VISITED_HINT = "UI/Map/ColorModeHandler/VisitedLastVisit";
const MILITIA_HINT = "UI/Map/StarModeHandler/militiaSystemStatus", VULNERABLE = "UI/Neocom/Vulnerable", CONTESTED = "UI/Neocom/Contested";
const UNCONTESTED = "UI/Neocom/Uncontested", CONTROLLED_HINT = "UI/Map/ColorModeHandler/ControlledByFaction";
const INSURGENCY_HINT = "UI/PirateInsurgencies/systemAffectedByInsurgency", ASSETS_HINT = "UI/Map/StarModeHandler/StationNameWithItemCount";
const MAX_CORRUPTION = "UI/PirateInsurgencies/maxCorruption", MAX_SUPPRESSION = "UI/PirateInsurgencies/maxSuppression";
const STAGE_LABEL = "UI/PirateInsurgencies/stageLabel";
const INTERFERENCE_HINT = "UI/Map/StarModeHandler/interference", STORM_HINT = "UI/Map/StarModeHandler/roamingWeather";
const INCURSION_STAGING_HINT = "UI/Map/StarModeHandler/incursionStageing", INCURSION_PARTICIPANT_HINT = "UI/Map/StarModeHandler/incursionPraticipant";
const DED_HINT = "UI/Map/ColorModeHandler/DungeonDedLegendHint", DED_DIFFICULTY = "UI/Map/ColorModeHandler/DungeonDedDifficulty";
const INTERFERENCE_BAND_WORDS = {
  N: { label: "UI/InfoWindow/InterferenceNone", fallback: "None" }, L: { label: "UI/InfoWindow/InterferenceLow", fallback: "Low" },
  M: { label: "UI/InfoWindow/InterferenceMedium", fallback: "Medium" }, H: { label: "UI/InfoWindow/InterferenceHigh", fallback: "High" },
};
const DEFAULT_CLONE_NAME = "UI/CharacterSheet/CharacterSheetWindow/JumpCloneScroll/DefaultCloneName";
const AGENT_HINT = "UI/Map/StarModeHandler/agentCaptionDetails";
const CORP_MEMBER_COUNT_HINT = "UI/Map/ColorModeHandler/CountCorporationMembers";
const ORE_VARIANTS_LABEL = "UI/Map/MapPallet/spSectionVariants", ORE_REPROCESSING_LABEL = "UI/Map/MapPallet/spSectionReprocessing";
const ORE_REPROCESSING_UNIT = "UI/Map/MapPallet/spSectionReprocessingUnit";
const ORE_PRICE_LABEL = "UI/Map/MapPallet/spPricePerm3";
const ORE_PARENT_HEADER = "UI/Map/MapPallet/spOreAvailabilityHeader", ORE_PARENT_DESCRIPTION = "UI/Map/MapPallet/spOreAvailabilityDescription";
const ORE_MINING_JOB_CTA = "UI/Map/MapPallet/spMiningJobButtonCTA", ORE_MINING_JOB_LABEL = "UI/Map/MapPallet/spMiningJobButtonLabel";
const ORE_MINING_LEDGER_CTA = "UI/Map/MapPallet/spMiningLedgerButtonCTA", ORE_MINING_LEDGER_LABEL = "UI/Map/MapPallet/spMiningLedgerButtonLabel";
const CORP_ASSET_HINT_MODES: ReadonlySet<string> = new Set(["corpoffices", "corpimpounded", "corpproperty", "corpdeliveries", "corpwraps"]);
const CYNO_BOTH_HINT = "UI/Map/StarModeHandler/cynoActiveFieldsGeneratorsNumber", CYNO_FIELDS_HINT = "UI/Map/StarModeHandler/cynoActiveFieldsNumber";
const CYNO_GENERATOR_HINT = "UI/Map/StarModeHandler/cynoActiveGeneratorNumber";
const HISTORY_HINTS: Partial<Record<string, { label: string; fallback: (count: number, hours: number) => string }>> = {
  jumps1h: { label: "UI/Map/ColorModeHandler/JumpsLastHour", fallback: (count) => `${count} jumps in the last hour` },
  shipkills1h: { label: "UI/Map/ColorModeHandler/KillsShipsInLast", fallback: (count, hours) => `${count} ships destroyed in the last ${hours} hours` },
  shipkills24h: { label: "UI/Map/ColorModeHandler/KillsShipsInLast", fallback: (count, hours) => `${count} ships destroyed in the last ${hours} hours` },
  militiakills1h: { label: "UI/Map/ColorModeHandler/KillsShipsInLast", fallback: (count, hours) => `${count} ships destroyed in the last ${hours} hours` },
  militiakills24h: { label: "UI/Map/ColorModeHandler/KillsShipsInLast", fallback: (count, hours) => `${count} ships destroyed in the last ${hours} hours` },
  podkills1h: { label: "UI/Map/ColorModeHandler/KillsPodInLast", fallback: (count, hours) => `${count} pods destroyed in the last ${hours} hours` },
  podkills24h: { label: "UI/Map/ColorModeHandler/KillsPodInLast", fallback: (count, hours) => `${count} pods destroyed in the last ${hours} hours` },
  factionkills: { label: "UI/Map/ColorModeHandler/KillsFactionInLast", fallback: (count, hours) => `${count} NPC ships destroyed in the last ${hours} hours` },
};
const COST_INDEX_HINT = "UI/Map/StarModeHandler/industryCostModifier", STATIONS_HINT = "UI/Map/ColorModeHandler/StationsCount";
const COLONIES_HINT = "UI/Map/StarModeHandler/planetsColoniesCount", AVOIDANCE_HINT = "UI/Map/StarModeHandler/advoidSystemOnList";
const DEV_INDEX_HINT = "UI/Map/StarModeHandler/devIndxLevel", BOUNTY_HINT = "UI/Map/ColorModeHandler/BountyOutputHint";
// _MapFilterDevIndex._index_label
const DEV_INDEX_NAMES: Partial<Record<string, { label: string; fallback: string }>> = {
  devstrategic: { label: "UI/Map/StarMap/Strategic", fallback: "Strategic" },
  devmilitary: { label: "UI/Map/StarMap/Military", fallback: "Military" },
  devindustry: { label: "UI/Map/StarMap/Industry", fallback: "Industry" },
};
import { securityStatusColor } from "../bridge/systemSecurity.ts";
import { ROLE_GML, sessionHasRole } from "../bridge/gmWrites.ts";
import { incursionGmEntry } from "../bridge/starMapFilters.ts";
import { openAgencyGroup } from "../ui/agencyRequests.ts";
import type { StarMap } from "./starMap.ts";
import { playUiEvent } from "./uiAudio.ts";
import { STAR_MAP_POINTERS } from "./uiPointer.ts";
import { MAP_CATEGORY_FILTERS, MAP_CATEGORY_GROUPS, MAP_CATEGORY_LABELS, MAP_CATEGORY_NAMES, MAP_COLOR_MODE_FILTER, MAP_FILTER_COLOR_MODES,
  MAP_FILTER_NAMES, mapCategoryPointerName, mapFilterPointerName, type MapCategoryID } from "./starMapPalette.ts";

const LABEL = "UI/Map/ColorMapBy";
const MINING = "UI/Map/MapPallet/categoryMining";
const NPC = "UI/Map/MapPallet/categoryNpcActivity";
const PROJECTED = "UI/Map/MapPallet/legendLabelOreAnomaliesImprecise";
const PRECISE = "UI/Map/MapPallet/legendLabelOreAnomaliesPrecise";
const ORE_HINT = "UI/Map/MapPallet/filterOreAnomalyHintImprecise";
const ORE_CLUSTER_HINT = "UI/Map/MapPallet/filterOreAnomalyHintImprecisePlural";
const FILTER_CLUSTER_HINT = "UI/Map/Markers/ClusterHint_Filter";
const PHASED_HINT = "UI/Map/PhasedFieldPinTooltip";
const CONVOY_HINT = "UI/Map/StarModeHandler/Hints/VanguardNemesisConvoysTooltip";
const NO_DATA = "UI/Common/NoDataAvailable";
const SECURITY_LEGEND = "UI/Map/MapPallet/legendLabelSecurityStatus";
const AVOIDED = "UI/Map/StarModeHandler/advoidAdvoided", NOT_AVOIDED = "UI/Map/StarModeHandler/advoidNotAdvoided";
const VISITED_FREQUENCY = "UI/Map/MapPallet/legendVisitedFrequency";
const AGENCY = "UI/Agency/TheAgency";
const HERE = "UI/Map/StarMap/lblYouAreHere";
// MapTagConsumer inherits BaseRefreshingContentConsumer's 60-second update interval.
const PHASED_REFRESH_MS = 60_000;

const MAX_FAVORITES = "UI/Map/MapUtils/maxFavoritesReachedError";
const SKYHOOK_HINT = "UI/Map/StarModeHandler/Hints/TheftVulnerableSkyhooksSolarsystemTooltip", SKYHOOK_VULNERABLE = "UI/OrbitalSkyhook/TheftStates/Vulnerable";
const TIME_SHORT_3 = "/Carbon/UI/Common/DateTimeQuantity/DateTimeShort3Elements";
const SOV_GAINED_HINT = "UI/Map/StarModeHandler/sovereigntySovGained", SOV_LOST_HINT = "UI/Map/StarModeHandler/sovereigntySovLost";
const FILTER_SETTINGS_HEADER = "UI/Map/MapPallet/settingPanelHeader", FILTER_SETTINGS_RANGE = "UI/Map/MapPallet/settingPanelCurrentDataRange";
const FILTER_SETTINGS_COLOR_RANGE = "UI/Map/MapPallet/settingPanelColorRangeHeader", FILTER_SETTINGS_SCALING = "UI/Map/MapPallet/settingSectionScaling";
const FILTER_SETTINGS_SIZE = "UI/Map/MapPallet/settingEnableSizeScaling", FILTER_SETTINGS_CANCEL = "UI/Common/Buttons/Cancel", FILTER_SETTINGS_APPLY = "UI/Map/MapPallet/settingButtonApply";
const SECURITY_PANEL_HEADER = "UI/Map/Filters/Security/panelHeaderTitle", SECURITY_PANEL_DESCRIPTION = "UI/Map/Filters/Security/panelHeaderDescription";
const SECURITY_RANGE_UNCLASSIFIED = "UI/Map/Filters/Security/secRangeUnclassified", SECURITY_RANGE_MAX_TO_MIN = "UI/Map/Filters/Security/secRangeMaxToMin";
const SECURITY_STARTER_HUB = "UI/Map/Filters/Security/SetDestinationToStarterHub";
/** appConst.solarSystemManifest (inventorycommon const): the starter hub. */
const SOLAR_SYSTEM_MANIFEST = 30100032;
const REMOVE_FAVORITE = "UI/Fitting/FittingWindow/RemoveFromFavorites";
const ADD_FAVORITE = "UI/HelpPointers/Wnd/AddToFavoriteRoot";
export function mountStarMapFilterControls(map: StarMap, session: Session, openLedger: () => void = () => {}) {
  const controls = document.createElement("div");
  controls.className = "star-map-filters";
  const label = document.createElement("label"), caption = document.createElement("span");
  const select = document.createElement("select");
  select.dataset.uiPointer = STAR_MAP_POINTERS.colors;
  label.append(caption, select);
  const mining = document.createElement("optgroup"), npc = document.createElement("optgroup");
  const options = Object.entries(MAP_COLOR_MODES).map(([mode, definition]) => {
    const option = document.createElement("option");
    option.value = mode;
    (definition.group === "mining" ? mining : definition.group === "npc" ? npc : select).append(option);
    return { option, definition };
  });
  select.append(mining, npc);
  const legend = document.createElement("div");
  legend.className = "star-map-filter-legend";
  const projected = document.createElement("span"), precise = document.createElement("span");
  projected.className = "projected";
  precise.className = "precise";
  legend.append(projected, precise);
  // MapFilterSecurityStatus.GetLegend: its label, then 1.0 down to 0.0 with their curve colors
  const securityLegend = document.createElement("div");
  securityLegend.className = "star-map-security-legend";
  const securityCaption = document.createElement("span");
  securityLegend.append(securityCaption);
  for (let i = 0; i <= 10; i++) {
    const level = Number((1 - i * 0.1).toFixed(1));
    const entry = document.createElement("span");
    entry.className = "star-map-security-entry";
    entry.dataset.level = level.toFixed(1);
    entry.textContent = level.toFixed(1);
    entry.style.setProperty("--swatch", securityStatusColor(level));
    securityLegend.append(entry);
  }
  // MapFilterAvoidance.GetLegend: Avoided in COLOR_RED, Not avoided in NEUTRAL_COLOR
  const avoidanceLegend = document.createElement("div");
  avoidanceLegend.className = "star-map-security-legend star-map-avoidance-legend";
  const avoidanceCaption = document.createElement("span");
  const avoided = document.createElement("span"), notAvoided = document.createElement("span");
  avoided.className = notAvoided.className = "star-map-security-entry";
  avoided.dataset.entry = "avoided";
  notAvoided.dataset.entry = "notAvoided";
  avoided.style.setProperty("--swatch", "rgb(255, 0, 0)");
  notAvoided.style.setProperty("--swatch", "rgb(128, 128, 128)");
  avoidanceLegend.append(avoidanceCaption, avoided, notAvoided);
  // AbsoluteLegendDefinition with entries (MapFilterIncursion, MapFilterCynosuralFields.GetLegend): the name, then each
  // entry's label beside its color
  const entryLegend = document.createElement("div");
  entryLegend.className = "star-map-security-legend star-map-entry-legend";
  const status = document.createElement("div");
  status.setAttribute("role", "status");
  const agency = document.createElement("button");
  // agencyNew.contentGroups.contentGroupConst.contentGroupSeasons
  agency.onclick = () => openAgencyGroup(34);
  // HeatmapLegendDefinition: its label over the color range from the minimum to the maximum
  const heatLegend = document.createElement("div");
  heatLegend.className = "star-map-heat-legend";
  const heatCaption = document.createElement("span"), heatMin = document.createElement("span"), heatBar = document.createElement("span"), heatMax = document.createElement("span");
  heatBar.className = "star-map-heat-bar";
  // MapViewLegend: the tune button (eveicon.tune) of a filter with has_filter_settings opens the FilterSettingsPanel
  const heatSettingsButton = document.createElement("button");
  heatSettingsButton.type = "button";
  heatSettingsButton.className = "star-map-heat-settings";
  heatSettingsButton.dataset.filterSettings = "open";
  const tune = document.createElement("img");
  tune.alt = "";
  tune.src = "/client-res/ui/texture/eveicon/system_icons/tune_16px.png";
  heatSettingsButton.append(tune);
  heatLegend.append(heatCaption, heatMin, heatBar, heatMax, heatSettingsButton);
  // mapFilterSettings: each filter's settings (settings.char.ui mapView_filter_<id>_<key>; here the page's storage per
  // character, by filter)
  const FILTER_SETTINGS_KEY = "companion.starMap.filterSettings";
  const filterSettingsKey = () => `${FILTER_SETTINGS_KEY}.${session.store.station.get().online?.characterID ?? 0}`;
  const readFilterSettings = (): Record<string, HeatmapUserSettings> => {
    try {
      const stored = JSON.parse(localStorage.getItem(filterSettingsKey()) ?? "{}") as unknown;
      return stored && typeof stored === "object" && !Array.isArray(stored) ? stored as Record<string, HeatmapUserSettings> : {};
    } catch { return {}; }
  };
  map.heatmapSettings = (each) => readFilterSettings()[each] ?? {};
  // FilterSettingsPanel (controls/mapViewFilterSettingsPanel.py): settingPanelHeader, the filter's name,
  // settingPanelCurrentDataRange (range_min and range_max, shown where both are), the min and max inputs (each with
  // its color range end; _on_input_changed keeps them within the absolute range, min below max, else resets), the six
  // color ranges three to a row (ColorRangeEntry: both ends' swatches and the name; the selected at 0.4 white),
  // settingSectionScaling's Linear / Logarithmic / Exponential, settingEnableSizeScaling, and Cancel / Apply (Apply
  // stores what changed, set_filter_settings, and the filter is drawn again). The range slider is not ported.
  const settingsPanel = document.createElement("div");
  settingsPanel.className = "star-map-filter-settings";
  settingsPanel.hidden = true;
  let draft: { minAmount: number; maxAmount: number; colorRange: number; scaling: NonNullable<HeatmapUserSettings["scaling"]>; scalingEnabled: boolean } | null = null;
  let draftAbs = { min: 1, max: 100 };
  function openFilterSettings(): void {
    const heatmap = HEATMAP_MODES[mode];
    if (!heatmap) return;
    const own = readFilterSettings()[mode] ?? {};
    draftAbs = { min: heatData?.absMin ?? heatmap.minAmount, max: heatData?.absMax ?? heatmap.maxAmount };
    draft = {
      minAmount: Math.max(own.minAmount ?? heatmap.minAmount, draftAbs.min), maxAmount: Math.min(own.maxAmount ?? heatmap.maxAmount, draftAbs.max),
      colorRange: heatmapColorRange(own.colorRange).id, scaling: own.scaling ?? heatmap.scaling,
      scalingEnabled: own.scalingEnabled ?? heatmap.fixedSize !== true,
    };
    settingsPanel.hidden = false;
    renderFilterSettings();
  }
  heatSettingsButton.onclick = () => (settingsPanel.hidden ? openFilterSettings() : (settingsPanel.hidden = true));
  const rgbCss = (rgb: readonly number[]) => `rgb(${rgb.map((c) => Math.round(c * 255)).join(", ")})`;
  function renderFilterSettings(): void {
    if (!draft || settingsPanel.hidden) return;
    const d = draft;
    const range = heatmapColorRange(d.colorRange);
    const header = document.createElement("div"), name = document.createElement("div"), dataRange = document.createElement("div");
    header.className = "star-map-ore-description";
    header.textContent = word(FILTER_SETTINGS_HEADER, "Filter Settings");
    name.className = "star-map-ore-header";
    name.textContent = word(MAP_COLOR_MODES[mode].label, MAP_COLOR_MODES[mode].fallback);
    dataRange.className = "star-map-ore-description";
    dataRange.dataset.filterSettings = "range";
    const hasRange = Boolean(heatData?.rangeMin) && Boolean(heatData?.rangeMax);
    dataRange.hidden = !hasRange;
    if (hasRange) dataRange.textContent = word(FILTER_SETTINGS_RANGE, "", { min: Math.trunc(heatData!.rangeMin!), max: Math.trunc(heatData!.rangeMax!) });
    const values = document.createElement("div");
    values.className = "star-map-filter-values";
    const input = (key: "minAmount" | "maxAmount", color: readonly number[]) => {
      const box = document.createElement("label"), swatch = document.createElement("span"), field = document.createElement("input");
      swatch.className = "star-map-filter-swatch";
      swatch.style.background = rgbCss(color);
      field.type = "number";
      field.step = "1";
      field.value = String(Math.trunc(d[key]));
      field.dataset.filterSettings = key === "minAmount" ? "min" : "max";
      const changed = () => {
        const low = Math.trunc(Number((settingsPanel.querySelector('[data-filter-settings="min"]') as HTMLInputElement).value));
        const high = Math.trunc(Number((settingsPanel.querySelector('[data-filter-settings="max"]') as HTMLInputElement).value));
        if (Number.isFinite(low) && Number.isFinite(high)) {
          const min = Math.max(low, draftAbs.min), max = Math.min(high, draftAbs.max);
          if (min < max) { d.minAmount = min; d.maxAmount = max; }
        }
        renderFilterSettings();
      };
      field.onchange = changed;
      field.onkeydown = (event) => { if (event.key === "Enter") changed(); };
      box.append(...(key === "minAmount" ? [swatch, field] : [field, swatch]));
      return box;
    };
    values.append(input("minAmount", range.stops[0]!), input("maxAmount", range.stops[range.stops.length - 1]!));
    // RangeSlider (LEGENDWIDTH 328, ADJUSTER_WIDTH 16, MIN_COLOR_RANGE 26): the 10 high bar (0.2 grey) with the color
    // range's gradient between the two values, the left and right carets under it in their spacers, the gradient
    // itself dragged to move both; set_value_range places them from the values' ratios, _update_color_ramp gives the
    // ratios back (low / 327 and high / 327, high 1 above 0.95) and _on_value_range_slider_changed the values
    const WIDTH = 328, CARET = 16, MIN_RANGE = 26;
    const span = Math.max(1, draftAbs.max - draftAbs.min);
    let leftW = Math.trunc(((d.minAmount - draftAbs.min) / span) * WIDTH) + CARET;
    let centerW = Math.trunc(((d.maxAmount - draftAbs.min) / span) * WIDTH) - leftW - CARET;
    const slider = document.createElement("div");
    slider.className = "star-map-filter-slider";
    slider.dataset.filterSettings = "slider";
    const bar = document.createElement("div"), fill = document.createElement("div"), carets = document.createElement("div");
    bar.className = "star-map-filter-slider-bar";
    fill.className = "star-map-filter-slider-fill";
    fill.dataset.filterSettings = "slider-fill";
    fill.style.background = `linear-gradient(90deg, ${range.stops.map(rgbCss).join(", ")})`;
    bar.append(fill);
    carets.className = "star-map-filter-slider-carets";
    const caret = (side: "left" | "right") => {
      const element = document.createElement("img");
      element.alt = "";
      element.className = "star-map-filter-slider-caret";
      element.dataset.filterSettings = `slider-${side}`;
      element.src = clientTexture(`res:/UI/Texture/classes/MapView/Legend/range_caret_${side}.png`);
      element.draggable = false;
      return element;
    };
    const leftCaret = caret("left"), rightCaret = caret("right");
    carets.append(leftCaret, rightCaret);
    slider.append(bar, carets);
    const place = (report: boolean) => {
      const low = leftW - CARET, high = low + centerW + CARET * 2;
      const lowFloat = low / (WIDTH - 1);
      let highFloat = high / (WIDTH - 1);
      fill.style.left = `${lowFloat * WIDTH}px`;
      fill.style.right = `${Math.max(0, (1 - highFloat) * WIDTH)}px`;
      leftCaret.style.left = `${leftW - CARET}px`;
      rightCaret.style.left = `${leftW + centerW}px`;
      if (!report) return;
      if (highFloat > 0.95) highFloat = 1;
      if (highFloat === 0) highFloat = 0.01;
      d.minAmount = draftAbs.min + lowFloat * (draftAbs.max - draftAbs.min);
      d.maxAmount = draftAbs.min + highFloat * (draftAbs.max - draftAbs.min);
      (values.querySelector('[data-filter-settings="min"]') as HTMLInputElement).value = String(Math.trunc(d.minAmount));
      (values.querySelector('[data-filter-settings="max"]') as HTMLInputElement).value = String(Math.trunc(d.maxAmount));
    };
    // OnAdjustMouseMove (each caret) and OnMoveRange (the gradient): the spacers by the pointer's movement, kept apart
    const moves: Record<"left" | "right" | "range", (dx: number) => void> = {
      right: (dx) => {
        centerW += dx;
        const position = centerW + leftW - CARET;
        if (position > WIDTH - CARET * 2) centerW = WIDTH - leftW - CARET;
        else if (centerW < MIN_RANGE) centerW = MIN_RANGE;
      },
      left: (dx) => {
        let width = leftW;
        if (centerW - dx < MIN_RANGE) dx = centerW - MIN_RANGE;
        width += dx;
        width = Math.min(Math.max(width, CARET), WIDTH - MIN_RANGE - CARET);
        dx = width - leftW;
        leftW = width;
        centerW -= dx;
      },
      range: (dx) => {
        leftW += dx;
        const position = centerW + leftW - CARET;
        if (position > WIDTH - CARET * 2) leftW = WIDTH - centerW - CARET;
        else if (leftW < CARET) leftW = CARET;
      },
    };
    const drag = (element: HTMLElement, kind: "left" | "right" | "range") => {
      element.onpointerdown = (event) => {
        if (event.button !== 0) return;
        element.setPointerCapture?.(event.pointerId);
        let lastX = event.clientX;
        element.onpointermove = (move) => {
          const dx = Math.round(move.clientX - lastX);
          if (!dx) return;
          lastX += dx;
          moves[kind](dx);
          place(true);
        };
        element.onpointerup = () => { element.onpointermove = null; element.onpointerup = null; place(true); };
      };
    };
    drag(leftCaret, "left");
    drag(rightCaret, "right");
    drag(fill, "range");
    place(false);
    const rangeHeader = document.createElement("div");
    rangeHeader.className = "star-map-ore-description";
    rangeHeader.textContent = word(FILTER_SETTINGS_COLOR_RANGE, "Color Range");
    const picker = document.createElement("div");
    picker.className = "star-map-filter-ranges";
    for (const each of HEATMAP_COLOR_RANGES) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.colorRange = String(each.id);
      button.classList.toggle("selected", each.id === d.colorRange);
      const first = document.createElement("span"), last = document.createElement("span"), label = document.createElement("span");
      first.className = last.className = "star-map-filter-swatch";
      first.style.background = rgbCss(each.stops[0]!);
      last.style.background = rgbCss(each.stops[each.stops.length - 1]!);
      label.textContent = word(each.name, each.fallback);
      button.append(first, last, label);
      button.onclick = () => { d.colorRange = each.id; renderFilterSettings(); };
      picker.append(button);
    }
    const scalingHeader = document.createElement("div");
    scalingHeader.className = "star-map-ore-description";
    scalingHeader.textContent = word(FILTER_SETTINGS_SCALING, "Scaling");
    const scaling = document.createElement("select");
    scaling.dataset.filterSettings = "scaling";
    for (const each of HEATMAP_SCALINGS) {
      const option = document.createElement("option");
      option.value = each.scaling;
      option.textContent = word(each.label, each.fallback);
      option.selected = each.scaling === d.scaling;
      scaling.append(option);
    }
    scaling.onchange = () => { d.scaling = scaling.value as typeof d.scaling; };
    const sizeBox = document.createElement("label"), size = document.createElement("input"), sizeText = document.createElement("span");
    size.type = "checkbox";
    size.checked = d.scalingEnabled;
    size.dataset.filterSettings = "size";
    size.onchange = () => { d.scalingEnabled = size.checked; };
    sizeText.textContent = word(FILTER_SETTINGS_SIZE, "Enable size scaling");
    sizeBox.append(size, sizeText);
    const buttons = document.createElement("div");
    buttons.className = "star-map-filter-buttons";
    const cancel = document.createElement("button"), apply = document.createElement("button");
    cancel.type = apply.type = "button";
    cancel.dataset.filterSettings = "cancel";
    apply.dataset.filterSettings = "apply";
    cancel.textContent = word(FILTER_SETTINGS_CANCEL, "Cancel");
    apply.textContent = word(FILTER_SETTINGS_APPLY, "Apply");
    cancel.onclick = () => { settingsPanel.hidden = true; };
    apply.onclick = () => {
      // _on_apply_clicked: set_filter_settings with the panel's values, then filter_setting_updated draws it again
      const all = readFilterSettings();
      all[mode] = { ...(all[mode] ?? {}), minAmount: d.minAmount, maxAmount: d.maxAmount, colorRange: d.colorRange, scaling: d.scaling, scalingEnabled: d.scalingEnabled };
      try { localStorage.setItem(filterSettingsKey(), JSON.stringify(all)); } catch { /* a convenience */ }
      settingsPanel.hidden = true;
      void refresh();
    };
    buttons.append(cancel, apply);
    settingsPanel.replaceChildren(header, name, dataRange, values, slider, rangeHeader, picker, scalingHeader, scaling, sizeBox, buttons);
  }
  // OreAvailabilityWidget (mapView/sidePanel/widgets/ore_availability/widget.py), the group filters' side panel: the
  // class's header and description, its ore types two to a row, the selected ore's name, and update_warning's warning
  // (the price, variants and reprocessing sections are not drawn here)
  const oreWidget = document.createElement("div");
  oreWidget.className = "star-map-ore-widget";
  const oreHeader = document.createElement("div"), oreDescription = document.createElement("div"), oreList = document.createElement("div");
  const oreSelected = document.createElement("div"), oreWarningText = document.createElement("div");
  oreHeader.className = "star-map-ore-header";
  oreDescription.className = "star-map-ore-description";
  oreList.className = "star-map-ore-list";
  oreSelected.className = "star-map-ore-selected";
  oreWarningText.className = "star-map-ore-warning";
  const oreDetails = document.createElement("div");
  oreDetails.className = "star-map-ore-details";
  const oreMaterials = new Map<number, readonly (readonly [number, number])[]>(), oreMaterialsAsked = new Set<number>();
  // details.py _CollapsibleGroupBase: a 32 px header (bgColor fill 0.05) with a 16 px section icon (TextColor.SECONDARY)
  // and the label, a TORIGHT expander ButtonIcon (chevron_up, 18) whose Toggle hides mainCont (chevron_down); starts
  // expanded (nothing calls SetCollapsed at construction) and set_type only refills mainCont, so a collapse holds across ores
  const oreCollapsed = new Set<string>();
  const eveIcon = (name: string) => `/client-res/ui/texture/eveicon/${name}_16px.png`;
  function oreSection(key: string, iconName: string, title: HTMLElement, list: HTMLElement): HTMLElement {
    const section = document.createElement("div"), header = document.createElement("div");
    const sectionIcon = document.createElement("img"), expander = document.createElement("button"), chevron = document.createElement("img");
    section.className = "star-map-ore-section";
    section.dataset.oreSection = key;
    header.className = "star-map-ore-section-header";
    sectionIcon.className = "star-map-ore-section-icon";
    sectionIcon.alt = "";
    sectionIcon.src = eveIcon(iconName);
    expander.type = "button";
    expander.className = "star-map-ore-section-expander";
    chevron.alt = "";
    list.classList.add("star-map-ore-section-main");
    const apply = () => {
      const collapsed = oreCollapsed.has(key);
      list.hidden = collapsed;
      chevron.src = eveIcon(collapsed ? "system_icons/chevron_down" : "system_icons/chevron_up");
      expander.setAttribute("aria-expanded", String(!collapsed));
    };
    expander.onclick = () => { if (oreCollapsed.has(key)) oreCollapsed.delete(key); else oreCollapsed.add(key); apply(); };
    expander.append(chevron);
    header.append(sectionIcon, title, expander);
    section.append(header, list);
    apply();
    return section;
  }
  const orePriceText = document.createElement("div");
  orePriceText.className = "star-map-ore-price";
  const orePrices = new Map<number, number | null>(), orePricesAsked = new Set<number>();
  // mining_util get_volume_est_price: get_unit_est_price / evetypes.GetVolume; get_unit_est_price is the reprocessed
  // estimate (sum of quantity x GetAveragePrice(material), x 0.66, / GetPortionSize) when the type has materials,
  // else GetAveragePrice(type); None when a price or the volume is missing
  async function oreVolumeEstPrice(typeID: number): Promise<number | null> {
    const [materialsByType, prices, volumes, meta] = await Promise.all([
      api.loadTypeMaterials([typeID]), session.flow.cfgAveragePrices(), api.loadTypeVolumes([typeID]), api.getTypePrices([typeID])]);
    if (!prices) return null;
    const materials = materialsByType[String(typeID)] ?? [];
    oreMaterials.set(typeID, materials);
    let unit: number | null;
    if (materials.length) {
      let total = 0;
      for (const [materialID, quantity] of materials) {
        const price = prices.get(materialID);
        if (!price) return null;
        total += quantity * price;
      }
      const portion = meta.portionSize[typeID];
      unit = portion ? (total * 0.66) / portion : null;
    } else {
      unit = prices.get(typeID) ?? null;
    }
    const volume = volumes.volumes[typeID];
    return unit !== null && volume ? unit / volume : null;
  }
  // SectionSelectedOre: icon_cont (the ItemIcon) beside info_cont (the type link, then the price)
  const oreSelectedRow = document.createElement("div"), oreSelectedInfo = document.createElement("div");
  const oreIcon = document.createElement("img");
  oreSelectedRow.className = "star-map-ore-selected-row";
  oreIcon.className = "star-map-ore-icon";
  oreIcon.alt = "";
  oreIcon.width = 60;
  oreIcon.height = 60;
  oreSelectedInfo.append(oreSelected, orePriceText);
  oreSelectedRow.append(oreIcon, oreSelectedInfo);
  oreWidget.append(oreHeader, oreDescription, oreList, oreSelectedRow, oreDetails, oreWarningText);
  // ore_availability const HEADERS (the filters' names) and DESCRIPTIONS
  const ORE_DESCRIPTIONS: Record<OreClass, string> = { low_class: "UI/Map/MapPallet/spOreAvailabilityDescriptionLow", mid_class: "UI/Map/MapPallet/spOreAvailabilityDescriptionMid", high_class: "UI/Map/MapPallet/spOreAvailabilityDescriptionHigh" };
  const ORE_WARNINGS = ["UI/Map/MapPallet/spOreWarningPochven", "UI/Map/MapPallet/spOreWarningProspectingArray", "UI/Map/MapPallet/spOreWarningAnomalies", "UI/Map/MapPallet/spOreWarningWormholes"];
  // OreAvailabilityParentWidget (ore_availability/parentWidget.py), Ore Distribution's side panel: PARENT_HEADER and
  // PARENT_DESCRIPTION; an OreGroupButton (HEADERS[group], bold, centred, 32 px, dimple frame at 0.1, hover
  // (0.6, 0.6, 1, 0.3)) per class whose click is SelectMapFilter(ORE_FILTERS_BY_CLASS[group], updateFocus=False) - no
  // button shows as selected (the constructor tests ore_group == 'mid_range', never a class name, and get_bg_color is
  // the same 0.1 either way); a separator; spMiningJobButtonCTA and the Find Mining Jobs ghost button
  // (eveicon.opportunities_board: get_job_board_service().open_browse_page('activity_mining')); spMiningLedgerButtonCTA
  // and the Mining Ledger ghost button (eveicon.mining: eveCommands.OpenLedger). The page's job board has no content
  // tags, so the browse page opens unfiltered.
  // SystemSecurityFilterWidget (sidePanel/widgets/system_security/widget.py), the Security Status filter's side panel:
  // panelHeaderTitle and panelHeaderDescription; a SecurityStatusEntry per SECURITY_LEVELS level (its icon, its
  // RANGE_TITLES title; the selected one THEME_FOCUSDARK at 0.6) whose click is set_security_level; under them the
  // selected level's range where it has a description: its title, its icon and _get_range_string (each tenth in its
  // COLORCURVE_SECURITY color, highest first; secRangeMaxToMin for null security, secRangeUnclassified for
  // wormholes and Pochven), its description, and for the starter level the Set Destination to Starter Hub button
  const securityPanel = document.createElement("div");
  securityPanel.className = "star-map-security-panel";
  const securityPanelHeader = document.createElement("div"), securityPanelDescription = document.createElement("div");
  securityPanelHeader.className = "star-map-ore-header";
  securityPanelDescription.className = "star-map-ore-description";
  const securityLevelButtons = SECURITY_LEVELS.map((level) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "star-map-security-level";
    button.dataset.securityLevel = level.id;
    if (level.icon) {
      const glyph = document.createElement("img");
      glyph.alt = "";
      glyph.src = `/client-res/ui/texture/eveicon/${level.icon}_16px.png`;
      button.append(glyph);
    }
    button.append(document.createElement("span"));
    button.onclick = () => { map.setSecurityLevel(level.id); render(); };
    return button;
  });
  const securityRange = document.createElement("div");
  securityRange.className = "star-map-security-range";
  securityPanel.append(securityPanelHeader, securityPanelDescription, ...securityLevelButtons, securityRange);
  // _get_colored_value_string: the value as Python's format prints it (1.0, 0.5, -1.0) in COLORCURVE_SECURITY[int(value*10)]
  const securityValue = (value: number) => {
    const span = document.createElement("span");
    const [r, g, b] = SECURITY_STATUS_COLORS[Math.max(0, Math.trunc(value * 10))] ?? SECURITY_STATUS_COLORS[0]!;
    span.style.color = `rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)})`;
    span.textContent = Number.isInteger(value) ? value.toFixed(1) : String(value);
    return span;
  };
  function renderSecurityPanel(): void {
    securityPanelHeader.textContent = word(SECURITY_PANEL_HEADER, "Security Status");
    securityPanelDescription.textContent = word(SECURITY_PANEL_DESCRIPTION, "");
    SECURITY_LEVELS.forEach((level, i) => {
      const button = securityLevelButtons[i]!;
      button.classList.toggle("selected", map.securityLevel === level.id);
      button.querySelector("span")!.textContent = word(level.title, level.id);
    });
    const level: SecurityLevel = SECURITY_LEVELS.find((each) => each.id === map.securityLevel) ?? SECURITY_LEVELS[0]!;
    securityRange.replaceChildren();
    if (level.description === null) return;
    const title = document.createElement("div"), value = document.createElement("div"), description = document.createElement("div");
    title.className = "star-map-ore-header";
    title.textContent = word(level.title, level.id);
    value.className = "star-map-security-range-value";
    if (level.icon) {
      const glyph = document.createElement("img");
      glyph.alt = "";
      glyph.src = `/client-res/ui/texture/eveicon/${level.icon}_16px.png`;
      value.append(glyph);
    }
    const values = document.createElement("span");
    if (level.unclassified) {
      values.className = "star-map-security-unclassified";
      values.textContent = word(SECURITY_RANGE_UNCLASSIFIED, "Unclassified", { color: "" });
    } else if (level.min === level.max) {
      values.append(securityValue(level.min));
    } else if (level.min < 0 && level.max === 0) {
      // secRangeMaxToMin with the two colored values in its {max} and {min}
      const MAX = "\u0001", MIN = "\u0002";
      const text = word(SECURITY_RANGE_MAX_TO_MIN, `${MAX} to ${MIN}`, { max: MAX, min: MIN });
      for (const part of text.split(/(\u0001|\u0002)/)) values.append(part === MAX ? securityValue(level.max) : part === MIN ? securityValue(level.min) : part);
    } else {
      for (let i = Math.trunc(level.max * 10); i >= Math.trunc(level.min * 10) + 1; i--) values.append(securityValue(i / 10), " ");
    }
    value.append(values);
    description.className = "star-map-ore-description";
    description.textContent = word(level.description, "");
    securityRange.append(title, value, description);
    if (level.id === "safe_sec") {
      // _set_destination_to_starter_hub: SetWaypoint(appConst.solarSystemManifest, clearOtherWaypoints=True)
      const button = document.createElement("button");
      button.type = "button";
      button.className = "star-map-ore-panel-button";
      button.dataset.securityPanel = "starter-hub";
      const glyph = document.createElement("img");
      glyph.alt = "";
      glyph.src = "/client-res/ui/texture/eveicon/system_icons/set_destination_16px.png";
      const text = document.createElement("span");
      text.textContent = word(SECURITY_STARTER_HUB, "Set Destination to Starter Hub");
      button.append(glyph, text);
      button.onclick = () => session.flow.setDestination(SOLAR_SYSTEM_MANIFEST);
      securityRange.append(button);
    }
  }
  const orePanel = document.createElement("div");
  orePanel.className = "star-map-ore-parent";
  const orePanelHeader = document.createElement("div"), orePanelDescription = document.createElement("div"), oreGroups = document.createElement("div");
  orePanelHeader.className = "star-map-ore-header";
  orePanelDescription.className = "star-map-ore-description";
  oreGroups.className = "star-map-ore-groups";
  const ORE_GROUP_MODES: readonly (readonly [StarMapColorMode, string, string])[] = [
    ["orelow", "UI/Map/MapPallet/cbOreAvailabilityLowEnd", "Low End"],
    ["oremid", "UI/Map/MapPallet/cbOreAvailabilityMidRange", "Mid Range"],
    ["orehigh", "UI/Map/MapPallet/cbOreAvailabilityHighEnd", "High End"],
  ];
  const oreGroupButtons = ORE_GROUP_MODES.map(([groupMode]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "star-map-ore-group";
    button.dataset.oreGroup = groupMode;
    button.onclick = () => setMode(groupMode);
    return button;
  });
  oreGroups.append(...oreGroupButtons);
  const oreSeparator = document.createElement("div");
  oreSeparator.className = "star-map-ore-separator";
  const panelButton = (name: string, action: () => void) => {
    const button = document.createElement("button"), glyph = document.createElement("img"), text = document.createElement("span");
    button.type = "button";
    button.className = "star-map-ore-panel-button";
    glyph.alt = "";
    glyph.src = `/client-res/ui/texture/eveicon/system_icons/${name}_16px.png`;
    button.append(glyph, text);
    button.onclick = action;
    return { button, text };
  };
  const miningJobInfo = document.createElement("div"), miningLedgerInfo = document.createElement("div");
  miningJobInfo.className = miningLedgerInfo.className = "star-map-ore-cta";
  const miningJobs = panelButton("opportunities_board", () => openJobBoardBrowse("activity_mining"));
  miningJobs.button.dataset.orePanel = "jobs";
  const miningLedger = panelButton("mining", () => openLedger());
  miningLedger.button.dataset.orePanel = "ledger";
  orePanel.append(orePanelHeader, orePanelDescription, oreGroups, oreSeparator, miningJobInfo, miningJobs.button, miningLedgerInfo, miningLedger.button);
  controls.append(label, legend, securityLegend, avoidanceLegend, entryLegend, heatLegend, settingsPanel, oreWidget, orePanel, securityPanel, status, agency);
  map.root.appendChild(controls);

  // MapViewFilterNav: the category buttons at the map's foot, a divider between the controller's groups, and the
  // open category's filters above them (MapViewFilterSelectionPanel, two to a row)
  const palette = document.createElement("div");
  palette.className = "star-map-palette";
  const panel = document.createElement("div");
  panel.className = "star-map-palette-filters";
  panel.hidden = true;
  const nav = document.createElement("div");
  nav.className = "star-map-palette-categories";
  const categoryButtons = new Map<MapCategoryID, HTMLButtonElement>();
  // the divider after each group; the favorites group's (the first) shows only while there are favorites
  const dividers: HTMLSpanElement[] = [];
  MAP_CATEGORY_GROUPS.forEach((group, index) => {
    if (index > 0) {
      const divider = document.createElement("span");
      divider.className = "star-map-palette-divider";
      nav.append(divider);
      dividers.push(divider);
    }
    for (const category of group) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.uiPointer = mapCategoryPointerName(category);
      button.dataset.category = category;
      button.onclick = () => openCategory(category);
      // FavoritesCategory.OnMouseEnter: the updated indicator a new favorite lit fades out
      if (category === "favorites") button.addEventListener("mouseenter", () => button.classList.remove("updated"));
      nav.append(button);
      categoryButtons.set(category, button);
    }
  });
  const paletteStatus = document.createElement("div");
  paletteStatus.className = "star-map-palette-status";
  paletteStatus.setAttribute("role", "status");
  palette.append(panel, paletteStatus, nav);
  map.root.appendChild(palette);
  let openedCategory: MapCategoryID | null = null;
  let unavailableFilter: string | null = null;
  // MapViewColorModeController's favorites: the map view setting CATEGORY_FAVORITE_COLOR_MODES (settings.char.ui,
  // here the page's storage per character), in the order added, at most 12
  const FAVORITES_KEY = "companion.starMap.favoriteColorModes";
  const favoritesKey = () => `${FAVORITES_KEY}.${session.store.station.get().online?.characterID ?? 0}`;
  const readFavorites = (): string[] => {
    try {
      const stored = JSON.parse(localStorage.getItem(favoritesKey()) ?? "[]") as unknown;
      return Array.isArray(stored) ? stored.filter((filter): filter is string => typeof filter === "string" && filter in MAP_FILTER_NAMES) : [];
    } catch { return []; }
  };
  let favoriteFilters: string[] = readFavorites();
  const saveFavorites = () => { try { localStorage.setItem(favoritesKey(), JSON.stringify(favoriteFilters)); } catch { /* a convenience */ } };
  // toggle_favorite_color_mode: remove (map_fav_off_play) or add (map_fav_on_play; at 12 already,
  // message_player(maxFavoritesReachedError) and nothing added)
  function toggleFavorite(filter: string): void {
    if (favoriteFilters.includes(filter)) {
      void playUiEvent("map_fav_off_play");
      favoriteFilters = favoriteFilters.filter((other) => other !== filter);
      saveFavorites();
      // MapViewFilterNav._on_favorite_removed: no favorites left, the category goes (here its open panel with it)
      if (!favoriteFilters.length && openedCategory === "favorites") { panel.hidden = true; openedCategory = null; }
    } else {
      if (favoriteFilters.length >= 12) {
        const text = word(MAX_FAVORITES, "You have reached the maximum number of favorites.");
        // message_player(flash_existing=True): the message already up is not said again
        const shown = [...document.querySelectorAll<HTMLElement>('[data-dialog="CustomInfo"]')].some((dialog) => dialog.innerText.includes(text));
        if (!shown) session.flow.sayDialog("CustomInfo", { type: "dict", entries: [["info", text]] }, text);
        return;
      }
      void playUiEvent("map_fav_on_play");
      favoriteFilters = [...favoriteFilters, filter];
      saveFavorites();
      // FavoritesCategory._on_favorite_added: the category's updated indicator, until the pointer is over it
      categoryButtons.get("favorites")?.classList.add("updated");
    }
    renderPalette();
  }
  function openCategory(category: MapCategoryID): void {
    // _on_category_clicked: the open category's button closes its panel
    if (openedCategory === category && !panel.hidden) { panel.hidden = true; openedCategory = null; renderPalette(); return; }
    openedCategory = category;
    panel.hidden = false;
    renderPalette();
  }
  function renderPalette(): void {
    const selected = unavailableFilter ?? MAP_COLOR_MODE_FILTER[mode];
    // get_visible_categories: the favorites category only while there are favorites
    categoryButtons.get("favorites")!.hidden = !favoriteFilters.length;
    if (dividers[0]) dividers[0].hidden = !favoriteFilters.length;
    for (const [category, button] of categoryButtons) {
      // category_setting_listener._get_categories: the GM category only for a session with ROLE_GML
      if (category === "gm") {
        button.hidden = !sessionHasRole(session.store.station.get().online?.role, ROLE_GML);
        // the divider before the GM group goes with it
        if (dividers[MAP_CATEGORY_GROUPS.length - 2]) dividers[MAP_CATEGORY_GROUPS.length - 2]!.hidden = button.hidden;
      }
      const name = category === "gm" ? "GM" : MAP_CATEGORY_NAMES[category];
      button.textContent = word(MAP_CATEGORY_LABELS[category], name);
      button.classList.toggle("opened", openedCategory === category && !panel.hidden);
      const filters = category === "favorites" ? favoriteFilters : MAP_CATEGORY_FILTERS[category];
      button.classList.toggle("selected", filters.includes(selected));
    }
    panel.replaceChildren();
    if (openedCategory !== null) {
      const filters = openedCategory === "favorites" ? favoriteFilters : MAP_CATEGORY_FILTERS[openedCategory];
      for (const filter of filters) {
        // FilterSelectionEntry: the filter's name and, on the right, its favorite button (eveicon.star for a
        // favorite, always shown; else star_hollow, shown while the pointer is over the entry)
        const entry = document.createElement("div");
        entry.className = "star-map-filter-entry";
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.uiPointer = mapFilterPointerName(filter);
        button.dataset.filter = filter;
        button.textContent = MAP_FILTER_NAMES[filter] ?? filter;
        button.classList.toggle("selected", filter === selected);
        button.onclick = () => chooseFilter(filter);
        const isFavorite = favoriteFilters.includes(filter);
        const favorite = document.createElement("button");
        favorite.type = "button";
        favorite.className = "star-map-favorite";
        favorite.dataset.favorite = filter;
        favorite.classList.toggle("on", isFavorite);
        // _update_favorite_state: RemoveFromFavorites / AddToFavoriteRoot
        favorite.title = isFavorite ? word(REMOVE_FAVORITE, "Remove from favorites") : word(ADD_FAVORITE, "Add to favorites");
        const star = document.createElement("img");
        star.alt = "";
        star.src = `/client-res/ui/texture/eveicon/system_icons/${isFavorite ? "star" : "star_hollow"}_16px.png`;
        favorite.append(star);
        favorite.onclick = () => toggleFavorite(filter);
        entry.append(button, favorite);
        panel.append(entry);
      }
    }
    paletteStatus.textContent = unavailableFilter !== null ? word(NO_DATA, "No data available") : "";
  }
  function chooseFilter(filter: string): void {
    const colorMode = MAP_FILTER_COLOR_MODES[filter];
    if (colorMode) {
      unavailableFilter = null;
      setMode(colorMode);
    } else {
      // a filter whose data the companion's map does not draw yet says so, and the map keeps its colors
      unavailableFilter = filter;
    }
    renderPalette();
  }

  let mode: StarMapColorMode = "empire";
  let heatRange: { min: number; max: number } | null = null;
  let heatData: ReturnType<typeof heatmapRows> | null = null;
  let request = 0;
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  let phasedSystems = "";
  let state: "idle" | "loading" | "empty" | "error" = "idle";
  let error = "";
  const word = (key: string, fallback: string, args: TemplateArguments = {}) => {
    const template = session.store.words.get().templates[key];
    return typeof template === "string" ? plainText(formatTemplate(template, args, { nameOf: () => "" })) : fallback;
  };
  function render(): void {
    caption.textContent = word(LABEL, "Color Map By");
    mining.label = word(MINING, "Mining");
    npc.label = word(NPC, "NPC Activity");
    for (const { option, definition } of options) option.textContent = word(definition.label, definition.fallback);
    legend.hidden = mode !== "ore" || state === "loading" || state === "error";
    securityLegend.hidden = mode !== "security";
    avoidanceLegend.hidden = mode !== "avoidance" || state === "loading" || state === "error";
    // MapFilterInsurgencies.GetLegend: only the participating pirate factions (participating_faction_ids)
    const shownOwners = mode === "insurgency" ? new Set([...map.activityRows()].map((row) => row.owner)) : null;
    const entries = shownOwners ? ENTRY_LEGENDS[mode]?.filter((item) => item.owner !== undefined && shownOwners.has(item.owner)) : ENTRY_LEGENDS[mode];
    heatLegend.hidden = !(HEATMAP_MODES[mode] || SCALAR_MAP_COLOR_MODES.has(mode)) || entries !== undefined || state === "loading" || state === "error";
    entryLegend.hidden = entries === undefined || state === "loading" || state === "error";
    const entryCaption = document.createElement("span");
    const entryTitle = ENTRY_LEGEND_CAPTIONS[mode] ?? MAP_COLOR_MODES[mode];
    entryCaption.textContent = word(entryTitle.label, entryTitle.fallback);
    entryLegend.replaceChildren(entryCaption, ...(entries ?? []).map((item) => {
      const entry = document.createElement("span");
      entry.className = "star-map-security-entry";
      entry.style.setProperty("--swatch", `rgb(${item.rgb.map((c) => Math.round(c * 255)).join(", ")})`);
      // an owner's name (cfg.eveowners) and its second label, else the label with its arguments
      const ownerName = item.owner ? session.store.names.get().resolved[nameKey("owner", item.owner)] : null;
      entry.textContent = item.owner && ownerName
        ? [ownerName, item.then ? word(item.then.label, item.then.fallback) : ""].filter(Boolean).join(" - ")
        : item.label ? word(item.label, item.fallback, item.args ?? {}) : item.fallback;
      return entry;
    }));
    // BaseMapFilter.GetLegend: a scalar filter without its own legend has the name alone (AbsoluteLegendDefinition)
    heatBar.hidden = SCALAR_MAP_COLOR_MODES.has(mode) && mode !== "visited";
    // the tune button only for a heatmap filter (BaseMapFilterHeatmap.has_filter_settings); its color range on the bar
    heatSettingsButton.hidden = !HEATMAP_MODES[mode];
    if (!HEATMAP_MODES[mode]) settingsPanel.hidden = true;
    const ownRange = HEATMAP_MODES[mode] ? heatmapColorRange(readFilterSettings()[mode]?.colorRange) : null;
    heatBar.style.background = ownRange ? `linear-gradient(90deg, ${ownRange.stops.map(rgbCss).join(", ")})` : "";
    heatCaption.textContent = word(MAP_COLOR_MODES[mode].label, MAP_COLOR_MODES[mode].fallback);
    // MapFilterVisited.GetLegend: a gradient entry legendVisitedFrequency over INTENSITY_COLORRANGE
    heatBar.classList.toggle("intensity", mode === "visited");
    heatBar.title = mode === "visited" ? word(VISITED_FREQUENCY, "Visit frequency") : "";
    // a percentage filter's range in percent (_MapFilterCostIndex.FmtAmount: AmountPercentage1Decimal)
    const percent = HEATMAP_MODES[mode]?.percentage === true;
    heatMin.textContent = heatRange ? (percent ? `${(heatRange.min * 100).toFixed(1)}%` : String(heatRange.min)) : "";
    heatMax.textContent = heatRange ? (percent ? `${(heatRange.max * 100).toFixed(1)}%` : String(heatRange.max)) : "";
    avoidanceCaption.textContent = word(MAP_COLOR_MODES.avoidance.label, MAP_COLOR_MODES.avoidance.fallback);
    avoided.textContent = word(AVOIDED, "Avoided");
    notAvoided.textContent = word(NOT_AVOIDED, "Not avoided");
    securityCaption.textContent = word(SECURITY_LEGEND, "Security Status");
    projected.textContent = word(PROJECTED, "Projected ore anomalies");
    precise.textContent = word(PRECISE, "Known ore anomalies");
    orePanel.hidden = mode !== "oreavail";
    securityPanel.hidden = mode !== "security";
    if (mode === "security") renderSecurityPanel();
    if (mode === "oreavail") {
      orePanelHeader.textContent = word(ORE_PARENT_HEADER, "Ore Availability");
      orePanelDescription.textContent = word(ORE_PARENT_DESCRIPTION, "");
      ORE_GROUP_MODES.forEach(([, key, fallback], i) => { const button = oreGroupButtons[i]; if (button) button.textContent = word(key, fallback); });
      miningJobInfo.textContent = word(ORE_MINING_JOB_CTA, "");
      miningJobs.text.textContent = word(ORE_MINING_JOB_LABEL, "Find Mining Jobs");
      miningLedgerInfo.textContent = word(ORE_MINING_LEDGER_CTA, "");
      miningLedger.text.textContent = word(ORE_MINING_LEDGER_LABEL, "Mining Ledger");
    }
    const oreClass = ORE_CLASS_OF_MODE[mode];
    oreWidget.hidden = !oreClass;
    if (oreClass) {
      const selectedOre = selectedOreType(oreClass);
      const resolved = session.store.names.get().resolved;
      const oreName = (typeID: number) => resolved[nameKey("type", typeID)] ?? String(typeID);
      oreHeader.textContent = word(MAP_COLOR_MODES[mode].label, MAP_COLOR_MODES[mode].fallback);
      oreDescription.textContent = word(ORE_DESCRIPTIONS[oreClass], "");
      oreList.replaceChildren(...ORE_TYPE_IDS_BY_CLASS[oreClass].map((typeID) => {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.oreType = String(typeID);
        button.setAttribute("aria-pressed", String(typeID === selectedOre));
        button.textContent = oreName(typeID);
        // OreAvailabilityWidget.on_ore_type_selected: the setting, then the filter's OnSelectedOreTypeChanged
        button.onclick = () => { setSelectedOreType(oreClass, typeID); render(); void refresh(); };
        return button;
      }));
      oreSelected.textContent = oreName(selectedOre);
      // widget.py SectionSelectedOre: ItemIcon(typeID = the ore, 60 x 60); set_selected's icon.SetTypeID(ore)
      const oreIconUrl = typePictureUrl(selectedOre);
      if (oreIconUrl && oreIcon.dataset.typeId !== String(selectedOre)) { oreIcon.dataset.typeId = String(selectedOre); oreIcon.src = oreIconUrl; }
      // widget.py SectionSelectedOre.set_selected: get_volume_est_price(ore) or 999, as spPricePerm3 (isk = FmtISK)
      if (!orePrices.has(selectedOre) && !orePricesAsked.has(selectedOre)) {
        orePricesAsked.add(selectedOre);
        const ore = selectedOre;
        void oreVolumeEstPrice(ore).then((price) => { orePrices.set(ore, price); render(); }).catch(() => { orePrices.set(ore, null); render(); });
      }
      const estPrice = orePrices.get(selectedOre);
      const shownPrice = estPrice ? estPrice : 999;
      const isk = `${shownPrice.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ISK`;
      orePriceText.textContent = orePrices.has(selectedOre) ? plainText(word(ORE_PRICE_LABEL, `${isk} / m3`, { isk, secondaryColor: "" })) : "";
      // details.py SectionVariants: each variant (ORE_VARIANTS_BY_BASE_TYPE) and +5% x its place; SectionReprocessing:
      // each material of get_type_materials_by_id and spSectionReprocessingUnit (num = its quantity)
      const variants = ORE_VARIANTS_BY_BASE_TYPE[selectedOre] ?? [];
      session.flow.requestNames(variants.map((id) => ({ kind: "type" as const, id })));
      const variantsTitle = document.createElement("div"), variantsList = document.createElement("div");
      variantsTitle.className = "star-map-ore-section-title";
      variantsTitle.textContent = word(ORE_VARIANTS_LABEL, "Variants");
      variantsList.replaceChildren(...variants.map((id, i) => { const line = document.createElement("div"); line.className = "star-map-ore-line"; line.dataset.variantType = String(id); line.textContent = `${oreName(id)}  +${5 + i * 5}%`; return line; }));
      const materials = oreMaterials.get(selectedOre);
      if (materials === undefined && !oreMaterialsAsked.has(selectedOre)) {
        oreMaterialsAsked.add(selectedOre);
        void api.loadTypeMaterials([selectedOre]).then((got) => { oreMaterials.set(selectedOre, got[String(selectedOre)] ?? []); render(); }).catch(() => {});
      }
      session.flow.requestNames((materials ?? []).map(([id]) => ({ kind: "type" as const, id })));
      const materialsTitle = document.createElement("div"), materialsList = document.createElement("div");
      materialsTitle.className = "star-map-ore-section-title";
      materialsTitle.textContent = word(ORE_REPROCESSING_LABEL, "Reprocessing");
      materialsList.replaceChildren(...(materials ?? []).map(([id, num]) => { const line = document.createElement("div"); line.className = "star-map-ore-line"; line.dataset.materialType = String(id); line.textContent = `${oreName(id)}  ${word(ORE_REPROCESSING_UNIT, `${num} units`, { num })}`; return line; }));
      oreDetails.replaceChildren(
        oreSection("variants", "system_icons/variation", variantsTitle, variantsList),
        oreSection("reprocessing", "category_icons/resource_processing", materialsTitle, materialsList));
      const warning = oreWarning(selectedOre);
      oreWarningText.hidden = warning === null;
      oreWarningText.textContent = warning ? word(warning.label, warning.fallback) : "";
    }
    agency.hidden = mode !== "convoys";
    agency.textContent = word(AGENCY, "The Agency");
    status.textContent = state === "loading" ? "Loading…" : state === "empty" ? "No matching systems"
      : state === "error" ? word(NO_DATA, "No data available") : "";
    status.title = state === "error" ? error : "";
    renderPalette();
    map.setLocationHint(word(HERE, "You are here"));
    map.setJumpsHint((numJumps) => word(JUMPS_HINT, `${numJumps} jumps`, { numJumps }));
    map.setRecordsHint((count) => word(RECORDS_HINT, `${count} records found`, { count }));
    // each filter's GetSystemHint (BaseMapFilterScalar: the hintFunc its ConstructEntry carries)
    map.setSystemHint((systemID) => {
      const facts = map.systemFacts(systemID);
      if (!facts) return null;
      const row = facts.activity;
      // MapFilterFactionEmpire / MapFilterFaction: factionSovereignty with the holder's name (cfg.eveowners)
      if (mode === "empire" || mode === "factions") {
        const holder = mode === "factions" ? row?.count : facts.factionID;
        if (!holder) return null;
        const known = session.store.names.get().resolved[nameKey("owner", holder)];
        if (known === undefined) session.flow.requestNames([{ kind: "owner", id: holder }]);
        const name = known ?? `Unknown (${holder})`;
        return word(SOVEREIGNTY_HINT, name, { name });
      }
      // MapFilterRegion: regionNameEntry with the region's name
      if (mode === "region") return facts.regionName ? word(REGION_HINT, facts.regionName, { name: facts.regionName }) : null;
      // MapFilterSovStandings.GetSystemHint: the system's faction's name
      if (mode === "sovstandings") {
        if (!facts.factionID) return null;
        const known = session.store.names.get().resolved[nameKey("owner", facts.factionID)];
        if (known === undefined) session.flow.requestNames([{ kind: "owner", id: facts.factionID }]);
        return known ?? null;
      }
      // MapFilterOreAvailability.GetSystemHint: filterTooltipOreAvailability with the belts, where affected
      if (mode === "oreavail") return row ? word(ORE_AVAILABILITY_HINT, `${row.count} asteroid belts`, { num: row.count }) : null;
      // _MapFilterOreAvailabilityGroup.GetSystemHint: the parent's hint where it handles the system, then
      // OreProspectingArrayMapTooltip for a prospected ore (every system), else FoundInAnomaliesMapTooltip for an
      // anomaly system
      const oreClass = ORE_CLASS_OF_MODE[mode];
      if (oreClass) {
        const ore = selectedOreType(oreClass);
        const hint = row && row.count > 0 ? word(ORE_AVAILABILITY_HINT, `${row.count} asteroid belts`, { num: row.count }) : "";
        const addition = PROSPECTED_ORES.includes(ore) ? word(PROSPECTING_HINT, "Ore Prospecting Array")
          : row?.anomaly ? word(ANOMALIES_HINT, "Found in anomalies") : "";
        return [hint, addition].filter(Boolean).join("<br>") || null;
      }
      // MapFilterPIScanRange: scanHintDistance with the distance in light years
      if (mode === "piscan") return row?.value !== undefined ? word(SCAN_HINT, `${row.value.toFixed(1)} ly`, { range: row.value }) : null;
      // MapFilterBulwarkMiningSites.GetSystemHint: filterBulwarkMiningSiteHint with the count
      if (mode === "bulwarks") return row?.count ? word(BULWARK_HINT, `${row.count} sites`, { num: row.count }) : null;
      if (!row) return null;
      // MapFilterKills, MapFilterPodKills, MapFilterFactionKills and MapFilterJumps (_PrepareStandardColorData's hintFunc
      // with the count and the filter's hours)
      const history = HEATMAP_MODES[mode]?.history;
      const historyHint = HISTORY_HINTS[mode];
      if (history && historyHint) return word(historyHint.label, historyHint.fallback(row.count, history.hours), { count: row.count, hours: history.hours });
      // _MapFilterCostIndex: industryCostModifier with the value as a percentage
      if (HEATMAP_MODES[mode]?.costIndexActivity !== undefined) return word(COST_INDEX_HINT, `${(row.count * 100).toFixed(1)}%`, { index: row.count * 100 });
      // MapFilterStationCount StationsCount; MapFilterMyColonies planetsColoniesCount; MapFilterAvoidance advoidSystemOnList
      if (mode === "stationcount") return word(STATIONS_HINT, `${row.count} stations`, { count: row.count });
      if (mode === "colonies") return word(COLONIES_HINT, `${row.count} colonies`, { count: row.count });
      if (mode === "avoidance") return word(AVOIDANCE_HINT, "Avoided");
      // _MapFilterDevIndex: devIndxLevel with the index's name and the system's level
      const devIndex = DEV_INDEX_NAMES[mode];
      if (devIndex) {
        const indexName = word(devIndex.label, devIndex.fallback);
        return word(DEV_INDEX_HINT, `${indexName} ${row.count}`, { indexName, level: row.count });
      }
      // MapFilterDynamicBounty: BountyOutputHint with the output as a percentage (the row's count is that already)
      if (mode === "bounty") return word(BOUNTY_HINT, `${row.count}%`, { output: row.count });
      // MapFilterVisited: VisitedLastVisit with the visits and the last visit (a FILETIME, the template's datetime)
      if (mode === "visited") {
        const lastVisit = row.lastDateTime !== undefined ? Number(row.lastDateTime) : undefined;
        return word(VISITED_HINT, `Visited ${row.count} times`, { count: row.count, ...(lastVisit !== undefined ? { lastVisit } : {}) });
      }
      const ownerName = (id: number) => {
        const known = session.store.names.get().resolved[nameKey("owner", id)];
        if (known === undefined) session.flow.requestNames([{ kind: "owner", id }]);
        return known ?? `Unknown (${id})`;
      };
      // GetFWHint: militiaSystemStatus with the occupier's name and GetVictoryPointStateText (Vulnerable where the score
      // is at least the threshold, Contested where above nought, else Uncontested)
      if (mode === "militias" || /^militia\d+$/.test(mode)) {
        if (!row.owner) return null;
        const name = ownerName(row.owner);
        const status = row.threshold !== undefined && row.count >= row.threshold ? word(VULNERABLE, "Vulnerable")
          : row.count > 0 ? word(CONTESTED, "Contested") : word(UNCONTESTED, "Uncontested");
        return word(MILITIA_HINT, `${name} - ${status}`, { name, status });
      }
      // MapFilterSystemDesignations.HintFunc: ControlledByFaction with the faction's name, then the designation's name
      if (mode === "designations" && row.owner) {
        const factionName = ownerName(row.owner);
        const designation = row.designation ? DESIGNATION_WORDS[row.designation] : undefined;
        return word(CONTROLLED_HINT, factionName, { factionName }) + (designation ? "<br>" + word(designation.label, designation.fallback) : "");
      }
      // MapFilterInsurgencies hintFunc: systemAffectedByInsurgency, then the pirate faction's name (the max corruption or
      // suppression line is not drawn here: it needs each system's stage)
      // (then maxCorruption where the corruption stage is 5, else maxSuppression where the suppression stage is 5)
      if (mode === "insurgency" && row.owner) {
        const maxLine = row.stages?.corruption === 5 ? word(MAX_CORRUPTION, "Maximum corruption")
          : row.stages?.suppression === 5 ? word(MAX_SUPPRESSION, "Maximum suppression") : "";
        return [word(INSURGENCY_HINT, "Affected by insurgency"), ownerName(row.owner), maxLine].filter(Boolean).join("<br>");
      }
      // a station's or structure's name, uix.EditStationName(name, usename=1): the part after the last " - ", if any
      const placeName = (place: { locationID: number; structure?: boolean }) => {
        const kind = place.structure ? "structure" as const : "station" as const;
        const known = session.store.names.get().resolved[nameKey(kind, place.locationID)];
        if (known === undefined) session.flow.requestNames([{ kind, id: place.locationID }]);
        const name = known ?? String(place.locationID);
        const parts = name.split(" - ");
        return parts.length >= 2 ? parts[parts.length - 1]! : name;
      };
      // MapFilterMyAssets hintFunc: each station's StationNameWithItemCount (the short name, its item count), <br> apart
      if (mode === "assets" && row.places?.length) {
        return row.places.map((place) => { const shortStationName = placeName(place); return word(ASSETS_HINT, `${shortStationName} (${place.count ?? 0})`, { shortStationName, numItems: place.count ?? 0 }); }).join("<br>");
      }
      // MapFilterJumpClones hintFunc: each clone's "name - short location name", <br> apart
      // (JumpClone.name: its own, else default_name, DefaultCloneName with random.Random(clone_id)'s four-character identity)
      if (mode === "jumpclones" && row.places?.length) return row.places.map((place) => {
        const identity = place.cloneID !== undefined ? defaultCloneIdentity(place.cloneID) : "";
        const name = place.name || word(DEFAULT_CLONE_NAME, `Clone ${identity}`, { identity });
        return `${name} - ${placeName(place)}`;
      }).join("<br>");
      if (mode === "corpmembers" && row.corporationMemberIDs?.length) {
        return row.count > 10
          ? word(CORP_MEMBER_COUNT_HINT, `${row.count} corporation members`, { count: row.count })
          : row.corporationMemberIDs.map(ownerName).join("<br>");
      }
      // MapFilterMyAgents hintFunc: each agent's agentCaptionDetails (its division's name, its name, its level), <br> apart
      if (mode === "agents" && row.agents?.length) return row.agents.map((agent) => {
        const known = session.store.names.get().resolved[nameKey("agent", agent.agentID)];
        if (known === undefined) session.flow.requestNames([{ kind: "agent", id: agent.agentID }]);
        const divisionName = agent.divisionNameID === null ? "" : word(`#${agent.divisionNameID}`, "");
        if (agent.divisionNameID !== null) session.flow.requestWords([`#${agent.divisionNameID}`]);
        const agentName = known ?? String(agent.agentID);
        return word(AGENT_HINT, `${divisionName} - ${agentName} (L${agent.level})`, { divisionName, agentName, level: agent.level });
      }).join("<br>");
      // _MapFilterCorpAssets and MapFilterCorpOffices hintFunc: the stations' cfg.evelocations names, <br> apart
      if (CORP_ASSET_HINT_MODES.has(mode) && row.places?.length) return row.places.map((place) => {
        const kind = place.structure ? "structure" as const : "station" as const;
        const known = session.store.names.get().resolved[nameKey(kind, place.locationID)];
        if (known === undefined) session.flow.requestNames([{ kind, id: place.locationID }]);
        return known ?? String(place.locationID);
      }).join("<br>");
      // MapFilterInsurgencyCorruption / Suppression hintFunc: systemAffectedByInsurgency, the faction's name, stageLabel
      if ((mode === "corruption" || mode === "suppression") && row.owner) {
        const stage = mode === "corruption" ? row.stages?.corruption : row.stages?.suppression;
        return [word(INSURGENCY_HINT, "Affected by insurgency"), ownerName(row.owner), word(STAGE_LABEL, `Stage ${stage ?? 0}`, { stage: stage ?? 0 })].join("<br>");
      }
      // MapFilterInterference hintFunc: interference with GetInterferenceBandLabel of the placeholder value (100 High,
      // 50 Medium, 1 Low, else None: solarsystemInterference INTERFERENCE_BAND_LABEL_NAMES)
      if (mode === "interference") {
        const band = row.count === 100 ? INTERFERENCE_BAND_WORDS.H : row.count === 50 ? INTERFERENCE_BAND_WORDS.M : row.count === 1 ? INTERFERENCE_BAND_WORDS.L : INTERFERENCE_BAND_WORDS.N;
        const interference = word(band.label, band.fallback);
        return word(INTERFERENCE_HINT, `Interference: ${interference}`, { interference });
      }
      // _MapFilterSovChanges hintFunc: the system's GetSovChangeList comments <br> apart, each sovereigntySovGained with
      // {owner} or sovereigntySovLost with {oldOwner} (the owner's name; natively a showinfo link)
      if ((mode === "sovchange" || mode === "sovgain" || mode === "sovloss") && row.sovChanges?.length) return row.sovChanges.map((change) => {
        const known = session.store.names.get().resolved[nameKey("owner", change.ownerID)];
        if (known === undefined) session.flow.requestNames([{ kind: "owner", id: change.ownerID }]);
        const name = known ?? String(change.ownerID);
        return change.gained ? word(SOV_GAINED_HINT, `Gained by ${name}`, { owner: name, oldOwner: "" })
          : word(SOV_LOST_HINT, `Lost by ${name}`, { owner: "", oldOwner: name });
      }).join("<br>");
      // MapFilterVulnerableSkyhooks.GetHintAffected: each upcoming window, <br> apart, as FmtTime of the time to its start
      // (DateTimeShort3Elements, hours:minutes:seconds two digits each) or, once it has begun, TheftStates/Vulnerable,
      // then " - " and its planet's name; the lines in TheftVulnerableSkyhooksSolarsystemTooltip's {details}
      if (mode === "skyhooks" && row.skyhooks?.length) {
        const two = (n: number) => String(n).padStart(2, "0");
        const details = row.skyhooks.map((skyhook) => {
          const left = skyhook.start - Date.now();
          const seconds = Math.floor(left / 1000);
          const time = left > 0 ? word(TIME_SHORT_3, `${two(Math.floor(seconds / 3600))}:${two(Math.floor((seconds % 3600) / 60))}:${two(seconds % 60)}`,
            { value1: two(Math.floor(seconds / 3600)), value2: two(Math.floor((seconds % 3600) / 60)), value3: two(seconds % 60) })
            : word(SKYHOOK_VULNERABLE, "Vulnerable");
          const known = skyhook.planetID === null ? "" : session.store.names.get().resolved[nameKey("planet", skyhook.planetID)];
          if (skyhook.planetID !== null && known === undefined) session.flow.requestNames([{ kind: "planet", id: skyhook.planetID }]);
          return `${time} - ${known ?? String(skyhook.planetID)}`;
        }).join("<br>");
        return word(SKYHOOK_HINT, details, { details });
      }
      // MapFilterRoamingWeather: roamingWeather
      if (mode === "storms") return word(STORM_HINT, "Metaliminal storm");
      // MapFilterIncursion.GetColorAndHintForIncursionSystem: the distribution's name (GetByMessageID(templateNameID)) on its
      // own line where there is one, then incursionStageing for a staging system, else incursionPraticipant
      // GetColorAndHintForIncursionSystemGm: the distribution's name on its own line, then the client's own English
      // word for the scene type (Staging, Vanguard, Assault, HeadQuarters, Incursion Spread, Incursion Final Encounter)
      // BaseMapFilter.GetHintAffected: the system's number of sites
      if (mode === "icebeltsgm" || mode === "oreanomaliesgm" || mode === "anomaliesgm" || mode === "signaturesgm") return String(row.count);
      if (mode === "incursiongm") {
        if (row.nameID !== undefined) session.flow.requestWords([`#${row.nameID}`]);
        const distributionName = row.nameID === undefined ? "" : word(`#${row.nameID}`, "");
        const kind = row.sceneType === undefined ? "" : incursionGmEntry(row.sceneType)?.word ?? "";
        return distributionName ? `${distributionName}<br>${kind}` : kind;
      }
      if (mode === "incursion") {
        if (row.nameID !== undefined) session.flow.requestWords([`#${row.nameID}`]);
        const distributionName = row.nameID === undefined ? "" : word(`#${row.nameID}`, "");
        const kind = row.staging ? word(INCURSION_STAGING_HINT, "Staging system") : word(INCURSION_PARTICIPANT_HINT, "Participating system");
        return distributionName ? `${distributionName}<br>${kind}` : kind;
      }
      // HintDungeons: each report's DungeonDedLegendHint (its name, DungeonDedDifficulty where it has a difficulty), <br> apart
      if ((mode === "dungeons" || mode === "dungeonagents") && row.dungeons?.length) return row.dungeons.map((report) => {
        const dedName = report.difficulty ? word(DED_DIFFICULTY, `DED ${report.difficulty}`, { count: report.difficulty }) : "";
        return word(DED_HINT, [report.name, dedName].filter(Boolean).join(" "), { dungeonName: report.name, dedName });
      }).join("<br>");
      // MapFilterCynosuralFields: both kinds the total, else the module fields' count, else the generator's
      if (mode === "cynos") {
        const modules = row.value ?? 0, structures = row.count - modules;
        if (modules > 0 && structures > 0) return word(CYNO_BOTH_HINT, `${row.count} cynosural fields and generators`, { count: row.count });
        if (modules > 0) return word(CYNO_FIELDS_HINT, `${modules} cynosural fields`, { count: modules });
        return word(CYNO_GENERATOR_HINT, `${structures} cynosural generators`, { count: structures });
      }
      return null;
    });
    map.setActivityHints(row => {
      if (mode === "phased") return word(PHASED_HINT, "Phased Field");
      if (mode === "convoys") return word(CONVOY_HINT, `${row.count} active Vanguard Nemesis convoys`, { amount: row.count });
      if (row.dungeonNameIDs?.length) return row.dungeonNameIDs.map(id => word(`#${id}`, `#${id}`)).join("\n");
      return word(ORE_HINT, `${row.count} ore anomalies`, { num: row.count });
    }, count => mode === "ore" ? word(ORE_CLUSTER_HINT, `${count} sites detected`, { num: count })
      : word(FILTER_CLUSTER_HINT, word(MAP_COLOR_MODES[mode].label, MAP_COLOR_MODES[mode].fallback), { num: count }));
  }
  async function refresh(reason: "filter" | "arrival" | "checkpoint" = "filter"): Promise<void> {
    clearTimeout(refreshTimer);
    const selected = mode;
    const serial = ++request;
    if (reason !== "checkpoint") {
      error = "";
      if (reason === "filter") map.setColorMode(selected);
      state = STATIC_MAP_COLOR_MODES.has(selected) ? "idle" : "loading";
      render();
    }
    if (selected === "empire" || selected === "security" || selected === "region" || selected === "starcolor") return;
    try {
      const { systems, homeSystemID } = await session.flow.starMapActivity(selected);
      if (serial !== request) return;
      if (selected === "phased") {
        const next = systems.map(row => row.systemID).sort((a, b) => a - b).join(",");
        if (reason !== "checkpoint" || next !== phasedSystems) map.setColorMode(selected, systems, homeSystemID);
        phasedSystems = next;
      } else {
        map.setColorMode(selected, systems, homeSystemID);
      }
      const heatmap = HEATMAP_MODES[selected];
      heatData = heatmap ? heatmapRows(systems, heatmap, readFilterSettings()[selected] ?? {}) : null;
      heatRange = heatData;
      // the visited legend is the gradient alone, with its frequency label
      if (SCALAR_MAP_COLOR_MODES.has(selected)) heatRange = null;
      state = systems.length ? "idle" : "empty";
      error = "";
    } catch (cause) {
      // An unavailable refresh leaves the last checkpoint's pins in place.
      if (serial !== request || reason === "checkpoint") return;
      state = "error";
      error = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (serial === request && selected === "phased") {
        refreshTimer = setTimeout(() => void refresh("checkpoint"), PHASED_REFRESH_MS);
      }
    }
    render();
  }
  function setMode(next: StarMapColorMode, focus = false, securityLevel: SecurityLevel["id"] = "all_sec") {
    // Ordinary selections start with all systems. A map link can request a specific range.
    if (next === "security") map.securityLevel = securityLevel;
    mode = next;
    unavailableFilter = null;
    select.value = next;
    if (focus) select.focus();
    void refresh();
  }
  select.onchange = () => setMode(select.value as StarMapColorMode);
  const pilotSystem = () => sessionPlace(session.store.flight.get().status, session.store.station.get().online).solarSystemID;
  let current = pilotSystem();
  let corporationID = session.store.station.get().online?.corporationID;
  map.setPilotSystem(current);
  const onLocation = () => {
    const next = pilotSystem();
    const nextCorporation = session.store.station.get().online?.corporationID;
    const corporationChanged = corporationID !== nextCorporation;
    corporationID = nextCorporation;
    if (current === next && !(corporationChanged && mode === "corpmembers")) return;
    current = next;
    map.setPilotSystem(current);
    if (corporationChanged && mode === "corpmembers") {
      map.setColorMode(mode, [], null);
      heatRange = heatData = null;
      state = "loading";
      render();
    }
    ++request;
    clearTimeout(refreshTimer);
    // MapViewFiltered.OnSessionChanged waits a half second before reading the destination's filters.
    if (!STATIC_MAP_COLOR_MODES.has(mode)) refreshTimer = setTimeout(() => void refresh("arrival"), 500);
  };
  const stopFlight = session.store.flight.subscribe(onLocation);
  const stopStation = session.store.station.subscribe(onLocation);
  const stopWords = session.store.words.subscribe(render);
  session.flow.requestWords([ORE_PARENT_HEADER, ORE_PARENT_DESCRIPTION, ORE_MINING_JOB_CTA, ORE_MINING_JOB_LABEL, ORE_MINING_LEDGER_CTA,
    ORE_MINING_LEDGER_LABEL, "UI/Map/MapPallet/cbOreAvailabilityLowEnd", "UI/Map/MapPallet/cbOreAvailabilityMidRange",
    "UI/Map/MapPallet/cbOreAvailabilityHighEnd", ORE_PRICE_LABEL, ORE_VARIANTS_LABEL, ORE_REPROCESSING_LABEL, ORE_REPROCESSING_UNIT, INTERFERENCE_HINT, STORM_HINT, INCURSION_STAGING_HINT, INCURSION_PARTICIPANT_HINT, DED_HINT, DED_DIFFICULTY,
    ...Object.values(INTERFERENCE_BAND_WORDS).map((band) => band.label), STAGE_LABEL, MAX_CORRUPTION, MAX_SUPPRESSION, AGENT_HINT, ASSETS_HINT, DEFAULT_CLONE_NAME, MILITIA_HINT, VULNERABLE, CONTESTED, UNCONTESTED, CONTROLLED_HINT, INSURGENCY_HINT, JUMPS_HINT, RECORDS_HINT, VISITED_HINT, CYNO_BOTH_HINT, CYNO_FIELDS_HINT, CYNO_GENERATOR_HINT, SOVEREIGNTY_HINT, REGION_HINT, ORE_AVAILABILITY_HINT, PROSPECTING_HINT, ANOMALIES_HINT, SCAN_HINT, BULWARK_HINT,
    ...new Set(Object.values(HISTORY_HINTS).map((hint) => hint!.label)), COST_INDEX_HINT, STATIONS_HINT, COLONIES_HINT, AVOIDANCE_HINT, DEV_INDEX_HINT, BOUNTY_HINT,
    ...Object.values(DEV_INDEX_NAMES).map((name) => name!.label)]);
  const stopNames = session.store.names.subscribe(render);
  session.flow.requestNames(Object.values(ORE_TYPE_IDS_BY_CLASS).flat().map((id) => ({ kind: "type" as const, id })));
  session.flow.requestWords([...Object.values(ORE_DESCRIPTIONS), ...ORE_WARNINGS, "UI/Map/MapPallet/legendLabelOreAnomalies"]);
  // every entry legend's labels and captions, and the owners it names
  const legendItems = Object.values(ENTRY_LEGENDS).flatMap((items) => items ?? []);
  session.flow.requestWords([...new Set([...legendItems.flatMap((item) => [item.label, item.then?.label ?? ""]),
    ...Object.values(ENTRY_LEGEND_CAPTIONS).map((caption) => caption?.label ?? "")].filter(Boolean))]);
  session.flow.requestNames([...new Set(legendItems.flatMap((item) => item.owner ? [item.owner] : []))].map((id) => ({ kind: "owner" as const, id })));
  session.flow.requestWords([MAX_FAVORITES, REMOVE_FAVORITE, ADD_FAVORITE, SOV_GAINED_HINT, SOV_LOST_HINT, SKYHOOK_HINT, SKYHOOK_VULNERABLE, TIME_SHORT_3, CORP_MEMBER_COUNT_HINT]);
  session.flow.requestWords([FILTER_SETTINGS_HEADER, FILTER_SETTINGS_RANGE, FILTER_SETTINGS_COLOR_RANGE, FILTER_SETTINGS_SCALING, FILTER_SETTINGS_SIZE,
    FILTER_SETTINGS_CANCEL, FILTER_SETTINGS_APPLY, ...HEATMAP_COLOR_RANGES.map((each) => each.name), ...HEATMAP_SCALINGS.map((each) => each.label)]);
  session.flow.requestWords([SECURITY_PANEL_HEADER, SECURITY_PANEL_DESCRIPTION, SECURITY_RANGE_UNCLASSIFIED, SECURITY_RANGE_MAX_TO_MIN, SECURITY_STARTER_HUB,
    ...SECURITY_LEVELS.flatMap((level) => [level.title, ...(level.description ? [level.description] : [])])]);
  session.flow.requestWords([LABEL, MINING, NPC, PROJECTED, PRECISE, ORE_HINT, ORE_CLUSTER_HINT, FILTER_CLUSTER_HINT, PHASED_HINT, CONVOY_HINT, NO_DATA, AGENCY, HERE,
    ...options.map(({ definition }) => definition.label), ...Object.values(MAP_CATEGORY_LABELS), SECURITY_LEGEND, AVOIDED, NOT_AVOIDED, VISITED_FREQUENCY]);
  function dispose() {
    ++request;
    clearTimeout(refreshTimer);
    stopFlight();
    stopWords();
    stopNames();
    stopStation();
    controls.remove();
    palette.remove();
  }
  return { setMode, dispose };
}
