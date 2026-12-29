<script lang="ts">
  // Industry page (goal R15): the player's blueprints with their efficiencies
  // and runs, the jobs they have running or waiting to collect, and the
  // facilities their region offers — everything BY NAME.
  //
  // A pure reader of the store's industry slice. Every call lives on the BFF
  // and in app/flow.ts; every identifier is translated to a name in
  // bridge/industry.ts before it reaches this file. Nothing here shows an
  // activityID, a status code, a blueprint typeID or a facilityID (R7d), and
  // nothing here computes a job outcome — the status a job shows, including
  // whether it is ready, is the one the SERVER returned.
  import { getContext, onDestroy, onMount, untrack } from "svelte";
  import { securityStatusColor, shownSecurity } from "../bridge/systemSecurity.ts";
  import { filetimeToUnixMs } from "../bridge/activity.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { noticeBoard } from "./notices.ts";
  import LabelText from "./LabelText.svelte";
  import { installTarget } from "../app/industryInstallTarget.ts";
  import { industryBlueprintTarget } from "./industryBlueprintTarget.ts";
  import { INDUSTRY_ACTIVITY_POINTERS, INDUSTRY_LOCATION_POINTERS, INDUSTRY_TAB_POINTERS } from "../play/uiPointer.ts";
  import {
    ACTIVITY_LABELS,
    ACTIVITY_ORDER,
    CLIENT_ACTIVITY_ORDER,
    STATUS_LABELS,
    activityIsFor,
    formatDuration,
    inventionChoices,
    isActiveJob,
    jobAsChosen,
    jobCannotBeAsked,
    matchesIndustryFilter,
    MOST_COPIES_A_JOB,
    mostRunsToAsk,
    previewMaterials,
    previewTimeSeconds,
    jobFeeParts,
    materialsToUse,
    type IndustryJobFee,
    recipeFor,
    researchStanding,
    secondsUntil,
    activityIDOf,
    canSeeCorporationBlueprints,
    hangarDivisionOf,
    inventoryLocationKey,
  } from "../bridge/industry.ts";
  import { canReceiveCorporationWealth } from "../bridge/corporationWealth.ts";
  import { BridgeCallError } from "../bridge/callMethod.ts";
  import { decryptorEffectWords, type DecryptorTerms } from "../bridge/industryInvention.ts";
  import { placeHasNow } from "../bridge/industryMaterials.ts";
  import { errorWords, isSessionLost } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow } from "../app/flow.ts";
  import type { IndustryJobRequest, IndustryPreviewResult } from "../app/api.ts";
  import type {
    IndustryActivity,
    IndustryBlueprintRow,
    IndustryJobRow,
    IndustryJobStatus,
  } from "../store/types.ts";
  import { nameKey, resolvedName } from "../store/names.ts";
  import { playUiEvent } from "../play/uiAudio.ts";
  // R27 — the shared item icon: one cached picture per thing, falling back
  // to a name-derived tile whenever the icon cache has no entry (or no cache).
  import { formatIsk } from "./isk.ts";
  import TypeIcon from "./TypeIcon.svelte";
  import ShipInfoPreview from "./ShipInfoPreview.svelte";
  import BlueprintIcon from "./BlueprintIcon.svelte";
  import PlaceRouteMenu from "./PlaceRouteMenu.svelte";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import type { BookmarkPlace } from "../bridge/locationsList.ts";
  import { isStation } from "../bridge/placeChanges.ts";
  import BookmarkWindow from "./BookmarkWindow.svelte";
  import HomeStationPanel from "./HomeStationPanel.svelte";
  import { changeQuickbar } from "./marketQuickbar.ts";
  import { addType } from "../bridge/marketQuickbar.ts";
  import { showInfo } from "./showInfo.ts";
  import { buyMarketType, showMarketDetails } from "./marketDetails.ts";
  import { findInPersonalAssets } from "./assetsSearch.ts";
  import { findInContracts } from "./contractsSearch.ts";
  import { assetSearchTextForType } from "../bridge/assetSearch.ts";
  import { ROLE_GML, ROLE_WORLDMOD, sessionHasRole } from "../bridge/gmWrites.ts";
  import { celestialRouteEntries, isPlayerItemID, isWaypointPlace } from "../nav/waypoints.ts";
  import IndustryResearch from "./IndustryResearch.svelte";
  import RequiredSkillRow from "./RequiredSkillRow.svelte";
  import SkillRowMenu from "./SkillRowMenu.svelte";
  import { skillMenuEntries, type SkillMenuEntry } from "../bridge/skillMenu.ts";
  import { portal } from "./portal.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import { CLONE_GRADE_ALPHA } from "../bridge/cloneGrade.ts";
  import { techLevelIcon } from "../play/techLevelIcon.ts";
  import { INDUSTRY_SUMMARY_SKILLS, type IndustryJobsSummary, type IndustrySummaryKind } from "../app/flow.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import { DRAG_MIME, decodeDrag, carriesOurPayload, encodeDrag, samePlace } from "./dragDrop.ts";
  import type { InventoryPlace } from "../store/types.ts";
  import { startItemLinksDrag, startLinkDrag } from "./linkFollowers.ts";
  import type { FacilityPlace } from "../bridge/industryMonitor.ts";
  import { LINK_DRAG_TYPE } from "../bridge/skillPlanLink.ts";

  // onBrowserCollapse: the play window's side of industryWnd.CollapseBrowser / ExpandBrowser - the window to FIXED_HEIGHT
  // 550 and its height locked, or back to industryWndExpandedHeight.
  let { store, flow, showAgents, onBrowserCollapse, onCreateContract, onOpenInventory }: { store: ClientStore; flow: AppFlow; showAgents?: () => void; onBrowserCollapse?: (collapsed: boolean) => void;
    /** Open the station's item hangar (Inventory.OpenOrShow of the hangar's invID). */
    onOpenInventory?: (() => void) | undefined;
    /** Open the create contract window on these items (menusvc QuickContract), as the hangar's item menu does. */
    onCreateContract?: ((items: readonly { readonly itemID: number; readonly stationID: number }[]) => void) | null } = $props();

  // svelte-ignore state_referenced_locally
  const industry = store.industry;
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // svelte-ignore state_referenced_locally
  const names = store.names;
  // svelte-ignore state_referenced_locally
  const station = store.station;
  const flight = $derived(store.flight);
  const identity = $derived(store.session);
  const installRequest = installTarget.pending;
  const blueprintPreviewRequest = $derived(flow.industryBlueprintPreview);
  type BlueprintDraft = Omit<IndustryBlueprintRow, "itemID" | "locationID" | "solarSystemID"> & {
    readonly itemID: number | null;
    readonly offeredInTrade?: boolean;
    readonly abstractManufacturingMaxRuns?: number | null;
  };

  /**
   * The owner of the Blueprints and Jobs browsers (UpdateOwnerCombo in both, one setting IndustryBlueprintBrowserOwner:
   * OWNER_ME 1, OWNER_CORP 2): UI/Industry/OwnedByMe, and UI/Industry/OwnedByCorp where blueprintSvc.CanSeeCorpBlueprints
   * allows it. The corporation's rows are read when the choice is the corporation, and again as the pilot's own are.
   */
  const ownerKey = $derived(`companion.user.${$identity.accountID ?? 0}.IndustryBlueprintBrowserOwner`);
  let ownerChosen = $state<1 | 2>(1);
  $effect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem(ownerKey); } catch { /* default */ }
    ownerChosen = saved === "2" ? 2 : 1;
  });
  const corporationOffered = $derived(canSeeCorporationBlueprints($station.online?.corporationID, $station.online?.corpRole));
  const corporationShown = $derived(ownerChosen === 2 && corporationOffered);
  function chooseOwner(event: Event): void {
    ownerChosen = (event.currentTarget as HTMLSelectElement).value === "2" ? 2 : 1;
    try { localStorage.setItem(ownerKey, String(ownerChosen)); } catch { /* kept for the window */ }
  }
  $effect(() => {
    if (!retail || !$industry.loaded || !corporationShown) return;
    if (untrack(() => $industry.corporation?.ownerID === $station.online?.corporationID)) return;
    void flow.loadCorporationIndustry(untrack(() => jobStatus === "history")).catch(() => {});
  });
  // browserJobs.py UpdateScroll: the corporation's finished jobs are asked for with History chosen, and not before
  $effect(() => {
    if (!corporationShown || jobStatus !== "history") return;
    const corporation = $industry.corporation;
    if (!corporation || corporation.finishedRead || corporation.jobsError !== null) return;
    void flow.loadCorporationIndustry(true).catch(() => {});
  });
  const corporationRows = $derived($industry.corporation ?? null);
  /** The chosen owner's rows, which the browsers list, and everybody's, which the view looks its blueprint and job up in. */
  const ownerBlueprints = $derived(corporationShown ? corporationRows?.blueprints ?? [] : $industry.blueprints);
  const ownerJobs = $derived(corporationShown ? corporationRows?.jobs ?? [] : $industry.jobs);
  const knownBlueprints = $derived(corporationRows ? [...$industry.blueprints, ...corporationRows.blueprints] : $industry.blueprints);
  const knownJobs = $derived(corporationRows ? [...$industry.jobs, ...corporationRows.jobs] : $industry.jobs);
  /** svc.corp GetHangarDivisionNameFromFlagID: the corporation's own name for a hangar division's flag; "" for another flag. */
  function divisionName(flagID: number | undefined): string {
    const division = hangarDivisionOf(flagID);
    return division === null ? "" : corporationRows?.divisionNames[division - 1] || `Division ${division}`;
  }

  let busy = $state(false);
  let initialLoadFinished = $state(false);
  let error = $state("");
  /** Ticks once a second so job countdowns stay live without a server poll. */
  let nowMs = $state(Date.now());

  function typeName(typeID: number): string {
    return resolvedName($names.resolved, "type", typeID);
  }

  /** A facility's name. An NPC facility's id IS its station id, so the shared
   * station name cache answers it; a structure the cache does not know reads
   * as "an unnamed facility" rather than falling back to its number —
   * `resolvedName` is the R7d helper that never returns a raw ID. */
  function facilityName(facilityID: number): string {
    return resolvedName($names.resolved, "station", facilityID, "An unnamed facility");
  }
  /** The heading a job's or blueprint's row menu gives its facility (jobEntry.py 197, blueprintEntry.py 183). */
  const FACILITY_HEADING = { label: "UI/Industry/Facility", own: "Facility" } as const;

  function systemName(solarSystemID: number): string {
    return resolvedName($names.resolved, "system", solarSystemID, "an unknown system");
  }

  /** What a blueprint makes, from its static recipe. */
  function productName(blueprintTypeID: number): string | null {
    const definition = $industry.definitions[blueprintTypeID];
    if (!definition) {
      return null;
    }
    if (definition.productName) {
      return definition.productName;
    }
    return definition.productTypeID ? typeName(definition.productTypeID) : null;
  }

  /**
   * The kinds of work a blueprint can be put to, as names the player can read: those its type has a recipe for
   * that are for the blueprint as it is, an original or a copy (activityIsFor).
   */
  /** GetIconByType's blueprint style: a reaction formula's (its definition reacts), else a copy's or an original's. */
  function blueprintStyle(typeID: number, original: boolean, activity?: string | null): "original" | "copy" | "reaction" {
    if (activity === "reaction" || $industry.definitions[typeID]?.recipes.some((recipe) => recipe.activity === "reaction")) return "reaction";
    return original ? "original" : "copy";
  }
  function blueprintActivities(blueprint: BlueprintDraft): readonly IndustryActivity[] {
    const definition = $industry.definitions[blueprint.typeID];
    return definition
      ? definition.recipes.map((recipe) => recipe.activity).filter((activity) => activityIsFor(activity, blueprint.original))
      : [];
  }

  /** The most runs a copy of a blueprint can be licensed for: its type's own limit, and one where it has none. */
  function mostLicensedRuns(blueprint: BlueprintDraft): number {
    return Math.max(1, $industry.definitions[blueprint.typeID]?.maxProductionLimit ?? 1);
  }

  /**
   * A blueprint's runs, in words. An ORIGINAL never runs out, so showing it a
   * run count would be actively misleading — the server's `runs` field is only
   * meaningful for a copy.
   */
  function runsText(blueprint: IndustryBlueprintRow): string {
    return blueprint.original ? "Unlimited (original)" : `${blueprint.runs} left`;
  }

  /**
   * A job's status as the window shows it: one the server still calls running whose end date has passed is ready, as
   * the client's industry service marks it each second (industrySvc.py _PollJobCompletionThreaded, 182 to 186: an
   * installed job whose endDate is before now, STATUS_READY). It stood at "Any moment now" with "Stop this job…"
   * until the window was read again.
   */
  function shownStatus(job: IndustryJobRow): IndustryJobStatus {
    if (job.status !== "running") return job.status;
    const remaining = secondsUntil(job.endDate, nowMs);
    return remaining !== null && remaining < 0 ? "ready" : job.status;
  }

  /** How long a running job has to go, or why it has no countdown. */
  /**
   * mixins.GetJobTimeLeftLabel (444 to 456) through FormatTimeInterval (localization/formatters/timeIntervalFormatters.py
   * 123 to 141): the time left - an installed job's end less now, a ready job's nought (a paused job's end less its pause
   * date; the page has no pause date, so the end less now) - as days, hours, minutes and seconds; the parts before the
   * first non-zero one in #AA999999, the rest in #AAFFFFFF (all bright when every part is nought); TimeIntervalWithDays
   * where the days are not nought, else TimeInterval. Markup, for LabelText.
   */
  const TIME_INTERVAL = "/Carbon/UI/Common/DateTimeQuantity/TimeInterval";
  const TIME_INTERVAL_DAYS = "/Carbon/UI/Common/DateTimeQuantity/TimeIntervalWithDays";
  function jobTimeMarkup(job: IndustryJobRow): string {
    const st = shownStatus(job);
    if (st !== "ready" && st !== "running" && st !== "paused") return "-";
    return intervalMarkup(st === "ready" ? 0 : Math.max(0, Math.floor(secondsUntil(job.endDate, nowMs) ?? 0)));
  }
  function intervalMarkup(seconds: number): string {
    const left = Math.max(0, Math.floor(seconds));
    const parts = [Math.floor(left / 86400), Math.floor(left / 3600) % 24, Math.floor(left / 60) % 60, left % 60];
    const first = parts.findIndex((part) => part !== 0);
    const color = (i: number) => (first < 0 || i >= first ? "#AAFFFFFF" : "#AA999999");
    const args = { days: parts[0]!, hours: parts[1]!, minutes: parts[2]!, seconds: parts[3]!, colorDays: color(0), colorHours: color(1), colorMinutes: color(2), colorSeconds: color(3) };
    const pad = (n: number) => String(n).padStart(2, "0");
    const own = `${first === 0 ? `${parts[0]}D ` : ""}${pad(parts[1]!)}:${pad(parts[2]!)}:${pad(parts[3]!)}`;
    const template = $words.templates[first === 0 ? TIME_INTERVAL_DAYS : TIME_INTERVAL];
    return typeof template === "string" ? formatTemplate(template, args, { nameOf: () => "" }) : own;
  }
  function jobTimeText(job: IndustryJobRow): string {
    if (shownStatus(job) === "ready") {
      return "Finished — collect it";
    }
    if (!isActiveJob(job.status)) {
      return "—";
    }
    const remaining = secondsUntil(job.endDate, nowMs);
    if (remaining === null) {
      return "Unknown";
    }
    // A job past its end date that the server still calls "running" is simply
    // waiting to be re-read; say so rather than showing a negative countdown.
    return remaining <= 0 ? "Any moment now" : formatDuration(remaining);
  }

  const activeJobs = $derived.by(() => $industry.jobs.filter((job) => isActiveJob(job.status)));
  const finishedJobs = $derived.by(() =>
    $industry.jobs.filter((job) => !isActiveJob(job.status)),
  );

  /** Job slots in use, by activity name — only the activities actually used. */
  const slotRows = $derived.by(() =>
    ACTIVITY_ORDER.map((activity) => ({
      activity,
      used: $industry.slotsUsed[activity] ?? 0,
    })).filter((row) => row.used > 0),
  );

  /** Facilities that are online and will host at least one activity. */
  const usableFacilities = $derived.by(() =>
    $industry.facilities.filter((facility) => facility.activities.length > 0),
  );

  function taxText(tax: number | null): string {
    if (tax === null) {
      return "Unknown";
    }
    // The server speaks in fractions; players read percentages.
    const percent = tax * 100;
    return `${Number.isInteger(percent) ? percent : percent.toFixed(2)}%`;
  }

  async function run(action: () => Promise<void>): Promise<void> {
    if (busy) {
      return;
    }
    busy = true;
    error = "";
    try {
      await action();
    } catch (cause) {
      if (isSessionLost(cause)) {
        error = "The live session ended (idle timeout or another client took over).";
      } else {
        error =
          panelErrorWords(cause);
      }
    } finally {
      busy = false;
    }
  }

  // --- Starting a job ------------------------------------------------------
  // A three-step flow, because installing SPENDS things: pick a blueprint ->
  // choose the work, where, and how many runs -> see what it will take and
  // confirm. The BFF refuses an install without an explicit confirmation flag
  // too, so neither a stray click nor a stray request can spend anything.
  //
  // As the game's own client makes a job the moment a blueprint is chosen, at
  // the blueprint's own facility, and shows what it will take at once
  // (industryWnd.py 131 to 160): the pick chooses the work and the place for
  // the pilot and asks what the job will take straight away, where it can. The
  // pilot goes back to change any of them, and nothing is spent before the yes.

  /** The blueprint the player is setting a job up for, or null. */
  let startingBlueprint = $state<BlueprintDraft | null>(null);
  const typePreview = $derived(startingBlueprint?.itemID === null || startingBlueprint?.offeredInTrade === true);
  let chosenActivity = $state<IndustryActivity | null>(null);
  let chosenFacilityID = $state<number | null>(null);
  let chosenRuns = $state(1);
  // ContainerME/TE edits the draft's efficiency. The original blueprint stays the source for ConnectJob and InstallJob.
  const EFFICIENCIES = [
    { key: "materialEfficiency", icon: "me", label: "MaterialEfficiency", own: "Material Efficiency", min: -80, max: 10 },
    { key: "timeEfficiency", icon: "te", label: "TimeEfficiency", own: "Time Efficiency", min: -120, max: 20 },
  ] as const;
  type EfficiencyField = typeof EFFICIENCIES[number]["key"];
  let efficiencyPreview = $state<Partial<Record<EfficiencyField, number>>>({});
  const efficiencyOpen = $derived(EFFICIENCIES.some(({ key }) => efficiencyPreview[key] !== undefined));
  const effectiveME = $derived(efficiencyPreview.materialEfficiency ?? startingBlueprint?.materialEfficiency ?? 0);
  const effectiveTE = $derived(efficiencyPreview.timeEfficiency ?? startingBlueprint?.timeEfficiency ?? 0);
  const materialPreview = $derived(startingBlueprint !== null && effectiveME !== startingBlueprint.materialEfficiency);
  const timePreview = $derived(startingBlueprint !== null && effectiveTE !== startingBlueprint.timeEfficiency);
  function closeEfficiencyPreview(key: EfficiencyField): void {
    delete efficiencyPreview[key];
  }
  function focusEfficiencyEditor(input: HTMLInputElement): void {
    input.focus();
    input.select();
  }
  /**
   * A copy job only: the runs each copy is licensed for. The most the blueprint allows until the pilot says
   * another, which is where the game's own client starts a copy job.
   */
  let chosenLicensedRuns = $state(1);
  /** What goes with a copy job's request beside its runs: the runs each copy is licensed for. */
  const licensedForJob = $derived(chosenActivity === "copying" ? { licensedRuns: chosenLicensedRuns } : {});
  /** typeID -> how much of it the player HAS, read from the SERVER. */
  let availableMaterials = $state<Readonly<Record<string, number>> | null>(null);
  /** The number of the job's monitor, as the preview said it; null where it said none. */
  let previewMonitorID = $state<number | null>(null);
  /** The count of the server's tellings of a monitored place as the preview was asked: one counted by then is no later than it. */
  let previewedAtTelling = $state(0);
  /**
   * What the job's place has now: what the server last said of the job's monitor since the preview, or what the
   * preview had (industrySvc.OnIndustryMaterials sets the client's job.available, and its window shows it at once).
   */
  const placeHas = $derived(placeHasNow(availableMaterials, previewMonitorID, previewedAtTelling, $industry.materialsSaid));
  /** The seconds the job will take, as the preview reckoned them; null where it reckoned none. */
  let reckonedSeconds = $state<number | null>(null);
  /** The seconds of one run of it (of one copy of one run, for copying): Activity.job_max_runs counts the runs by it. */
  let runSeconds = $state<{ readonly activity: IndustryActivity; readonly seconds: number } | null>(null);
  // The reckoned fee's parts, for the cost's tooltip (CostContainerTooltipPanel).
  let reckonedCost = $state.raw<IndustryPreviewResult["costBreakdown"]>(null);
  let reckonedMissingSkills = $state.raw<IndustryPreviewResult["missingSkills"]>(null);
  let reckonedRequiredSkills = $state.raw<IndustryPreviewResult["requiredSkills"]>(null);
  // The reckoned time's modifiers and time skills, for the duration's tooltip (TimeContainerTooltipPanel).
  let reckonedTimeModifiers = $state.raw<IndustryPreviewResult["timeModifiers"]>(null);
  let reckonedMaterialModifiers = $state.raw<IndustryPreviewResult["materialModifiers"]>(null);
  let reckonedTimeSkills = $state.raw<IndustryPreviewResult["timeSkills"]>(null);
  /** What the job costs to start, as the preview reckoned it; null where it reckoned none. */
  let reckonedFee = $state<IndustryJobFee | null>(null);
  /** typeID -> how much of it the job will USE, as the preview reckoned it; null where it reckoned none. */
  let reckonedMaterials = $state<Readonly<Record<string, number>> | null>(null);
  /** The fee in a sentence: its total, and what it is made of where that is more than one thing. */
  const feeWords = $derived.by(() => {
    if (reckonedFee === null) {
      return null;
    }
    const isk = (amount: number): string => formatIsk(String(amount));
    const parts = jobFeeParts(reckonedFee);
    if (parts.length === 0) {
      return "Starting it costs nothing.";
    }
    const made = parts.length > 1 ? `: ${parts.map((part) => `${isk(part.amount)} for ${part.what}`).join(", ")}` : "";
    return `Starting it costs ${isk(reckonedFee.total)}${made}.`;
  });
  /** True once the player has asked to see the cost — the second step. */
  let confirming = $state(false);
  /**
   * Invention only: the decryptor to add, one per run. Every decryptor is
   * offered (static data); whether the hangar holds enough shows in the
   * preview, the way every other material does.
   */
  let chosenDecryptorTypeID = $state<number | null>(null);
  /** Every decryptor, read once when invention is first chosen; null until then. */
  let decryptors = $state<readonly DecryptorTerms[] | null>(null);
  let decryptorsAsked = false;
  /** The decryptor this job will send, or 0: only an invention carries one. */
  const decryptorForJob = $derived(chosenActivity === "invention" && chosenDecryptorTypeID !== null ? chosenDecryptorTypeID : 0);
  /**
   * Invention only, of a blueprint that could make one of several: the one this job is to make. The game's own
   * client sends no such job until one is chosen, and names none where the recipe has the one.
   */
  let chosenProductTypeID = $state<number | null>(null);
  /** The job awaiting an explicit "yes, cancel it" — never a one-click loss. */
  let cancellingJobID = $state<number | null>(null);

  /** Facilities that will take the chosen kind of work and are online. */
  const facilityChoices = $derived.by(() =>
    $industry.facilities.filter(
      (facility) =>
        facility.online &&
        (chosenActivity === null || facility.activities.includes(chosenActivity)),
    ),
  );

  const chosenRecipe = $derived.by(() => {
    if (!startingBlueprint || !chosenActivity) {
      return null;
    }
    return recipeFor($industry.definitions[startingBlueprint.typeID], chosenActivity);
  });

  /** The blueprints the chosen invention could make, where there is a choice of them; none otherwise. */
  const productChoices = $derived(inventionChoices(chosenRecipe));
  /** What goes with such an invention's request: the blueprint chosen of those. */
  const productForJob = $derived(
    chosenProductTypeID !== null && productChoices.includes(chosenProductTypeID) ? { productTypeID: chosenProductTypeID } : {},
  );
  /** True where the invention could make one of several and none of them is chosen yet. */
  const productUnchosen = $derived(productChoices.length > 0 && !("productTypeID" in productForJob));

  /**
   * What this job will consume: the preview's own reckoning where it made one (which is what goes with the job),
   * and the page's estimate where it made none.
   */
  const materialsForJob = $derived.by(() =>
    materialsToUse(
      startingBlueprint
        ? previewMaterials(chosenRecipe, chosenRuns, effectiveME, chosenLicensedRuns, decryptorForJob)
        : [],
      materialPreview ? efficiencyQuote?.materials ?? null : reckonedMaterials,
    ),
  );

  /** Each material this job will consume, paired with what the player has. */
  const materialLines = $derived.by(() => {
    if (!startingBlueprint) {
      return [];
    }
    // (An invention's decryptor is among them, one a run: previewMaterials lists it, and the preview reckons it.)
    return materialsForJob.materials.map((material) => {
      const have =
        placeHas === null ? null : placeHas[String(material.typeID)] ?? 0;
      return {
        typeID: material.typeID,
        need: material.quantity,
        have,
        short: have !== null && have < material.quantity,
      };
    });
  });

  /**
   * A research only: where the blueprint stands in it, and what the runs chosen would bring its research to. Null
   * for any other kind of work.
   */
  const research = $derived(
    startingBlueprint && chosenActivity ? researchStanding(chosenActivity, startingBlueprint, chosenRuns) : null,
  );

  const previewTime = $derived.by(() =>
    startingBlueprint
      ? previewTimeSeconds(chosenRecipe, chosenRuns, effectiveTE, chosenLicensedRuns, research ? research.level : 0)
      : 0,
  );
  const duration = $derived((timePreview ? efficiencyQuote?.timeSeconds : reckonedSeconds) ?? previewTime);

  /** The most runs this blueprint could be asked for, of the chosen kind of work (mostRunsToAsk). */
  const maxRuns = $derived.by(() => {
    if (!startingBlueprint) return 1;
    if (chosenActivity === "manufacturing" && startingBlueprint.abstractManufacturingMaxRuns != null)
      return startingBlueprint.abstractManufacturingMaxRuns;
    // Activity.job_max_runs (industry/activity.py): as many as begin within MAX_RUN_LENGTH, 30 days; a copy's
    // manufacturing has its own runs alone.
    if (startingBlueprint.original && runSeconds !== null && runSeconds.seconds > 0 && runSeconds.activity === chosenActivity) {
      const most = Math.max(1, Math.ceil(MAX_RUN_LENGTH / runSeconds.seconds));
      return chosenActivity === "copying" ? Math.min(most, MOST_COPIES_A_JOB) : most;
    }
    return mostRunsToAsk(chosenActivity, startingBlueprint);
  });

  /** Whether anything keeps the job from being asked about, as it is chosen now (bridge/industry.ts, jobCannotBeAsked). */
  const cannotAsk = $derived(
    startingBlueprint?.itemID == null ||
      startingBlueprint.offeredInTrade === true ||
      jobCannotBeAsked({
        activity: chosenActivity,
        facilityID: chosenFacilityID,
        runs: chosenRuns,
        researchFinished: research !== null && research.finished,
        productUnchosen,
        licensedRuns: chosenLicensedRuns,
        mostLicensedRuns: mostLicensedRuns(startingBlueprint),
      }),
  );
  const efficiencyRequest = $derived.by((): IndustryJobRequest | null => {
    if (startingBlueprint?.itemID == null || chosenActivity !== "manufacturing" || chosenFacilityID === null || cannotAsk || (!materialPreview && !timePreview)) return null;
    return {
      blueprintItemID: startingBlueprint.itemID,
      blueprintTypeID: startingBlueprint.typeID,
      activity: chosenActivity,
      facilityID: chosenFacilityID,
      runs: chosenRuns,
      materialEfficiency: effectiveME,
      timeEfficiency: effectiveTE,
    };
  });
  let efficiencyAnswer = $state.raw<{
    request: IndustryJobRequest;
    quote: Awaited<ReturnType<AppFlow["estimateIndustryJob"]>>;
  } | null>(null);
  const efficiencyQuote = $derived(efficiencyAnswer?.request === efficiencyRequest ? efficiencyAnswer?.quote ?? null : null);
  $effect(() => {
    const request = efficiencyRequest;
    if (request === null) return;
    let current = true;
    void flow.estimateIndustryJob(request).then((quote) => {
      if (current) efficiencyAnswer = { request, quote };
    }).catch(() => {});
    return () => { current = false; };
  });

  // OnNewJobData's settings.user.ui IndustryCurrentActivityID: the activity of each job view shown, which the next blueprint
  // shown opens on where it can (_GetDefaultActivityID).
  const lastActivityKey = () => `companion.user.${store.session.get().accountID ?? 0}.IndustryCurrentActivityID`;
  function lastUsedActivity(): IndustryActivity | null {
    let kept: string | null = null;
    try { kept = localStorage.getItem(lastActivityKey()); } catch { /* none */ }
    return kept !== null && (CLIENT_ACTIVITY_ORDER as readonly string[]).includes(kept) ? kept as IndustryActivity : null;
  }
  $effect(() => {
    const activity = chosenActivity;
    if (activity === null || !startingBlueprint) return;
    try { localStorage.setItem(lastActivityKey(), activity); } catch { /* not kept */ }
  });
  // submitButton.SubmitButton (150 to 222) for a job already installed: GetText Stop for an installed or paused job -
  // Confirm once pressed (isStopPending), the second press cancelling it (CancelJob) - and Deliver for a ready one
  // (CompleteJob, ind_jobDelivered), blinking. viewJobID: the job the view shows (showJobInView), none for a new job.
  let viewJobID = $state<number | null>(null);
  let stopPending = $state(false);
  const viewedRow = $derived(viewJobID === null ? null : knownJobs.find(job => job.jobID === viewJobID) ?? null);
  const viewJob = $derived(viewedRow && isActiveJob(viewedRow.status) ? viewedRow : null);
  const viewJobCost = $derived(viewedRow?.cost ?? null);

  $effect(() => {
    // industryWnd.OnIndustryJobClient clears a stopped job. A delivered result stays on screen.
    if (viewJobID !== null && (!viewedRow || viewedRow.status === "cancelled" || viewedRow.status === "reverted")) {
      closeStartJob();
    }
  });
  onMount(() => { if (retail) flow.requestWords(["UI/Industry/Stop", "UI/Industry/Deliver", "UI/Common/Confirm"]); });
  function pressJobButton(): void {
    const job = viewJob;
    if (!job) return;
    if (shownStatus(job) === "ready") { deliver(job.jobID); return; }
    if (!stopPending) { stopPending = true; return; }
    stopPending = false;
    cancelJob(job.jobID);
  }
  function startJobFor(blueprint: BlueprintDraft): void {
    viewJobID = null;
    stopPending = false;
    efficiencyPreview = {};
    startingBlueprint = blueprint;
    runSeconds = null;
    confirming = false;
    availableMaterials = null;
    previewMonitorID = null;
    reckonedSeconds = null;
    reckonedTimeModifiers = null; reckonedTimeSkills = null; reckonedMaterialModifiers = null;
    reckonedFee = null;
    reckonedCost = null;
    reckonedMissingSkills = null;
    reckonedRequiredSkills = null;
    reckonedMaterials = null;
    chosenRuns = 1;
    chosenLicensedRuns = mostLicensedRuns(blueprint);
    // The work and the place the client's window gives a job as its blueprint is chosen (bridge/industry.ts,
    // jobAsChosen): the blueprint's own facility, where the page has it and it takes the work.
    const chosen = jobAsChosen(blueprintActivities(blueprint), blueprint.facilityID, $industry.facilities, lastUsedActivity());
    chosenActivity = chosen.activity;
    chosenFacilityID = chosen.facilityID;
    chosenDecryptorTypeID = null;
    chosenProductTypeID = null;
    applyJobSettings();
  }
  /**
   * industrySvc._ApplyJobSettings / _UpdateJobSettings (330 to 375): a job's runs, product, licensed runs and optional
   * materials kept per blueprint type and activity (settings.char.ui industry_b:<type>_a:<activity>_runs,
   * _productTypeID, _licensedRuns, _materials) and given back to the next job of that blueprint type and activity - the
   * runs within 1 and maxRuns (job.runs' getter), the licensed runs no more than the blueprint allows; the page's
   * optional material is the invention's decryptor.
   */
  function jobSettingsKey(): string | null {
    if (!startingBlueprint || !chosenActivity) return null;
    return `companion.user.${$identity.accountID ?? 0}.industry_b:${startingBlueprint.typeID}_a:${activityIDOf(chosenActivity)}`;
  }
  let jobSettingsApplied = $state<string | null>(null);
  function applyJobSettings(): void {
    const key = jobSettingsKey();
    jobSettingsApplied = key;
    if (key === null || !startingBlueprint) return;
    const read = (name: string): string | null => { try { return localStorage.getItem(`${key}_${name}`); } catch { return null; } };
    const runs = Number(read("runs"));
    chosenRuns = runs >= 1 ? Math.max(Math.min(Math.floor(runs), maxRuns), 1) : 1;
    const product = Number(read("productTypeID"));
    chosenProductTypeID = product > 0 ? product : null;
    const licensed = Number(read("licensedRuns"));
    chosenLicensedRuns = licensed >= 1 ? Math.min(Math.floor(licensed), mostLicensedRuns(startingBlueprint)) : mostLicensedRuns(startingBlueprint);
    let materials: unknown = null;
    try { materials = JSON.parse(read("materials") ?? "null"); } catch { /* none kept */ }
    chosenDecryptorTypeID = Array.isArray(materials) && typeof materials[0] === "number" && materials[0] > 0 ? materials[0] : null;
  }
  $effect(() => {
    const key = jobSettingsKey();
    const runs = chosenRuns, product = chosenProductTypeID, licensed = chosenLicensedRuns, decryptor = chosenDecryptorTypeID;
    if (key === null || jobSettingsApplied !== key || viewJobID !== null) return;
    try {
      localStorage.setItem(`${key}_runs`, String(runs));
      if (product === null) localStorage.removeItem(`${key}_productTypeID`); else localStorage.setItem(`${key}_productTypeID`, String(product));
      localStorage.setItem(`${key}_licensedRuns`, String(licensed));
      localStorage.setItem(`${key}_materials`, JSON.stringify(decryptor ? [decryptor] : []));
    } catch { /* kept for the view */ }
  });

  /**
   * The row's press: the job is made as its blueprint is chosen, and what it will take is asked at once, as the
   * client's window shows it at once (industryWnd.py 131 to 160; industrySvc.ConnectJob, 305 to 308). Where
   * something is wanting for the asking (no place the page has, an invention with several to choose of), the form
   * waits for the pilot.
   */
  /**
   * BrowserBlueprints.OnScrollSelectionChange / SelectActivity (606 to 627): a row selected - clicked, or moved to by Up /
   * Down - shows its blueprint at once (industryWnd._OnBlueprintSelected: nothing where that blueprint is already shown).
   * Not here: a row in use (its job's view), Shift-Down's last row, Left / Right and the numbers typed.
   */
  /**
   * industryWnd.OnDropData (410 to 428, and OnIndustryDropData from the window's parts): the first dragged item, if it
   * is a blueprint (industryCommon.IsBlueprintCategory - the Blueprint or Ancient Relics category), is shown as
   * OpenOrShowBlueprint does - ShowBlueprint (OnBlueprintsSelected) and the view expanded where collapsed; anything else
   * raises UserError ItemNotBlueprint {itemname: its type}. The page takes the inventory's item drags (DRAG_MIME) and
   * shows a blueprint it lists; a blueprint it does not list is left as it is.
   */
  function industryDragOver(event: DragEvent): void {
    if (!carriesOurPayload(event.dataTransfer?.types as string[] | undefined)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  }
  async function industryDrop(event: DragEvent): Promise<void> {
    const payload = decodeDrag(event.dataTransfer?.getData(DRAG_MIME));
    if (!payload || payload.kind === "fittedCharge") return;
    event.preventDefault();
    const listed = knownBlueprints.find((b) => b.itemID === payload.itemID);
    if (listed) {
      if (viewCollapsed) setViewCollapsed(false);
      selectBlueprint(listed);
      return;
    }
    flow.requestNames([{ kind: "typeCategory", id: payload.typeID }, { kind: "type", id: payload.typeID }]);
    const known = () => store.names.get().resolved[nameKey("typeCategory", payload.typeID)] !== undefined;
    for (let waited = 0; !known() && waited < 2000; waited += 100) await new Promise((done) => setTimeout(done, 100));
    const category = resolvedName(store.names.get().resolved, "typeCategory", payload.typeID, "");
    if (category === "Blueprint" || category === "Ancient Relics") return;
    flow.sayDialog("ItemNotBlueprint", { type: "dict", entries: [["itemname", payload.typeID]] },
      `${resolvedName(store.names.get().resolved, "type", payload.typeID, "This item")} is not a blueprint.`);
  }
  function selectBlueprint(blueprint: IndustryBlueprintRow): void {
    if (busy) return;
    // _OnBlueprintSelected 146 to 150: a blueprint in use shows its job where that job is not yet completed
    // (JobDataWithBlueprint), as the Jobs browser's row does.
    if (blueprint.jobID !== null) {
      const job = knownJobs.find((row) => row.jobID === blueprint.jobID);
      if (job && isActiveJob(job.status) && !(startingBlueprint?.itemID === blueprint.itemID && chosenActivity === job.activity)) showJobInView(job);
      return;
    }
    if (startingBlueprint?.itemID === blueprint.itemID && chosenActivity !== null) return;
    startJobFor(blueprint);
    if (!cannotAsk) askToConfirm();
  }
  // OnScrollKeyDown's Left / Right (industryWnd.OnIndustryLeftOrRightKey, SelectPreviousActivity / SelectNextActivity 372 to
  // 408): the view's activity steps through its blueprint's activities in industry.ACTIVITIES order, stopping at the ends,
  // not for an installed job. OnScrollChar's digits and Backspace (blueprintCenter.OnBlueprintBrowserNumericInput 84 to
  // 96): typed into Job Runs - the first after a second's pause replacing it (SelectAll), the next ones within a second
  // added on.
  let runsTyped: { text: string; timer: ReturnType<typeof setTimeout> } | null = null;
  function typeRuns(key: string): void {
    const before = runsTyped?.text ?? "";
    if (runsTyped) clearTimeout(runsTyped.timer);
    let text = key === "Backspace" ? before.slice(0, -1) : (before + key).replace(/^0+/, "");
    // BaseSingleLineEditNumbers.Insert: a text past the edit's maximum becomes the maximum.
    if (text && Number(text) > maxRuns) text = String(maxRuns);
    runsTyped = { text, timer: setTimeout(() => { runsTyped = null; }, 1000) };
    // An emptied edit shows nothing and leaves the job's runs (OnRunsEdit: int('') is a ValueError, ignored).
    runsBlank = !text;
    if (!text) return;
    chosenRuns = Math.min(Math.max(1, Number(text)), maxRuns);
    rePreview();
  }
  /**
   * Job Runs as the client's BlueprintSingleLineEdit (SingleLineEditInteger, min 1, max the job's maxRuns): typing
   * past the maximum puts the maximum in the edit (Insert / CheckBounds); an emptied edit shows nothing and keeps the
   * job's runs; leaving it empty or under the minimum sets the minimum (OnKillFocus: SetValue(minValue)).
   */
  let runsBlank = $state(false);
  /**
   * BlueprintCenter.OnIndustryWndMouseWheel / OnIndustryWndClick (blueprintCenter.py 384 to 397, scattered by
   * industryWnd.OnMouseWheel / OnClick 359 to 366 for a wheel or click the window's parts do not take): the wheel steps the
   * Job Runs edit (baseSingleLineEditNumber.OnMouseWheel 304 to 311: (dz / 120) ** 3, the SOUND_VALUECHANGE_TICK
   * msg_ContextMenuEnter_play) and focuses it; a click focuses it. Not for a shown installed job (the edit disabled).
   */
  let runsEditEl = $state<HTMLInputElement | null>(null);
  let wheelPreview: ReturnType<typeof setTimeout> | null = null;
  function viewWheel(event: WheelEvent): void {
    if (!startingBlueprint || viewJobID !== null || busy || !runsEditEl) return;
    if ((event.target as Element | null)?.closest("input, select, textarea, .ind-scroll")) return;
    event.preventDefault();
    const notches = Math.max(1, Math.round(Math.abs(event.deltaY) / 100));
    const step = Math.sign(-event.deltaY) * notches ** 3;
    if (!step) return;
    void playUiEvent("msg_ContextMenuEnter_play");
    runsBlank = false;
    chosenRuns = Math.min(Math.max(1, chosenRuns + step), maxRuns);
    runsEditEl.focus();
    if (wheelPreview !== null) clearTimeout(wheelPreview);
    wheelPreview = setTimeout(() => { wheelPreview = null; rePreview(); }, 300);
  }
  function viewClick(event: MouseEvent): void {
    if (!startingBlueprint || viewJobID !== null || !runsEditEl) return;
    const taken = (event.target as Element | null)?.closest("button, input, select, textarea, a, label, [role], [data-job-material], [data-job-outcome]");
    if (taken && !taken.classList.contains("ind-cv")) return;
    runsEditEl.focus();
  }
  /**
   * BlueprintCenter.ReconstructGauge / UpdateGaugeValue (189 to 200, 261 to 265): a BlueprintGaugeCircular, radius 64,
   * line 4, from the job's colour to it at half brightness, its value the job's GetGaugeValue (mixins.py 597 to 601: runs
   * over maxRuns, 0 where maxRuns is unknown or the hard cap 1000000); its mouse enter / exit ind_circleMouseEnter /
   * ind_circleMouseExit (399 to 424).
   */
  const runsGaugeValue = $derived(!startingBlueprint || !maxRuns || maxRuns >= 1_000_000 ? 0 : Math.min(1, chosenRuns / maxRuns));
  function runsInput(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    if (input.value === "") { runsBlank = true; return; }
    runsBlank = false;
    let value = Math.floor(Number(input.value));
    if (!Number.isFinite(value)) return;
    if (value > maxRuns) { value = maxRuns; input.value = String(value); }
    if (value >= 1) chosenRuns = value;
  }
  function runsBlur(event: FocusEvent): void {
    const input = event.currentTarget as HTMLInputElement;
    if (!runsBlank && input.value !== "" && Number(input.value) >= 1) return;
    runsBlank = false;
    chosenRuns = 1;
    input.value = "1";
    rePreview();
  }
  // Runs per Copy the same way (OnRunsPerCopyEdit 307 to 315; its BlueprintSingleLineEdit, min 1, max maxLicensedRuns).
  let perCopyBlank = $state(false);
  function perCopyInput(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    if (input.value === "") { perCopyBlank = true; return; }
    perCopyBlank = false;
    let value = Math.floor(Number(input.value));
    if (!Number.isFinite(value) || !startingBlueprint) return;
    const most = mostLicensedRuns(startingBlueprint);
    if (value > most) { value = most; input.value = String(value); }
    if (value >= 1) chosenLicensedRuns = value;
  }
  function perCopyBlur(event: FocusEvent): void {
    const input = event.currentTarget as HTMLInputElement;
    if (!perCopyBlank && input.value !== "" && Number(input.value) >= 1) return;
    perCopyBlank = false;
    chosenLicensedRuns = 1;
    input.value = "1";
    rePreview();
  }
  $effect(() => { void startingBlueprint; void chosenActivity; runsBlank = false; perCopyBlank = false; });
  /**
   * Scroll.Copy (Ctrl+C on a scroll): the selected rows, else all, each its decoClass.GetCopyData line - tabs between the
   * columns, tags stripped - one per line, to the clipboard, then UI/Common/EntriesCopied with the count.
   * BlueprintEntry.GetCopyData: the label, material and time efficiency, runs remaining (-1 for an original), the jumps
   * and the facility where the facility column shows, the group. JobEntry.GetCopyData: the state label, the runs, the
   * activity, the blueprint, the jumps, the security, the facility, the output location, the start and end dates.
   */
  function copyRows(lines: readonly string[]): void {
    if (!lines.length) return;
    void navigator.clipboard?.writeText(lines.map((line) => plainText(line)).join("\n")).catch(() => {});
    const count = lines.length;
    noticeBoard.post({ kind: "info", title: plainText(summaryWord("UI/Common/EntriesCopied", { numEntries: count }, `${count} entries copied`)) });
  }
  function blueprintCopyLine(b: IndustryBlueprintRow): string {
    const product = $industry.definitions[b.typeID]?.productTypeID;
    const cols: (string | number)[] = [typeName(b.typeID), b.materialEfficiency, b.timeEfficiency, b.original ? -1 : b.runs];
    if (bpFacility === null) cols.push(blueprintJumps(b) ?? "", b.facilityID !== null ? facilityName(b.facilityID) : "");
    if (bpShowLocation) cols.push(blueprintLocationName(b));
    cols.push(product ? resolvedName($names.resolved, "typeGroup", product, "") : "");
    return cols.join("\t");
  }
  function jobCopyLine(job: IndustryJobRow): string {
    const act = CLIENT_ACTIVITIES.find((a) => a.id === job.activity);
    const sec = securityBySystem.get(job.solarSystemID);
    const jumps = job.solarSystemID === facilityOrigin ? 0 : jobSystems?.get(job.solarSystemID)?.jumps;
    return [
      isActiveJob(job.status) ? plainText(jobTimeMarkup(job)) : jobOutcomeText(job), job.runs, act ? (industryWord(act.label) || ACTIVITY_LABELS[act.id]) : "",
      typeName(job.blueprintTypeID), jumps ?? "", sec !== undefined ? shownSecurity(sec).toFixed(1) : "", facilityName(job.facilityID),
      jobOutputName(job), jobDateText(job.startDate), jobDateText(job.endDate),
    ].join("\t");
  }
  function isCopyKey(event: KeyboardEvent): boolean {
    return (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "c";
  }
  function blueprintsKeydown(event: KeyboardEvent): void {
    if (isCopyKey(event)) {
      event.preventDefault();
      const picked = shownBlueprints.filter((b) => b.itemID !== null && selectedBlueprintIDs.has(b.itemID));
      copyRows((picked.length ? picked : shownBlueprints).map(blueprintCopyLine));
      return;
    }
    if ((/^[0-9]$/.test(event.key) || event.key === "Backspace") && startingBlueprint && chosenActivity && startingBlueprint.jobID === null) {
      event.preventDefault();
      typeRuns(event.key);
      return;
    }
    if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && startingBlueprint && chosenActivity && startingBlueprint.jobID === null) {
      event.preventDefault();
      const acts = CLIENT_ACTIVITY_ORDER.filter((activity) => blueprintActivities(startingBlueprint!).includes(activity));
      const at = acts.indexOf(chosenActivity) + (event.key === "ArrowRight" ? 1 : -1);
      if (at >= 0 && at < acts.length) chooseBlueprintActivity(startingBlueprint, acts[at]!);
      return;
    }
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    const rows = shownBlueprints;
    if (!rows.length) return;
    event.preventDefault();
    const up = event.key === "ArrowUp";
    // Scroll.BrowseNodes: from the selection - Shift extends it from its far end (lastSelected the anchor), else one
    // past its last row (first going up) - and ActivateIdx selects there with the keys held (SelectNode).
    const sel = rows.map((row, index) => (selectedBlueprintIDs.has(row.itemID!) ? index : -1)).filter((index) => index >= 0);
    let next: number;
    if (!sel.length) {
      const at = rows.findIndex((row) => row.itemID === startingBlueprint?.itemID);
      next = at < 0 ? 0 : at + (up ? -1 : 1);
    } else if (!event.ctrlKey && event.shiftKey) {
      const anchor = lastBlueprintIndex ?? sel[0]!;
      next = up ? (sel[0]! < anchor ? sel[0]! - 1 : sel[sel.length - 1]! - 1) : (sel[0]! < anchor ? sel[0]! + 1 : sel[sel.length - 1]! + 1);
    } else {
      next = (sel.length > 1 && up ? sel[0]! : sel[sel.length - 1]!) + (up ? -1 : 1);
    }
    if (next < 0 || next >= rows.length) return;
    selectBlueprintAt(next, event.ctrlKey, event.shiftKey, !up && event.shiftKey);
    (event.currentTarget as HTMLElement).querySelector(`[data-blueprint-row="${rows[next]!.itemID}"]`)?.scrollIntoView({ block: "nearest" });
  }
  // The blueprint scroll is multi-select (carbonui Scroll, default_multiSelect 1; SelectNode 550 to 596): a click alone
  // selects the row; Ctrl toggles it; Shift selects the range from the last row picked (that anchor kept), Ctrl and
  // Shift adding the range to what is selected. BrowserBlueprints.OnScrollSelectionChange 607 to 612 shows the first
  // selected row in the view - the last while Shift and Down are held.
  let selectedBlueprintIDs = $state(new Set<number>());
  let lastBlueprintIndex: number | null = null;
  function selectBlueprintAt(index: number, control: boolean, shift: boolean, lastShown = false): void {
    const rows = shownBlueprints;
    const row = rows[index];
    if (!row || row.itemID === null) return;
    const picked = new Set(selectedBlueprintIDs);
    const ranged = shift && lastBlueprintIndex !== null && lastBlueprintIndex !== index && lastBlueprintIndex < rows.length;
    if (ranged) {
      if (!control) picked.clear();
      const [from, to] = [Math.min(lastBlueprintIndex!, index), Math.max(lastBlueprintIndex!, index)];
      for (let i = from; i <= to; i += 1) if (rows[i]!.itemID !== null) picked.add(rows[i]!.itemID!);
    } else if (control && !shift) {
      if (picked.has(row.itemID)) picked.delete(row.itemID); else picked.add(row.itemID);
    } else if (!(control && shift)) {
      picked.clear();
      picked.add(row.itemID);
    }
    if (!ranged) lastBlueprintIndex = index;
    selectedBlueprintIDs = picked;
    const entries = rows.filter((entry) => entry.itemID !== null && picked.has(entry.itemID));
    const shown = lastShown ? entries[entries.length - 1] : entries[0];
    if (shown) selectBlueprint(shown);
  }
  function chooseBlueprint(blueprint: IndustryBlueprintRow): void {
    if (viewCollapsed) setViewCollapsed(false);
    startJobFor(blueprint);
    if (!cannotAsk) {
      askToConfirm();
    }
  }

  function closeStartJob(): void {
    viewJobID = null;
    stopPending = false;
    efficiencyPreview = {};
    startingBlueprint = null;
    chosenActivity = null;
    chosenFacilityID = null;
    chosenDecryptorTypeID = null;
    chosenProductTypeID = null;
    availableMaterials = null;
    previewMonitorID = null;
    reckonedSeconds = null;
    reckonedTimeModifiers = null; reckonedTimeSkills = null; reckonedMaterialModifiers = null;
    reckonedFee = null;
    reckonedCost = null;
    reckonedMissingSkills = null;
    reckonedRequiredSkills = null;
    reckonedMaterials = null;
    confirming = false;
  }

  /**
   * "Never mind": the job is put away with nothing started. The game's own client keeps a job for as long as its
   * window has the blueprint, and what it kept open for it is no longer the window's once the job is gone; the
   * pilot's transport is told so.
   */
  function neverMind(): void {
    closeStartJob();
    void flow.industryJobLetGo();
  }

  /**
   * The blueprint's own time research and its material research, to go with a job's request: a job's time is
   * reckoned from the one, and a manufacturing job's materials from the other.
   */
  function researchOf(blueprint: Pick<BlueprintDraft, "timeEfficiency" | "materialEfficiency">): { timeEfficiency?: number; materialEfficiency?: number } {
    const [time, material] = [blueprint.timeEfficiency, blueprint.materialEfficiency];
    return {
      ...(Number.isInteger(time) && time >= 0 && time <= 20 ? { timeEfficiency: time } : {}),
      ...(Number.isInteger(material) && material >= 0 && material <= 10 ? { materialEfficiency: material } : {}),
    };
  }

  // The decryptor list, once, the first time invention is the chosen work.
  $effect(() => {
    if (chosenActivity !== "invention" || decryptorsAsked) {
      return;
    }
    decryptorsAsked = true;
    void flow.loadDecryptors().then(
      (list) => {
        decryptors = list;
      },
      () => {
        // Without the list the job can still start, without a decryptor.
        decryptors = [];
      },
    );
  });

  /** Step two: ask the SERVER what the player actually has, then confirm. */
  function askToConfirm(): void {
    const blueprint = startingBlueprint;
    const activity = chosenActivity;
    const facilityID = chosenFacilityID;
    if (blueprint?.itemID == null || blueprint.offeredInTrade || !activity || facilityID === null) {
      return;
    }
    const tellingsAsAsked = untrack(() => $industry.materialsSaid?.seq ?? 0);
    const runsAsked = chosenRuns * (activity === "copying" ? Math.max(1, chosenLicensedRuns) : 1);
    void run(async () => {
      const previewed = await flow.previewIndustryJob({
        blueprintItemID: blueprint.itemID,
        blueprintTypeID: blueprint.typeID,
        activity,
        facilityID,
        runs: chosenRuns,
        ...licensedForJob,
        ...(decryptorForJob > 0 ? { decryptorTypeID: decryptorForJob } : {}),
        ...productForJob,
        ...researchOf(blueprint),
        ...untrack(() => placesForJob),
        ...untrack(() => ownerForJob),
      });
      availableMaterials = previewed.available;
      previewMonitorID = previewed.monitorID;
      previewedAtTelling = tellingsAsAsked;
      reckonedSeconds = previewed.timeSeconds;
      if ((activity === "manufacturing" || activity === "copying" || activity === "reaction") && previewed.timeSeconds !== null && runsAsked > 0)
        runSeconds = { activity, seconds: previewed.timeSeconds / runsAsked };
      reckonedTimeModifiers = previewed.timeModifiers ?? null; reckonedTimeSkills = previewed.timeSkills ?? null;
      reckonedMaterialModifiers = previewed.materialModifiers ?? null;
      reckonedFee = previewed.fee;
      reckonedCost = previewed.costBreakdown ?? null;
      reckonedMissingSkills = previewed.missingSkills ?? null;
      reckonedRequiredSkills = previewed.requiredSkills ?? null;
      reckonedMaterials = previewed.materials;
      confirming = true;
    });
  }

  function confirmInstall(): void {
    const blueprint = startingBlueprint;
    const activity = chosenActivity;
    const facilityID = chosenFacilityID;
    if (blueprint?.itemID == null || blueprint.offeredInTrade || !activity || facilityID === null || efficiencyOpen) {
      return;
    }
    void run(async () => {
      await flow.installIndustryJob({
        blueprintItemID: blueprint.itemID,
        blueprintTypeID: blueprint.typeID,
        activity,
        facilityID,
        runs: chosenRuns,
        ...licensedForJob,
        ...(decryptorForJob > 0 ? { decryptorTypeID: decryptorForJob } : {}),
        ...productForJob,
        ...researchOf(blueprint),
        ...placesForJob,
        ...ownerForJob,
      });
      // submitButton.ClickFunc: ind_jobStarted once InstallJob has gone through (a refusal raises before it)
      if (!store.industry.get().actionError) void playUiEvent("ind_jobStarted");
      // The client's view keeps the job once installed (its jobData's status installed): the button then reads Stop.
      const installed = store.industry.get().actionError ? undefined
        : [...store.industry.get().jobs, ...store.industry.get().corporation?.jobs ?? []].find((job) => job.blueprintID === blueprint.itemID && isActiveJob(job.status));
      if (installed) showJobInView(installed);
      else closeStartJob();
    });
  }

  // JobEntry.OnDeliverBtn and submitButton.ClickFunc: CompleteJob, then ind_jobDelivered (a refusal raises before it)
  function deliver(jobID: number): void {
    void run(async () => {
      await flow.deliverIndustryJob(jobID);
      if (!store.industry.get().actionError) void playUiEvent("ind_jobDelivered");
    });
  }

  // BrowserJobs.DeliverJobs submits the selected ready jobs in one request.
  function deliverAll(jobIDs: readonly number[]): void {
    void run(async () => {
      await flow.deliverIndustryJobs(jobIDs);
      if (store.industry.get().actionError) return;
      if (jobIDs.length) void playUiEvent("ind_jobDelivered");
    });
  }

  function cancelJob(jobID: number): void {
    cancellingJobID = null;
    void run(() => flow.cancelIndustryJob(jobID));
  }

  // an item menu's Use Blueprint (industryBlueprintTarget: Industry.OpenOrShowBlueprint): that blueprint in the view, as
  // the list's own Use Blueprint, once the blueprints and its recipe are read
  const blueprintRequests = industryBlueprintTarget.requests;
  $effect(() => {
    const wanted = $blueprintRequests;
    if (wanted === null || !$industry.loaded) return;
    const blueprint = knownBlueprints.find((row) => row.itemID === wanted);
    if (blueprint && !(blueprint.typeID in $industry.definitions)) return;
    untrack(() => {
      industryBlueprintTarget.take();
      if (blueprint) chooseBlueprint(blueprint);
    });
  });

  // R109 slice 5 — the Industry Manager's "Set up in Industry". It only fills
  // in step one of the flow above (the blueprint, the work, the runs); choosing
  // the facility, seeing the cost and confirming stay the player's. Served by
  // this pilot's panel alone, once its blueprints are read, and dropped when
  // served so a remount does not set the same job up again.
  $effect(() => {
    const request = $installRequest;
    const me = $station.online?.characterID ?? null;
    const loaded = $industry.loaded;
    if (request === null || me === null || request.characterID !== me || !loaded) {
      return;
    }
    const blueprint = knownBlueprints.find((row) => row.itemID === request.blueprintItemID);
    // Its recipe arrives after the list; wait for it, or the work cannot be chosen.
    if (blueprint && !(blueprint.typeID in $industry.definitions)) {
      return;
    }
    untrack(() => {
      installTarget.served(request.n);
      if (!blueprint) {
        error = "That blueprint is not in this pilot's list any more.";
        return;
      }
      startJobFor(blueprint);
      if (blueprintActivities(blueprint).includes(request.activity)) {
        chosenActivity = request.activity;
        applyJobSettings();
      }
      chosenRuns = Math.min(Math.max(1, request.runs), mostRunsToAsk(chosenActivity, blueprint));
      // The blueprint's own facility, when this panel offers it: the server
      // installs the job nowhere else.
      if (facilityChoices.some((facility) => facility.facilityID === request.facilityID)) {
        chosenFacilityID = request.facilityID;
      }
      if (request.activity === "invention" && request.decryptorTypeID !== undefined) {
        chosenDecryptorTypeID = request.decryptorTypeID;
      }
      // The blueprint the plan wants invented: it counts where the blueprint could make another too.
      if (request.activity === "invention" && request.productTypeID !== undefined) {
        chosenProductTypeID = request.productTypeID;
      }
    });
  });

  $effect(() => {
    const request = $blueprintPreviewRequest;
    if (!request || !initialLoadFinished || busy) return;
    if (untrack(() => viewCollapsed)) setViewCollapsed(false);
    let current = true;
    void (async () => {
      let instance = request.kind === "trade"
        ? await flow.directTrades.readBlueprint(request.containerID, request.itemID, request.typeID)
        : null;
      if (request.kind === "item") {
        const find = () => industry.get().blueprints.find(row => row.itemID === request.itemID && row.typeID === request.typeID);
        instance = find() ?? null;
        if (!instance) {
          await flow.loadIndustry();
          instance = find() ?? null;
        }
      }
      if (!current) return;
      if (request.kind !== "type" && instance === null) {
        throw new Error(industryWord("UI/Industry/BlueprintNotFound") || "Blueprint details are unavailable.");
      }
      await flow.loadIndustryBlueprintDefinitions([request.typeID]);
      if (!current) return;
      // IndustryWnd compares the type, item identity and original flag when reusing a preview.
      if (request.kind === "type" && startingBlueprint?.itemID === null && startingBlueprint.typeID === request.typeID &&
          startingBlueprint.original === request.original && chosenActivity !== null) {
        flow.clearIndustryBlueprintPreview(request);
        return;
      }
      const abstractManufacturingMaxRuns = request.kind === "type" && request.details
        ? request.original
          ? await flow.abstractIndustryManufacturingLimit(request.typeID, request.details.productivityLevel)
          : Math.max(0, Math.min(1_000_000, request.details.runs))
        : null;
      if (!current) return;
      flow.clearIndustryBlueprintPreview(request);
      void flow.industryJobLetGo();
      if (instance !== null) {
        startJobFor(request.kind === "trade" ? { ...instance, offeredInTrade: true } : instance);
      } else if (request.kind === "type") startJobFor({
        itemID: null,
        typeID: request.typeID,
        original: request.original,
        runs: request.details?.runs ?? 1,
        materialEfficiency: request.details?.materialLevel ?? 0,
        timeEfficiency: request.details?.productivityLevel ?? 0,
        abstractManufacturingMaxRuns,
        facilityID: null,
        jobID: null,
      });
      if (!$industry.definitions[request.typeID]) error = industryWord("UI/Industry/BlueprintNotFound") || "Blueprint details are unavailable.";
      else error = "";
    })().catch(cause => {
      if (!current) return;
      flow.clearIndustryBlueprintPreview(request);
      if (request.kind === "trade" && cause instanceof BridgeCallError && cause.code === "CALL_REFUSED") {
        flow.directTrades.report(cause);
      } else {
        error = errorWords(cause);
      }
    });
    return () => { current = false; };
  });

  onMount(() => {
    void run(() => flow.loadIndustry()).then(() => { initialLoadFinished = true; });
    // BrowserJobs._UpdateJobCountersThread: each visible row's values every INTERVAL_UPDATE (500 ms).
    const timer = setInterval(() => {
      nowMs = Date.now();
    }, 500);
    return () => clearInterval(timer);
  });
  /** The play page's windows (PlayApp's "retailChrome"): the browsers under the client's tabs (industryWnd.Industry). */
  const retail = getContext("retailChrome") === true;
  let browserTab = $state<"blueprints" | "facilities" | "jobs" | "research">("blueprints");
  /**
   * industryWnd.py 85 to 90: the browsers' TabGroup (groupID IndustryWindowBrowsers) - its selected tab kept in
   * settings.user.tabgroups and selected again when the window opens (TabGroup.AutoSelect), each tab hinted
   * (UI/Industry/TabBlueprints, TabFacilities, TabJobs, UI/Journal/JournalWindow/Agents/ResearchHint).
   * OnIndustryJobClient 454 to 456: a job installed or ready while another tab is selected blinks the Jobs tab
   * (Tab.Blink: the activity indicator marked new for 5 s, the label's glow waved three times over 1 s each).
   */
  const browserTabKey = $derived(`companion.user.${$identity.accountID ?? 0}.tabgroups.IndustryWindowBrowsers`);
  let browserTabRead = "";
  $effect(() => {
    const key = browserTabKey;
    if (browserTabRead === key) return;
    browserTabRead = key;
    let kept: string | null = null;
    try { kept = localStorage.getItem(key); } catch { /* the first tab */ }
    const tab = INDUSTRY_TABS.find((t) => t.id === kept);
    if (tab) browserTab = tab.id;
  });
  function chooseBrowserTab(id: "blueprints" | "facilities" | "jobs" | "research"): void {
    browserTab = id;
    if (id === "jobs") jobsTabBlink = 0;
    try { localStorage.setItem(browserTabKey, id); } catch { /* kept for the window */ }
  }
  let jobsTabBlink = $state(0);
  let jobsTabBlinkTimer: ReturnType<typeof setTimeout> | null = null;
  const blinkJobStatus = new Map<number, string>();
  let blinkJobsSeen = false;
  $effect(() => {
    const jobs = knownJobs;
    let blink = false;
    for (const job of jobs) {
      const before = blinkJobStatus.get(job.jobID);
      if (blinkJobsSeen && before !== job.status && (job.status === "running" || job.status === "ready")) blink = true;
      blinkJobStatus.set(job.jobID, job.status);
    }
    if (jobs.length) blinkJobsSeen = true;
    if (!blink || untrack(() => browserTab) === "jobs") return;
    jobsTabBlink = untrack(() => jobsTabBlink) + 1;
    if (jobsTabBlinkTimer !== null) clearTimeout(jobsTabBlinkTimer);
    jobsTabBlinkTimer = setTimeout(() => { jobsTabBlinkTimer = null; jobsTabBlink = 0; }, 5000);
  });
  // industryWnd ExpandView / CollapseView (255 to 288): expandViewBtn (Neocom/arrowDown.png, 7 px in 16, at the body's top
  // right, turned up while the view shows) hides the top - the job's view and its strip - or shows it, kept as
  // settings.user.ui industryWndIsViewCollapsed; a blueprint shown from outside (OpenOrShowBlueprint) or by a double-click
  // (OnBlueprintEntryDblClicked) shows it again. Not here: the height and fade animations.
  const viewCollapsedKey = $derived(`companion.user.${$identity.accountID ?? 0}.industryWndIsViewCollapsed`);
  let viewCollapsed = $state(false);
  $effect(() => { const key = viewCollapsedKey; try { viewCollapsed = localStorage.getItem(key) === "1"; } catch { /* expanded */ } });
  // industryWnd ExpandBrowser / CollapseBrowser (290 to 325): expandBottomBtn (arrowDown, 7 in 16, at the browser's top
  // right, 2 in and 3 up; turned up while it shows) hides the tabs and the browser - the window then 550 high and its height
  // locked - or shows them (a tab selected where none was), kept as industryWndIsBrowserCollapsed; the view's arrow is
  // hidden while the browser is collapsed and this one while the view is.
  const browserCollapsedKey = $derived(`companion.user.${$identity.accountID ?? 0}.industryWndIsBrowserCollapsed`);
  let browserCollapsed = $state(false);
  $effect(() => {
    const key = browserCollapsedKey;
    let kept = false;
    try { kept = localStorage.getItem(key) === "1"; } catch { /* expanded */ }
    browserCollapsed = kept;
    if (kept && retail) untrack(() => onBrowserCollapse?.(true));
  });
  function setBrowserCollapsed(collapsed: boolean): void {
    browserCollapsed = collapsed;
    try { localStorage.setItem(browserCollapsedKey, collapsed ? "1" : "0"); } catch { /* kept for the window */ }
    onBrowserCollapse?.(collapsed);
  }
  // industryWnd's history (HistoryBuffer, OnNewJobData 113 to 122, OnBack / OnForward / UpdateHistoryButtons 330 to 357):
  // each job view shown - its blueprint and activity - appended where it is not the last one, the entries after the
  // current dropped first; goBackBtn / goForwardBtn (38_16_223 / 38_16_224, 16 px, UI/Control/EveWindow/Previous / Next)
  // show the one before or after (ShowBlueprint with branchHistory False, not appended), each disabled at its end.
  // Not here: the buttons' blink.
  type HistoryEntry = { readonly draft: BlueprintDraft; readonly activity: IndustryActivity };
  let viewHistory = $state.raw<readonly HistoryEntry[]>([]);
  let viewHistoryAt = $state(-1);
  let historyStepping = false;
  const sameView = (a: HistoryEntry, b: HistoryEntry): boolean => a.draft.itemID === b.draft.itemID && a.draft.typeID === b.draft.typeID && a.activity === b.activity;
  $effect(() => {
    const draft = startingBlueprint, activity = chosenActivity;
    if (!draft || !activity) return;
    untrack(() => {
      if (historyStepping) { historyStepping = false; return; }
      const entry = { draft, activity };
      let list = viewHistory.slice(0, viewHistoryAt + 1);
      if (!list.length || !sameView(list[list.length - 1]!, entry)) list = [...list, entry];
      viewHistory = list;
      viewHistoryAt = list.length - 1;
    });
  });
  function stepHistory(step: -1 | 1): void {
    const at = viewHistoryAt + step, entry = viewHistory[at];
    if (!entry) return;
    viewHistoryAt = at;
    const fresh = entry.draft.itemID !== null ? knownBlueprints.find((row) => row.itemID === entry.draft.itemID) ?? entry.draft : entry.draft;
    const current = startingBlueprint && chosenActivity ? { draft: startingBlueprint, activity: chosenActivity } : null;
    historyStepping = !current || !sameView(current, { draft: fresh, activity: entry.activity });
    chooseBlueprintActivity(fresh, entry.activity);
  }
  onMount(() => { if (retail) flow.requestWords(["UI/Control/EveWindow/Previous", "UI/Control/EveWindow/Next"]); });
  function setViewCollapsed(collapsed: boolean): void {
    viewCollapsed = collapsed;
    try { localStorage.setItem(viewCollapsedKey, collapsed ? "1" : "0"); } catch { /* kept for the window */ }
  }
  const INDUSTRY_TABS: readonly { id: "blueprints" | "facilities" | "jobs" | "research"; label: string; own: string; hint: string }[] = [
    { id: "blueprints", label: "UI/Industry/Blueprints", own: "Blueprints", hint: "UI/Industry/TabBlueprints" },
    { id: "facilities", label: "UI/Industry/Facilities", own: "Facilities", hint: "UI/Industry/TabFacilities" },
    { id: "jobs", label: "UI/Industry/Jobs", own: "Jobs", hint: "UI/Industry/TabJobs" },
    { id: "research", label: "UI/Journal/JournalWindow/Agents/Research", own: "Research", hint: "UI/Journal/JournalWindow/Agents/ResearchHint" },
  ];
  onMount(() => { if (retail) flow.requestWords(INDUSTRY_TABS.map((t) => t.hint)); });
  /**
   * BrowserFacilities on the play page (browserFacilities.py, facilityEntry.py): its top row - the Owner combo (All
   * Facilities, Public Facilities, Corp-Owned: a facility owned by the pilot's corporation or not), the Activity
   * combo (All Activities and the six), range, and a quick filter on the name, owner and type. The columns are Jumps,
   * Security, Facility, one per activity (its icon and the system cost index), Tax with an activity chosen, Facility Type,
   * Owner. Range and the Jumps column use the standard stargate route, independent of autopilot settings.
   */
  const CLIENT_ACTIVITIES: readonly { id: IndustryActivity; label: string; icon: string }[] = [
    { id: "manufacturing", label: "UI/Industry/ActivityManufacturing", icon: "manufacturing" },
    { id: "research_material", label: "UI/Industry/ActivityMaterialEfficiencyResearch", icon: "researchmaterial" },
    { id: "research_time", label: "UI/Industry/ActivityTimeEfficiencyResearch", icon: "researchtime" },
    { id: "copying", label: "UI/Industry/ActivityCopying", icon: "copying" },
    { id: "invention", label: "UI/Industry/ActivityInvention", icon: "invention" },
    { id: "reaction", label: "UI/Industry/ActivityReaction", icon: "reaction" },
  ];
  let facOwner = $state<"any" | "npc" | "corp">("any");
  const facilityActivities = CLIENT_ACTIVITY_ORDER.map(id => CLIENT_ACTIVITIES.find(activity => activity.id === id)!);
  let facActivity = $state<IndustryActivity | "">("");
  let facFilter = $state("");
  // OnOwnerCombo and OnActivityCombo keep BrowserFacilitiesOwner (OWNER_ANY 0, OWNER_NPC 1, OWNER_CORP 2) and
  // BrowserFacilitiesActivity (the activityID, 0 for all), as the range below.
  const FAC_OWNERS = ["any", "npc", "corp"] as const;
  const facChoiceKey = (name: "Owner" | "Activity") => `companion.user.${$identity.accountID ?? 0}.BrowserFacilities${name}`;
  $effect(() => {
    let owner: string | null = null, activity: string | null = null;
    try { owner = localStorage.getItem(facChoiceKey("Owner")); activity = localStorage.getItem(facChoiceKey("Activity")); } catch { /* all */ }
    facOwner = FAC_OWNERS[Number(owner)] ?? "any";
    facActivity = CLIENT_ACTIVITY_ORDER.find((id) => String(activityIDOf(id)) === activity) ?? "";
  });
  function keepFacChoice(name: "Owner" | "Activity"): void {
    const value = name === "Owner" ? FAC_OWNERS.indexOf(facOwner) : facActivity ? activityIDOf(facActivity) : 0;
    try { localStorage.setItem(facChoiceKey(name), String(value)); } catch { /* kept for the window */ }
  }
  const FACILITY_RANGES = [
    { value: 0, label: "UI/Generic/CurrentSystem", fallback: "Current System" },
    { value: 5, label: "UI/Industry/RangeWithin5Jumps", fallback: "Within 5 jumps" },
    { value: 10, label: "UI/Industry/RangeWithin10Jumps", fallback: "Within 10 jumps" },
    { value: -1, label: "UI/Generic/CurrentRegion", fallback: "Current Region" },
    { value: -2, label: "UI/Industry/RangeMaxSkill", fallback: "Within skill range" },
  ] as const;
  type FacilityRange = typeof FACILITY_RANGES[number]["value"];
  let facRange = $state<FacilityRange>(0);
  const facRangeKey = $derived(`companion.user.${$identity.accountID ?? 0}.industry.BrowserFacilitiesRange`);
  $effect(() => {
    let saved = 0;
    try { saved = Number(localStorage.getItem(facRangeKey)); } catch { /* default */ }
    facRange = FACILITY_RANGES.find(option => option.value === saved)?.value ?? 0;
  });
  function selectFacilityRange(value: string): void {
    facRange = FACILITY_RANGES.find(option => String(option.value) === value)?.value ?? 0;
    try { localStorage.setItem(facRangeKey, String(facRange)); } catch { /* keep it for the window */ }
  }

  let facilitySystems = $state.raw<Awaited<ReturnType<AppFlow["industryFacilitySystems"]>> | null>(null);
  let costIndexMaxima = $state.raw<Awaited<ReturnType<AppFlow["industryCostIndexMaxima"]>>>({});
  const facilityOrigin = $derived($flight.status?.solarSystemID ?? $station.online?.solarSystemID ?? $industry.solarSystemID);
  $effect(() => {
    const origin = facilityOrigin;
    if (!retail || browserTab !== "facilities" || origin === null) return;
    const systems = [...new Set(usableFacilities.map(row => row.solarSystemID))];
    let current = true;
    facilitySystems = null;
    if (systems.length) void flow.industryFacilitySystems(origin, systems).then(value => {
      if (current) facilitySystems = value;
    }).catch(() => {});
    return () => { current = false; };
  });

  // BrowserJobs.GetScrollList: each job's jumps max(0, jobData.distance), the job's facility's distance from the pilot
  // (as the Facilities tab reads it); JobEntry.AddColumnJumps shows the count, or the infinity icon where unreachable
  let jobSystems = $state.raw<Awaited<ReturnType<AppFlow["industryFacilitySystems"]>> | null>(null);
  $effect(() => {
    const origin = facilityOrigin;
    if (!retail || browserTab !== "jobs" || origin === null) return;
    // The filtered list, not the shown one: a sorted list reads jobSystems (the jumps column's sort value), so reading
    // it here would fetch again on every answer.
    const systems = [...new Set(filteredJobs.map(job => job.solarSystemID).filter((id): id is number => typeof id === "number" && id !== origin))];
    let current = true;
    if (systems.length) void flow.industryFacilitySystems(origin, systems).then(value => {
      if (current) jobSystems = value;
    }).catch(() => {});
    return () => { current = false; };
  });

  // BrowserBlueprints.GetBlueprintsData: each blueprint's jumps bpData.GetDistance() - its facility's distance from the
  // pilot, read the way the jobs' are; BlueprintEntry.AddColumnJumps the count, or the infinity icon where unreachable.
  let bpSystems = $state.raw<Awaited<ReturnType<AppFlow["industryFacilitySystems"]>> | null>(null);
  $effect(() => {
    const origin = facilityOrigin;
    if (!retail || browserTab !== "blueprints" || origin === null) return;
    const systems = [...new Set(ownerBlueprints.map((b) => b.solarSystemID).filter((id): id is number => typeof id === "number" && id !== origin))];
    let current = true;
    if (systems.length) void flow.industryFacilitySystems(origin, systems).then((value) => { if (current) bpSystems = value; }).catch(() => {});
    return () => { current = false; };
  });
  /**
   * BlueprintEntry's Location column (shown while the inventory location combo is on all, which the page always is):
   * bpData.GetLocationName - its location's GetName, a station's StationItems ('UI/Inventory/ItemHangar') where the
   * blueprint sits in the facility's own hangar, else the container's name.
   */
  function blueprintLocationName(b: IndustryBlueprintRow): string {
    const division = divisionName(b.locationFlagID) || (b.ownerID !== undefined && b.ownerID === corporationRows?.ownerID ? divisionName(b.flagID) : "");
    if (b.facilityID !== null && division) return division;
    if (b.facilityID !== null && b.locationID === b.facilityID) return industryWord("UI/Inventory/ItemHangar") || "Item hangar";
    const known = $names.resolved[nameKey("evelocation", b.locationID)] || industryWord("UI/Inventory/UnnamedContainer") || "Unnamed container";
    return b.facilityID === null && b.solarSystemID !== null ? `${systemName(b.solarSystemID)} - ${known}` : known;
  }
  $effect(() => {
    if (!retail || browserTab !== "blueprints") return;
    const refs = [...new Set(ownerBlueprints.filter((b) => b.facilityID === null || (b.locationID !== b.facilityID && !hangarDivisionOf(b.locationFlagID))).map((b) => b.locationID))];
    if (refs.length) flow.requestNames(refs.map((id) => ({ kind: "evelocation" as const, id })));
  });
  /** GetAvailabilityText (mixins.py 168 to 176): Installed in a job, else Impounded, else Non-facility without a facility, else Available. */
  function blueprintAvailability(b: IndustryBlueprintRow): string {
    if (b.jobID !== null) return industryWord("UI/Industry/Installed") || "Installed";
    if (b.isImpounded) return industryWord("UI/Industry/Impounded") || "Impounded";
    if (b.facilityID === null) return industryWord("UI/Industry/NonFacility") || "Non-facility";
    return industryWord("UI/Industry/Available") || "Available";
  }
  /** A blueprint row's jumps: 0 in the pilot's system, the count, null where unreachable, undefined while unread. */
  function blueprintJumps(b: IndustryBlueprintRow): number | null | undefined {
    if (b.solarSystemID === null) return undefined;
    return b.solarSystemID === facilityOrigin ? 0 : bpSystems?.get(b.solarSystemID)?.jumps;
  }

  // industry/mixins.py GetOutputLocationName: UI/Industry/Hangar where the output goes to the facility itself, else
  // the output location's cfg.evelocations name (UI/Inventory/UnnamedContainer where it has none), with the name of the
  // hangar division after it where the output goes to one of the corporation's
  function jobOutputName(job: { readonly facilityID: number; readonly outputLocationID: number; readonly outputFlagID: number }): string {
    if (job.outputLocationID && job.outputLocationID === job.facilityID) return industryWord("UI/Industry/Hangar") || "Hangar";
    if (!job.outputLocationID) return "";
    const division = divisionName(job.outputFlagID);
    const known = $names.resolved[nameKey("evelocation", job.outputLocationID)];
    if (division) return known ? `${known} (${division})` : division;
    return known || industryWord("UI/Inventory/UnnamedContainer") || "Unnamed container";
  }
  $effect(() => {
    if (!retail || browserTab !== "jobs") return;
    const refs = [...new Set(ownerJobs.filter((job) => job.outputLocationID && job.outputLocationID !== job.facilityID).map((job) => job.outputLocationID))];
    if (refs.length) flow.requestNames(refs.map((id) => ({ kind: "evelocation" as const, id })));
  });

  let securityBySystem = $state<ReadonlyMap<number, number>>(new Map());
  $effect(() => {
    if (!retail || (browserTab !== "facilities" && browserTab !== "jobs") || securityBySystem.size) return;
    void flow.loadStarMap().then((map) => {
      securityBySystem = new Map(map.systems.filter((s) => typeof s[8] === "number").map((s) => [s[0], s[8] as number]));
    }).catch(() => {});
  });
  $effect(() => {
    if (!retail || browserTab !== "facilities") return;
    const refs = $industry.facilities.flatMap((f) => [{ kind: "type" as const, id: f.typeID }, { kind: "typeGroup" as const, id: f.typeID }, { kind: "typeCategory" as const, id: f.typeID }, { kind: "owner" as const, id: f.ownerID }]);
    if (refs.length) flow.requestNames(refs);
  });
  $effect(() => {
    if (!retail || browserTab !== "facilities") return;
    let current = true;
    void flow.industryCostIndexMaxima().then(maxima => {
      if (current) costIndexMaxima = maxima;
    }).catch(() => {});
    return () => { current = false; };
  });
  function facilityCostFill(activity: IndustryActivity, amount: number): number {
    const maximum = costIndexMaxima[activity] ?? 1;
    return Math.min(1, amount / (maximum > 0 ? maximum : 1)) * 100;
  }
  /** mixins.py FacilityData.GetTypeName (280): a station is its category's name, a structure "type - group". */
  function facilityTypeName(f: { readonly facilityID: number; readonly typeID: number }): string {
    if (isStation(f.facilityID)) return resolvedName($names.resolved, "typeCategory", f.typeID, "");
    return `${typeName(f.typeID)} - ${resolvedName($names.resolved, "typeGroup", f.typeID, "")}`;
  }
  /** FacilityEntry.GetHeaders, GetDefaultColumnWidth and GetFixedColumns (98 to 162). */
  const facColumns = $derived.by((): readonly ScrollColumn[] => [
    { id: "jumps", label: "UI/Common/Jumps", own: "Jumps" }, { id: "security", label: "UI/Common/Security", own: "Security" },
    { id: "facility", label: "UI/Industry/Facility", own: "Facility", width: 230 },
    ...facilityActivities.map((a) => ({ id: a.id, label: a.label, own: ACTIVITY_LABELS[a.id], width: viewMode === 1 ? 36 : 22, fixed: true })),
    ...(facActivity ? [{ id: "tax", label: "UI/Industry/Tax", own: "Tax" }] : []),
    { id: "type", label: "UI/Industry/FacilityType", own: "Facility Type" }, { id: "owner", label: "UI/Common/Owner", own: "Owner", width: 230 },
  ]);
  /** FacilityEntry.GetColumnSortValues (123 to 148): -1 jumps for the facility the pilot is docked in. */
  function facilitySortValue(f: (typeof usableFacilities)[number], column: string): JobSortValue | undefined {
    if (column === "jumps") return f.facilityID === $station.online?.stationID ? -1 : f.solarSystemID === facilityOrigin ? 0 : facilitySystems?.get(f.solarSystemID)?.jumps ?? Number.MAX_SAFE_INTEGER;
    if (column === "security") return securityBySystem.get(f.solarSystemID) ?? 0;
    if (column === "facility") return facilityName(f.facilityID);
    if (column === "tax") return Number.parseFloat(facilityTaxTexts.get(`${f.facilityID}:${facActivity}`) ?? "") || f.tax || 0;
    if (column === "type") return facilityTypeName(f);
    if (column === "owner") return resolvedName($names.resolved, "owner", f.ownerID, "").toLowerCase();
    return facilityActivities.some((a) => a.id === column) ? f.systemCostIndexes?.[column as IndustryActivity] ?? -1 : undefined;
  }
  const shownFacilities = $derived(sortRows("InstallationBrowser", facColumns, filteredFacilities, facilitySortValue));
  const filteredFacilities = $derived.by(() => {
    const corp = $station.online?.corporationID ?? null;
    const q = facFilter.trim().toLowerCase();
    return usableFacilities.filter((f) => {
      if (facActivity && !f.activities.includes(facActivity)) return false;
      if (facOwner !== "any" && (f.ownerID === corp) !== (facOwner === "corp")) return false;
      if (q && !(facilityName(f.facilityID) + resolvedName($names.resolved, "owner", f.ownerID, "") + facilityTypeName(f)).toLowerCase().includes(q)) return false;
      if (f.solarSystemID === facilityOrigin) return true;
      if (f.solarSystemID >= 31000000 && f.solarSystemID < 32000000) return false;
      if (facRange === -2) return true;
      if (facRange === 0) return false;
      const place = facilitySystems?.get(f.solarSystemID);
      if (facRange === -1) return place?.sameRegion === true;
      return (place?.jumps ?? Infinity) <= facRange;
    });
  });
  const INDUSTRY_TAB_WORDS = [...INDUSTRY_TABS.map((t) => t.label), ...CLIENT_ACTIVITIES.map((a) => a.label),
    "UI/Industry/AllFacilities", "UI/Industry/PublicFacilities", "UI/Industry/CorpOwnedFacilities", "UI/Industry/AllActivities",
    "UI/Common/Jumps", "UI/Common/Security", "UI/Industry/Facility", "UI/Industry/Tax", "UI/Industry/FacilityType", "UI/Common/Owner",
    "UI/Industry/NoFacilitiesFound", "UI/Common/LocationTypes/Unreachable",
    "UI/Industry/SystemCostIndex", "UI/Industry/SystemCostIndexHint", ...FACILITY_RANGES.map(range => range.label)];
  $effect(() => { if (retail) flow.requestWords(INDUSTRY_TAB_WORDS); });
  /**
   * BrowserBlueprints on the play page (browserBlueprints.py, blueprintEntry.py): its top row - the Owner combo (Owned
   * by Me; the corporation's are not read), the Facility combo (All Facilities, then each facility holding blueprints
   * with their count), the Blueprint Type combo (All Blueprints, Originals, Copies), a quick filter - and the scroll's
   * columns Blueprint, Material Efficiency, Time Efficiency (gauges of 10 and 20), Runs Remaining (the infinity mark
   * for an original), Activities (the six small icons, the blueprint's own lit - a click opens the job's view on that
   * activity), Jumps and Facility (with All Facilities), Group, Availability. A blueprint in a job is dimmed (0.15).
   */
  let bpFacility = $state<number | null>(null);
  /**
   * BrowserBlueprints' blueprint type combo (GetBlueprintTypeComboOptions 376 to 388: All Blueprints, Originals, Copies,
   * Ancient Relics, Reaction Formulas) and IsFilteredOut 576 to 589: Originals and Copies leave out reaction formulas
   * (the blueprint's group in industry.const REACTION_GROUPS - the four '... Reaction Formulas' groups) and ancient
   * relics (category Ancient Relics). The choice is kept (BrowserBlueprintsBlueprintType, 1 to 5).
   */
  type BpKind = "all" | "original" | "copy" | "relic" | "formula";
  const BP_KINDS: readonly { readonly kind: BpKind; readonly value: number; readonly label: string; readonly own: string }[] = [
    { kind: "all", value: 1, label: "UI/Industry/AllBlueprints", own: "All Blueprints" },
    { kind: "original", value: 2, label: "UI/Industry/Originals", own: "Originals" },
    { kind: "copy", value: 3, label: "UI/Industry/Copies", own: "Copies" },
    { kind: "relic", value: 4, label: "UI/Industry/AncientRelics", own: "Ancient Relics" },
    { kind: "formula", value: 5, label: "UI/Industry/ReactionFormulas", own: "Reaction Formulas" },
  ];
  let bpKind = $state<BpKind>("all");
  /**
   * The filter field (browserBlueprints.py 100 to 101: a QuickFilterEdit, maxLength 64). quickFilter.py: the hint
   * UI/Common/Search, a clear button hinted UI/Calendar/Hints/Clear, and the list re-filtered 0.4 s after the first key
   * (SetQuickFilterInput / _SetQuickFilterInput), at once on Return or when the field loses focus (RegisterInput), and
   * only when the text has changed (DoReload's lastStrFilter).
   */
  let bpFilter = $state("");
  let bpFilterInput = $state("");
  let bpFilterTimer: ReturnType<typeof setTimeout> | null = null;
  function applyBpFilter(): void {
    if (bpFilter !== bpFilterInput) bpFilter = bpFilterInput;
  }
  function typeBpFilter(event: Event): void {
    bpFilterInput = (event.currentTarget as HTMLInputElement).value;
    if (bpFilterTimer !== null) return;
    bpFilterTimer = setTimeout(() => { bpFilterTimer = null; applyBpFilter(); }, 400);
  }
  function clearBpFilter(): void {
    bpFilterInput = "";
    applyBpFilter();
  }
  /**
   * The category / group combo (UpdateCategoryGroupCombo 406 to 416, GetGroupsByCategories 418 to 437): All Groups,
   * then each category of the listed blueprints' products (the blueprint itself where it makes nothing) with its groups
   * indented under it, sorted by name; kept as BrowserBlueprintsCategoryGroup. Its choice filters after the others
   * (GetFilteredBlueprints 509 to 522). The page keys a category or group by its name - it reads names, not IDs.
   */
  let bpGroup = $state("");
  /** browserBlueprints.py: each choice kept for the pilot's own blueprints and, with Corp after its name, for the corporation's. */
  const bpUserKey = (name: string) => `companion.user.${$identity.accountID ?? 0}.${name}${corporationShown ? "Corp" : ""}`;
  let bpKindRead = "";
  $effect(() => {
    const key = bpUserKey("BrowserBlueprintsBlueprintType");
    if (bpKindRead === key) return;
    bpKindRead = key;
    let kept: string | null = null;
    let group: string | null = null;
    try { kept = localStorage.getItem(key); group = localStorage.getItem(bpUserKey("BrowserBlueprintsCategoryGroup")); } catch { /* defaults */ }
    bpKind = BP_KINDS.find((k) => String(k.value) === kept)?.kind ?? "all";
    bpGroup = group ?? "";
  });
  function chooseBpKind(event: Event): void {
    bpKind = (event.currentTarget as HTMLSelectElement).value as BpKind;
    try { localStorage.setItem(bpUserKey("BrowserBlueprintsBlueprintType"), String(BP_KINDS.find((k) => k.kind === bpKind)?.value ?? 1)); } catch { /* kept for the window */ }
  }
  function chooseBpGroup(event: Event): void {
    bpGroup = (event.currentTarget as HTMLSelectElement).value;
    try { localStorage.setItem(bpUserKey("BrowserBlueprintsCategoryGroup"), bpGroup); } catch { /* kept for the window */ }
  }
  function bpProductOrBlueprint(b: { readonly typeID: number }): number {
    return $industry.definitions[b.typeID]?.productTypeID || b.typeID;
  }
  function bpIsRelic(b: { readonly typeID: number }): boolean {
    return resolvedName($names.resolved, "typeCategory", b.typeID, "") === "Ancient Relics";
  }
  function bpIsFormula(b: { readonly typeID: number }): boolean {
    return / Reaction Formulas$/.test(resolvedName($names.resolved, "typeGroup", b.typeID, ""));
  }
  $effect(() => {
    if (!retail || browserTab !== "blueprints") return;
    const refs = ownerBlueprints.flatMap(b => {
      const product = $industry.definitions[b.typeID]?.productTypeID;
      return [
        { kind: "type" as const, id: b.typeID }, { kind: "typeGroup" as const, id: b.typeID }, { kind: "typeCategory" as const, id: b.typeID },
        ...(product ? [{ kind: "typeGroup" as const, id: product }, { kind: "typeCategory" as const, id: product }] : []),
      ];
    });
    if (refs.length) flow.requestNames(refs);
  });
  /**
   * BrowserBlueprints.UpdateFacilityCombo (200 to 229): All Facilities, UI/ScienceAndIndustry/ScienceAndIndustryWindow/
   * NonFacilityLocationsNumberOfBlueprints for the blueprints with no facility (FACILITY_NONE, -2 here), and each
   * facility - GetFacilityLabel 263 to 269: UI/Industry/CurrentStation for the one docked at, else GetFacilityLabelWithJump
   * (LocationNumberOfBlueprintsNumberOfJumps, or LocationNumberOfBlueprints where unreachable); sorted by
   * _GetFacilitySortKey 254 to 261 (All -3, None -2, the docked one -1, the rest by their jumps). The choice is kept
   * (BrowserBlueprintsFacilities); GetDefaultFacilitySelection 232 to 245 starts on the station docked at, else All.
   */
  const FACILITY_NONE = -2;
  const dockedFacilityID = $derived($station.online?.stationID ?? $station.online?.structureID ?? null);
  const bpFacilityKey = $derived(bpUserKey("BrowserBlueprintsFacilities"));
  let bpFacilityRead = "";
  $effect(() => {
    const key = bpFacilityKey;
    if (bpFacilityRead === key) return;
    bpFacilityRead = key;
    let saved: string | null = null;
    try { saved = localStorage.getItem(key); } catch { /* default */ }
    const docked = untrack(() => dockedFacilityID);
    bpFacility = saved === null || saved === "current" ? docked : saved === "all" ? null : Number(saved);
  });
  function chooseBpFacility(event: Event): void {
    const raw = (event.currentTarget as HTMLSelectElement).value;
    bpFacility = raw === "" ? null : Number(raw);
    try { localStorage.setItem(bpFacilityKey, bpFacility === null ? "all" : bpFacility === dockedFacilityID ? "current" : String(bpFacility)); } catch { /* kept for the window */ }
  }
  const bpFacilityCounts = $derived.by(() => {
    const counts = new Map<number, number>();
    for (const b of ownerBlueprints) {
      const key = b.facilityID ?? FACILITY_NONE;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    if (bpFacility !== null && !counts.has(bpFacility)) counts.set(bpFacility, 0);
    return counts;
  });
  const bpFacilityOptions = $derived.by((): readonly { readonly id: number | null; readonly label: string }[] => {
    const word = (label: string, args: Record<string, string | number>, own: string) => summaryWord(label, args, own);
    const rows: { id: number | null; label: string; sort: number }[] = [{ id: null, label: industryWord("UI/Industry/AllFacilities") || "All Facilities", sort: -3 }];
    for (const [id, count] of bpFacilityCounts) {
      if (id === FACILITY_NONE) {
        rows.push({ id, label: word("UI/ScienceAndIndustry/ScienceAndIndustryWindow/NonFacilityLocationsNumberOfBlueprints", { blueprints: count }, `Other locations (${count})`), sort: -2 });
        continue;
      }
      if (id === dockedFacilityID) { rows.push({ id, label: industryWord("UI/Industry/CurrentStation") || "Current Station", sort: -1 }); continue; }
      const system = ownerBlueprints.find((b) => b.facilityID === id)?.solarSystemID ?? null;
      const jumps = system === null ? undefined : system === facilityOrigin ? 0 : bpSystems?.get(system)?.jumps;
      const name = facilityName(id);
      rows.push(typeof jumps === "number"
        ? { id, label: word("UI/ScienceAndIndustry/ScienceAndIndustryWindow/LocationNumberOfBlueprintsNumberOfJumps", { locationName: id, blueprints: count, jumps }, `${name} (${count}) - ${jumps} jumps`), sort: jumps }
        : { id, label: word("UI/ScienceAndIndustry/ScienceAndIndustryWindow/LocationNumberOfBlueprints", { locationName: id, blueprints: count }, `${name} (${count})`), sort: Number.MAX_SAFE_INTEGER });
    }
    return rows.sort((x, y) => x.sort - y.sort);
  });
  /**
   * BrowserBlueprints.GetSettingsMenu (127 to 132), the cog's menu: Show Blueprints in Use, Show Available Blueprints
   * Only and Show Blueprint Counter, each kept (settings.user.ui industryShowBlueprintsInUse, ...AvailableBlueprintsOnly,
   * ...BlueprintCounter, all on by default). IsFilteredOut hides a blueprint in a job while the first is off and an
   * impounded one while the second is on; the Availability column shows while the second is off or the facility is Other
   * locations (showImpounded); the counter under the list (UpdateFilterText) while the third is on.
   */
  const BP_SETTINGS = { inUse: "industryShowBlueprintsInUse", availableOnly: "industryShowAvailableBlueprintsOnly", counter: "industryShowBlueprintCounter" } as const;
  type BpSetting = keyof typeof BP_SETTINGS;
  let bpSettings = $state<Record<BpSetting, boolean>>({ inUse: true, availableOnly: true, counter: true });
  const bpSettingKey = (name: BpSetting) => `companion.user.${$identity.accountID ?? 0}.${BP_SETTINGS[name]}`;
  $effect(() => {
    const read = (name: BpSetting): boolean => {
      try { const saved = localStorage.getItem(bpSettingKey(name)); return saved === null ? true : saved === "1"; } catch { return true; }
    };
    bpSettings = { inUse: read("inUse"), availableOnly: read("availableOnly"), counter: read("counter") };
  });
  function toggleBpSetting(name: BpSetting): void {
    bpSettings = { ...bpSettings, [name]: !bpSettings[name] };
    try { localStorage.setItem(bpSettingKey(name), bpSettings[name] ? "1" : "0"); } catch { /* kept for the window */ }
  }
  const bpSettingsMenu = new ContextMenu();
  onDestroy(() => bpSettingsMenu.close());
  function openBpSettings(event: MouseEvent): void {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    bpSettingsMenu.open(box.left, box.bottom, [
      { label: industryWord("UI/Industry/ShowBlueprintsInUse") || "Show Blueprints in Use", checkbox: true, checked: bpSettings.inUse, run: () => toggleBpSetting("inUse") },
      { label: industryWord("UI/Industry/ShowAvailableOnly") || "Show Available Blueprints Only", checkbox: true, checked: bpSettings.availableOnly, run: () => toggleBpSetting("availableOnly") },
      { label: industryWord("UI/Industry/ShowBlueprintCounter") || "Show Blueprint Counter", checkbox: true, checked: bpSettings.counter, run: () => toggleBpSetting("counter") },
    ]);
  }
  /** UpdateFilterText's numbers: the blueprints in the chosen facility (numBpInFacility) and all the pilot's (GetTotalNumBlueprints). */
  const bpInFacility = $derived(ownerBlueprints.filter((b) => bpFacility === null ? b.facilityID !== null : bpFacility === FACILITY_NONE ? b.facilityID === null : b.facilityID === bpFacility).length);
  /** GetFacilityLabelFromID: All Facilities; Current Station for the one docked at; else the facility's name. */
  const bpLocationLabel = $derived(bpFacility === null ? (industryWord("UI/Industry/AllFacilities") || "All Facilities")
    : bpFacility === FACILITY_NONE ? (industryWord("UI/Industry/OtherLocations") || "Other Locations")
    : bpFacility === ($station.online?.stationID ?? $station.online?.structureID ?? null) ? (industryWord("UI/Industry/CurrentStation") || "Current Station")
    : facilityName(bpFacility));
  function bpCounterMarkup(label: string, args: Record<string, string | number>, own: string): string {
    const template = $words.templates[label];
    return typeof template === "string" ? formatTemplate(template, args, { nameOf: () => "" }) : own;
  }
  /**
   * BrowserBlueprints' inventory location combo (UpdateInvLocationCombo 327 to 339, GetInvLocations 293 to 302): with a
   * facility chosen, each location holding its blueprints (its ID and flag, so each of the corporation's hangar divisions
   * is one - inventoryLocationKey), named by GetLocationName and sorted, with UI/Industry/AllInventoryLocations first unless there is just one; with All
   * Facilities only All. The choice is kept (BrowserBlueprintsInvLocation) and falls back to the first option;
   * IsFilteredOut keeps the chosen location's blueprints; the Location column shows only on All (showLocation).
   */
  let bpLocationSaved = $state<string | null>(null);
  const bpLocationKey = $derived(bpUserKey("BrowserBlueprintsInvLocation"));
  $effect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem(bpLocationKey) || null; } catch { /* default */ }
    bpLocationSaved = saved;
  });
  const bpLocationOptions = $derived.by((): readonly { readonly id: string | null; readonly label: string }[] => {
    const all = { id: null, label: industryWord("UI/Industry/AllInventoryLocations") || "All inventory locations" };
    if (bpFacility === null || bpFacility === FACILITY_NONE) return [all];
    const seen = new Map<string, string>();
    for (const b of ownerBlueprints) if (b.facilityID === bpFacility && !seen.has(inventoryLocationKey(b))) seen.set(inventoryLocationKey(b), blueprintLocationName(b));
    const located = [...seen].map(([id, label]) => ({ id, label })).sort((x, y) => x.label.localeCompare(y.label));
    return located.length === 1 ? located : [all, ...located];
  });
  const bpLocation = $derived(bpLocationOptions.some((o) => o.id === bpLocationSaved) ? bpLocationSaved : bpLocationOptions[0]?.id ?? null);
  const bpShowLocation = $derived(bpLocation === null);
  function chooseBpLocation(event: Event): void {
    const raw = (event.currentTarget as HTMLSelectElement).value;
    bpLocationSaved = raw || null;
    try { if (bpLocationSaved === null) localStorage.removeItem(bpLocationKey); else localStorage.setItem(bpLocationKey, bpLocationSaved); } catch { /* kept for the window */ }
  }
  const bpBeforeGroup = $derived.by(() => {
    const q = bpFilter.trim().toLowerCase();
    return ownerBlueprints.filter((b) => {
      if (bpFacility === FACILITY_NONE ? b.facilityID !== null : bpFacility !== null && b.facilityID !== bpFacility) return false;
      if (bpLocation !== null && inventoryLocationKey(b) !== bpLocation) return false;
      if (!bpSettings.inUse && b.jobID !== null) return false;
      if (bpSettings.availableOnly && b.isImpounded) return false;
      if (bpKind === "original" || bpKind === "copy") {
        if (bpIsFormula(b) || bpIsRelic(b)) return false;
        if (b.original !== (bpKind === "original")) return false;
      } else if (bpKind === "formula" ? !bpIsFormula(b) : bpKind === "relic" && !bpIsRelic(b)) return false;
      const product = $industry.definitions[b.typeID]?.productTypeID;
      if (q && !matchesIndustryFilter(q, b.itemID, [
        typeName(b.typeID),
        b.facilityID === null ? "" : facilityName(b.facilityID),
        blueprintLocationName(b),
        product ? resolvedName($names.resolved, "typeGroup", product, "") : "",
        product ? resolvedName($names.resolved, "typeCategory", product, "") : "",
      ])) return false;
      return true;
    }).sort((x, y) => typeName(x.typeID).localeCompare(typeName(y.typeID)));
  });
  const bpGroupOptions = $derived.by(() => {
    const byCategory = new Map<string, Set<string>>();
    for (const b of bpBeforeGroup) {
      const id = bpProductOrBlueprint(b);
      const category = resolvedName($names.resolved, "typeCategory", id, "");
      const group = resolvedName($names.resolved, "typeGroup", id, "");
      if (!category) continue;
      if (!byCategory.has(category)) byCategory.set(category, new Set());
      if (group) byCategory.get(category)!.add(group);
    }
    const rows: { value: string; label: string; indent: boolean }[] = [{ value: "", label: industryWord("UI/Industry/AllGroups") || "All Groups", indent: false }];
    for (const category of [...byCategory.keys()].sort()) {
      rows.push({ value: `c\u001f${category}`, label: category, indent: false });
      for (const group of [...byCategory.get(category)!].sort()) rows.push({ value: `g\u001f${category}\u001f${group}`, label: group, indent: true });
    }
    return rows;
  });
  const bpGroupShown = $derived(bpGroupOptions.some((o) => o.value === bpGroup) ? bpGroup : "");
  const bpShowAvailability = $derived(!bpSettings.availableOnly || bpFacility === FACILITY_NONE);
  /** BlueprintEntry.GetHeaders, GetDefaultColumnWidth and GetFixedColumns (187 to 219). */
  const bpColumns = $derived.by((): readonly ScrollColumn[] => [
    { id: "blueprint", label: "UI/Industry/Blueprint", own: "Blueprint", width: 230 },
    { id: "me", label: "UI/Industry/MaterialEfficiency", own: "Material Efficiency", width: 80 },
    { id: "te", label: "UI/Industry/TimeEfficiency", own: "Time Efficiency", width: 80 },
    { id: "runs", label: "UI/Industry/RunsRemaining", own: "Runs Remaining", width: 94 },
    { id: "activities", label: "UI/Industry/Activities", own: "Activities", width: viewMode === 1 ? 157 : 120, fixed: true },
    ...(bpFacility === null ? [{ id: "jumps", label: "UI/Common/Jumps", own: "Jumps" }, { id: "facility", label: "UI/Industry/Facility", own: "Facility", width: 200 }] : []),
    ...(bpShowLocation ? [{ id: "location", label: "UI/Industry/InventoryLocation", own: "Location" }] : []),
    { id: "group", label: "UI/Common/Group", own: "Group" },
    ...(bpShowAvailability ? [{ id: "availability", label: "UI/ScienceAndIndustry/ScienceAndIndustryWindow/Availability", own: "Availability" }] : []),
  ]);
  /** BlueprintEntry.GetColumnSortValues (223 to 241): an original's runs are -1, so originals come first. */
  function blueprintSortValue(b: IndustryBlueprintRow, column: string): JobSortValue | undefined {
    if (column === "blueprint") return typeName(b.typeID).toLowerCase();
    if (column === "me") return b.materialEfficiency;
    if (column === "te") return b.timeEfficiency;
    if (column === "runs") return b.original ? -1 : b.runs;
    if (column === "activities") return blueprintActivities(b).reduce((sum, activity) => sum + 2 ** (JOB_ACTIVITY_ORDER.length - JOB_ACTIVITY_ORDER.indexOf(activity)), 0);
    if (column === "jumps") return blueprintJumps(b) ?? Number.MAX_SAFE_INTEGER;
    if (column === "facility") return b.facilityID === null ? "" : facilityName(b.facilityID).toLowerCase();
    if (column === "location") return blueprintLocationName(b);
    if (column === "group") return resolvedName($names.resolved, "typeGroup", bpProductOrBlueprint(b), "");
    return column === "availability" ? blueprintAvailability(b) : undefined;
  }
  const bpInGroup = $derived.by(() => {
    if (!bpGroupShown) return bpBeforeGroup;
    const [kind, category, group] = bpGroupShown.split("\u001f");
    return bpBeforeGroup.filter((b) => {
      const id = bpProductOrBlueprint(b);
      return kind === "g" ? resolvedName($names.resolved, "typeGroup", id, "") === group && resolvedName($names.resolved, "typeCategory", id, "") === category
        : resolvedName($names.resolved, "typeCategory", id, "") === category;
    });
  });
  const shownBlueprints = $derived(sortRows("BlueprintBrowser", bpColumns, bpInGroup, blueprintSortValue));
  /** An activity's icon pressed on a blueprint's row (BlueprintEntry.OnActivityBtn): the job's view on that work. */
  function chooseBlueprintActivity(blueprint: BlueprintDraft, activity: IndustryActivity): void {
    startJobFor(blueprint);
    chosenActivity = activity;
    applyJobSettings();
    if (!cannotAsk) askToConfirm();
  }
  /**
   * BrowserJobs on the play page (browserJobs.py, jobEntry.py, industry/mixins.py): its top row - Owner (Owned by Me),
   * Status (All Active Jobs, In Progress, Ready, Halted, History), Activity (All Activities and the six) - the
   * Installer combo only for the corporation's jobs (UpdateInstallerCombo), so not here - and the scroll's columns: the status icon (industryUIConst.GetStatusIconAndColor), Status
   * (JobStateContainer: a Deliver button on a ready job, else GetJobStateLabel - the time left over a progress gauge
   * coloured by the activity, or Succeeded / Failed / Cancelled), Runs ("x N"), Activity (its icon), Blueprint, Jumps,
   * Security, Facility, Output Location, Install Date, End Date; Deliver Selected / Deliver All Jobs at the bottom.
   */
  let jobStatus = $state<"active" | "running" | "ready" | "paused" | "history">("active");
  /**
   * The status combo's choice is kept (OnStatusCombo: settings.user.ui IndustryJobBrowserStatus, by browserJobs.py's
   * own STATUS_* values; UpdateStatusCombo restores it, All Active Jobs by default). The activity combo's prefsKey=
   * never reaches carbonui's Combo, which reads only 'prefskey', so its choice is not kept: All Activities on each open.
   */
  const JOB_STATUS_SETTING = { active: 2, running: 4, ready: 3, paused: 5, history: 1 } as const;
  const jobStatusKey = $derived(`companion.user.${$identity.accountID ?? 0}.IndustryJobBrowserStatus`);
  $effect(() => {
    let saved = NaN;
    try { saved = Number(localStorage.getItem(jobStatusKey)); } catch { /* default */ }
    const found = (Object.keys(JOB_STATUS_SETTING) as (keyof typeof JOB_STATUS_SETTING)[]).find((key) => JOB_STATUS_SETTING[key] === saved);
    jobStatus = found ?? "active";
  });
  function saveJobStatus(event: Event): void {
    const value = (event.currentTarget as HTMLSelectElement).value as keyof typeof JOB_STATUS_SETTING;
    if (!(value in JOB_STATUS_SETTING)) return;
    try { localStorage.setItem(jobStatusKey, String(JOB_STATUS_SETTING[value])); } catch { /* keep it for the window */ }
  }
  /**
   * viewModeButtons.ViewModeButtons (settingsID IndustryBlueprintBrowserViewMode, shared by the blueprint and job
   * browsers): Details (VIEWMODE_ICONLIST 1, the default; 38_16_189) and List (VIEWMODE_LIST 2; 38_16_190), the choice
   * kept. In the icon list the rows are 36 high with the blueprint's 32 px icon and 20 px activity icons; in the list
   * 22 (blueprints) or 20 (jobs) high, no blueprint icon, the activity icons 14 (blueprints) or 16 (jobs) px.
   */
  let viewMode = $state<1 | 2>(1);
  const viewModeKey = $derived(`companion.user.${$identity.accountID ?? 0}.IndustryBlueprintBrowserViewMode`);
  $effect(() => {
    let saved = 1;
    try { saved = Number(localStorage.getItem(viewModeKey)) || 1; } catch { /* default */ }
    viewMode = saved === 2 ? 2 : 1;
  });
  function setViewMode(mode: 1 | 2): void {
    viewMode = mode;
    try { localStorage.setItem(viewModeKey, String(mode)); } catch { /* kept for the window */ }
  }
  /**
   * BrowserJobs' activity combo (browserJobs.py 74, GetActivityOptions 268 to 271): All Activities, then industry.ACTIVITIES
   * in its order - manufacturing, material research, time research, copying, invention, reaction; kept by the combo's
   * prefsKey IndustryBlueprintActivity. Its filter field is a QuickFilterEdit as the blueprint list's (76 to 77: maxLength
   * 64, width 144, OnClearFilter re-filling the list): the typed text applied 0.4 s after the first key, at once on
   * Return, blur or the clear button.
   */
  const JOB_ACTIVITY_ORDER: readonly IndustryActivity[] = ["manufacturing", "research_material", "research_time", "copying", "invention", "reaction"];
  const jobActivityOptions = $derived(JOB_ACTIVITY_ORDER.map((id) => CLIENT_ACTIVITIES.find((a) => a.id === id)!));
  let jobActivity = $state<IndustryActivity | "">("");
  const jobActivityKey = $derived(`companion.user.${$identity.accountID ?? 0}.IndustryBlueprintActivity`);
  let jobActivityRead = "";
  $effect(() => {
    const key = jobActivityKey;
    if (jobActivityRead === key) return;
    jobActivityRead = key;
    let kept: string | null = null;
    try { kept = localStorage.getItem(key); } catch { /* default */ }
    jobActivity = JOB_ACTIVITY_ORDER.find((id) => id === kept) ?? "";
  });
  function chooseJobActivity(event: Event): void {
    jobActivity = (event.currentTarget as HTMLSelectElement).value as IndustryActivity | "";
    try { localStorage.setItem(jobActivityKey, jobActivity); } catch { /* kept for the window */ }
  }
  let jobFilter = $state("");
  let jobFilterInput = $state("");
  let jobFilterTimer: ReturnType<typeof setTimeout> | null = null;
  function applyJobFilter(): void {
    if (jobFilter !== jobFilterInput) jobFilter = jobFilterInput;
  }
  function typeJobFilter(event: Event): void {
    jobFilterInput = (event.currentTarget as HTMLInputElement).value;
    if (jobFilterTimer !== null) return;
    jobFilterTimer = setTimeout(() => { jobFilterTimer = null; applyJobFilter(); }, 400);
  }
  function clearJobFilter(): void {
    jobFilterInput = "";
    applyJobFilter();
  }
  /**
   * JobEntry.OnStatusChanged (211 to 225), from BrowserJobs.UpdateJobEntry on OnIndustryJobClient: the row is updated in
   * place, not filtered again, and a status past STATUS_READY sets its columns to opacity 0.3 and sweeps AnimFlash across
   * it in the activity's colour (COLOR_MANUFACTURING, else COLOR_SCIENCE). So a job that leaves the active states while
   * the list is open stays listed, dimmed, until the list is filled again (a filter change, UpdateScroll).
   */
  let changedJobs = $state(new Map<number, string>());
  const lastJobStatus = new Map<number, IndustryJobStatus>();
  $effect(() => {
    const jobs = knownJobs;
    const added = new Map<number, string>();
    for (const job of jobs) {
      const before = lastJobStatus.get(job.jobID);
      if (before !== undefined && before !== job.status && isActiveJob(before) && !isActiveJob(job.status)) {
        added.set(job.jobID, job.activity === "manufacturing" ? "rgb(255, 153, 0)" : "rgb(51, 114, 182)");
      }
      lastJobStatus.set(job.jobID, job.status);
    }
    if (added.size) changedJobs = new Map([...untrack(() => changedJobs), ...added]);
  });
  $effect(() => { void jobStatus; void jobActivity; void jobFilter; void jobInstaller; void corporationShown; changedJobs = new Map(); });
  /** AnimFlash's sweep: from -500 px to the row's width + 500 in width / 600 s. */
  function jobRowSweep(node: HTMLElement): void {
    node.style.setProperty("--sweep-w", `${node.offsetWidth}px`);
    node.style.setProperty("--sweep-dur", `${Math.max(0.5, node.offsetWidth / 600)}s`);
  }
  /**
   * The Installer combo (GetInstallerOptions, UpdateInstallerCombo), only with the corporation chosen: installed by anyone,
   * by me or by corpmates, kept as IndustryJobsBrowserInstaller (INSTALLER_ANY 1, INSTALLER_ME 2, INSTALLER_CORPMATE 3).
   */
  const INSTALLERS = [["1", "UI/Industry/InstalledByAnyone", "Installed by anyone"], ["2", "UI/Industry/InstalledByMe", "Installed by me"],
    ["3", "UI/Industry/InstalledByCorpmates", "Installed by corpmates"]] as const;
  let jobInstaller = $state("1");
  const jobInstallerKey = $derived(`companion.user.${$identity.accountID ?? 0}.IndustryJobsBrowserInstaller`);
  $effect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem(jobInstallerKey); } catch { /* default */ }
    jobInstaller = INSTALLERS.find(([value]) => value === saved)?.[0] ?? "1";
  });
  function chooseJobInstaller(event: Event): void {
    jobInstaller = (event.currentTarget as HTMLSelectElement).value;
    try { localStorage.setItem(jobInstallerKey, jobInstaller); } catch { /* kept for the window */ }
  }
  function installerName(job: IndustryJobRow): string {
    if (!job.installerID || job.installerID === $station.online?.characterID) return $station.online?.characterName ?? "";
    return resolvedName($names.resolved, "owner", job.installerID, "");
  }
  const filteredJobs = $derived.by(() => ownerJobs.filter((job) => {
    if (changedJobs.has(job.jobID)) return true;
    const st = shownStatus(job);
    if (jobActivity && job.activity !== jobActivity) return false;
    if (jobFilter && !matchesIndustryFilter(jobFilter, job.blueprintID, [
      typeName(job.blueprintTypeID), facilityName(job.facilityID), installerName(job),
    ])) return false;
    if (corporationShown && jobInstaller !== "1" && (job.installerID === $station.online?.characterID) !== (jobInstaller === "2")) return false;
    if (jobStatus === "active") return isActiveJob(job.status);
    if (jobStatus === "history") return !isActiveJob(job.status);
    return st === jobStatus;
  }));
  /**
   * The jobs scroll's order (carbonui/control/scroll.py): GetJobsByOwner's own order until a column header is clicked;
   * a click sorts by that column's JobEntry.GetColumnSortValues entry, the same column again reverses it
   * (ChangeSortBy), and the choice is kept per scroll id 'JobBrowser' (settings.user.ui scrollsortby).
   * The blueprints and facilities scrolls ('BlueprintBrowser', 'InstallationBrowser') sort the same way.
   */
  const JOB_STATUS_VALUES: Readonly<Record<IndustryJobStatus, number>> = {
    unsubmitted: 0, running: 1, paused: 2, ready: 3, completed: 100, delivered: 101, cancelled: 102, reverted: 103,
  };
  const JOB_ACTIVITY_IDS: Readonly<Record<IndustryActivity, number>> = {
    manufacturing: 1, research_time: 3, research_material: 4, copying: 5, invention: 8, reaction: 11,
  };
  type JobSortValue = number | string | readonly JobSortValue[];
  /** JobEntry.GetColumnSortValues, one value per column, the corporation's Installer last here; jumps -1 where the job is here. */
  function jobSortValues(job: IndustryJobRow): readonly JobSortValue[] {
    const status = JOB_STATUS_VALUES[shownStatus(job)] ?? 0;
    const end = Number(job.endDate ?? 0n);
    const here = job.facilityID === $station.online?.stationID || job.solarSystemID === facilityOrigin;
    const distance = job.solarSystemID === facilityOrigin ? 0 : jobSystems?.get(job.solarSystemID)?.jumps;
    return [
      status, [-status, end], job.runs, job.activity ? JOB_ACTIVITY_IDS[job.activity] : 0, typeName(job.blueprintTypeID),
      here ? -1 : distance ?? Number.NEGATIVE_INFINITY, securityBySystem.get(job.solarSystemID) ?? 0,
      facilityName(job.facilityID), jobOutputName(job), Number(job.startDate ?? 0n), end, installerName(job),
    ];
  }
  /** Python 2's ordering of the sort values: numbers and strings by value, tuples item by item. */
  function compareSortValues(a: JobSortValue, b: JobSortValue): number {
    if (Array.isArray(a) && Array.isArray(b)) {
      for (let i = 0; i < Math.min(a.length, b.length); i++) {
        const c = compareSortValues(a[i], b[i]);
        if (c) return c;
      }
      return a.length - b.length;
    }
    return a < b ? -1 : a > b ? 1 : 0;
  }
  type ScrollID = "BlueprintBrowser" | "InstallationBrowser" | "JobBrowser";
  type ScrollSort = { readonly column: string; readonly reversed: boolean };
  type ScrollColumn = { readonly id: string; readonly label: string; readonly own: string; readonly width?: number; readonly fixed?: boolean };
  let scrollSorts = $state<Partial<Record<ScrollID, ScrollSort>>>({});
  let columnWidths = $state<Record<string, number>>({});
  const scrollKey = (setting: string, id: string) => `companion.user.${$identity.accountID ?? 0}.${setting}.${id}`;
  $effect(() => {
    const sorts: Partial<Record<ScrollID, ScrollSort>> = {};
    for (const id of ["BlueprintBrowser", "InstallationBrowser", "JobBrowser"] as const) {
      try {
        const saved = JSON.parse(localStorage.getItem(scrollKey("scrollsortby", id)) ?? "null") as { column?: unknown; reversed?: unknown } | null;
        if (saved && typeof saved.column === "string") sorts[id] = { column: saved.column, reversed: saved.reversed === true };
      } catch { /* unsorted */ }
    }
    let widths: Record<string, number> = {};
    try { widths = JSON.parse(localStorage.getItem(scrollKey("columnWidths", "IndustryWindow")) ?? "{}") as Record<string, number>; } catch { /* the defaults */ }
    scrollSorts = sorts;
    columnWidths = widths;
  });
  /** __LoadHeaders (1107 to 1126): the pilot's kept column where it is among the headers, else the first. */
  function sortOf(id: ScrollID, columns: readonly ScrollColumn[]): ScrollSort {
    const kept = scrollSorts[id];
    return kept && columns.some((column) => column.id === kept.column) ? kept : { column: columns[0]!.id, reversed: kept?.reversed ?? false };
  }
  function sortScroll(id: ScrollID, columns: readonly ScrollColumn[], column: string): void {
    const now = sortOf(id, columns);
    const next = { column, reversed: now.column === column ? !now.reversed : false };
    scrollSorts = { ...scrollSorts, [id]: next };
    try { localStorage.setItem(scrollKey("scrollsortby", id), JSON.stringify(next)); } catch { /* keep it for the window */ }
  }
  function sortRows<Row>(id: ScrollID, columns: readonly ScrollColumn[], rows: readonly Row[], valueOf: (row: Row, column: string) => JobSortValue | undefined): readonly Row[] {
    const sort = sortOf(id, columns);
    const keyed = rows.map((row) => ({ row, key: valueOf(row, sort.column) }));
    if (keyed.some((entry) => entry.key === undefined)) return rows;
    const sorted = keyed.sort((a, b) => compareSortValues(a.key!, b.key!)).map((entry) => entry.row);
    return sort.reversed ? sorted.reverse() : sorted;
  }
  /**
   * A scroll's columns (scroll.py UpdateTabStops 1246 to 1275): an entry class's GetFixedColumns, else the width the pilot
   * dragged its edge to (settings.user.ui columnWidths), else its GetDefaultColumnWidth, else its header's text; 24 at least
   * (MINCOLUMNWIDTH). A double-click on the edge is ResetColumnWidth.
   */
  const MIN_COLUMN_WIDTH = 24;
  let headerPen: CanvasRenderingContext2D | null = null;
  function headerWidth(text: string): number {
    if (headerPen === null && typeof document !== "undefined") {
      headerPen = document.createElement("canvas").getContext("2d");
      if (headerPen) headerPen.font = '12px "EVE Sans Neue Expanded", "EVE Sans Neue", sans-serif';
    }
    return Math.max(MIN_COLUMN_WIDTH, Math.ceil(headerPen ? headerPen.measureText(text).width : text.length * 6) + 10);
  }
  const columnName = (column: ScrollColumn): string => column.label ? industryWord(column.label) || column.own : "";
  function columnWidth(id: ScrollID, column: ScrollColumn): number {
    if (column.fixed) return column.width ?? MIN_COLUMN_WIDTH;
    return Math.max(MIN_COLUMN_WIDTH, columnWidths[`${id}.${column.id}`] ?? column.width ?? headerWidth(columnName(column)));
  }
  const columnTemplate = (id: ScrollID, columns: readonly ScrollColumn[]) => columns.map((column) => `${columnWidth(id, column)}px`).join(" ");
  function setColumnWidth(id: ScrollID, column: ScrollColumn, width: number | null): void {
    const { [`${id}.${column.id}`]: _old, ...others } = columnWidths;
    columnWidths = width === null ? others : { ...others, [`${id}.${column.id}`]: Math.max(MIN_COLUMN_WIDTH, Math.round(width)) };
    try { localStorage.setItem(scrollKey("columnWidths", "IndustryWindow"), JSON.stringify(columnWidths)); } catch { /* kept for the window */ }
  }
  function dragColumn(event: PointerEvent, id: ScrollID, column: ScrollColumn): void {
    event.preventDefault();
    event.stopPropagation();
    const handle = event.currentTarget as HTMLElement, from = event.clientX, width = columnWidth(id, column);
    handle.setPointerCapture(event.pointerId);
    const move = (at: PointerEvent) => setColumnWidth(id, column, width + at.clientX - from);
    const end = () => { handle.removeEventListener("pointermove", move); handle.removeEventListener("lostpointercapture", end); };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("lostpointercapture", end);
  }
  const jobColumns = $derived.by((): readonly ScrollColumn[] => [
    { id: "0", label: "", own: "" }, { id: "1", label: "UI/Generic/Status", own: "Status", width: 90 }, { id: "2", label: "UI/Industry/JobRuns", own: "Runs" },
    { id: "3", label: "UI/Industry/Activity", own: "Activity", width: 32 }, { id: "4", label: "UI/Industry/Blueprint", own: "Blueprint", width: 230 },
    { id: "5", label: "UI/Common/Jumps", own: "Jumps" }, { id: "6", label: "UI/Common/Security", own: "Security" },
    { id: "7", label: "UI/Industry/Facility", own: "Facility", width: 230 }, { id: "8", label: "UI/Industry/OutputLocation", own: "Output Location" },
    ...(corporationShown ? [{ id: "11", label: "UI/ScienceAndIndustry/ScienceAndIndustryWindow/Installer", own: "Installer", width: 120 }] : []),
    { id: "9", label: "UI/ScienceAndIndustry/ScienceAndIndustryWindow/InstallDate", own: "Install Date" },
    { id: "10", label: "UI/ScienceAndIndustry/ScienceAndIndustryWindow/EndDate", own: "End Date" },
  ]);
  const shownJobs = $derived(sortRows("JobBrowser", jobColumns, filteredJobs, (job, column) => jobSortValues(job)[Number(column)]));
  const readyJobs = $derived(shownJobs.filter((job) => shownStatus(job) === "ready"));
  /** The scroll's selected rows: a click selects one, Ctrl adds or removes one, Shift takes the run from the last. */
  let selectedJobIDs = $state<ReadonlySet<number>>(new Set());
  let lastSelectedJobID: number | null = null;
  function selectJob(event: MouseEvent, jobID: number): void {
    selectJobAt(shownJobs.findIndex((job) => job.jobID === jobID), event.ctrlKey || event.metaKey, event.shiftKey);
  }
  /**
   * The job scroll's selection as carbonui Scroll.SelectNode (550 to 596): a click alone selects the row, Ctrl toggles
   * it, Shift selects the range from the last row picked (the anchor kept), Ctrl and Shift add the range; then
   * BrowserJobs.OnScrollSelectionChange (90 to 94) shows the first selected job in the view.
   */
  function selectJobAt(index: number, control: boolean, shift: boolean): void {
    const rows = shownJobs;
    const row = rows[index];
    if (!row) return;
    const anchor = lastSelectedJobID === null ? -1 : rows.findIndex((job) => job.jobID === lastSelectedJobID);
    const picked = new Set(selectedJobIDs);
    const ranged = shift && anchor >= 0 && anchor !== index;
    if (ranged) {
      if (!control) picked.clear();
      for (let i = Math.min(anchor, index); i <= Math.max(anchor, index); i += 1) picked.add(rows[i]!.jobID);
    } else if (control && !shift) {
      if (picked.has(row.jobID)) picked.delete(row.jobID); else picked.add(row.jobID);
    } else if (!(control && shift)) {
      picked.clear();
      picked.add(row.jobID);
    }
    if (!ranged) lastSelectedJobID = row.jobID;
    selectedJobIDs = picked;
    const first = rows.find((job) => picked.has(job.jobID));
    if (first) showJobInView(first);
  }
  /**
   * OnScrollSelectionChange passes the first selected job to the window (industryWnd.OnJobSelected): a delivered,
   * cancelled or reverted job (status above STATUS_COMPLETED) is made again as a new job (industrySvc.RecreateJob:
   * its blueprint, activity, facility, runs and product), any other is the job itself with its blueprint
   * (JobDataWithBlueprint); the view shows it, and the blueprint browser marks the blueprint and activity
   * (UpdateBlueprintBrowserActivitySelected). The page has one draft for both, from the blueprint's own row; a
   * finished job whose blueprint the pilot no longer holds is made again from the blueprint's type instead
   * (RecreateJob 113 to 118: blueprintSvc.GetBlueprintType(typeID, isCopy = the old blueprint was a copy), cfg.blueprints'
   * own values: ME 0, TE 0, an original or a copy), as the page's type previews are.
   */
  const FINISHED_JOB_STATUSES: readonly IndustryJobStatus[] = ["delivered", "cancelled", "reverted"];
  function showJobInView(job: IndustryJobRow): void {
    if (!job.activity) return;
    const held = knownBlueprints.find((row) => row.itemID === job.blueprintID);
    const blueprint: BlueprintDraft | null = held ?? (FINISHED_JOB_STATUSES.includes(job.status) ? {
      itemID: null, typeID: job.blueprintTypeID, original: !job.blueprintCopy, runs: 1,
      materialEfficiency: 0, timeEfficiency: 0, facilityID: null, jobID: null,
    } : null);
    if (!blueprint) return;
    if (!held) void flow.loadIndustryBlueprintDefinitions([job.blueprintTypeID]).catch(() => {});
    startJobFor(blueprint);
    chosenActivity = job.activity;
    chosenFacilityID = job.facilityID;
    chosenRuns = Math.max(1, job.runs);
    // RecreateJob's licensedRuns: a copying job's runs per copy, within the blueprint's own limit.
    if (job.activity === "copying" && job.licensedRuns > 0) chosenLicensedRuns = Math.min(job.licensedRuns, mostLicensedRuns(blueprint));
    if (job.productTypeID) chosenProductTypeID = job.productTypeID;
    if (isActiveJob(job.status)) viewJobID = job.jobID;
  }
  /** UpdateDeliverButtons: Deliver All Jobs shows while a listed job is ready, Deliver Selected while a selected one is. */
  const selectedReadyJobs = $derived(readyJobs.filter((job) => selectedJobIDs.has(job.jobID)));
  /**
   * A job row's menu (jobEntry.py 195 to 205, JobEntry.GetMenu): the blueprint's id-and-type menu
   * (menusvc.GetMenuFromItemIDTypeID(blueprintID, blueprintTypeID, includeMarketDetails=True), 2281 to 2352: Show
   * Info; View in Industry, a blueprint's (Industry.OpenOrShowBlueprint, the blueprint in this window's view); View
   * Market Details where the type has a market group; Find in Contracts and Find Personal Assets where it is
   * published; no Compare, blueprints not being among compareCategories), then Facility with the facility's celestial
   * menu (here its route entries, as PlaceRouteMenu has them), and for a session with ROLE_GML a line, GM: Complete
   * Job (industrySvc.CompleteJob: the server readies and delivers it), GM: Cancel Job, a line and the job's id, which
   * copies it. Not the page's: the GM / WM Extras submenu the menu service puts first for a GM.
   */
  const jobMenu = new ContextMenu();
  onDestroy(() => jobMenu.close());
  const JOB_MENU_WORDS = ["UI/Commands/ShowInfo", "UI/Industry/ViewInIndustry", "UI/Industry/RemoveBlueprint", "UI/Inventory/ItemActions/ViewTypesMarketDetails",
    "UI/Inventory/ItemActions/FindInContracts", "UI/Inventory/ItemActions/FindPersonalAssets", "UI/Inventory/AssetSearch/KeywordTypeExact",
    "UI/Industry/Facility", "UI/Inflight/SetDestination", "UI/Inflight/AddWaypoint", "UI/Inflight/RemoveWaypoint"];
  onMount(() => { if (retail) flow.requestWords(JOB_MENU_WORDS); });
  // svelte-ignore state_referenced_locally
  const routeWaypoints = flow.waypoints;
  const menuWord = (label: string, own: string): string => plainText(industryWord(label)) || own;
  async function openJobMenu(event: MouseEvent, job: IndustryJobRow): Promise<void> {
    event.preventDefault();
    const x = event.clientX, y = event.clientY;
    const entries = await blueprintTypeMenu(job.blueprintID, job.blueprintTypeID, job.facilityID);
    if (sessionHasRole($station.online?.role, ROLE_GML)) {
      entries.push(null,
        { label: "GM: Complete Job", run: () => void run(() => flow.deliverIndustryJob(job.jobID)) },
        { label: "GM: Cancel Job", run: () => void run(() => flow.cancelIndustryJob(job.jobID)) },
        null,
        { label: `jobID: ${job.jobID}`, run: () => { void navigator.clipboard?.writeText(String(job.jobID)).catch(() => {}); } });
    }
    jobMenu.open(x, y, entries);
  }
  /**
   * A blueprint row's menu (blueprintEntry.py 180 to 184, BlueprintEntry.GetMenu): the blueprint's id-and-type menu
   * with the market details, then a Facility submenu, the CelestialMenu of the blueprint's facility. A right-click
   * on a row outside the selection selects it first, as the scroll's entry does.
   */
  async function openBlueprintMenu(event: MouseEvent, blueprint: IndustryBlueprintRow): Promise<void> {
    event.preventDefault();
    const x = event.clientX, y = event.clientY;
    if (blueprint.itemID !== null && !selectedBlueprintIDs.has(blueprint.itemID)) selectBlueprintAt(shownBlueprints.indexOf(blueprint), false, false);
    const typeEntries = await blueprintTypeMenu(blueprint.itemID, blueprint.typeID, blueprint.facilityID);
    if (!$inventoryState.loaded) await flow.loadInventory().catch(() => {});
    const place = blueprintHangarPlace(blueprint);
    if (place === null) { jobMenu.open(x, y, typeEntries); return; }
    // GetMenuFromItemIDTypeID with invItem (bpData.GetItem(), the hangar item) is InvItemMenu(invItem), sorted by
    // menu group with a line between groups, the Facility entry falling in with Use Blueprint. Read from the 3698585
    // client on a Hobgoblin I Blueprint in the Jita 4-4 hangar (gridcheck, native-blueprint-menu-14291): Show Info |
    // View Market Details, Buy This Type, Create Contract, Find in Contracts, Find in Personal Assets, Add to Market
    // Quickbar | Use Blueprint, Facility | Trash It... - no View in Industry (that is the type menu's, not the item's).
    const typeID = blueprint.typeID;
    const facts = (await flow.typeFacts([typeID]).catch(() => null))?.get(typeID) ?? null;
    const onMarket = facts?.marketGroupID != null;
    const trade: ContextEntry[] = [];
    if (onMarket) {
      trade.push({ label: menuWord("UI/Inventory/ItemActions/ViewTypesMarketDetails", "View Market Details"),
        path: "UI/Inventory/ItemActions/ViewTypesMarketDetails", run: () => showMarketDetails(typeID) });
      trade.push({ label: menuWord("UI/Inventory/ItemActions/BuyThisType", "Buy This Type"), run: () => buyMarketType(typeID) });
    }
    // OfferCreateContract (itemCheckers.py 283 to 299): the pilot's own, directly in the personal hangar - QuickContract.
    if (onCreateContract) trade.push({ label: menuWord("UI/Inventory/ItemActions/CreateContract", "Create Contract"),
      run: () => onCreateContract?.([{ itemID: blueprint.itemID, stationID: place }]) });
    if (facts?.published === true) {
      trade.push({ label: menuWord("UI/Inventory/ItemActions/FindInContracts", "Find in Contracts"), run: () => findInContracts(typeID) });
      trade.push({ label: menuWord("UI/Inventory/ItemActions/FindPersonalAssets", "Find in Personal Assets"),
        run: () => findInPersonalAssets(assetSearchTextForType(industryWord("UI/Inventory/AssetSearch/KeywordTypeExact"), typeName(typeID))) });
    }
    if (onMarket) trade.push({ label: menuWord("UI/Inventory/ItemActions/AddTypeToMarketQuickbar", "Add to Market Quickbar"),
      run: () => { changeQuickbar((q) => addType(q, typeID)); } });
    const facility = typeEntries.find((entry) => entry !== null && entry.sub !== undefined) ?? null;
    const entries: (ContextEntry | null)[] = [
      { label: menuWord("UI/Commands/ShowInfo", "Show Info"), info: true, run: () => showInfo({ kind: "type", typeID, itemID: blueprint.itemID }) },
      ...(trade.length ? [null, ...trade] : []),
      null,
      // Use Blueprint (Industry.OpenOrShowBlueprint): the blueprint in this window's view.
      { label: menuWord("UI/Industry/UseBlueprint", "Use Blueprint"), run: () => chooseBlueprint(blueprint) },
      ...(facility ? [facility] : []),
      null,
      // Trash It... (invItemFunctions.TrashInvItems): ConfirmTrashingSin asked, then TrashItems on the hangar.
      { label: menuWord("UI/Inventory/ItemActions/TrashIt", "Trash It…"), run: () => void trashBlueprint(blueprint) },
    ];
    jobMenu.open(x, y, entries);
  }
  const inventoryState = $derived(store.inventory);
  async function trashBlueprint(blueprint: IndustryBlueprintRow): Promise<void> {
    const held = $inventoryState.hangar.rows.find((row) => row.itemID === blueprint.itemID && row.flagID === 4);
    if (!held) return;
    if (!(await flow.confirmTrashing([{ typeID: held.typeID, quantity: held.singleton ? 1 : held.quantity }]))) return;
    await flow.trashItems([held.itemID], { kind: "hangar" }).catch(() => {});
    void flow.loadIndustry().catch(() => {});
  }
  function blueprintHangarPlace(blueprint: IndustryBlueprintRow): number | null {
    const docked = $inventoryState.structureID ?? $inventoryState.stationID;
    if (docked == null || blueprint.jobID !== null || blueprint.locationID !== docked) return null;
    return $inventoryState.hangar.rows.some((row) => row.itemID === blueprint.itemID && row.flagID === 4) ? docked : null;
  }
  /**
   * menusvc.GetMenuFromItemIDTypeID(blueprintID, blueprintTypeID, includeMarketDetails=True) (2281 to 2352) for a
   * blueprint, and BlueprintEntry.GetMenu / JobEntry.GetMenu's Facility submenu (CelestialMenu of the facility).
   */
  async function blueprintTypeMenu(itemID: number | null, typeID: number, placeID: number | null): Promise<(ContextEntry | null)[]> {
    const facts = (await flow.typeFacts([typeID]).catch(() => null))?.get(typeID) ?? null;
    const entries: (ContextEntry | null)[] = [
      { label: menuWord("UI/Commands/ShowInfo", "Show Info"), info: true, run: () => showInfo({ kind: "type", typeID, itemID: itemID ?? undefined }) },
      { label: menuWord("UI/Industry/ViewInIndustry", "View in Industry"), run: () => {
        const blueprint = knownBlueprints.find((row) => row.itemID === itemID);
        if (blueprint) chooseBlueprint(blueprint);
      } },
    ];
    if (facts?.marketGroupID != null) {
      entries.push({ label: menuWord("UI/Inventory/ItemActions/ViewTypesMarketDetails", "View Market Details"),
        path: "UI/Inventory/ItemActions/ViewTypesMarketDetails", run: () => showMarketDetails(typeID) });
    }
    if (facts?.published === true) {
      entries.push({ label: menuWord("UI/Inventory/ItemActions/FindInContracts", "Find in Contracts"), run: () => findInContracts(typeID) });
      entries.push({ label: menuWord("UI/Inventory/ItemActions/FindPersonalAssets", "Find Personal Assets"),
        run: () => findInPersonalAssets(assetSearchTextForType(industryWord("UI/Inventory/AssetSearch/KeywordTypeExact"), typeName(typeID))) });
    }
    if (placeID === null) return entries;
    entries.push({ label: menuWord("UI/Industry/Facility", "Facility"), sub: facilityPlaceMenu(placeID) });
    return entries;
  }
  /**
   * A facility's menu: menusvc.GetMenuFromItemIDTypeID(facilityID, typeID) - its CelestialMenu (read natively, 14291) -
   * the blueprint and job rows' Facility submenu and FacilityEntry.GetMenu (facilityEntry.py 165 to 166), the
   * Facilities tab's row menu.
   */
  function facilityPlaceMenu(placeID: number): (ContextEntry | null)[] {
    const route = celestialRouteEntries(placeID, isWaypointPlace(placeID) || isPlayerItemID(placeID), facilityOrigin, $routeWaypoints);
    // CelestialMenu of the facility (read natively, 14291): Show Info | the route entries.
    const facilityMenu: (ContextEntry | null)[] = [];
    const facilityTypeID = $industry.facilities.find((row) => row.facilityID === placeID)?.typeID ?? null;
    if (facilityTypeID !== null) facilityMenu.push({ label: menuWord("UI/Commands/ShowInfo", "Show Info"), info: true, run: () => showInfo({ kind: "type", typeID: facilityTypeID, itemID: placeID }) }, null);
    if (route.setDestination) facilityMenu.push({ label: menuWord("UI/Inflight/SetDestination", "Set Destination"), run: () => flow.setDestination(placeID) });
    if (route.addWaypoint) facilityMenu.push({ label: menuWord("UI/Inflight/AddWaypoint", "Add Waypoint"), run: () => flow.addWaypoint(placeID) });
    else if (route.removeWaypoint) facilityMenu.push({ label: menuWord("UI/Inflight/RemoveWaypoint", "Remove Waypoint"), run: () => flow.clearWaypoints(placeID) });
    // CelestialMenu's station entries after a line (read natively, 14291): Save Location... (a station, as the page's
    // other station menus offer it) then Set Home Station (celestialCheckers.OfferSetHomeStation: docked, a station).
    const stationPlace = isStation(placeID);
    const docked = $station.online?.stationID != null || $station.online?.structureID != null;
    if (stationPlace && facilityTypeID !== null) {
      facilityMenu.push({ label: menuWord("UI/Inflight/BookmarkLocation", "Save Location…"), run: () => {
        facilityHomeStationID = null;
        flow.requestNames([{ kind: "type", id: facilityTypeID }]);
        facilityBookmark = { itemID: placeID, name: () => facilityName(placeID), typeName: () => typeName(facilityTypeID), askIfKnown: true };
      } });
    }
    if (stationPlace && docked) {
      facilityMenu.push(null, { label: menuWord("UI/Menusvc/SetHomeStation", "Set Home Station"), run: () => {
        facilityBookmark = null;
        facilityHomeStationID = placeID;
      } });
    }
    return facilityMenu;
  }
  /**
   * FacilityEntry.GetDragData (facilityEntry.py 168 to 171): a ListSurroundingsBtn node of the facility - its typeID,
   * itemID and name - which a chat or note takes as the location's showinfo link; the page's link drag.
   */
  function dragFacility(event: DragEvent, facilityID: number, typeID: number): void {
    if (!event.dataTransfer) return;
    const text = facilityName(facilityID);
    event.dataTransfer.setData(LINK_DRAG_TYPE, JSON.stringify({ url: `showinfo:${typeID}//${facilityID}`, text }));
    event.dataTransfer.setData("text/plain", text);
    event.dataTransfer.effectAllowed = "copy";
  }
  /**
   * BlueprintEntry.GetDragData (blueprintEntry.py 253 to 259): each selected row's bpData.GetDragData (industry mixins
   * 231 to 243) - the blueprint item itself (an InvItem node) where it is within range (IsWithinRange: at the station or
   * structure docked at), else a GenericDraggableForTypeID node of its type and item. The page gives every one's link
   * (the link drag a chat or note takes) and, where they are all within range, the inventory's item drag from their
   * place. Job rows drag nothing (JobEntry has no GetDragData).
   */
  function dragBlueprints(event: DragEvent, blueprint: IndustryBlueprintRow): void {
    if (!event.dataTransfer || blueprint.itemID === null) return;
    const rows = selectedBlueprintIDs.has(blueprint.itemID) ? shownBlueprints.filter((b) => b.itemID !== null && selectedBlueprintIDs.has(b.itemID)) : [blueprint];
    startItemLinksDrag(event, rows.map((b) => ({ url: `showinfo:${b.typeID}//${b.itemID}`, text: typeName(b.typeID) })));
    if (!(blueprint.itemID !== null && rows.every((b) => b.facilityID !== null && b.facilityID === dockedFacilityID && b.locationID === blueprint.locationID))) return;
    const from = blueprint.locationID === dockedFacilityID ? { kind: "hangar" as const } : { kind: "container" as const, itemID: blueprint.locationID };
    event.dataTransfer.setData(DRAG_MIME, encodeDrag({ kind: "inventoryItem", itemID: blueprint.itemID, typeID: blueprint.typeID, itemIDs: rows.map((b) => b.itemID!), from }));
    event.dataTransfer.effectAllowed = "copyMove";
  }
  /**
   * The job view's type drags: OutcomeItemContainer.GetIconContDragData (outcomeItemContainer.py 249 to 259) - the
   * product's GenericDraggableForTypeID node (its typeID and name) - and Material.GetDragData (material.py 92 to 93) -
   * the material icon's type; the page's type link (showinfo:<typeID>) and its name as text.
   */
  function dragType(event: DragEvent, typeID: number): void {
    if (!event.dataTransfer || !typeID) return;
    startLinkDrag(event, `showinfo:${typeID}`, typeName(typeID));
    event.dataTransfer.setData("text/plain", typeName(typeID));
  }
  /**
   * BlueprintItemIcon (blueprintCenter.py 488 to 527), the view's blueprint: GetMenu 495 to 501 -
   * GetMenuFromItemIDTypeID(blueprintID, its type, includeMarketDetails) without View in Industry, then
   * UI/Industry/RemoveBlueprint (OnIndustryRemoveBlueprint: the view emptied); OnMouseEnter SOUND_BUTTON_HOVER
   * (ui_button_soft1_play); GetHint ItemIcon's - the type's name.
   */
  async function openCenterBlueprintMenu(event: MouseEvent): Promise<void> {
    event.preventDefault();
    const blueprint = startingBlueprint;
    if (!blueprint) return;
    const x = event.clientX, y = event.clientY;
    const entries = (await blueprintTypeMenu(blueprint.itemID, blueprint.typeID, blueprint.facilityID)).filter((e) => e === null || e.label !== menuWord("UI/Industry/ViewInIndustry", "View in Industry"));
    if (startingBlueprint !== blueprint) return;
    entries.push({ label: menuWord("UI/Industry/RemoveBlueprint", "Remove Blueprint"), run: () => closeStartJob() });
    jobMenu.open(x, y, entries);
  }
  function openFacilityMenu(event: MouseEvent, facilityID: number): void {
    event.preventDefault();
    jobMenu.open(event.clientX, event.clientY, facilityPlaceMenu(facilityID));
  }
  /** The facility submenu's Save Location... and Set Home Station: the page's shared bookmark and home station windows. */
  let facilityBookmark = $state<BookmarkPlace | null>(null);
  let facilityHomeStationID = $state<number | null>(null);
  /** The scroll's Confirm (Enter): DeliverJobs of the selected rows. */
  function jobsKeydown(event: KeyboardEvent): void {
    if (isCopyKey(event)) {
      event.preventDefault();
      const picked = shownJobs.filter((job) => selectedJobIDs.has(job.jobID));
      copyRows((picked.length ? picked : shownJobs).map(jobCopyLine));
      return;
    }
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      // Scroll.BrowseNodes (1827 to 1857): from the selection - Shift grows or shrinks it from the end away from the
      // anchor, else one past its last row (first going up) - and ActivateIdx selects there with the keys held.
      const rows = shownJobs;
      const sel = rows.map((job, i) => (selectedJobIDs.has(job.jobID) ? i : -1)).filter((i) => i >= 0);
      if (!sel.length) return;
      event.preventDefault();
      const up = event.key === "ArrowUp";
      const anchor = lastSelectedJobID === null ? sel[0]! : rows.findIndex((job) => job.jobID === lastSelectedJobID);
      const next = !event.ctrlKey && event.shiftKey
        ? (up ? (sel[0]! < anchor ? sel[0]! - 1 : sel[sel.length - 1]! - 1) : (sel[0]! < anchor ? sel[0]! + 1 : sel[sel.length - 1]! + 1))
        : (sel.length > 1 && up ? sel[0]! : sel[sel.length - 1]!) + (up ? -1 : 1);
      if (next < 0 || next >= rows.length) return;
      selectJobAt(next, event.ctrlKey, event.shiftKey);
      (event.currentTarget as HTMLElement).querySelector(`[data-job-row="${rows[next]!.jobID}"]`)?.scrollIntoView({ block: "nearest" });
      return;
    }
    if (event.key !== "Enter" || !selectedReadyJobs.length) return;
    event.preventDefault();
    deliverAll(selectedReadyJobs.map((job) => job.jobID));
  }
  function jobStatusIcon(job: IndustryJobRow): string {
    const st = shownStatus(job);
    return st === "running" ? "installed" : st === "paused" || st === "cancelled" ? "halted" : st === "ready" ? "ready" : "delivered";
  }
  function jobProgress(job: IndustryJobRow): number {
    const start = filetimeToUnixMs(job.startDate);
    const end = filetimeToUnixMs(job.endDate);
    if (start === null || end === null || end <= start) return 0;
    return Math.min(1, Math.max(0, (nowMs - start) / (end - start)));
  }
  /** GetJobStateLabel past the ready state: Succeeded, an invention's partial or failed outcome, Cancelled. */
  function jobOutcomeText(job: IndustryJobRow): string {
    if (job.status === "cancelled") return industryWord("UI/Industry/Cancelled") || "Cancelled";
    if (job.activity === "invention" && job.successfulRuns === 0) return industryWord("UI/Industry/JobFailed") || "Failed";
    if (job.activity === "invention" && job.successfulRuns < job.runs) return `${job.successfulRuns} / ${job.runs}`;
    return industryWord("UI/Industry/Succeeded") || "Succeeded";
  }
  /** FmtDate(..., 'ls'): the date and the hours and minutes, as the client writes them. */
  function jobDateText(value: bigint | null): string {
    const ms = filetimeToUnixMs(value);
    if (ms === null) return "";
    const d = new Date(ms);
    const p = (n: number) => String(n).padStart(2, "0");
    return `${d.getUTCFullYear()}.${p(d.getUTCMonth() + 1)}.${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
  }
  const JOB_WORDS = ["UI/Industry/StatusAllActiveJobs", "UI/Industry/StatusInProgress", "UI/Industry/StatusReady",
    "UI/Industry/StatusHalted", "UI/Industry/StatusHistory", "UI/Industry/InstalledByMe", "UI/Generic/Status", "UI/Common/EntriesCopied",
    "/Carbon/UI/Common/DateTimeQuantity/TimeInterval", "/Carbon/UI/Common/DateTimeQuantity/TimeIntervalWithDays",
    "UI/Industry/JobRuns", "UI/Industry/Activity", "UI/Industry/OutputLocation", "UI/Industry/Hangar", "UI/Inventory/UnnamedContainer",
    "UI/ScienceAndIndustry/ScienceAndIndustryWindow/InstallDate", "UI/ScienceAndIndustry/ScienceAndIndustryWindow/EndDate",
    "UI/Industry/NoJobsFound", "UI/Industry/Deliver", "UI/Industry/DeliverSelectedJobs", "UI/Industry/DeliverAllJobs",
    "UI/Industry/Cancelled", "UI/Industry/JobFailed", "UI/Industry/Succeeded"];
  onMount(() => { if (retail) flow.requestWords(JOB_WORDS); });
  /**
   * The job's view on top of the window (industryWnd VIEW_HEIGHT 418: views/baseView.py BaseView - topCont 18 high with
   * the blueprint's name at left 24, mainCont 400 high over the 400 x 400 circle bgCircle / bgCircleBorder in the job's
   * colour at 0.3, COLOR_FRAME with no job; views/blueprintCenter.py BlueprintCenter - the 90 frame bgFrame and a 75
   * frame at 0.1 round the 64 icon, the four wedges (84 x 60, 60 x 84) of a 150 box, travelled in 15 with a job, their
   * patterns in the job's colour; ContainerME / ContainerTE 79 x 30 at (113, -25) and (113, 25) - icon, value in
   * COLOR_READY / COLOR_FRAME, a 6-high gauge of MAX 10 / 20; the runs remaining (its caption by the activity) 90 from
   * the top and the Job Runs edit 100 below the centre).
   */
  const JOB_COLORS: Record<string, string> = { manufacturing: "#ff9900", reaction: "#12e6c9" };
  const viewColor = $derived(startingBlueprint && chosenActivity ? JOB_COLORS[chosenActivity] ?? "#3372b6" : "#666666");
  const runsRemainingCaption = $derived.by(() => {
    if (!startingBlueprint || !chosenActivity) return "";
    if (chosenActivity === "manufacturing" || chosenActivity === "invention")
      return startingBlueprint.original ? industryWord("UI/Industry/MaximumRuns") || "Maximum Runs" : industryWord("UI/Industry/RunsRemaining") || "Runs Remaining";
    if (chosenActivity === "research_material" || chosenActivity === "research_time") return industryWord("UI/Industry/LevelsRemaining") || "Levels Remaining";
    return industryWord("UI/Industry/MaximumRuns") || "Maximum Runs";
  });
  const runsRemainingValue = $derived(startingBlueprint ? (startingBlueprint.original ? maxRuns : Math.min(startingBlueprint.runs, maxRuns)) : 0);
  /**
   * The view's inputs (views/materialGroups.py, materialGroup.py, material.py; industryUIConst.GetIndustryGroupID,
   * mixins.GetMaterialsByGroups): the job's materials in industry groups by their type's group / category - a
   * decryptor the optional group - each sorted by type, the groups by (count, group) downward and then placed by
   * GROUPORDERINDEXES_BY_NUMGROUPS; six rows of 60 (8 between) shared out by GROUP_NUMROWS, or by what the groups need;
   * the background for that share (GROUP_BACKGROUNDS); a group's 22 icon at 7 and its materials 45 x 60 from 38, 48
   * apart, 66 a row, five a row at most (GetNumPerRow); a material's 32 picture at 6, its quantity (FmtAmt 'ss') and a 3
   * high gauge of what is had, COLOR_READY or COLOR_NOTREADY with the not-ready pattern. With no material, the caption
   * NoBlueprintSelectedCaption / NoInputItemsRequired in the left half.
   */
  const IND_GROUP_BY_GROUP: Readonly<Record<number, number>> = { 18: 1, 423: 1, 530: 2, 528: 2, 886: 2, 754: 4, 966: 4, 427: 5, 428: 5, 429: 5,
    712: 5, 974: 5, 334: 6, 913: 6, 873: 6, 964: 6, 1136: 6, 536: 6, 716: 9, 333: 10 };
  const IND_GROUP_BY_CATEGORY: Readonly<Record<number, number>> = { 43: 3, 42: 3, 35: 8 };
  const IND_GROUP_ICON: Readonly<Record<number, string>> = { 1: "groupmineral", 2: "grouprefinedmaterials", 3: "groupplantarymaterials",
    4: "groupsalavagematerials", 5: "groupreactionmaterials", 6: "groupcomponents", 8: "groupdecryptors", 9: "groupdatainterfaces",
    10: "groupdatacores", 11: "groupitems", 12: "groupdatainterfaces", 13: "groupitems" };
  const GROUP_NUMROWS: readonly (readonly number[])[] = [[6], [3, 3], [2, 2, 2], [2, 1, 1, 2], [1, 1, 2, 1, 1], [1, 1, 1, 1, 1, 1]];
  const GROUP_BACKGROUND: Readonly<Record<string, string>> = { "6": "bg1groups", "3,3": "bg2groups", "2,2,2": "bg3groups", "2,1,1,2": "bg4groups",
    "1,1,2,1,1": "bg5groups", "1,1,1,1,1,1": "bg6groups", "2,3,1": "bggroups_2_3_1", "3,1,1,1": "bggroups_3_1_1_1", "4,2": "bggroups_4_2", "5,1": "bggroups_5_1" };
  const GROUP_ORDER: readonly (readonly number[])[] = [[0], [0, 1], [1, 0, 2], [0, 3, 2, 1], [1, 3, 0, 4, 2], [4, 2, 0, 1, 3, 5]];
  let typeGroups = $state<ReadonlyMap<number, { readonly groupID: number | null; readonly categoryID: number | null } | null>>(new Map());
  const showEfficiency = $derived(startingBlueprint !== null && chosenActivity !== "reaction" && typeGroups.get(startingBlueprint.typeID)?.categoryID !== 34);
  const canEditEfficiency = $derived(startingBlueprint?.jobID === null && chosenActivity === "manufacturing");
  $effect(() => {
    if (!retail) return;
    const types = materialLines.map((m) => m.typeID);
    if (startingBlueprint) types.push(startingBlueprint.typeID);
    const wanted = types.filter((typeID) => !untrack(() => typeGroups.has(typeID)));
    if (!wanted.length) return;
    void flow.industryTypeGroups(wanted).then((found) => { typeGroups = new Map([...typeGroups, ...found]); }).catch(() => {});
  });
  function industryGroupOf(typeID: number): number {
    if (typeID === decryptorForJob) return 13;
    if (typeID === 30386) return 11;
    const facts = typeGroups.get(typeID);
    const byGroup = facts?.groupID != null ? IND_GROUP_BY_GROUP[facts.groupID] : undefined;
    if (byGroup !== undefined) return byGroup;
    const byCategory = facts?.categoryID != null ? IND_GROUP_BY_CATEGORY[facts.categoryID] : undefined;
    if (byCategory !== undefined) return byCategory;
    return 11;
  }
  const inputGroups = $derived.by(() => {
    const byGroup = new Map<number, (typeof materialLines)[number][]>();
    const lines = chosenActivity === "invention" && decryptorForJob === 0
      ? [...materialLines, { typeID: 0, need: 0, have: null, short: false }]
      : materialLines;
    for (const line of lines) {
      const id = industryGroupOf(line.typeID);
      byGroup.set(id, [...(byGroup.get(id) ?? []), line]);
    }
    const isShip = (typeID: number) => typeGroups.get(typeID)?.categoryID === 6;
    const sorted = [...byGroup].map(([id, lines]) => [id, [...lines].sort((a, b) => Number(isShip(b.typeID)) - Number(isShip(a.typeID)) || a.typeID - b.typeID)] as const)
      .sort((a, b) => b[1].length - a[1].length || b[0] - a[0]).slice(0, 6);
    const ordered = sorted.length ? (GROUP_ORDER[sorted.length - 1] ?? []).flatMap((i) => (sorted[i] ? [sorted[i]] : [])) : [];
    // _GetNumRowsByGroup: the share for so many groups, unless a group needs more rows and they fit in six.
    const share = ordered.length ? [...(GROUP_NUMROWS[ordered.length - 1] ?? [])] : [];
    const needed = ordered.map(([, lines]) => Math.ceil(lines.length / 5));
    const total = needed.reduce((a, b) => a + b, 0);
    let rows = share;
    if (total <= 6 && needed.some((n, i) => n > (share[i] ?? 0))) {
      rows = [...needed];
      if (total < 6) rows[rows.length - 1] = (rows[rows.length - 1] ?? 0) + 6 - total;
    }
    let top = 1;
    const groups = ordered.map(([id, lines], i) => {
      const numRows = rows[i] ?? 1;
      const height = 60 * numRows + 8 * Math.max(0, numRows - 1);
      const perRow = numRows >= 2 && lines.length > 3 ? Math.min(5, Math.ceil(lines.length / 2)) : lines.length;
      const usedRows = Math.ceil(lines.length / Math.max(1, perRow));
      const group = { id, lines, top, height, perRow, contTop: (height - (66 * (usedRows - 1) + 60)) / 2 };
      top += height + 8;
      return group;
    });
    return { groups, background: GROUP_BACKGROUND[rows.join(",")] ?? "bg1groups" };
  });
  /**
   * material.MaterialBase.LoadTooltipPanel -> industryTooltips.MaterialTooltipPanel (margin 8, two columns): AddItemRow
   * (MaterialIconAndLabel: the 20 px icon and the name; 'available / quantity' grouped, in COLOR_NOTREADY where the
   * material has errors, else COLOR_READY), a 4 px spacer, AddPriceRow (UI/Industry/TotalEstimatedPrice in grey;
   * FmtISK - two places always - of GetEstimatedUnitPrice x quantity, the type's cfg average price (typeHelpers.
   * GetAveragePrice, 0 where it has none), or UI/Inventory/PriceUnavailable where that is 0). Not the optional
   * material, whose own panel chooses (OptionalMaterial).
   */
  const MATERIAL_TIP_WORDS = ["UI/Industry/TotalEstimatedPrice", "UI/Inventory/PriceUnavailable"];
  onMount(() => { if (retail) flow.requestWords(MATERIAL_TIP_WORDS); });
  let materialTip = $state<{ typeID: number; need: number; have: number | null; short: boolean; top: number; left: number } | null>(null);
  let materialPrices = $state<ReadonlyMap<number, number | null> | null>(null);
  /**
   * Material.UpdateState (material.py 114 to 133): a material whose readiness changes on the same job sends
   * ind_insufficientMaterials (ready to short) or ind_sufficientMaterials (short to ready); MaterialBase.OnMouseEnter /
   * OnMouseExit (83 to 90): SOUND_BUTTON_HOVER, and bgGlow faded to OPACITY_HOVER 1.5 in 0.15 s, back to 0.5 in 0.3 s.
   */
  let materialReadyKey = "";
  const materialReady = new Map<number, boolean>();
  $effect(() => {
    const key = startingBlueprint ? `${startingBlueprint.itemID ?? "type"}:${startingBlueprint.typeID}:${chosenActivity}` : "";
    const lines = inputGroups.groups.flatMap((g) => g.lines).filter((m) => m.have !== null && m.typeID > 0);
    if (key !== materialReadyKey) { materialReadyKey = key; materialReady.clear(); }
    let fell = false, rose = false;
    for (const m of lines) {
      const ready = !m.short;
      const was = materialReady.get(m.typeID);
      if (was === true && !ready) fell = true;
      if (was === false && ready) rose = true;
      materialReady.set(m.typeID, ready);
    }
    if (fell) void playUiEvent("ind_insufficientMaterials");
    if (rose) void playUiEvent("ind_sufficientMaterials");
  });
  function openMaterialTip(event: MouseEvent, m: { typeID: number; need: number; have: number | null; short: boolean }): void {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    materialTip = { typeID: m.typeID, need: m.need, have: m.have, short: m.short, top: Math.round(box.bottom + 4), left: Math.round(box.left) };
    if (materialPrices === null) void flow.cfgAveragePrices().then((prices) => { materialPrices = prices; }).catch(() => {});
  }
  /**
   * MaterialTooltipPanel.Reconstruct on the job's on_updated: the tooltip made again as the job changes (its runs by the
   * wheel or the runs field while the pointer stays on the material) - the material's line as it now is, the one it
   * opened on where the material has gone.
   */
  const materialTipLine = $derived.by(() => {
    if (!materialTip) return null;
    const typeID = materialTip.typeID;
    const now = inputGroups.groups.flatMap((g) => g.lines).find((m) => m.typeID === typeID);
    return now ? { typeID, need: now.need, have: now.have, short: now.short } : materialTip;
  });
  const materialTipPrice = $derived.by(() => {
    if (!materialTipLine) return "";
    return iskWithFractions((materialPrices?.get(materialTipLine.typeID) ?? 0) * materialTipLine.need);
  });
  /**
   * outcomeItemContainer.OutcomeItemContainer.LoadIconContTooltipPanel -> industryTooltips.OutcomeTooltipPanel (margin 8,
   * two columns), none for a research: where the product is selectable (an invention of several) UI/Industry/SelectOutcome
   * over the products by name (the page chooses through its .pick panel); else AddOutcomeRow (the 20 px icon, the name,
   * 'x quantity', an 8 px spacer), AddPriceRow (GetEstimatedUnitPrice x quantity - a blueprint product's the blueprint
   * type's average price - FmtISK, or PriceUnavailable) and, for a product that is no blueprint (mixins.MaterialMixin
   * has GetPackagedVolume, BlueprintMixin has not), AddVolumeRow: UI/Common/Volume in grey, UI/Inventory/
   * ContainerCapacity of the packaged volume x quantity.
   */
  /**
   * materialGroups.MaterialGroups.DrawBigConnectorCircle: the MaterialGroupDashedCircle (radius RADIUS_CONNECTOR_LARGE
   * 18, line 3, one segment a group) left of the centre by BIGCIRCLE_OFFSET 100 (its left at centre - 118, its top at
   * the centre's y + 1 - 18); UpdateState(GetNumGroupsReady, IsAllGroupsReady): every segment at OPACITY_LINES 0.3 when
   * all are ready, else a ready group's at OPACITY_SEGMENTINCOMPLETE 0.1 and the rest at 0.3, in COLOR_READY or
   * COLOR_NOTREADY (IndustryLineTrace.GetLineColor); the 20 px icon Input/circleReady or circleNotReady; segments start
   * at the bottom (t + pi / 2) and fade at their ends. Its LoadTooltipPanel -> MaterialGroupTooltipPanel (margin 8,
   * two columns): each group - AddMaterialGroupRow (the 12 px group icon in COLOR_FRAME, its LABEL_BY_INDUSTRYGROUP
   * caption, padded 5 below), its materials with a type by name as AddItemRow and 10 below, or UI/Industry/
   * NoItemSelected; then AddPriceRow and AddVolumeRow of the totals (each material's average price and packaged volume
   * x quantity) and AddJobModifierRows(MaterialModifier): ModifierMaterialCaption and each modifier's name and
   * percentage. (The lines from the groups to the circle and on to the centre are not drawn.)
   */
  const GROUP_LABELS: Readonly<Record<number, readonly [string, string]>> = { 1: ["UI/Industry/GroupMineral", "Minerals"],
    2: ["UI/Industry/GroupMaterial", "Materials"], 3: ["UI/Industry/GroupPI", "Planetary materials"], 4: ["UI/Industry/GroupSalvage", "Salvage"],
    5: ["UI/Industry/GroupReaction", "Reaction materials"], 6: ["UI/Industry/GroupComponent", "Components"], 8: ["UI/Industry/GroupDecryptor", "Decryptors"],
    9: ["UI/Industry/GroupDataInterface", "Data interfaces"], 10: ["UI/Industry/GroupDatacore", "Datacores"], 11: ["UI/Industry/GroupItem", "Items"],
    12: ["UI/Industry/GroupDataInterface", "Data interfaces"], 13: ["UI/Industry/GroupOptionalItem", "Optional items"] };
  const GROUP_TIP_WORDS = [...Object.values(GROUP_LABELS).map(([label]) => label), "UI/Industry/NoItemSelected", "UI/Industry/BlueprintMaterialEfficiency"];
  onMount(() => { if (retail) flow.requestWords(GROUP_TIP_WORDS); });
  const groupReadiness = $derived.by(() => {
    const ready = inputGroups.groups.map((g) => g.id === 13 || g.lines.every((m) => m.have === null || !m.short));
    return { ready, count: ready.filter(Boolean).length, all: ready.every(Boolean) };
  });
  const connectorSegments = $derived.by(() => {
    const n = inputGroups.groups.length;
    if (!n) return [];
    const r = 16.5, step = (2 * Math.PI) / n, trim = n > 1 ? step * 0.12 : 0;
    return Array.from({ length: n }, (_, i) => {
      const a = (i / n) * 2 * Math.PI + Math.PI / 2 + trim, b = a + step - 2 * trim;
      const p = (t: number) => `${(18 + r * Math.cos(t)).toFixed(2)} ${(18 + r * Math.sin(t)).toFixed(2)}`;
      const opacity = groupReadiness.all ? 0.3 : i < groupReadiness.count ? 0.1 : 0.3;
      return { d: n === 1 ? `M ${p(a)} A ${r} ${r} 0 1 1 ${p(a + Math.PI)} A ${r} ${r} 0 1 1 ${p(a)}` : `M ${p(a)} A ${r} ${r} 0 ${b - a > Math.PI ? 1 : 0} 1 ${p(b)}`, opacity };
    });
  });
  /**
   * The lines (industryLine.IndustryLineTrace: 8 wide, the 12 x 8 Input/lineSolid texture - two faint edge lines and a
   * 2 px core - or Input/line, its core dashed, where not ready, or Input/lineOptional for the optional group; at
   * OPACITY_LINES 0.3 in GetLineColor's colour, COLOR_OPTIONAL_NOTREADY (0.2, 0.2, 0.2) for an optional group with
   * nothing chosen) and each group's small connector circle, in MaterialGroups' frame (the view's main less its padLeft 4;
   * the centre at its half width and 400 / 2 + 1). materialGroup.MaterialGroup.ConstructLines: each row's start at
   * its last material's right (left + 45) and middle (top + 30); pConnect 8 right of the furthest and at their mean
   * height; pCircleIntersect at half width less GetLineCirceOffset (200 cos(asin((200 - y) / 200)) of the materials'
   * middle) and pConnect's height; one row - its start to pEnd (15 left of the intersect); more - each row to 3 left of
   * pConnect (by pConnect's x where its height differs), then 3 right of pConnect to pEnd; the MaterialGroupDashedCircle
   * of radius 15 there, a segment a material (the group's tooltip alone). materialGroups.MaterialGroups.DrawLines: each
   * group's p (its intersect x, the group's middle) to p1 on the inner circle (143 at asin((cy - y) / 200) + pi) from
   * p0, 15 / 57 of the way; one group - p0 to the big circle's left, its right to the centre; more - the first p0
   * round the inner circle (8 points a radian) to the last p1 and p0, the others p0 to p1, and the inner circle's left
   * to the big circle; DrawLineFromCenter the centre to (width - 334, height / 2). The lines' colour for the
   * MaterialGroups' own is IsAllGroupsReady's.
   */
  let cvMainWidth = $state(0);
  const LINE_COLORS = { ready: "rgb(51, 114, 182)", notready: "rgb(255, 70, 0)", optional: "rgb(51, 51, 51)" } as const;
  const materialLinework = $derived.by(() => {
    type P = readonly [number, number];
    const groups = inputGroups.groups;
    const W = cvMainWidth - 4, H = 400;
    if (!startingBlueprint || !groups.length || W <= 0) return null;
    const C: P = [W / 2, H / 2 + 1];
    const paths: { d: string; kind: "ready" | "notready" | "optional"; solid: boolean }[] = [];
    const circles: { id: number; x: number; y: number; segments: { d: string; opacity: number }[]; color: string; ready: boolean }[] = [];
    const path = (points: readonly P[]) => "M " + points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(" L ");
    const ends: { p0: P; p1: P; theta: number }[] = [];
    groups.forEach((g, gi) => {
      const optional = g.id === 13;
      const ready = optional || (groupReadiness.ready[gi] ?? false);
      const kind = optional ? "optional" : ready ? "ready" : "notready";
      const n = g.lines.length, perRow = Math.max(1, g.perRow);
      const usedRows = Math.ceil(n / perRow), contH = 66 * (usedRows - 1) + 60;
      const ox = 0, oy = g.top + g.contTop;
      const rowEnds = new Map<number, number>();
      g.lines.forEach((_, i) => { const y = 66 * Math.floor(i / perRow) + 30, x = 38 + (i % perRow) * 48 + 45; rowEnds.set(y, Math.max(rowEnds.get(y) ?? 0, x)); });
      const starts: P[] = [...rowEnds].map(([y, x]) => [x, y] as const);
      const pConnect: P = [Math.max(...starts.map(([x]) => x)) + 8, starts.reduce((a, [, y]) => a + y, 0) / starts.length];
      const yMid = g.top + g.contTop + contH / 2;
      const xOff = 200 * Math.cos(Math.asin(Math.max(-1, Math.min(1, (200 - yMid) / 200))));
      const intersect: P = [W / 2 - xOff, pConnect[1]];
      const pEnd: P = [intersect[0] - 15, intersect[1]];
      const at = (p: P): P => [p[0] + ox, p[1] + oy];
      const solid = ready && !optional;
      if (starts.length === 1) paths.push({ d: path([at(starts[0]!), at(pEnd)]), kind, solid });
      else {
        for (const s of starts) {
          paths.push({ d: s[1] === pEnd[1] ? path([at(s), at([pConnect[0] - 3, pConnect[1]])]) : path([at(s), at([pConnect[0], s[1]]), at(pConnect)]), kind, solid });
        }
        paths.push({ d: path([at([pConnect[0] + 3, pConnect[1]]), at(pEnd)]), kind, solid });
      }
      const filled = g.lines.filter((m) => m.have === null || !m.short).length;
      const r = 13.5, step = (2 * Math.PI) / n, trim = n > 1 ? step * 0.12 : 0;
      const pt = (t: number) => `${(15 + r * Math.cos(t)).toFixed(2)} ${(15 + r * Math.sin(t)).toFixed(2)}`;
      circles.push({ id: g.id, x: at(intersect)[0] + 4, y: at(intersect)[1], ready,
        color: optional ? LINE_COLORS.optional : ready ? LINE_COLORS.ready : LINE_COLORS.notready,
        segments: Array.from({ length: n }, (_, i) => {
          const a = (i / n) * 2 * Math.PI + Math.PI / 2 + trim, b = a + step - 2 * trim;
          return { d: n === 1 ? `M ${pt(a)} A ${r} ${r} 0 1 1 ${pt(a + Math.PI)} A ${r} ${r} 0 1 1 ${pt(a)}` : `M ${pt(a)} A ${r} ${r} 0 ${b - a > Math.PI ? 1 : 0} 1 ${pt(b)}`,
            opacity: filled === n ? 0.3 : i < filled ? 0.1 : 0.3 };
        }) });
      const p: P = [intersect[0], g.top + g.height / 2];
      const theta = Math.asin(Math.max(-1, Math.min(1, (C[1] - p[1]) / 200))) + Math.PI;
      const p1: P = [C[0] + 143 * Math.cos(theta), C[1] + 143 * Math.sin(theta)];
      const t = 15 / 57;
      ends.push({ p0: [p[0] + (p1[0] - p[0]) * t, p[1] + (p1[1] - p[1]) * t], p1, theta });
    });
    const allKind = groupReadiness.all ? "ready" : "notready";
    const toCenter = (p: P) => {
      paths.push({ d: path([p, [C[0] - 118, C[1]]]), kind: allKind, solid: groupReadiness.all });
      paths.push({ d: path([[C[0] - 82, C[1]], C]), kind: allKind, solid: groupReadiness.all });
    };
    if (ends.length === 1) toCenter(ends[0]!.p0);
    else {
      const first = ends[0]!, last = ends[ends.length - 1]!;
      const count = Math.max(1, Math.trunc(Math.abs((first.theta - last.theta) * 8)));
      const arc: P[] = [first.p0];
      for (let i = 0; i < count; i += 1) {
        const th = first.theta + (i * (last.theta - first.theta)) / count;
        arc.push([C[0] + 143 * Math.cos(th), C[1] + 143 * Math.sin(th)]);
      }
      arc.push(last.p1, last.p0);
      paths.push({ d: path(arc), kind: allKind, solid: groupReadiness.all });
      for (const e of ends.slice(1, -1)) paths.push({ d: path([e.p0, e.p1]), kind: allKind, solid: groupReadiness.all });
      toCenter([C[0] - 143, C[1]]);
    }
    paths.push({ d: path([C, [W - 334, H / 2]]), kind: allKind, solid: groupReadiness.all });
    return { width: W, paths, circles };
  });
  /**
   * materialGroupDashedCircle.MaterialGroupDashedCircle.GetMenu (the big circle's for every group, a group's own small
   * circle's for that group): UI/Market/MarketQuote/BuyAll (BuyMultipleTypesWithQty of each typed material's quantity),
   * UI/Industry/BuyMissingMaterials (of each one's missing, where it is not nought), UI/Industry/CopyMaterialInformation
   * (CopyToClipboard: tab-joined rows of five - the blueprint's name and type, a blank line, then for each group its
   * name, 'Item Required Available Est. Unit price typeID' and each material's name, quantity, available, average price
   * and type, or 'No item selected', and a blank line), and for ROLE_GML a line and 'GM: Give me these materials'
   * (infoSvc.DoCreateMaterials with qty 1, so no quantity popup: each quantity by /create <typeID> <n> for
   * ROLE_WORLDMOD, else /load me <typeID> <n>).
   */
  const GROUP_MENU_WORDS = ["UI/Market/MarketQuote/BuyAll", "UI/Industry/BuyMissingMaterials", "UI/Industry/CopyMaterialInformation"];
  onMount(() => { if (retail) flow.requestWords(GROUP_MENU_WORDS); });
  const groupMenu = new ContextMenu();
  onDestroy(() => groupMenu.close());
  function pythonFloat(n: number): string {
    return Number.isInteger(n) ? n.toFixed(1) : String(n);
  }
  async function openGroupMenu(event: MouseEvent, only?: number): Promise<void> {
    event.preventDefault();
    groupTip = null;
    const x = event.clientX, y = event.clientY;
    const groups = inputGroups.groups.filter((g) => only === undefined || g.id === only);
    const typed = groups.flatMap((g) => g.lines.filter((m) => m.typeID > 0));
    const missingOf = (m: { need: number; have: number | null }) => Math.max(0, m.need - (m.have ?? 0));
    const wanted = (qty: (m: (typeof typed)[number]) => number) => new Map(typed.flatMap((m) => (qty(m) ? [[m.typeID, qty(m)] as const] : [])));
    const entries: (ContextEntry | null)[] = [
      { label: menuWord("UI/Market/MarketQuote/BuyAll", "Buy All"), run: () => void flow.openMultiBuy(wanted((m) => m.need)).catch(() => {}) },
      { label: menuWord("UI/Industry/BuyMissingMaterials", "Buy Missing Materials"), run: () => void flow.openMultiBuy(wanted(missingOf)).catch(() => {}) },
      { label: menuWord("UI/Industry/CopyMaterialInformation", "Copy Material Information"), run: () => {
        void (async () => {
          const prices = materialPrices ?? (await flow.cfgAveragePrices().catch(() => null));
          const row = (...cols: (string | number)[]) => [...cols, "", "", "", "", ""].slice(0, 5).join("\t");
          const blueprintTypeID = startingBlueprint?.typeID ?? 0;
          const lines = [row(typeName(blueprintTypeID), blueprintTypeID), ""];
          for (const g of groups) {
            lines.push(row(plainText(summaryWord(GROUP_LABELS[g.id]?.[0] ?? "", {}, GROUP_LABELS[g.id]?.[1] ?? ""))));
            lines.push(row("Item", "Required", "Available", "Est. Unit price", "typeID"));
            for (const m of g.lines) {
              lines.push(m.typeID > 0 ? row(typeName(m.typeID), m.need, m.have ?? 0, pythonFloat(prices?.get(m.typeID) ?? 0), m.typeID) : row("No item selected"));
            }
            lines.push("");
          }
          await navigator.clipboard?.writeText(lines.join("\n")).catch(() => {});
        })();
      } },
    ];
    if (sessionHasRole($station.online?.role, ROLE_GML)) {
      const worldMod = sessionHasRole($station.online?.role, ROLE_WORLDMOD);
      entries.push(null, { label: "GM: Give me these materials", run: () => {
        void (async () => {
          for (const [typeID, qty] of wanted((m) => m.need)) {
            await flow.runGmCommand(worldMod ? `/create ${typeID} ${qty}` : `/load me ${typeID} ${qty}`).catch(() => "");
          }
        })();
      } });
    }
    groupMenu.open(x, y, entries);
  }
  /**
   * material.MaterialBase.GetMenu: UI/Inventory/ItemActions/BuyThisType first (menusvc.QuickBuy(typeID, missing):
   * marketutils.Buy of the missing quantity), then GetMenuFromItemIDTypeID(None, typeID, includeMarketDetails=True) -
   * the type's abstract menu, here as the job row's: Show Info, View Market Details where it has a market group, Find
   * in Contracts and Find Personal Assets where it is published.
   */
  onMount(() => { if (retail) flow.requestWords(["UI/Inventory/ItemActions/BuyThisType"]); });
  async function openMaterialMenu(event: MouseEvent, m: { typeID: number; need: number; have: number | null }): Promise<void> {
    materialTip = null;
    await openTypeMenu(event, m.typeID, Math.max(0, m.need - (m.have ?? 0)));
  }
  /**
   * outcomeItemContainer.OutcomeItemContainer: the icon's GetMenu - GetMenuFromItemIDTypeID(None, the product type,
   * includeMarketDetails=True, abstractInfo with the product's bpData), where the job has a product; OnIconContClick -
   * none for a research, else PlaySound(SOUND_BUTTON_CLICK) and info.ShowInfo of the product type; OnIconContMouseEnter
   * PlaySound(SOUND_BUTTON_HOVER).
   */
  /**
   * OutcomeItemContainer.UpdateState's icon: a research's Industry/iconME.png (17 px) or iconTE.png (16 px) in place of
   * the type and no tech icon; else the product type (isCopy for copying and invention: evePhotosvc.GetIconByType
   * BP_COPY - iconrendering2 RenderToBitmapFromIcon over Icons/BPC.png with Icons/bpc_overlay.png on top) and its techIcon
   * (GetTechLevelIconPathAndHint, 16 x 16 at the 64 px icon's top left, the meta group's name its hint). An invention
   * shows the left and right probability gradients (160 x 64 at most, white at 0.5 alpha to 0 toward the middle -
   * the right one mirrored - tinted in GetJobColor, probability x 160 wide).
   */
  // OutcomeItemContainer.UpdateState (126 to 146): a manufacturing job's IsPreviewable product in a PreviewContainer
  // (PreviewType) over the whole item in place of its icon, the item background hidden and the quantity at 86. Here in
  // ShipInfoPreview (typeModel of the product).
  // eveCfg.IsPreviewable's const.previewCategories (drone 18, ship 6, starbase 23, station 3, sovereignty structure 40,
  // deployable 22, apparel 30, fighter 87, structure 65) and previewGroups (stargate 44, freight 649, secure 340 and audit
  // log 448 containers, cargo container 12); not the turret module and SKIN groups, nor the graphic check.
  const PREVIEW_CATEGORIES = new Set([18, 6, 23, 3, 40, 22, 30, 87, 65]), PREVIEW_GROUPS = new Set([44, 649, 340, 12, 448]);
  const outcomeCategoryRead = new Map<number, boolean | null>();
  let outcomeCategoryRev = $state(0);
  const outcomePreviewShip = $derived.by(() => {
    void outcomeCategoryRev;
    const typeID = outcome?.typeID ?? null;
    if (typeID === null || chosenActivity !== "manufacturing") return null;
    if (!outcomeCategoryRead.has(typeID)) {
      outcomeCategoryRead.set(typeID, null);
      void flow.typeFacts([typeID]).then((m) => { { const t = m?.get(typeID); outcomeCategoryRead.set(typeID, !!t && (PREVIEW_CATEGORIES.has(t.categoryID ?? -1) || PREVIEW_GROUPS.has(t.groupID ?? -1))); } outcomeCategoryRev += 1; }).catch(() => {});
    }
    return outcomeCategoryRead.get(typeID) === true ? typeID : null;
  });
  const outcomeOmegaRead = new Map<number, boolean | null>();
  let outcomeOmegaRev = $state(0);
  const outcomeOmega = $derived.by(() => {
    void outcomeOmegaRev;
    const typeID = outcome?.typeID ?? null;
    if (typeID === null || chosenActivity === "research_material" || chosenActivity === "research_time") return false;
    if (!outcomeOmegaRead.has(typeID)) {
      outcomeOmegaRead.set(typeID, null);
      void flow.typeRestrictedForAlpha(typeID).then((restricted) => { outcomeOmegaRead.set(typeID, restricted); outcomeOmegaRev += 1; }).catch(() => {});
    }
    return outcomeOmegaRead.get(typeID) === true;
  });
  const outcomeMeta = new Map<number, number | null>();
  let outcomeMetaRev = $state(0);
  /** uix.GetTechLevelIconPathAndHint of a list row's blueprint type (BlueprintEntry / JobEntry AddColumnBlueprintLabel). */
  function rowTech(typeID: number): { path: string; hint: string } | null {
    void outcomeMetaRev;
    if (!outcomeMeta.has(typeID)) {
      outcomeMeta.set(typeID, null);
      void flow.typeFacts([typeID]).then((m) => { outcomeMeta.set(typeID, m?.get(typeID)?.metaGroupID ?? null); outcomeMetaRev += 1; }).catch(() => {});
    }
    return techLevelIcon(outcomeMeta.get(typeID));
  }
  const outcomeTech = $derived.by(() => {
    void outcomeMetaRev;
    const typeID = outcome?.typeID ?? null;
    if (typeID === null || chosenActivity === "research_material" || chosenActivity === "research_time") return null;
    if (!outcomeMeta.has(typeID)) {
      outcomeMeta.set(typeID, null);
      void flow.typeFacts([typeID]).then((m) => { outcomeMeta.set(typeID, m?.get(typeID)?.metaGroupID ?? null); outcomeMetaRev += 1; }).catch(() => {});
    }
    return techLevelIcon(outcomeMeta.get(typeID));
  });
  function activateItem(event: KeyboardEvent, activate: () => void): void {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) activate();
  }

  function clickOutcome(): void {
    if (!outcome || outcome.typeID === null || chosenActivity === "research_material" || chosenActivity === "research_time") return;
    // GetBpData: a blueprint product's copy (copying and invention make copies), passed as abstractinfo.
    showInfo(chosenActivity === "copying" || chosenActivity === "invention" ? { kind: "type", typeID: outcome.typeID, blueprintCopy: true } : { kind: "type", typeID: outcome.typeID });
    void playUiEvent("ui_button_soft4_play");
  }
  async function openOutcomeMenu(event: MouseEvent): Promise<void> {
    if (!outcome || outcome.typeID === null) return;
    outcomeTip = null;
    await openTypeMenu(event, outcome.typeID, null);
  }
  /** A type's abstract menu (Buy This Type first where a quantity is given), as the job row has its type entries. */
  async function openTypeMenu(event: MouseEvent, typeID: number, buyQuantity: number | null): Promise<void> {
    event.preventDefault();
    const x = event.clientX, y = event.clientY;
    const facts = (await flow.typeFacts([typeID]).catch(() => null))?.get(typeID) ?? null;
    const entries: (ContextEntry | null)[] = [
      ...(buyQuantity !== null ? [{ label: menuWord("UI/Inventory/ItemActions/BuyThisType", "Buy This Type"), run: () => buyMarketType(typeID, buyQuantity) }] : []),
      { label: menuWord("UI/Commands/ShowInfo", "Show Info"), info: true, run: () => showInfo({ kind: "type", typeID }) },
    ];
    if (facts?.marketGroupID != null) {
      entries.push({ label: menuWord("UI/Inventory/ItemActions/ViewTypesMarketDetails", "View Market Details"),
        path: "UI/Inventory/ItemActions/ViewTypesMarketDetails", run: () => showMarketDetails(typeID) });
    }
    if (facts?.published === true) {
      entries.push({ label: menuWord("UI/Inventory/ItemActions/FindInContracts", "Find in Contracts"), run: () => findInContracts(typeID) });
      entries.push({ label: menuWord("UI/Inventory/ItemActions/FindPersonalAssets", "Find Personal Assets"),
        run: () => findInPersonalAssets(assetSearchTextForType(industryWord("UI/Inventory/AssetSearch/KeywordTypeExact"), typeName(typeID))) });
    }
    groupMenu.open(x, y, entries);
  }
  /**
   * material.MaterialBase.OnClick: PlaySound(SOUND_BUTTON_CLICK); the blueprint that makes the material
   * (blueprintSvc.GetBlueprintByProduct: cfg.blueprints by productTypeID, published) opened in this window
   * (Industry.OpenOrShowBlueprint(blueprintTypeID=...) -> ShowBlueprint: GetBlueprintTypeCopy - the type itself,
   * original unless an ancient relic, ME 0 and TE 0 - and OnBlueprintsSelected with no activity), else Show Info.
   */
  async function clickMaterial(typeID: number): Promise<void> {
    void playUiEvent("ui_button_soft4_play");
    materialTip = null;
    const blueprintTypeID = await flow.industryBlueprintByProduct(typeID).catch(() => null);
    if (blueprintTypeID === null) {
      showInfo({ kind: "type", typeID });
      return;
    }
    const relic = (await flow.typeFacts([blueprintTypeID]).catch(() => null))?.get(blueprintTypeID)?.categoryID === 34;
    flow.requestNames([{ kind: "type", id: blueprintTypeID }]);
    await flow.loadIndustryBlueprintDefinitions([blueprintTypeID]).catch(() => {});
    startJobFor({ itemID: null, typeID: blueprintTypeID, original: !relic, runs: 1, materialEfficiency: 0, timeEfficiency: 0, facilityID: null, jobID: null });
  }
  let groupTip = $state<{ top: number; left: number; only?: number } | null>(null);
  function openOneGroupTip(event: MouseEvent, id: number): void {
    openGroupTip(event);
    if (groupTip) groupTip = { ...groupTip, only: id };
  }
  let groupVolumes = $state.raw<ReadonlyMap<number, number | null>>(new Map());
  function openGroupTip(event: MouseEvent): void {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    groupTip = { top: Math.round(box.bottom + 4), left: Math.round(box.left) };
    if (materialPrices === null) void flow.cfgAveragePrices().then((prices) => { materialPrices = prices; }).catch(() => {});
    const wanted = [...new Set(inputGroups.groups.flatMap((g) => g.lines.map((m) => m.typeID)).filter((id) => id > 0 && !groupVolumes.has(id)))];
    if (wanted.length) {
      void Promise.all(wanted.map(async (id) => [id, await flow.typePackagedVolume(id).catch(() => null)] as const))
        .then((pairs) => { groupVolumes = new Map([...groupVolumes, ...pairs]); });
    }
  }
  const groupTipTotals = $derived.by(() => {
    let price = 0, volume = 0;
    for (const g of inputGroups.groups) for (const m of g.lines) {
      if (!m.typeID) continue;
      price += (materialPrices?.get(m.typeID) ?? 0) * m.need;
      volume += (groupVolumes.get(m.typeID) ?? 0) * m.need;
    }
    return { price, volume };
  });
  const OUTCOME_TIP_WORDS = ["UI/Common/Volume", "UI/Inventory/ContainerCapacity"];
  onMount(() => { if (retail) flow.requestWords(OUTCOME_TIP_WORDS); });
  let outcomeTip = $state<{ top: number; left: number } | null>(null);
  let outcomeVolume = $state<{ typeID: number; volume: number | null } | null>(null);
  const outcomeQuantity = $derived.by(() => {
    if (!outcome || outcome.typeID === null) return 0;
    const n = Number(/x (\d+)/.exec(outcome.amount)?.[1] ?? 0);
    return Number.isFinite(n) ? n : 0;
  });
  const outcomeIsBlueprint = $derived(chosenActivity === "copying" || chosenActivity === "invention");
  /**
   * OutcomeTooltipPanel (industryTooltips.py 230 to 278): an interactive tooltip (UI_NORMAL) - for a job whose product
   * is selectable and not installed (IsProductSelectable: an invention of several) UI/Industry/SelectOutcome over a
   * scroll of its products (each the type's icon and name, the selected one marked, sorted by name), a selection
   * setting the job's product (OnScrollSelectionChange), a double click or Return closing it; else the outcome, its
   * price and volume. The icon container takes the hover even with no product (its opacity 0, still UI_NORMAL).
   */
  const productSelectable = $derived(chosenActivity === "invention" && productChoices.length > 1 && viewJobID === null);
  let outcomeTipClose: ReturnType<typeof setTimeout> | null = null;
  function keepOutcomeTip(): void {
    if (outcomeTipClose !== null) { clearTimeout(outcomeTipClose); outcomeTipClose = null; }
  }
  function leaveOutcomeTip(): void {
    keepOutcomeTip();
    outcomeTipClose = setTimeout(() => { outcomeTipClose = null; outcomeTip = null; }, 250);
  }
  function chooseOutcomeProduct(typeID: number): void {
    if (busy || chosenProductTypeID === typeID) return;
    chosenProductTypeID = typeID;
    rePreview();
  }
  function openOutcomeTip(event: MouseEvent): void {
    keepOutcomeTip();
    if (chosenActivity === "research_material" || chosenActivity === "research_time") return;
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    if (productSelectable) { outcomeTip = { top: Math.round(box.bottom + 4), left: Math.round(box.left) }; return; }
    if (!outcome || outcome.typeID === null) return;
    outcomeTip = { top: Math.round(box.bottom + 4), left: Math.round(box.left) };
    if (materialPrices === null) void flow.cfgAveragePrices().then((prices) => { materialPrices = prices; }).catch(() => {});
    const typeID = outcome.typeID;
    if (!outcomeIsBlueprint && outcomeVolume?.typeID !== typeID) {
      void flow.typePackagedVolume(typeID).then((volume) => { outcomeVolume = { typeID, volume }; }).catch(() => {});
    }
  }
  function iskWithFractions(price: number): string {
    return price ? `${price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ISK`
      : industryWord("UI/Inventory/PriceUnavailable") || "Price unavailable";
  }
  /**
   * BaseView's settings cog (baseView.py 36 to 60: a UtilMenu at 4, 0, 18 px, SettingsCogwheel.png, before the title at 24):
   * UI/Industry/InputMaterialValues, then the radio entries UI/Industry/ShowTotalRequired and ShowMissing, kept as
   * settings.char.ui inputMaterialShowTotalRequired (default on); MaterialBase.UpdateLabel (material.py 99 to 105) shows the
   * quantity, or the missing where it is off.
   */
  const totalRequiredKey = $derived(`companion.char.${$station.online?.characterID ?? 0}.inputMaterialShowTotalRequired`);
  let showTotalRequired = $state(true);
  $effect(() => { const key = totalRequiredKey; try { showTotalRequired = localStorage.getItem(key) !== "0"; } catch { /* the default */ } });
  function materialShown(m: { readonly need: number; readonly have: number | null }): number {
    return showTotalRequired ? m.need : Math.max(0, m.need - (m.have ?? 0));
  }
  const viewSettingsMenu = new ContextMenu();
  onDestroy(() => viewSettingsMenu.close());
  function setTotalRequired(value: boolean): void {
    showTotalRequired = value;
    try { localStorage.setItem(totalRequiredKey, value ? "1" : "0"); } catch { /* kept for the window */ }
  }
  function openViewSettings(event: MouseEvent): void {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    viewSettingsMenu.open(box.left, box.bottom, [
      { label: industryWord("UI/Industry/InputMaterialValues") || "Input material values", caption: true },
      { label: industryWord("UI/Industry/ShowTotalRequired") || "Show total required", checked: showTotalRequired, run: () => setTotalRequired(true) },
      { label: industryWord("UI/Industry/ShowMissing") || "Show missing", checked: !showTotalRequired, run: () => setTotalRequired(false) },
    ]);
  }
  function materialAmount(n: number): string {
    const label = n < 100_000 ? "FmtThousandShort" : n < 100_000_000 ? "FmtMillionShort" : "FmtBillionShort";
    const template = $words.templates[`/Carbon/UI/Common/Formatting/${label}`];
    if (n < 10_000) return n.toLocaleString("en-US");
    const value = n / (n < 100_000 ? 1e3 : n < 100_000_000 ? 1e6 : 1e9);
    return typeof template === "string" ? plainText(formatTemplate(template, { amount: value }, { nameOf: () => "" })) : `${value.toFixed(1)}${label[3]}`;
  }
  /**
   * The view's outputs (views/OutputCont.py, outputFramedContainers.py, outcomeContainer.py, outcomeItemContainer.py;
   * mixins GetProductLabel / GetProductAmountLabel): at the top right (13, 7) the Facility box 304 x 44 (its name, the
   * facility type's picture 43 x 42 at the right) over the Input Material Location box; the Outcome box 327 x 202 at the
   * centre right (outputContBg, the bgPattern frame and the caption in the job's colour, the product's name, the 64
   * picture over itemBg / itemBgColor 201 x 192, its amount 42 under the centre - "x N", "+N%" for a research; a
   * copy's ME / TE and runs at the bottom); the Output Location box 39 up from the bottom; the Job Duration (0.45) and
   * Job Cost (0.55) labels 304 wide, 7 up. All faded out with no job. The page reads no inventory locations: the two
   * location boxes show the facility.
   */
  const outcome = $derived.by(() => {
    if (!startingBlueprint || !chosenActivity) return null;
    const runs = Math.max(1, chosenRuns);
    if (chosenActivity === "research_material" || chosenActivity === "research_time") {
      const r = researchStanding(chosenActivity, startingBlueprint, runs);
      return { label: industryWord("UI/Industry/ResearchedBlueprint") || "Researched Blueprint", typeID: startingBlueprint.typeID,
        amount: r ? `+${r.to - r.from}%` : "", copy: null };
    }
    if (chosenActivity === "copying") {
      return { label: industryWord("UI/Industry/BlueprintCopy") || "Blueprint Copy", typeID: startingBlueprint.typeID, amount: `x ${runs}`,
        copy: { me: startingBlueprint.materialEfficiency, te: startingBlueprint.timeEfficiency, runs: chosenLicensedRuns } };
    }
    const product = chosenProductTypeID !== null && productChoices.includes(chosenProductTypeID)
      ? { typeID: chosenProductTypeID, quantity: chosenRecipe?.products.find((p) => p.typeID === chosenProductTypeID)?.quantity ?? 1 }
      // job._get_product (industry/job.py 181 to 190): one product is the product; of several, only the one chosen - none
      // where none is (NoOutcomeSelected).
      : productUnchosen ? null : chosenRecipe?.products[0] ?? null;
    if (!product) return { label: industryWord("UI/Industry/NoOutcomeSelected") || "No outcome selected", typeID: null, amount: "", copy: null };
    return { label: typeName(product.typeID), typeID: product.typeID, amount: `x ${product.quantity * runs}`, copy: null };
  });
  /**
   * The JobsStrip under the view (jobsStrip.py, activitySelectionButtons.py, submitButton.py; 50 high, padded 5 / -1 /
   * 7 / 2, a grey gradient and the UIBASECONTRAST frame): at the left 10 with no job AllJobsSummary - Manufacturing,
   * Science, Reaction Jobs and their counts - with one JobsSummary (the activity type's jobs, Control Range); in the
   * middle the six activity toggles 248 x 38 (ACTIVITY_ICONS_LARGE at 26, the blueprint's own enabled, the chosen one
   * in its colour at half brightness; picking one makes the job anew); at the right 7 the SubmitButton 120 x 30 - Start
   * in the job's colour at 0.5, disabled while the job has errors (here: until the page's preview has answered). The
   * page reads no slot limits or control range: the counts stand alone and the range is a dash.
   */
  const ACTIVITY_LARGE: Readonly<Record<string, string>> = { manufacturing: "manufacturing", copying: "copying",
    research_material: "researchmaterial", research_time: "researchtime", invention: "invention", reaction: "reaction" };
  const ACTIVITY_DIM: Readonly<Record<string, string>> = { manufacturing: "#804d00", reaction: "#097365" };
  function jobsOf(kind: IndustrySummaryKind): number {
    // jobsStrip.py uses the selected activity, or Research Time for the science summary.
    // EveSharper returns the shared science count under each of the four activity IDs.
    const activity = kind === "science"
      ? (chosenActivity && chosenActivity !== "manufacturing" && chosenActivity !== "reaction" ? chosenActivity : "research_time")
      : kind;
    return $industry.slotsUsed[activity] ?? 0;
  }
  const stripKind = $derived(chosenActivity === "manufacturing" ? "manufacturing" : chosenActivity === "reaction" ? "reaction" : "science");
  const STRIP_WORDS = ["UI/Industry/ManufacturingJobs", "UI/Industry/ScienceJobs", "UI/Industry/ReactionJobs", "UI/Industry/ControlRange", "UI/Industry/Start"];
  onMount(() => { if (retail) flow.requestWords(STRIP_WORDS); });
  /**
   * The summaries' counts as the client writes them ('%s / <color=%s>%s</color>': the jobs, then the slot limit in the
   * activity's colour, GetActivityColor; '-' where the count is not known), the control range (GetControlRangeLabel of
   * Job.max_distance) in the colour, and their tooltip panels (AllJobsSummaryTooltipPanel: for each type its
   * JobSummary* line with used and max and its two slot skills; JobsSummaryTooltipPanel: the job's type's line and
   * slot skills, then ControlRange* with the range and its distance skill; each skill an AddSkillRow, SkillEntry
   * without a level: the name and the skill bar), margin 8, 320 wide. The facts are read again as a panel opens.
   */
  const SUMMARY_COLORS: Readonly<Record<IndustrySummaryKind, string>> = { manufacturing: "#ff9900", science: "#3372b6", reaction: "#12e6c9" };
  const SUMMARY_LINES: Readonly<Record<IndustrySummaryKind, readonly [string, string]>> = {
    manufacturing: ["UI/Industry/JobSummaryManufacturing", "UI/Industry/ControlRangeManufacturing"],
    science: ["UI/Industry/JobSummaryScience", "UI/Industry/ControlRangeScience"],
    reaction: ["UI/Industry/JobSummaryReactions", "UI/Industry/ControlRangeReactions"],
  };
  const SUMMARY_WORDS = [...Object.values(SUMMARY_LINES).flat(), "UI/Industry/CurrentFacility", "UI/Generic/CurrentSystem",
    "UI/Contracts/ContractsWindow/CurrentRegion", "UI/Fleet/FleetRegistry/NumberOfJumps"];
  let jobsSummary = $state<IndustryJobsSummary | null>(null);
  let summaryTip = $state<{ top: number; left: number } | null>(null);
  function readJobsSummary(): void { void flow.industryJobsSummary().then((read) => { if (read) jobsSummary = read; }).catch(() => {}); }
  onMount(() => { if (!retail) return; flow.requestWords(SUMMARY_WORDS); readJobsSummary(); });
  function summaryWord(label: string, args: Readonly<Record<string, string | number>> = {}, own = ""): string {
    const template = $words.templates[label];
    // A name tag ({[item]skill.name} and the like) is the owner, type or place it names, as the client's localization
    // reads it from cfg.
    return typeof template === "string" ? plainText(formatTemplate(template, args, { nameOf: (kind, id) => resolvedName($names.resolved, kind, id, "") })) : own;
  }
  function slotLimit(kind: IndustrySummaryKind): string {
    const limit = jobsSummary?.limits[kind];
    return limit === null || limit === undefined ? "-" : String(limit);
  }
  function controlRange(jumps: number): string {
    return jumps === -1 ? summaryWord("UI/Industry/CurrentFacility", {}, "Current facility")
      : jumps === 0 ? summaryWord("UI/Generic/CurrentSystem", {}, "Current system")
        : jumps === 50 ? summaryWord("UI/Contracts/ContractsWindow/CurrentRegion", {}, "Current region")
          : summaryWord("UI/Fleet/FleetRegistry/NumberOfJumps", { numJumps: jumps }, `${jumps} jumps`);
  }
  /**
   * JobsSummary's error frames (ErrorFrame on the count's cell and on the range's): Job.validate's SLOTS_FULL (used_slots
   * >= max_slots) and FACILITY_DISTANCE (the facility's distance None or past max_distance). The facility's distance is
   * its jumps from the pilot's system (0 there), asked for the chosen facility alone; while it is not known no frame is
   * drawn (the client's None would draw one).
   */
  let chosenFacilityJumps = $state<{ facilityID: number; jumps: number | null } | null>(null);
  $effect(() => {
    const facilityID = chosenFacilityID, origin = facilityOrigin;
    if (!retail || facilityID === null || origin === null) return;
    const facility = untrack(() => usableFacilities.find((row) => row.facilityID === facilityID));
    if (!facility) return;
    if (facility.solarSystemID === origin) { chosenFacilityJumps = { facilityID, jumps: 0 }; return; }
    let current = true;
    void flow.industryFacilitySystems(origin, [facility.solarSystemID]).then((value) => {
      if (current) chosenFacilityJumps = { facilityID, jumps: value?.get(facility.solarSystemID)?.jumps ?? null };
    }).catch(() => {});
    return () => { current = false; };
  });
  const slotsFull = $derived.by(() => {
    if (!startingBlueprint) return false;
    const limit = jobsSummary?.limits[stripKind];
    return limit !== null && limit !== undefined && jobsOf(stripKind) >= limit;
  });
  const facilityTooFar = $derived.by(() => {
    if (!startingBlueprint || !jobsSummary || chosenFacilityJumps === null || chosenFacilityJumps.facilityID !== chosenFacilityID) return false;
    const jumps = chosenFacilityJumps.jumps;
    return jumps !== null && jumps > jobsSummary.ranges[stripKind];
  });
  /**
   * The duration's tooltip (TimeContainer.LoadTooltipPanel, TimeContainerTooltipPanel; margin 8 / 8 / 8 / 7, two
   * columns): AddJobModifierRows(TimeModifier) - the caption UI/Industry/ModifierTimeCaption (IndustryCaptionLabel:
   * upper case, small, at 0.5) and each reference's modifier, its name (ModifierMixin.GetName) at the left and its
   * GetPercentageLabel at the right ('%.1f%%', a + before a rise; SUCCESS_GREEN #8dc169 below 0, DANGER_RED #ff454b
   * above, GRAY at 0), then 6 down - and each of GetTimeSkillTypes as a SkillEntry without a level. The figures are
   * the time's as the page reckoned it (the efficiency preview's while it is open).
   */
  const MODIFIER_NAMES: Readonly<Record<number, readonly [string, string]>> = {
    1: ["UI/Industry/BlueprintTimeEfficiency", "Blueprint time efficiency"], 3: ["UI/Industry/OptionalDecryptor", "Decryptor"],
    4: ["UI/Industry/SystemCostIndex", "System cost index"], 5: ["UI/Industry/Facility", "Facility"], 6: ["UI/Industry/SkillsAndImplants", "Skills and implants"],
    8: ["UI/Industry/DistrictModifier", "District"], 9: ["UI/Industry/FactionModifier", "Faction"], 10: ["UI/Industry/ClonestateModifier", "Clone state"],
    11: ["UI/Industry/RigModifier", "Rigs"], 12: ["UI/Industry/HullModifier", "Hull"],
  };
  const TIME_TIP_WORDS = ["UI/Industry/ModifierTimeCaption", ...Object.values(MODIFIER_NAMES).map(([label]) => label)];
  onMount(() => { if (retail) flow.requestWords(TIME_TIP_WORDS); });
  const shownTimeModifiers = $derived(timePreview ? efficiencyQuote?.timeModifiers ?? null : reckonedTimeModifiers);
  const shownTimeSkills = $derived(timePreview ? efficiencyQuote?.timeSkills ?? null : reckonedTimeSkills);
  let timeTip = $state<{ top: number; left: number } | null>(null);
  let timeTipBars = $state.raw<Awaited<ReturnType<AppFlow["industrySkillBars"]>>>(null);
  function openTimeTip(event: MouseEvent): void {
    if (!startingBlueprint) return;
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    timeTip = { top: Math.round(box.bottom + 4), left: Math.round(box.left) };
    const skills = shownTimeSkills ?? [];
    if (skills.length) void flow.industrySkillBars(skills).then((bars) => { timeTipBars = bars; }).catch(() => {});
  }
  /**
   * The job cost's tooltip (CostContainer.LoadTooltipPanel, CostContainerTooltipPanel; three columns: name, percentage,
   * amount). GetHeaderAndAbbreviation: manufacturing UI/Industry/EstimatedItemValue (numRuns) with PercentageOfEIV, a
   * research ProcessTimeValue with PercentageOfPTV, a copy or an invention HeaderPercentageOfEIV with PercentageOfPEIV
   * (and above it the estimated item value, the base over COST_PERCENTAGE, with the share '%.1f%%' as PercentageOfEIV),
   * any other BaseItemCost. Then the base, 10 down the JobGrossCost band (white at 0.1), the system cost index ('%.2f%%')
   * and its share of the base; where the cost has multiplying modifiers, 14 down CostBonuses (the index's share times
   * their product less one; GetAmountTextAndColor: + and DANGER_RED above 0, SUCCESS_GREEN below) and each modifier
   * 20 in, in its colour; 14 down TotalJobGrossCost (FmtISK to 1 place, HIGHLIGHT); the Taxes band; FacilityTax ('+%.2f%%'
   * in DANGER_RED), AlphaCloneTax, SccSurcharge and IndustrySecurityTax where there are any, each with its share;
   * TotalTaxes; and the JobCost band (SMOKE_BLUE) with the total, large and bold.
   */
  const COST_WORDS = ["UI/Industry/EstimatedItemValue", "UI/Industry/PercentageOfEIV", "UI/Industry/ProcessTimeValue", "UI/Industry/PercentageOfPTV",
    "UI/Industry/HeaderPercentageOfEIV", "UI/Industry/PercentageOfPEIV", "UI/Industry/BaseItemCost", "UI/Industry/JobGrossCost", "UI/Industry/SystemCostIndex",
    "UI/Industry/CostBonuses", "UI/Industry/TotalJobGrossCost", "UI/Industry/Taxes", "UI/Industry/FacilityTax", "UI/Industry/AlphaCloneTax",
    "UI/Industry/SccSurcharge", "UI/Industry/IndustrySecurityTax", "UI/Industry/TotalTaxes", "UI/Industry/BlueprintCostModifier"];
  onMount(() => { if (retail) flow.requestWords(COST_WORDS); });
  let costTip = $state<{ top: number; left: number } | null>(null);
  function openCostTip(event: MouseEvent): void {
    if (!startingBlueprint || !reckonedCost) return;
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    costTip = { top: Math.round(box.bottom + 4), left: Math.round(box.left) };
  }
  /**
   * CostContainerTooltipPanel, TimeContainerTooltipPanel, ProbabilityTooltipPanel, JobsSummaryTooltipPanel,
   * AllJobsSummaryTooltipPanel, MaterialGroupTooltipPanel and FacilityActivityTooltip are interactive (UI_NORMAL), as SkillTooltipPanel is: kept while the pointer is in them,
   * taken away 250 ms after it leaves them or their container; their skill rows SkillEntry (AddSkillRow: a click Show
   * Info of the skill, a right click its menu).
   */
  type KeptTip = "time" | "cost" | "odds" | "summary" | "group" | "facility";
  const tipCloses: Record<KeptTip, ReturnType<typeof setTimeout> | null> = { time: null, cost: null, odds: null, summary: null, group: null, facility: null };
  function keepTip(which: KeptTip): void {
    const pending = tipCloses[which];
    if (pending !== null) { clearTimeout(pending); tipCloses[which] = null; }
  }
  function leaveTip(which: KeptTip): void {
    keepTip(which);
    tipCloses[which] = setTimeout(() => {
      tipCloses[which] = null;
      if (which === "time") timeTip = null;
      else if (which === "cost") costTip = null;
      else if (which === "odds") oddsTip = null;
      else if (which === "group") groupTip = null;
      else if (which === "facility") facTip = null;
      else summaryTip = null;
    }, 250);
  }
  type CostLine = { kind: "row" | "band" | "total" | "gap"; left?: string; mid?: string; right?: string; color?: string; indent?: boolean; height?: number; strong?: boolean };
  const RED = "#ff454b", GREEN = "#8dc169";
  function signedIsk(amount: number): { text: string; color: string | undefined } {
    const text = formatIsk(String(Math.round(Math.abs(amount)) * Math.sign(amount)));
    return amount > 0 ? { text: `+${text}`, color: RED } : amount < 0 ? { text, color: GREEN } : { text, color: undefined };
  }
  const costLines = $derived.by((): CostLine[] => {
    const c = reckonedCost;
    if (!c || !chosenActivity) return [];
    const activity = chosenActivity;
    const [header, abbr] = activity === "manufacturing" ? [summaryWord("UI/Industry/EstimatedItemValue", { numRuns: chosenRuns }, `Estimated item value (${chosenRuns} runs)`), "UI/Industry/PercentageOfEIV"]
      : activity === "research_time" || activity === "research_material" ? [summaryWord("UI/Industry/ProcessTimeValue", {}, "Process time value"), "UI/Industry/PercentageOfPTV"]
        : activity === "copying" || activity === "invention" ? [summaryWord("UI/Industry/HeaderPercentageOfEIV", {}, "Percentage of estimated item value"), "UI/Industry/PercentageOfPEIV"]
          : [summaryWord("UI/Industry/BaseItemCost", {}, "Base item cost"), ""];
    const share = (percentage: string) => (abbr ? summaryWord(abbr, { percentage, startColorTag: "" }, percentage) : percentage);
    const out: CostLine[] = [];
    let percText = "";
    if (c.costPercentage) {
      percText = summaryWord("UI/Industry/PercentageOfEIV", { percentage: `${(c.costPercentage * 100).toFixed(1)}%`, startColorTag: "" }, `${(c.costPercentage * 100).toFixed(1)}%`);
      out.push({ kind: "row", left: summaryWord("UI/Industry/EstimatedItemValue", { numRuns: chosenRuns }, "Estimated item value"), right: formatIsk(String(Math.round(c.base / c.costPercentage))) }, { kind: "gap", height: 10 });
    }
    out.push({ kind: "row", left: header, mid: percText, right: formatIsk(String(c.base)) }, { kind: "gap", height: 10 });
    out.push({ kind: "band", left: summaryWord("UI/Industry/JobGrossCost", {}, "Job gross cost") }, { kind: "gap", height: 10 });
    const indexCost = c.systemIndex * c.base;
    out.push({ kind: "row", left: summaryWord("UI/Industry/SystemCostIndex", {}, "System cost index"), mid: share(`${(c.systemIndex * 100).toFixed(2)}%`), right: formatIsk(String(Math.round(indexCost))) });
    if (c.modifiers.length) {
      const product = c.modifiers.reduce((all, modifier) => all * modifier.amount, 1);
      const bonus = signedIsk(indexCost * (product - 1));
      out.push({ kind: "gap", height: 14 }, { kind: "row", left: summaryWord("UI/Industry/CostBonuses", {}, "Cost bonuses"), right: bonus.text, color: bonus.color });
      for (const modifier of c.modifiers) {
        const shown = modifierPercent(modifier.amount);
        const name = modifier.reference === 1 ? ["UI/Industry/BlueprintCostModifier", "Blueprint cost modifier"] as const : MODIFIER_NAMES[modifier.reference] ?? ["", String(modifier.reference)] as const;
        out.push({ kind: "row", left: summaryWord(name[0], {}, name[1]), mid: shown.text, color: shown.color, indent: true }, { kind: "gap", height: 2 });
      }
    }
    out.push({ kind: "gap", height: 14 }, { kind: "row", left: summaryWord("UI/Industry/TotalJobGrossCost", {}, "Total job gross cost"), right: formatIsk(c.gross.toFixed(1)), strong: true });
    out.push({ kind: "gap", height: 10 }, { kind: "band", left: summaryWord("UI/Industry/Taxes", {}, "Taxes") }, { kind: "gap", height: 10 });
    let taxes = c.tax;
    if (c.taxRate) {
      const amount = signedIsk(c.tax);
      out.push({ kind: "row", left: summaryWord("UI/Industry/FacilityTax", {}, "Facility tax"), mid: share(`+${(c.taxRate * 100).toFixed(2)}%`), right: amount.text, color: amount.color }, { kind: "gap", height: 10 });
    }
    if (c.alphaTax !== null) {
      taxes += c.alphaTax;
      const amount = signedIsk(c.alphaTax);
      out.push({ kind: "row", left: summaryWord("UI/Industry/AlphaCloneTax", {}, "Alpha clone tax"), mid: share("+0.25%"), right: amount.text, color: amount.color }, { kind: "gap", height: 10 });
    }
    if (c.sccSurcharge) {
      taxes += c.sccSurcharge;
      const amount = signedIsk(c.sccSurcharge);
      out.push({ kind: "row", left: summaryWord("UI/Industry/SccSurcharge", {}, "SCC surcharge"), mid: share(`+${(c.sccRatio * 100).toFixed(2)}%`), right: amount.text, color: amount.color }, { kind: "gap", height: 10 });
    }
    if (c.securityTax) {
      taxes += c.securityTax;
      const amount = signedIsk(c.securityTax);
      out.push({ kind: "row", left: summaryWord("UI/Industry/IndustrySecurityTax", {}, "Industry security tax"), mid: share("+5.00%"), right: amount.text, color: amount.color }, { kind: "gap", height: 10 });
    }
    out.push({ kind: "row", left: summaryWord("UI/Industry/TotalTaxes", {}, "Total taxes"), right: formatIsk(String(Math.round(taxes))), strong: true }, { kind: "gap", height: 6 });
    out.push({ kind: "total", left: industryWord("UI/Industry/JobCost") || "Job Cost", right: formatIsk(String(c.total)) });
    return out;
  });
  function modifierPercent(amount: number): { text: string; color: string } {
    const percent = (amount - 1) * 100;
    const text = `${percent > 0 ? "+" : ""}${percent.toFixed(1)}%`;
    return { text, color: amount - 1 < 0 ? "#8dc169" : amount - 1 > 0 ? "#ff454b" : "#808080" };
  }
  /**
   * The SubmitButton's errors (submitButton.py: GetColor COLOR_RED (0.3, 0, 0) while the job has errors,
   * UpdateIsEnabledByState disabled; LoadTooltipPanel SubmitButtonTooltipPanel: the errors by their value, each an
   * AddErrorRow - GetErrorLabel's words in an ErrorFrame, padded 8 / 4 - 4 apart). Those the page can tell, in Error's
   * order: SLOTS_FULL 31 (UI/Industry/Errors/SlotsFull), FACILITY_DISTANCE 32 (FacilityDistance) and FACILITY_ACTIVITY 33
   * (FacilityActivity: Job.validate, the activity not among the facility's activities).
   */
  /**
   * The strip's activity toggles against the job's facility (activitySelectionButtons.ActivitySelectionButtons
   * UpdateState: each button whose activity is not among jobData.facility.activities ShowErrorFrame, an enabled one
   * only; the frame the activity's colour at brightness 0.5 then 0.75, padded 2; GetHint '<b>name</b><br>hint' and,
   * with the frame shown, UI/Industry/ActivityNotSupported in COLOR_NOTREADY).
   */
  const chosenFacilityRow = $derived(chosenFacilityID === null ? null : $industry.facilities.find((row) => row.facilityID === chosenFacilityID) ?? null);
  const ACTIVITY_ERROR_COLORS: Readonly<Record<string, string>> = { manufacturing: "#bf7300", reaction: "#0fbfa8" };
  const ACTIVITY_HINTS: Readonly<Record<string, string>> = {
    manufacturing: "UI/Industry/ActivityHintManufacturing", copying: "UI/Industry/ActivityHintCopying",
    research_material: "UI/Industry/ActivityHintMaterialEfficiencyResearch", research_time: "UI/Industry/ActivityHintTimeEfficiencyResearch",
    invention: "UI/Industry/ActivityHintInvention", reaction: "UI/Industry/ActivityHintReaction",
  };
  onMount(() => { if (retail) flow.requestWords([...Object.values(ACTIVITY_HINTS), "UI/Industry/ActivityNotSupported"]); });
  function activityUnsupported(activity: string): boolean {
    return chosenFacilityRow !== null && !chosenFacilityRow.activities.includes(activity as never);
  }
  function activityHint(activity: string, label: string, own: string, unsupported: boolean): string {
    const lines = [industryWord(label) || own, summaryWord(ACTIVITY_HINTS[activity] ?? "", {}, "")].filter(Boolean);
    if (unsupported) lines.push(summaryWord("UI/Industry/ActivityNotSupported", {}, "This facility does not support this activity"));
    return lines.join("\n");
  }
  const facilityLacksActivity = $derived.by(() => {
    if (!startingBlueprint || !chosenActivity || chosenFacilityID === null) return false;
    const facility = $industry.facilities.find((row) => row.facilityID === chosenFacilityID);
    return facility !== undefined && !facility.activities.includes(chosenActivity);
  });
  /**
   * And MISSING_SKILL 30 (a required skill below its level: the reckoning's missingSkills, the efficiency preview's while
   * it is open) and RUN_LENGTH 38 (the job's time less one run's past industry.MAX_RUN_LENGTH, 2592000 s:
   * UI/Industry/Errors/RunLength with numDays 30), by Error's value: 30, 31, 32, 33, 38.
   */
  const MAX_RUN_LENGTH = 2592000;
  /**
   * The view's SkillIcon (views/skillIcon.py, BlueprintCenter's CENTERBOTTOM, 5 up: 67 x 46 on Center/skillFrame.png,
   * Center/skillFramePattern.png in GetJobColor, the theme fill padded 3, the icon 33 x 33 1 up) of Job.required_skills:
   * skillsvc.GetRequiredSkillsLevelTexturePathAndHint - no skills or every one trained levelTrainedFrame, all at V
   * fullyTrainedFrame, one not had doNotHaveFrame, one short levelPartiallyTrainedFrame (GetRequiredSkillsLevel by
   * trainedSkillLevel). Its tooltip SkillTooltipPanel (margin 8): UI/Industry/NoSkillRequirements in grey where there
   * are none, else UI/Industry/RequiredSkills and each skill as a SkillEntry with its level (AddSkillRow with level). It
   * sounds SOUND_BUTTON_HOVER (ui_button_soft1_play) on the pointer coming. Not here: the omega line of a skill level an
   * alpha clone cannot train (OmegaTooltipPanelCell, UI/CloneState/RequiresOmegaClone).
   */
  const pilotSkills = $derived(store.skills);
  onMount(() => { if (retail && $pilotSkills.skills === null && !$pilotSkills.error) void flow.loadSkills().catch(() => {}); });
  onMount(() => { if (retail) flow.requestWords(["UI/Industry/NoSkillRequirements", "UI/Industry/RequiredSkills", "UI/InfoWindow/RequiredSkillNameAndLevel",
    "UI/SkillQueue/SkillBookMissing", "UI/InfoWindow/SkillNotTrainedToRequiredLevel", "UI/CloneState/RequiresOmegaClone"]); });
  const shownRequiredSkills = $derived(timePreview ? efficiencyQuote?.requiredSkills ?? null : reckonedRequiredSkills);
  const pilotSkillLevels = $derived($pilotSkills.skills === null ? null : new Map($pilotSkills.skills.map((skill) => [skill.typeID, skill.level])));
  const skillIconFrame = $derived.by(() => {
    const required = shownRequiredSkills;
    if (!required || pilotSkillLevels === null) return null;
    if (!required.length) return "levelTrainedFrame";
    if (required.some((skill) => !pilotSkillLevels.has(skill.typeID))) return "doNotHaveFrame";
    if (required.some((skill) => (pilotSkillLevels.get(skill.typeID) ?? 0) < skill.level)) return "levelPartiallyTrainedFrame";
    return required.every((skill) => pilotSkillLevels.get(skill.typeID) === 5) ? "fullyTrainedFrame" : "levelTrainedFrame";
  });
  let skillTip = $state<{ top: number; left: number } | null>(null);
  let skillTipBars = $state.raw<Awaited<ReturnType<AppFlow["industrySkillBars"]>>>(null);
  let skillTipOmega = $state(false);
  /**
   * The outcome's success line for an invention (outcomeContainer.OutcomeContainer.UpdateState: probabilityLabel,
   * UI/Industry/SuccessProbabilityPerRun with probability = job.probability x 100 and the job's colour) and its tooltip
   * (LoadProbabilityTooltipPanel, ProbabilityTooltipPanel: AddJobModifierRows(ProbabilityModifier) - the caption
   * ModifierProbabilityCaption, each reference's row, the blueprint's as its probability (100 + percent) with no colour,
   * the others signed and coloured the other way round from time's (a rise is SUCCESS_GREEN) - then the invention's
   * skills as SkillEntry rows without a level, 6 below).
   */
  let inventionOdds = $state.raw<Awaited<ReturnType<AppFlow["industryInventionOdds"]>>>(null);
  /**
   * The facilities browser's activity cells' tooltip (installationActivityIcon.LoadTooltipPanel, industryTooltips
   * FacilityActivityTooltip, margin 8): the activity's name in bold; where the facility does not do it,
   * UI/Industry/ActivityNotSupported alone; else, for manufacturing and reactions, ManufacturingTypesHint over a list
   * (at most 150 high) of the categories, then the groups, it takes - each with its rig modifiers, Material Consumption
   * and Job Duration (Rigs); the facility's own modifiers (FACILITY, HULL, RIG, of no category, group or type) under
   * ModifierTimeCaption and ModifierMaterialCaption; System cost index with its gauge where it has an index; and each
   * of the activity's service taxes (GetServiceTaxes) as '<service> Tax:' and its rate ('%.2f%%', red above 0, green
   * else).
   */
  let facTip = $state<{ top: number; left: number; facilityID: number; activity: string } | null>(null);
  /**
   * FacilityEntry.AddColumnsTax (facilityEntry.py 68 to 76): the filter activity's service taxes (GetServiceTaxes, the
   * services of the activity with a rate) each '%.2f', joined by '/'; read per facility and activity as the column shows.
   */
  let facilityTaxTexts = $state.raw<ReadonlyMap<string, string>>(new Map());
  $effect(() => {
    const activity = facActivity;
    if (!activity) return;
    const have = untrack(() => facilityTaxTexts);
    const wanted = shownFacilities.map((f) => f.facilityID).filter((id) => !have.has(`${id}:${activity}`));
    for (const facilityID of wanted) {
      void flow.industryFacilityServiceTaxes(facilityID, activity).then((taxes) => {
        const text = taxes.filter((tax) => tax.rate !== null).map((tax) => tax.rate!.toFixed(2)).join("/");
        facilityTaxTexts = new Map([...facilityTaxTexts, [`${facilityID}:${activity}`, text]]);
      }).catch(() => {});
    }
  });
  /** InstallationActivityIcon's plus (HasFacilityModifiers): a FACILITY, RIG or HULL modifier of the facility for the activity. */
  function hasFacilityModifiers(f: { readonly modifiers: Readonly<Partial<Record<string, { readonly time: readonly { readonly reference?: number | null }[]; readonly material: readonly { readonly reference?: number | null }[] }>>> }, activity: string): boolean {
    const own = f.modifiers[activity];
    return own !== undefined && [...own.time, ...own.material].some((modifier) => modifier.reference == null || [5, 11, 12].includes(modifier.reference));
  }
  let facTipTaxes = $state.raw<Awaited<ReturnType<AppFlow["industryFacilityServiceTaxes"]>>>([]);
  const SERVICE_LABELS: Readonly<Record<number, string>> = {
    22: "UI/StructureSettings/ServiceManufacturingBasic", 23: "UI/StructureSettings/ServiceManufacturingCapital", 24: "UI/StructureSettings/ServiceManufacturingSuperCapital",
    31: "UI/StructureSettings/ServiceResearchTimeEfficiency", 32: "UI/StructureSettings/ServiceResearchMaterialEfficiency", 33: "UI/StructureSettings/ServiceBlueprintCopying",
    34: "UI/StructureSettings/ServiceInvention", 40: "UI/StructureSettings/ServiceReactions", 41: "UI/StructureSettings/ServiceReactionsComposite",
    42: "UI/StructureSettings/ServiceReactionsBiochemical", 43: "UI/StructureSettings/ServiceReactionsHybrid",
  };
  onMount(() => { if (retail) flow.requestWords([...Object.values(SERVICE_LABELS), "UI/Industry/ManufacturingTypesHint", "UI/Industry/MaterialConsumption",
    "UI/Industry/Specialities/Rigs", "UI/Industry/ModifierMaterialCaption", "UI/Industry/Tax", "UI/Industry/ActivityNotSupported"]); });
  function openFacTip(event: MouseEvent, facilityID: number, activity: string): void {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    facTip = { top: Math.round(box.bottom + 4), left: Math.round(box.left), facilityID, activity };
    facTipTaxes = [];
    const facility = $industry.facilities.find((row) => row.facilityID === facilityID);
    const products = facility?.products?.[activity as keyof NonNullable<typeof facility.products>];
    if (products) flow.requestNames([...products.categories.map((id) => ({ kind: "category" as const, id })), ...products.groups.map((id) => ({ kind: "group" as const, id }))]);
    void flow.industryFacilityServiceTaxes(facilityID, activity).then((taxes) => { if (facTip?.facilityID === facilityID && facTip.activity === activity) facTipTaxes = taxes; }).catch(() => {});
  }
  const facTipRow = $derived(facTip ? $industry.facilities.find((row) => row.facilityID === facTip!.facilityID) ?? null : null);
  function rigLine(modifiers: readonly { value: number; categoryID: number | null; groupID: number | null }[] | undefined, key: "categoryID" | "groupID", id: number): number | null {
    const found = (modifiers ?? []).find((modifier) => modifier[key] === id);
    return found ? found.value : null;
  }
  let oddsTip = $state<{ top: number; left: number } | null>(null);
  let oddsTipBars = $state.raw<Awaited<ReturnType<AppFlow["industrySkillBars"]>>>(null);
  $effect(() => {
    const typeID = startingBlueprint?.typeID ?? null, activity = chosenActivity, decryptor = chosenDecryptorTypeID;
    inventionOdds = null;
    if (!retail || typeID === null || activity !== "invention") return;
    let current = true;
    void flow.industryInventionOdds(typeID, decryptor).then((odds) => { if (current) inventionOdds = odds; }).catch(() => {});
    return () => { current = false; };
  });
  onMount(() => { if (retail) flow.requestWords(["UI/Industry/SuccessProbabilityPerRun", "UI/Industry/ModifierProbabilityCaption", "UI/Industry/BlueprintBaseProbability", "UI/Industry/OptionalDecryptor"]); });
  function openOddsTip(event: MouseEvent): void {
    if (!inventionOdds) return;
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    oddsTip = { top: Math.round(box.bottom + 4), left: Math.round(box.left) };
    oddsTipBars = null;
    if (inventionOdds.skills.length) void flow.industrySkillBars(inventionOdds.skills).then((bars) => { oddsTipBars = bars; }).catch(() => {});
  }
  function probabilityModifierText(reference: number, amount: number): { text: string; color: string | undefined } {
    if (reference === 1) return { text: `${(amount * 100).toFixed(1)}%`, color: undefined };
    const percent = (amount - 1) * 100;
    return { text: `${percent > 0 ? "+" : ""}${percent.toFixed(1)}%`, color: percent > 0 ? "#8dc169" : percent < 0 ? "#ff454b" : "#808080" };
  }
  /**
   * SkillTooltipPanel (industryTooltips.py 362 to 385) is interactive (UI_NORMAL): kept while the pointer is in it, its
   * rows SkillEntry (a click Show Info of the skill, a hilite on hover).
   */
  let skillTipClose: ReturnType<typeof setTimeout> | null = null;
  function keepSkillTip(): void {
    if (skillTipClose !== null) { clearTimeout(skillTipClose); skillTipClose = null; }
  }
  function leaveSkillTip(): void {
    keepSkillTip();
    skillTipClose = setTimeout(() => { skillTipClose = null; skillTip = null; }, 250);
  }
  /** SkillEntry.OnClick: PlaySound(SOUND_BUTTON_CLICK), then Show Info of the skill. */
  function skillRowInfo(typeID: number): void {
    playUiEvent("ui_button_soft4_play");
    showInfo({ kind: "type", typeID });
  }
  /** SkillEntry.GetMenu: menusvc.GetMenuForSkill(typeID) (bridge/skillMenu.ts), its facts read for the skill. */
  let skillRowMenu = $state<{ readonly typeID: number; readonly entries: readonly SkillMenuEntry[]; readonly x: number; readonly y: number } | null>(null);
  async function openSkillRowMenu(typeID: number, event: MouseEvent): Promise<void> {
    const { clientX: x, clientY: y } = event;
    const info = (await flow.skillRowInfoFor([typeID]))?.get(typeID);
    if (info === undefined) return;
    skillRowMenu = { typeID, entries: skillMenuEntries(typeID, info.menu), x, y };
  }
  function openSkillTip(event: MouseEvent): void {
    keepSkillTip();
    const required = shownRequiredSkills;
    if (!required) return;
    playUiEvent("ui_button_soft1_play");
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    skillTip = { top: Math.round(box.top + box.height / 2 - 20), left: Math.round(box.right + 6) };
    skillTipBars = null;
    skillTipOmega = false;
    if (required.length) void flow.industryCloneRestricted(required).then((restricted) => { skillTipOmega = restricted; }).catch(() => {});
    if (required.length) void flow.industrySkillBars(required.map((skill) => skill.typeID), new Map(required.map((skill) => [skill.typeID, skill.level])))
      .then((bars) => { skillTipBars = bars; }).catch(() => {});
  }
  function skillMark(typeID: number, level: number): "book-missing" | "level-short" | null {
    if (pilotSkillLevels === null) return null;
    if (!pilotSkillLevels.has(typeID)) return "book-missing";
    return (pilotSkillLevels.get(typeID) ?? 0) < level ? "level-short" : null;
  }
  const JOB_ERROR_WORDS: readonly (readonly [string, string, Readonly<Record<string, number>>?])[] = [
    ["UI/Industry/Errors/MissingSkill", "You are missing skills required for this job."],
    ["UI/Industry/Errors/SlotsFull", "All of your job slots of this kind are in use."],
    ["UI/Industry/Errors/FacilityDistance", "The facility is out of your control range."],
    ["UI/Industry/Errors/FacilityActivity", "The facility cannot do this activity."],
    ["UI/Industry/Errors/RunLength", "A job can not be longer than 30 days.", { numDays: MAX_RUN_LENGTH / 86400 }],
    // industry/material.py 91 (MISSING_MATERIAL where a material's place holds less than the job takes), worded as
    // industryCommon 89 to 90.
    ["UI/Industry/Errors/MissingMaterial", "You are missing materials required for this job."],
    // industry/job.py _get_errors 512 to 513, 549 to 550 and 569 to 570: no facility, a facility not the blueprint's, and
    // the job's total cost above the paying account's balance.
    ["UI/Industry/Errors/MissingFacility", "No facility is selected."],
    ["UI/Industry/Errors/BlueprintWrongFacility", "The blueprint is not in this facility."],
    ["UI/Industry/Errors/AccountFunds", "You cannot afford this job."],
  ];
  // The job's accounts, as industrySvc gives the client's job (job.py 565 to 570 reads accounts[account] against
  // total_cost): the pilot's wealth or the corporation division's, whichever pays, read again for each new job the view
  // shows and each choice of the other wallet.
  let cashHeld = $state<number | null>(null);
  let cashReadFor: { readonly draft: BlueprintDraft; readonly division: number | null } | null = null;
  $effect(() => {
    const draft = startingBlueprint;
    const division = paidByCorporation && corporationAccount ? corporationAccount[1] : null;
    if (draft === null || viewJobID !== null || (cashReadFor?.draft === draft && cashReadFor.division === division)) return;
    const reading = cashReadFor = { draft, division };
    cashHeld = null;
    void (division === null ? flow.pilotWealth() : flow.corporationWealth(division))
      .then((value) => { if (cashReadFor === reading) cashHeld = value; }).catch(() => {});
  });
  onMount(() => { if (retail) flow.requestWords(JOB_ERROR_WORDS.map(([label]) => label)); });
  const shownMissingSkills = $derived(timePreview ? efficiencyQuote?.missingSkills ?? null : reckonedMissingSkills);
  const runTooLong = $derived(!!startingBlueprint && chosenRuns > 0 && duration - duration / chosenRuns > MAX_RUN_LENGTH);
  const jobErrors = $derived([!!startingBlueprint && (shownMissingSkills?.length ?? 0) > 0, slotsFull, facilityTooFar, facilityLacksActivity, runTooLong,
    !!startingBlueprint && viewJobID === null && materialLines.some((m) => m.short),
    !!startingBlueprint && viewJobID === null && startingBlueprint.itemID !== null && chosenFacilityID === null,
    !!startingBlueprint && viewJobID === null && startingBlueprint.itemID !== null && chosenFacilityID !== null && startingBlueprint.facilityID !== null && startingBlueprint.facilityID !== chosenFacilityID,
    !!startingBlueprint && viewJobID === null && reckonedCost != null && cashHeld !== null && cashHeld < reckonedCost.total]
    .flatMap((on, at) => (on ? [JOB_ERROR_WORDS[at]!] : [])));
  let submitTip = $state<{ top: number; left: number } | null>(null);
  function openSubmitTip(event: MouseEvent): void {
    if (!jobErrors.length) return;
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    submitTip = { top: Math.round(box.bottom + 4), left: Math.round(box.right - 260) };
  }
  function openSummaryTip(event: MouseEvent): void {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    summaryTip = { top: Math.round(box.bottom + 4), left: Math.round(box.left) };
    readJobsSummary();
  }
  /**
   * The job's remaining choices where the client has them: the facility by selecting a row of the Facilities browser
   * (BrowserFacilities.OnScrollSelectionChange -> the job's facility; the Facility box then in preview mode - its error
   * frame and the red x, a click back to the blueprint's own: outputFramedContainers.FacilityContainer.OnClick); the
   * decryptor by the optional material's panel (material.OptionalMaterial, OptionalItemTooltipPanel: SelectOptional-
   * Material, UseNoOptionalItem, then each by name); an invention's product by the outcome's panel (OutcomeTooltipPanel:
   * SelectOutcome and the products); the copies' runs by the Runs per Copy edit under Job Runs (BlueprintCenter.
   * runsPerCopyEdit, 1 to maxLicensedRuns). Each change makes the job anew: the page's read-only preview again.
   */
  let viewPanel = $state<"optional" | "outcome" | null>(null);
  /**
   * OptionalMaterial (material.py 155 to 203): its LoadTooltipPanel an interactive 250-wide tooltip
   * (OptionalItemTooltipPanel 206 to 262: UI/Industry/SelectOptionalMaterial over a scroll of UI/Industry/UseNoOptionalItem
   * and the options, sorted by name after it, the selected one marked, one not owned at 0.25 - a selection choosing it,
   * a double click or Return closing it); OnClick only SOUND_BUTTON_CLICK.
   */
  let optionalTip = $state<{ top: number; left: number } | null>(null);
  let optionalTipClose: ReturnType<typeof setTimeout> | null = null;
  function keepOptionalTip(): void {
    if (optionalTipClose !== null) { clearTimeout(optionalTipClose); optionalTipClose = null; }
  }
  function leaveOptionalTip(): void {
    keepOptionalTip();
    optionalTipClose = setTimeout(() => { optionalTipClose = null; optionalTip = null; }, 250);
  }
  function openOptionalTip(event: MouseEvent): void {
    keepOptionalTip();
    if (viewJobID !== null) return;
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    optionalTip = { top: Math.round(box.bottom + 4), left: Math.round(box.left) };
  }
  function chooseOptional(typeID: number | null): void {
    if (busy || chosenDecryptorTypeID === typeID) return;
    chosenDecryptorTypeID = typeID;
    rePreview();
  }
  function rePreview(): void {
    viewPanel = null;
    confirming = false;
    reckonedSeconds = null;
    reckonedTimeModifiers = null; reckonedTimeSkills = null; reckonedMaterialModifiers = null;
    reckonedFee = null;
    reckonedCost = null;
    reckonedMissingSkills = null;
    reckonedRequiredSkills = null;
    reckonedMaterials = null;
    if (!cannotAsk) askToConfirm();
  }
  /**
   * The view's input and output location boxes (outputFramedContainers.py InventorySelectionContainer 175 to 255,
   * InventoryOutputContainer 256 to 289, InventoryInputContainer 290 on): a combo of the job's places
   * (facilitySvc.GetFacilityLocations - job.GetLocationsInvControllersAndLocations, sorted by flag, containers after
   * the hangar and indented, then by name), the job's inputLocation / outputLocation chosen; IndustryOutputCombo's
   * UI/Industry/NoInventoryContainersFound where none; hidden for a job past unsubmitted. industrySvc._ApplyJobSettings
   * / _UpdateJobSettings 330 to 370: each kept per blueprint type, activity and facility
   * (industry_b:<type>_a:<activity>_f:<facility>_input / _output), else the blueprint's own place (MatchLocation).
   */
  let facilityPlaces = $state.raw<readonly FacilityPlace[]>([]);
  /** job.ownerID: the blueprint's owner where that is the corporation; undefined for the pilot's own job. */
  const jobOwnerID = $derived(startingBlueprint?.ownerID !== undefined && startingBlueprint.ownerID === corporationRows?.ownerID ? startingBlueprint.ownerID : undefined);
  $effect(() => {
    const id = chosenFacilityID;
    if (id === null || !retail) { facilityPlaces = []; return; }
    let current = true;
    void flow.industryFacilityPlaces(id, jobOwnerID).then((places) => { if (current) facilityPlaces = places; }, () => { if (current) facilityPlaces = []; });
    return () => { current = false; };
  });
  $effect(() => {
    const refs = facilityPlaces.filter((p) => p.itemID !== chosenFacilityID).map((p) => ({ kind: "evelocation" as const, id: p.itemID }));
    if (refs.length) flow.requestNames(refs);
  });
  function placeName(place: FacilityPlace): string {
    const division = divisionName(place.flagID);
    if (division) return division;
    if (place.itemID === chosenFacilityID) return industryWord("UI/Inventory/ItemHangar") || "Item hangar";
    return resolvedName($names.resolved, "evelocation", place.itemID, "") || industryWord("UI/Inventory/UnnamedContainer") || "Unnamed container";
  }
  /**
   * industryCommon.CheckLocationCapacity (421 to 427): a cargo container (cfg.IsCargoContainer) whose capacity is less
   * than the output's volume (each product's GetTypeVolume at its quantity, rounded to 2 places) cannot be the output
   * location - InventoryOutputContainer passes it over, and MatchLocation's checkCapacity too.
   */
  let placeCapacities = $state.raw<ReadonlyMap<number, number | null>>(new Map());
  $effect(() => {
    const typeIDs = [...new Set(facilityPlaces.filter((p) => p.itemID !== chosenFacilityID).map((p) => p.typeID))];
    if (!typeIDs.length) { placeCapacities = new Map(); return; }
    let current = true;
    void flow.typeFacts(typeIDs).then((facts) => {
      if (!current || !facts) return;
      placeCapacities = new Map(typeIDs.map((id) => [id, facts.get(id)?.capacity ?? null]));
    }).catch(() => {});
    return () => { current = false; };
  });
  const outputVolume = $derived(outcomeVolume?.volume != null ? Math.round(outcomeVolume.volume * outcomeQuantity * 100) / 100 : null);
  function holdsOutput(place: FacilityPlace): boolean {
    const capacity = placeCapacities.get(place.typeID);
    return capacity == null || outputVolume === null || outputVolume <= capacity;
  }
  const placeOptions = $derived([...facilityPlaces].map((place) => ({ place, key: `${place.itemID}:${place.flagID}`, container: place.itemID !== chosenFacilityID && hangarDivisionOf(place.flagID) === null, name: placeName(place) }))
    .sort((x, y) => x.place.flagID - y.place.flagID || Number(x.container) - Number(y.container) || x.name.localeCompare(y.name)));
  let placesKept = $state(0);
  function placeKey(kind: "input" | "output"): string | null {
    if (!startingBlueprint || !chosenActivity || chosenFacilityID === null) return null;
    return `companion.user.${$identity.accountID ?? 0}.industry_b:${startingBlueprint.typeID}_a:${activityIDOf(chosenActivity)}_f:${chosenFacilityID}_${kind}`;
  }
  function optionsFor(kind: "input" | "output") {
    return kind === "output" ? placeOptions.filter((o) => holdsOutput(o.place)) : placeOptions;
  }
  function chosenPlace(kind: "input" | "output"): string | null {
    void placesKept;
    const placeOptions = optionsFor(kind);
    const key = placeKey(kind);
    let kept: string | null = null;
    try { kept = key ? localStorage.getItem(key) : null; } catch { /* the default */ }
    if (kept && placeOptions.some((o) => o.key === kept)) return kept;
    const own = startingBlueprint && "locationID" in startingBlueprint ? (startingBlueprint as { locationID: number }).locationID : null;
    const flagID = startingBlueprint?.locationFlagID;
    return placeOptions.find((o) => o.place.itemID === own && o.place.flagID === flagID)?.key ?? placeOptions.find((o) => o.place.itemID === own)?.key
      ?? (jobOwnerID === undefined ? undefined : placeOptions.find((o) => o.place.flagID === flagID)?.key) ?? placeOptions[0]?.key ?? null;
  }
  const chosenInputPlace = $derived(chosenPlace("input"));
  const chosenOutputPlace = $derived(chosenPlace("output"));
  function choosePlace(kind: "input" | "output", event: Event): void {
    const key = placeKey(kind);
    const value = (event.currentTarget as HTMLSelectElement).value;
    try { if (key) localStorage.setItem(key, value); } catch { /* kept for the view */ }
    placesKept++;
    if (startingBlueprint && !cannotAsk) rePreview();
  }
  const placesForJob = $derived.by(() => {
    const at = (key: string | null) => { if (!key) return undefined; const [itemID, flagID] = key.split(":").map(Number); return { itemID: itemID!, flagID: flagID! }; };
    const input = at(chosenInputPlace), output = at(chosenOutputPlace);
    return { ...(input ? { inputPlace: input } : {}), ...(output ? { outputPlace: output } : {}) };
  });
  /**
   * industrySvc._UpdateAccounts (249 to 266): the wallets a job can be paid from - the pilot's own cash, and the
   * corporation's wallet division the pilot uses (session.corpAccountKey) where the role to take from it is held - the
   * owner's own chosen first; CostContainer's walletCombo (OutputCont.py 173 to 194) shows while there is more than one, the
   * choice kept for the owner (industry_account:<ownerID>). Undefined: the pilot's own cash, as the job is asked without it.
   */
  const corporationAccount = $derived.by((): readonly [number, number] | null => {
    const here = $station.online;
    return here?.corporationID && here.corpAccountKey && canReceiveCorporationWealth(here.corpRole, here.corpAccountKey) ? [here.corporationID, here.corpAccountKey] : null;
  });
  let accountsKept = $state(0);
  const accountKey = $derived(`companion.user.${$identity.accountID ?? 0}.industry_account:${jobOwnerID ?? $station.online?.characterID ?? 0}`);
  const paidByCorporation = $derived.by(() => {
    void accountsKept;
    if (!corporationAccount) return false;
    let kept: string | null = null;
    try { kept = localStorage.getItem(accountKey); } catch { /* the owner's own */ }
    return kept === null ? jobOwnerID !== undefined : kept === "corporation";
  });
  function chooseAccount(event: Event): void {
    try { localStorage.setItem(accountKey, (event.currentTarget as HTMLSelectElement).value); } catch { /* the owner's own */ }
    accountsKept++;
    if (startingBlueprint && !cannotAsk) rePreview();
  }
  const walletName = $derived(summaryWord("UI/Industry/CorporateWallet", { divisionName: corporationAccount && corporationAccount[1] > 1000 ? String(corporationAccount[1] - 999) : "Master Wallet" }, "Corporation wallet"));
  onMount(() => { if (retail) flow.requestWords(["UI/Industry/PersonalWallet", "UI/Industry/CorporateWallet", ...INSTALLERS.map(([, label]) => label), "UI/ScienceAndIndustry/ScienceAndIndustryWindow/Installer"]); });
  /** Location.GetIcon: the invController's icon - the item hangar's, a corporation hangar's, else the container's. */
  function placeIcon(key: string | null): string {
    const [itemID, flagID] = (key ?? "").split(":").map(Number);
    const icon = hangarDivisionOf(flagID) !== null ? "corporation" : itemID === chosenFacilityID || itemID === bpFacility ? "itemHangar" : "cargo";
    return clientTexture(`res:/UI/Texture/WindowIcons/${icon}.png`);
  }
  const ownerForJob = $derived({
    ...(jobOwnerID !== undefined ? { ownerID: jobOwnerID } : {}),
    ...(paidByCorporation && corporationAccount ? { account: corporationAccount } : {}),
  });
  /**
   * BaseFramedContainer.openInventoryBtn (outputFramedContainers.py 49 to 52: TOPRIGHT, 21 x 21 at 1, 1, the 16 px
   * Vgs/Search_icon.png) - nothing on the facility box (81 to 82); on the location boxes OnOpenInventoryBtn 240 to 247
   * opens the chosen place's inventory (Inventory.OpenOrShow of its invController's invID). OnDropData 236 to 238: what is
   * dropped on a location box goes into that place (invController.OnDropData). GetMenu 232 to 234 calls the
   * controller's GetMenu but gives nothing back, so the boxes have no menu.
   */
  function chosenPlaceOf(kind: "input" | "output"): FacilityPlace | null {
    const key = kind === "input" ? chosenInputPlace : chosenOutputPlace;
    return placeOptions.find((o) => o.key === key)?.place ?? null;
  }
  function placeAsInventory(place: FacilityPlace): InventoryPlace {
    const division = hangarDivisionOf(place.flagID);
    if (division !== null) return { kind: "corp", division };
    return place.itemID === chosenFacilityID ? { kind: "hangar" } : { kind: "container", itemID: place.itemID };
  }
  function openPlace(kind: "input" | "output"): void {
    const place = chosenPlaceOf(kind);
    if (!place) return;
    if (place.itemID === chosenFacilityID || hangarDivisionOf(place.flagID) !== null) onOpenInventory?.();
    else void flow.openContainer(place.itemID).catch(() => {});
  }
  function placeDragOver(event: DragEvent): void {
    if (!carriesOurPayload(event.dataTransfer?.types as string[] | undefined)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
  }
  function dropOnPlace(event: DragEvent, kind: "input" | "output"): void {
    const payload = decodeDrag(event.dataTransfer?.getData(DRAG_MIME));
    if (!payload) return;
    event.preventDefault();
    event.stopPropagation();
    const place = chosenPlaceOf(kind);
    if (!place || payload.kind !== "inventoryItem") return;
    const to = placeAsInventory(place);
    if (samePlace(payload.from, to)) return;
    void run(() => flow.transferItems(payload.itemIDs ?? [payload.itemID], payload.from, to));
  }
  function chooseFacility(facilityID: number | null): void {
    if (!startingBlueprint || busy) return;
    chosenFacilityID = facilityID;
    rePreview();
  }
  const facilityPreview = $derived(startingBlueprint !== null && chosenFacilityID !== null && chosenFacilityID !== startingBlueprint.facilityID);
  const CHOICE_WORDS = ["UI/Industry/SelectOptionalMaterial", "UI/Industry/UseNoOptionalItem", "UI/Industry/SelectOutcome",
    "UI/Industry/RunsPerCopy", "UI/Industry/PreviewModeHint", "UI/Industry/EnterPreviewModeHint",
    "UI/Industry/MaterialEfficiencyHint", "UI/Industry/TimeEfficiencyHint"];
  onMount(() => { if (retail) flow.requestWords(CHOICE_WORDS); });
  const viewFacility = $derived(chosenFacilityID !== null ? $industry.facilities.find((f) => f.facilityID === chosenFacilityID) ?? null : null);
  const VIEW_WORDS = ["UI/Industry/Outcome", "UI/Industry/ResearchedBlueprint", "UI/Industry/BlueprintCopy", "UI/Industry/NoOutcomeSelected",
    "UI/Industry/InputMaterialLocation", "UI/Industry/NoneSelected", "UI/Industry/InputMaterialValues", "UI/Industry/ShowTotalRequired", "UI/Industry/ShowMissing", "UI/Industry/NoInventoryContainersFound", "UI/Inventory/ItemHangar", "UI/Industry/JobDuration", "UI/Industry/TimeLeft", TIME_INTERVAL, TIME_INTERVAL_DAYS, "UI/Industry/JobCost", "UI/Industry/Runs",
    "UI/Industry/NoBlueprintSelectedCaption", "UI/Industry/NoInputItemsRequired", "UI/Industry/JobActive",
    "/Carbon/UI/Common/Formatting/FmtThousandShort", "/Carbon/UI/Common/Formatting/FmtMillionShort", "/Carbon/UI/Common/Formatting/FmtBillionShort",
    "UI/Industry/JobRuns", "UI/Industry/MaximumRuns", "UI/Industry/RunsRemaining", "UI/Industry/LevelsRemaining"];
  onMount(() => { if (retail) flow.requestWords(VIEW_WORDS); });
  const BLUEPRINT_WORDS = ["UI/Industry/OwnedByMe", "UI/Industry/AllBlueprints", "UI/Industry/Originals", "UI/Industry/Copies",
    "UI/Industry/AncientRelics", "UI/Industry/ReactionFormulas", "UI/Industry/AllGroups", "UI/Common/Search", "UI/Calendar/Hints/Clear",
    "UI/Industry/ShowBlueprintsInUse", "UI/Industry/ShowAvailableOnly", "UI/Industry/ShowBlueprintCounter", "UI/Industry/NumShowingBpInLocation",
    "UI/Industry/NumTotalBlueprints", "UI/Industry/AllFacilities", "UI/Industry/CurrentStation", "UI/Industry/AllInventoryLocations",
    "UI/Industry/OtherLocations", "UI/ScienceAndIndustry/ScienceAndIndustryWindow/NonFacilityLocationsNumberOfBlueprints",
    "UI/ScienceAndIndustry/ScienceAndIndustryWindow/LocationNumberOfBlueprintsNumberOfJumps", "UI/ScienceAndIndustry/ScienceAndIndustryWindow/LocationNumberOfBlueprints",
    "UI/Industry/InventoryLocation", "UI/Inventory/ItemHangar", "UI/Industry/Installed", "UI/Industry/Impounded", "UI/Industry/OwnedByCorp", "UI/Industry/NonFacility", "UI/Industry/Available",
    "UI/Industry/Blueprint", "UI/Industry/MaterialEfficiency", "UI/Industry/TimeEfficiency", "UI/Industry/RunsRemaining",
    "UI/Industry/Activities", "UI/Common/Group", "UI/ScienceAndIndustry/ScienceAndIndustryWindow/Availability",
    "UI/Industry/NoBlueprintsFound", "UI/Industry/ActivityNotAvailable"];
  onMount(() => { if (retail) flow.requestWords(BLUEPRINT_WORDS); });

  function industryWord(label: string): string {
    const t = $words.templates[label];
    return typeof t === "string" ? t : "";
  }
  const previewModeHint = $derived(plainText(industryWord("UI/Industry/PreviewModeHint")) || "Preview mode");
</script>

<section class:panel={!retail} class:ind-notes={retail}>
  {#if !retail}
  <header class="panel-head">
    <h2 class="panel-title">Industry</h2>
    <p class="controls">
      <button type="button" class="primary" disabled={busy} onclick={() => run(() => flow.loadIndustry())}>
        Refresh
      </button>
    </p>
  </header>
  {/if}
  {#if error}
    <p class="error">{error}</p>
  {/if}
  <!-- (A refusal the client's own dialog said is not said again here: ClientDialogs.svelte.) -->
  {#if $industry.actionError && !$industry.actionErrorSaid}
    <p class="error">Last change failed: {$industry.actionError}</p>
  {/if}
  {#if !$industry.loaded}
    <p class="note">Loading your industry…</p>
  {/if}
</section>

{#if $industry.loaded}
  <div class="ind-layout" class:retail class:view-collapsed={retail && viewCollapsed} class:browser-collapsed={retail && browserCollapsed} data-tab={retail ? browserTab : undefined}
    role="presentation" ondragover={retail ? industryDragOver : undefined} ondrop={retail ? (event) => void industryDrop(event) : undefined}>
  {#if retail}<span class="ind-history"><button type="button" class="ind-history-back" data-industry-back data-window-history="back" disabled={viewHistoryAt <= 0} title={industryWord("UI/Control/EveWindow/Previous") || "Previous"} onclick={() => stepHistory(-1)}><img alt="" src={clientTexture("res:/UI/Texture/icons/38_16_223.png")} width="16" height="16" /></button><button type="button" class="ind-history-forward" data-industry-forward data-window-history="forward" disabled={viewHistoryAt >= viewHistory.length - 1} title={industryWord("UI/Control/EveWindow/Next") || "Next"} onclick={() => stepHistory(1)}><img alt="" src={clientTexture("res:/UI/Texture/icons/38_16_224.png")} width="16" height="16" /></button></span>{/if}
  {#if retail && !browserCollapsed}<button type="button" class="ind-expand-view" class:up={!viewCollapsed} data-industry-expand-view aria-label={viewCollapsed ? "Show job details" : "Hide job details"} aria-expanded={!viewCollapsed} onclick={() => setViewCollapsed(!viewCollapsed)}><img alt="" src={clientTexture("res:/UI/Texture/classes/Neocom/arrowDown.png")} width="7" height="7" /></button>{/if}
  {#if retail}
    <!-- industryWnd.Industry's browser tabs (TabGroup 26 high, labels padded 12): Blueprints, Facilities, Jobs,
         Research - one browser shown at a time; the job's view (Start a job) stays above them -->
    <div class="ind-cv" role="presentation" class:job={startingBlueprint !== null} class:preview={startingBlueprint !== null && startingBlueprint.itemID === null} style={`--job: ${viewColor}`} onwheel={viewWheel} onclick={viewClick}>
      <!-- BaseView.UpdateState: topContLabel is the blueprint's name alone (jobData.blueprint.GetName()); a preview is
           shown in the BlueprintCenter (IsPreview: no blueprint item), not in this line. -->
      <button type="button" class="ind-cv-cog" data-view-settings aria-label="Job view settings" onclick={openViewSettings}><img alt="" src={clientTexture("res:/UI/Texture/SettingsCogwheel.png")} width="18" height="18" /></button>
      <div class="ind-cv-top" data-blueprint-item={startingBlueprint?.itemID}>{startingBlueprint ? typeName(startingBlueprint.typeID) : ""}</div>
      <div class="ind-cv-main" bind:clientWidth={cvMainWidth}>
        <div class="ind-cv-circle"><span class="border"></span></div>
        <div class="ind-cv-inputs" style={`--bg: url(/client-res/ui/texture/classes/industry/input/${inputGroups.background}.png)`}>
          {#if inputGroups.groups.length === 0}
            <div class="ind-cv-noitems">
              {#if !startingBlueprint}
                {industryWord("UI/Industry/NoBlueprintSelectedCaption") || "No blueprint selected"}
              {:else if !$industry.definitions[startingBlueprint.typeID]}
                Recipe unavailable
              {:else}
                {industryWord("UI/Industry/NoInputItemsRequired") || "No input items required"}
              {/if}
            </div>
          {/if}
          {#each inputGroups.groups as g (g.id)}
            <div class="ind-cv-group" style={`top: ${g.top}px; height: ${g.height}px`}>
              <img class="ind-cv-group-icon" alt="" src={`/client-res/ui/texture/classes/industry/groups/${IND_GROUP_ICON[g.id]}.png`} />
              {#each g.lines as m, i (m.typeID)}
                {@const ready = m.have === null || !m.short}
                {#if g.id === 13}
                <button type="button" class="ind-cv-mat optional" class:empty={m.typeID === 0} style={`left: ${38 + (i % g.perRow) * 48}px; top: ${g.contTop + 66 * Math.floor(i / g.perRow)}px`}
                  title={m.typeID ? typeName(m.typeID) : industryWord("UI/Industry/SelectOptionalMaterial") || "Select optional material"}
                  disabled={busy} data-own-sound onmouseenter={(e) => { void playUiEvent("ui_button_soft1_play"); openOptionalTip(e); }} onmouseleave={leaveOptionalTip}
                  onclick={() => void playUiEvent("ui_button_soft4_play")}>
                  <span class="glow"></span>
                  {#if m.typeID}<span class="pic"><TypeIcon typeID={m.typeID} name={typeName(m.typeID)} size="md" /></span><small>{materialAmount(materialShown(m))}</small>{/if}
                </button>
                {:else}
                <div class={`ind-cv-mat ${ready ? "ready" : "short"}`} style={`left: ${38 + (i % g.perRow) * 48}px; top: ${g.contTop + 66 * Math.floor(i / g.perRow)}px`}
                  role="button" tabindex="0" aria-label={typeName(m.typeID)} onkeydown={(event) => activateItem(event, () => void clickMaterial(m.typeID))}
                  data-job-material={m.typeID} draggable="true" ondragstart={(e) => dragType(e, m.typeID)} onmouseenter={(e) => { void playUiEvent("ui_button_soft1_play"); openMaterialTip(e, m); }} onmouseleave={() => (materialTip = null)} oncontextmenu={(e) => void openMaterialMenu(e, m)} onclick={() => void clickMaterial(m.typeID)}>
                  <span class="glow"></span><span class="pic"><TypeIcon typeID={m.typeID} name={typeName(m.typeID)} size="md" /></span>
                  <span class="gauge"><span style={`width: ${m.have === null ? 100 : Math.min(1, m.have / Math.max(1, m.need)) * 100}%`}></span></span>
                  <small>{materialAmount(materialShown(m))}</small>
                </div>
                {/if}
              {/each}
            </div>
          {/each}
          {#if materialTip}
            {@const line = materialTipLine ?? materialTip}
            <div class="ind-summary-tip ind-mat-tip" role="tooltip" use:portal style:top={`${materialTip.top}px`} style:left={`${materialTip.left}px`} data-job-material-tip>
              <span class="item"><span class="name"><TypeIcon typeID={line.typeID} name={typeName(line.typeID)} />{typeName(line.typeID)}</span>
                <span class="qty" style:color={line.short && line.have !== null ? "rgb(255, 70, 0)" : "rgb(51, 114, 182)"} data-material-quantity>{line.have !== null ? line.have.toLocaleString("en-US") : "-"} / {line.need.toLocaleString("en-US")}</span></span>
              <span class="gap"></span>
              <span class="price"><span class="grey">{industryWord("UI/Industry/TotalEstimatedPrice") || "Total Estimated Price"}</span><span data-material-price>{materialTipPrice}</span></span>
            </div>
          {/if}
        </div>
        {#if materialLinework}
          <svg class="ind-cv-lines" width={materialLinework.width} height="400" aria-hidden="true">
            {#each materialLinework.paths as line, i (i)}
              <g stroke={LINE_COLORS[line.kind]} fill="none" opacity="0.3" stroke-linejoin="round">
                <mask id={`ind-cv-line-${i}`} maskUnits="userSpaceOnUse"><path d={line.d} stroke="#fff" stroke-width="7" /><path d={line.d} stroke="#000" stroke-width="3" /></mask>
                <path d={line.d} stroke-width="7" stroke-opacity="0.42" mask={`url(#ind-cv-line-${i})`} />
                <path d={line.d} stroke-width="2" stroke-opacity={line.solid ? 1 : 0.3} />
                {#if !line.solid}<path d={line.d} stroke-width="2" stroke-dasharray="6 6" />{/if}
              </g>
            {/each}
          </svg>
          {#each materialLinework.circles as c (c.id)}
            <div class="ind-cv-connector small" role="group" data-material-group-circle={c.id} style:left={`${c.x - 15}px`} style:top={`${c.y - 15}px`} onmouseenter={(e) => { void playUiEvent("ui_button_soft1_play"); keepTip("group"); openOneGroupTip(e, c.id); }} onmouseleave={() => leaveTip("group")} oncontextmenu={(e) => void openGroupMenu(e, c.id)}>
              <svg viewBox="0 0 30 30" width="30" height="30" aria-hidden="true">
                {#each c.segments as segment, i (i)}<path d={segment.d} fill="none" stroke-width="3" stroke={c.color} stroke-opacity={segment.opacity} />{/each}
              </svg>
              <img alt="" src={`/client-res/ui/texture/classes/industry/input/${c.ready ? "circleready" : "circlenotready"}.png`} />
            </div>
          {/each}
        {/if}
        {#if startingBlueprint && inputGroups.groups.length}
          <div class="ind-cv-connector" role="group" data-material-groups={groupReadiness.count + "/" + inputGroups.groups.length} onmouseenter={(e) => { void playUiEvent("ui_button_soft1_play"); keepTip("group"); openGroupTip(e); }} onmouseleave={() => leaveTip("group")} oncontextmenu={(e) => void openGroupMenu(e)}>
            <svg viewBox="0 0 36 36" width="36" height="36" aria-hidden="true">
              {#each connectorSegments as segment, i (i)}<path d={segment.d} fill="none" stroke-width="3" stroke={groupReadiness.all ? "rgb(51, 114, 182)" : "rgb(255, 70, 0)"} stroke-opacity={segment.opacity} />{/each}
            </svg>
            <img alt="" src={`/client-res/ui/texture/classes/industry/input/${groupReadiness.all ? "circleready" : "circlenotready"}.png`} />
          </div>
          {#if groupTip}
            <div class="ind-summary-tip ind-mat-tip ind-group-tip" role="tooltip" use:portal style:top={`${groupTip.top}px`} style:left={`${groupTip.left}px`} data-material-groups-tip
              style:pointer-events="auto" onmouseenter={() => keepTip("group")} onmouseleave={() => leaveTip("group")}>
              {#each inputGroups.groups.filter((g) => groupTip?.only === undefined || g.id === groupTip.only) as g (g.id)}
                {@const listed = g.lines.filter((m) => m.typeID > 0).sort((a, b) => typeName(a.typeID).localeCompare(typeName(b.typeID)))}
                <span class="group" data-material-group={g.id}><img alt="" src={`/client-res/ui/texture/classes/industry/groups/${IND_GROUP_ICON[g.id]}.png`} />{summaryWord(GROUP_LABELS[g.id]?.[0] ?? "", {}, GROUP_LABELS[g.id]?.[1] ?? "")}</span>
                {#if listed.length}
                  {#each listed as m (m.typeID)}
                    <!-- MaterialIconAndLabel (UI_NORMAL): GetMenu - Buy This Type of the missing quantity, then the type's menu. -->
                    <span class="item" role="group" data-group-item={m.typeID} oncontextmenu={(e) => { e.preventDefault(); void openMaterialMenu(e, m); }}><span class="name"><TypeIcon typeID={m.typeID} name={typeName(m.typeID)} />{typeName(m.typeID)}</span>
                      <span class="qty" style:color={m.short && m.have !== null ? "rgb(255, 70, 0)" : "rgb(51, 114, 182)"}>{m.have !== null ? m.have.toLocaleString("en-US") : "-"} / {m.need.toLocaleString("en-US")}</span></span>
                  {/each}
                  <span class="gap10"></span>
                {:else}
                  <span class="none">{industryWord("UI/Industry/NoItemSelected") || "No item selected"}</span>
                {/if}
              {/each}
              <span class="price"><span class="grey">{industryWord("UI/Industry/TotalEstimatedPrice") || "Total Estimated Price"}</span><span data-groups-price>{iskWithFractions(groupTipTotals.price)}</span></span>
              <span class="price"><span class="grey">{industryWord("UI/Common/Volume") || "Volume"}</span><span data-groups-volume>{summaryWord("UI/Inventory/ContainerCapacity", { capacity: groupTipTotals.volume }, `${groupTipTotals.volume.toLocaleString("en-US")} m3`)}</span></span>
              {#if reckonedMaterialModifiers?.length}
                <p class="ind-tip-caption">{summaryWord("UI/Industry/ModifierMaterialCaption", {}, "Material modifiers")}</p>
                <dl>
                  {#each reckonedMaterialModifiers as modifier (modifier.reference)}
                    {@const shown = modifierPercent(modifier.amount)}
                    {@const name = modifier.reference === 1 ? ["UI/Industry/BlueprintMaterialEfficiency", "Blueprint material efficiency"] : MODIFIER_NAMES[modifier.reference] ?? ["", String(modifier.reference)]}
                    <dt>{summaryWord(name[0]!, {}, name[1]!)}</dt><dd style:color={shown.color}>{shown.text}</dd>
                  {/each}
                </dl>
              {/if}
            </div>
          {/if}
        {/if}
        {#if optionalTip}
          <div class="ind-summary-tip ind-mat-tip" role="tooltip" use:portal style:top={`${optionalTip.top}px`} style:left={`${optionalTip.left}px`} data-job-optional-tip
            style:pointer-events="auto" onmouseenter={keepOptionalTip} onmouseleave={leaveOptionalTip}>
            <span class="grey desc">{industryWord("UI/Industry/SelectOptionalMaterial") || "Select optional material"}</span>
            <button type="button" class="name choice" class:sel={chosenDecryptorTypeID === null} data-optional-choice="none" onclick={() => chooseOptional(null)}
              ondblclick={() => { optionalTip = null; }} onkeydown={(event) => { if (event.key === "Enter") optionalTip = null; }}>{industryWord("UI/Industry/UseNoOptionalItem") || "Use no optional item"}</button>
            {#each [...(decryptors ?? [])].sort((a, b) => typeName(a.typeID).localeCompare(typeName(b.typeID))) as d (d.typeID)}
              <button type="button" class="name choice" class:sel={chosenDecryptorTypeID === d.typeID} data-optional-choice={d.typeID} onclick={() => chooseOptional(d.typeID)}
                ondblclick={() => { optionalTip = null; }} onkeydown={(event) => { if (event.key === "Enter") optionalTip = null; }}><TypeIcon typeID={d.typeID} name={typeName(d.typeID)} />{typeName(d.typeID)}</button>
            {/each}
          </div>
        {/if}
        <div class="ind-cv-outputs" class:on={startingBlueprint !== null}>
          <span class="bgflip"></span>
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
          <div class="ind-cv-box fac" class:preview={facilityPreview} title={facilityPreview ? previewModeHint : ""}
            onclick={() => { if (facilityPreview && startingBlueprint) chooseFacility(startingBlueprint.facilityID); }}>
            {#if facilityPreview}<span class="x">✕</span>{/if}{@render boxOpenButton(null)}
            <small>{industryWord("UI/Industry/Facility") || "Facility"}</small>
            <span class="name">{chosenFacilityID !== null ? facilityName(chosenFacilityID) : industryWord("UI/Industry/NoneSelected") || "None Selected"}</span>
            {#if viewFacility}<span class="facpic"><TypeIcon typeID={viewFacility.typeID} name={typeName(viewFacility.typeID)} size="md" /></span>{/if}
          </div>
          <!-- InventoryInputContainer and InventoryOutputContainer.IsVisible: neither for an installed job. -->
          {#if viewJobID === null}<div class="ind-cv-box inloc" role="group" data-ui-pointer={startingBlueprint ? INDUSTRY_LOCATION_POINTERS.input : undefined} ondragover={placeDragOver} ondrop={(event) => dropOnPlace(event, "input")}>{@render boxOpenButton("input")}<small>{industryWord("UI/Industry/InputMaterialLocation") || "Input Material Location"}</small>
            {@render placeCombo("input", chosenInputPlace)}</div>{/if}
          <!-- OutcomeItemContainer.UpdateState 216 to 223: a job with no product (an invention of several, none chosen) - the icon
               at 0, bgCont's opacity waved 0.3 to 1.0 over 2 s for as long, and the ErrorFrame shown. -->
          <div class="ind-cv-outcome" class:noproduct={startingBlueprint !== null && viewJobID === null && outcome?.typeID == null} data-outcome-noproduct={startingBlueprint !== null && viewJobID === null && outcome?.typeID == null || undefined} style={`--job: ${viewColor}`}>
            <span class="pattern"></span><span class="vignette"></span>
            {#if outcomePreviewShip === null}<span class="itembg"></span>{/if}<span class="itemcolor"></span>
            <!-- OutcomeItemContainer.omegaIcon (OmegaCloneOverlayIcon, UI_DISABLED): a product restricted for an alpha clone
                 (is_restricted_for_alpha), not for a research - the Omega_Overlay_1_64 frame at 0.7, 1.0 while the outcome is
                 hovered; for an alpha pilot the omega icon (40 px on black at 0.75) shows on hover too. -->
            {#if outcomeOmega}<span class="omega" class:restricted={$station.cloneGrade === CLONE_GRADE_ALPHA} data-outcome-omega><span class="omega-icon"><img alt="" src={clientTexture("res:/UI/Texture/Classes/CloneGrade/omega_icon.png")} width="40" height="40" /></span></span>{/if}
            <div class="cap"><b>{industryWord("UI/Industry/Outcome") || "Outcome"}</b><span>{outcome?.label ?? ""}</span>
              {#if chosenActivity === "invention" && inventionOdds}
                <em class="prob" role="note" data-job-probability onmouseenter={(e) => { keepTip("odds"); openOddsTip(e); }} onmouseleave={() => leaveTip("odds")}>{summaryWord("UI/Industry/SuccessProbabilityPerRun", { probability: inventionOdds.chance * 100, color: viewColor }, `Success probability: ${(inventionOdds.chance * 100).toFixed(1)}% per run`)}</em>
              {/if}
            </div>
            {#if oddsTip && inventionOdds}
              <div class="ind-summary-tip ind-time-tip" role="tooltip" use:portal style:top={`${oddsTip.top}px`} style:left={`${oddsTip.left}px`} data-job-probability-tip
                style:pointer-events="auto" onmouseenter={() => keepTip("odds")} onmouseleave={() => leaveTip("odds")}>
                <p class="ind-tip-caption">{summaryWord("UI/Industry/ModifierProbabilityCaption", {}, "Probability modifiers")}</p>
                <dl>
                  {#each inventionOdds.modifiers as modifier (modifier.reference)}
                    {@const shown = probabilityModifierText(modifier.reference, modifier.amount)}
                    {@const name = modifier.reference === 1 ? ["UI/Industry/BlueprintBaseProbability", "Blueprint base probability"] : MODIFIER_NAMES[modifier.reference] ?? ["", String(modifier.reference)]}
                    <dt>{summaryWord(name[0]!, {}, name[1]!)}</dt><dd style:color={shown.color}>{shown.text}</dd>
                  {/each}
                </dl>
                <ul>
                  {#each inventionOdds.skills as skill (skill)}
                    <RequiredSkillRow {skill} level={1} mark={null} boxes={oddsTipBars?.get(skill) ?? []} name={typeName(skill)} word={summaryWord} onShowInfo={() => skillRowInfo(skill)} onMenu={(event) => void openSkillRowMenu(skill, event)} />
                  {/each}
                </ul>
              </div>
            {/if}
            {#if chosenActivity === "invention" && inventionOdds}
              <span class="probgrad left" data-probability-gradient style:width={`${inventionOdds.chance * 160}px`} style:--tint={viewColor}></span>
              <span class="probgrad right" data-probability-gradient style:width={`${inventionOdds.chance * 160}px`} style:--tint={viewColor}></span>
            {/if}
            {#if outcomePreviewShip !== null}{#key outcomePreviewShip}<div class="preview3d" role="group" data-job-outcome data-outcome-preview onmouseenter={(e) => openOutcomeTip(e)} onmouseleave={leaveOutcomeTip} oncontextmenu={(e) => void openOutcomeMenu(e)}><ShipInfoPreview typeID={outcomePreviewShip} factionID={null} active expanded /></div>{/key}
            {:else if outcome?.typeID != null}<span class="pic" role="button" aria-label={outcome.label}
              aria-disabled={chosenActivity === "research_material" || chosenActivity === "research_time"}
              tabindex={chosenActivity === "research_material" || chosenActivity === "research_time" ? -1 : 0}
              onkeydown={(event) => activateItem(event, clickOutcome)} data-job-outcome draggable="true" ondragstart={(e) => dragType(e, outcome.typeID)} onmouseenter={(e) => { void playUiEvent("ui_button_soft1_play"); openOutcomeTip(e); }} onmouseleave={leaveOutcomeTip} onclick={clickOutcome} oncontextmenu={(e) => void openOutcomeMenu(e)}>{#if chosenActivity === "research_material" || chosenActivity === "research_time"}<img class="research" data-outcome-research-icon alt="" src={`/client-res/ui/texture/classes/industry/${chosenActivity === "research_material" ? "iconme" : "iconte"}.png`} style:width={chosenActivity === "research_material" ? "17px" : "16px"} style:height={chosenActivity === "research_material" ? "17px" : "16px"} />{:else if chosenActivity === "copying" || chosenActivity === "invention"}<span data-outcome-bpc><BlueprintIcon typeID={outcome.typeID} name={outcome.label} size="lg" style="copy" /></span>{#if outcomeTech}<img class="techlvl" data-outcome-tech alt="" title={outcomeTech.hint} src={clientTexture(outcomeTech.path)} />{/if}{:else}<TypeIcon typeID={outcome.typeID} name={outcome.label} size="lg" />{#if outcomeTech}<img class="techlvl" data-outcome-tech alt="" title={outcomeTech.hint} src={clientTexture(outcomeTech.path)} />{/if}{/if}</span>{/if}
            {#if outcome?.typeID == null && productSelectable}<span class="pic" role="group" data-job-outcome data-outcome-empty onmouseenter={(e) => { void playUiEvent("ui_button_soft1_play"); openOutcomeTip(e); }} onmouseleave={leaveOutcomeTip}></span>{/if}
            {#if outcomeTip && (productSelectable || outcome?.typeID != null)}
              <div class="ind-summary-tip ind-mat-tip" role="tooltip" use:portal style:top={`${outcomeTip.top}px`} style:left={`${outcomeTip.left}px`} data-job-outcome-tip
                style:pointer-events="auto" onmouseenter={keepOutcomeTip} onmouseleave={leaveOutcomeTip}>
                {#if productSelectable}
                  <span class="grey desc">{industryWord("UI/Industry/SelectOutcome") || "Select outcome"}</span>
                  {#each [...productChoices].sort((a, b) => typeName(a).localeCompare(typeName(b))) as typeID (typeID)}
                    <button type="button" class="name choice" class:sel={typeID === chosenProductTypeID} data-outcome-choice={typeID}
                      onclick={() => chooseOutcomeProduct(typeID)} ondblclick={() => { outcomeTip = null; }}
                      onkeydown={(event) => { if (event.key === "Enter") outcomeTip = null; }}><TypeIcon typeID={typeID} name={typeName(typeID)} />{typeName(typeID)}</button>
                  {/each}
                {:else if outcome?.typeID != null}
                  <!-- AddOutcomeRow: a MaterialIconAndLabel (UI_NORMAL) - GetMenu Buy This Type of the product's missing quantity (a
                       product Material has none available: its whole quantity), then the type's menu. -->
                  {@const outcomeTypeID = outcome.typeID}
                  <span class="item" role="group" data-outcome-item={outcomeTypeID} oncontextmenu={(e) => { e.preventDefault(); void openTypeMenu(e, outcomeTypeID, outcomeQuantity); }}><span class="name"><TypeIcon typeID={outcome.typeID} name={typeName(outcome.typeID)} />{typeName(outcome.typeID)}</span><span data-outcome-quantity>{outcome.amount}</span></span>
                  <span class="gap8"></span>
                  <span class="price"><span class="grey">{industryWord("UI/Industry/TotalEstimatedPrice") || "Total Estimated Price"}</span><span data-outcome-price>{iskWithFractions((materialPrices?.get(outcome.typeID) ?? 0) * outcomeQuantity)}</span></span>
                  {#if !outcomeIsBlueprint && outcomeVolume?.typeID === outcome.typeID && outcomeVolume.volume !== null}
                    <span class="price"><span class="grey">{industryWord("UI/Common/Volume") || "Volume"}</span><span data-outcome-volume>{summaryWord("UI/Inventory/ContainerCapacity", { capacity: outcomeVolume.volume * outcomeQuantity }, `${(outcomeVolume.volume * outcomeQuantity).toLocaleString("en-US")} m3`)}</span></span>
                  {/if}
                {/if}
              </div>
            {/if}
            <b class="qty" class:preview={outcomePreviewShip !== null}>{outcome?.amount ?? ""}</b>
            {#if outcome?.copy}
              <div class="copyinfo">
                <span>ME {outcome.copy.me}%</span><span><small>{industryWord("UI/Industry/Runs") || "Runs"}</small>{outcome.copy.runs}</span><span>TE {outcome.copy.te}%</span>
              </div>
            {/if}
          </div>
          {#if viewJobID === null}<div class="ind-cv-box outloc" role="group" data-ui-pointer={startingBlueprint ? INDUSTRY_LOCATION_POINTERS.output : undefined} ondragover={placeDragOver} ondrop={(event) => dropOnPlace(event, "output")}>{@render boxOpenButton("output")}<small>{industryWord("UI/Industry/OutputLocation") || "Output Location"}</small>
            {@render placeCombo("output", chosenOutputPlace)}</div>{/if}
          <div class="ind-cv-labels">
            <!-- TimeContainer (OutputCont.py 109 to 161): UI/Industry/TimeLeft and the time left, read again every 200 ms, for an
                 installed job; else UI/Industry/JobDuration and the job's time - both GetJobTimeLeftLabel's FormatTimeInterval;
                 SOUND_BUTTON_HOVER on entering. CostContainer (164 to 252) the same sound; its wallet combo (173 to 194, the icon
                 alone, 48 wide) shows only with more than one account to pay from. -->
            <div role="group" data-job-duration onmouseenter={(e) => { void playUiEvent("ui_button_soft1_play"); keepTip("time"); openTimeTip(e); }} onmouseleave={() => leaveTip("time")}><small>{viewJob ? industryWord("UI/Industry/TimeLeft") || "Time Left" : industryWord("UI/Industry/JobDuration") || "Job Duration"}</small><span>{#if viewJob}<LabelText markup={jobTimeMarkup(viewJob)} />{:else if viewedRow}<LabelText markup={intervalMarkup(viewedRow.timeSeconds)} />{:else if startingBlueprint}<LabelText markup={intervalMarkup(duration)} />{/if}</span></div>
            {#if timeTip && startingBlueprint && (shownTimeModifiers?.length || shownTimeSkills?.length)}
              <div class="ind-summary-tip ind-time-tip" role="tooltip" use:portal style:top={`${timeTip.top}px`} style:left={`${timeTip.left}px`} data-job-time-tip
                style:pointer-events="auto" onmouseenter={() => keepTip("time")} onmouseleave={() => leaveTip("time")}>
                {#if shownTimeModifiers?.length}
                  <p class="ind-tip-caption">{summaryWord("UI/Industry/ModifierTimeCaption", {}, "Time modifiers")}</p>
                  <dl>
                    {#each shownTimeModifiers as modifier (modifier.reference)}
                      {@const shown = modifierPercent(modifier.amount)}
                      <dt>{summaryWord(MODIFIER_NAMES[modifier.reference]?.[0] ?? "", {}, MODIFIER_NAMES[modifier.reference]?.[1] ?? String(modifier.reference))}</dt><dd style:color={shown.color}>{shown.text}</dd>
                    {/each}
                  </dl>
                {/if}
                {#if shownTimeSkills?.length}
                  <ul>
                    {#each shownTimeSkills as skill (skill)}
                      <RequiredSkillRow {skill} level={1} mark={null} boxes={timeTipBars?.get(skill) ?? []} name={typeName(skill)} word={summaryWord} onShowInfo={() => skillRowInfo(skill)} onMenu={(event) => void openSkillRowMenu(skill, event)} />
                    {/each}
                  </ul>
                {/if}
              </div>
            {/if}
            <div role="group" data-job-cost onmouseenter={(e) => { void playUiEvent("ui_button_soft1_play"); if (viewJobCost === null) { keepTip("cost"); openCostTip(e); } }} onmouseleave={() => leaveTip("cost")}><small>{viewJobCost !== null ? "Installation fee" : industryWord("UI/Industry/JobCost") || "Job Cost"}</small>{#if startingBlueprint && corporationAccount && viewJobID === null}<span class="ind-combo wallet" title={paidByCorporation ? walletName : industryWord("UI/Industry/PersonalWallet") || "Personal wallet"}><img alt="" src={clientTexture(`res:/UI/Texture/Classes/Industry/${paidByCorporation ? "iconCorp" : "iconPersonal"}.png`)} width="16" height="16" /><select class="client-combo" data-job-wallet aria-label="Wallet" value={paidByCorporation ? "corporation" : "personal"} onchange={chooseAccount}><option value="personal">{industryWord("UI/Industry/PersonalWallet") || "Personal wallet"}</option><option value="corporation">{walletName}</option></select></span>{/if}<span class="amount">{viewJobCost !== null ? formatIsk(String(Math.round(viewJobCost))) : startingBlueprint ? (reckonedFee !== null ? formatIsk(String(Math.round(reckonedFee.total))) : "-") : ""}</span></div>
            {#if costTip && costLines.length}
              <div class="ind-summary-tip ind-cost-tip" role="tooltip" use:portal style:top={`${costTip.top}px`} style:left={`${costTip.left}px`} data-job-cost-tip
                style:pointer-events="auto" onmouseenter={() => keepTip("cost")} onmouseleave={() => leaveTip("cost")}>
                {#each costLines as line, at (at)}
                  {#if line.kind === "gap"}<span class="gap" style:height={`${line.height}px`}></span>
                  {:else if line.kind === "band"}<span class="band" data-cost-band>{line.left}</span>
                  {:else if line.kind === "total"}<span class="total" data-cost-total><span>{line.left}</span><b>{line.right}</b></span>
                  {:else}<span class="row" class:indent={line.indent} class:strong={line.strong} style:color={line.color} data-cost-row><span>{line.left}</span><span class="mid">{line.mid ?? ""}</span><span class="amt">{line.right ?? ""}</span></span>{/if}
                {/each}
              </div>
            {/if}
          </div>
        </div>
        <div class="ind-cv-center">
          {#if !startingBlueprint}
            <!-- BlueprintCenter's dashesCont with no job: four BlueDashes (blueprintCenter.py 427 to 453), turned pi / 4 and
                 a quarter each, three blueDash sprites in each running in from its outer end. -->
            <span class="ind-cv-dashes" aria-hidden="true">{#each [45, 135, 225, 315] as turn (turn)}<span class="dash" style:transform={`rotate(${turn}deg)`}><i></i><i></i><i></i></span>{/each}</span>
          {/if}
          <div class="ind-cv-wedges">
            {#each ["top", "bottom", "left", "right"] as side (side)}
              <div class={`wedge ${side}`}><span class="lines"></span><span class="dots"></span><span class="bg"></span></div>
            {/each}
          </div>
          <span class="ind-cv-frame75"></span><span class="ind-cv-frame90"></span>
          <!-- BlueprintCenter.UpdateState, a preview job (blueprintID None): the 80 x 80 ErrorFrame (hatchPattern in
               COLOR_NOTREADY, its opacity waving 0.3 to 0.35 over 3 s), the icon at 0.65, the wedges' dots and patterns
               in COLOR_NOTREADY. -->
          <span class="ind-cv-error"></span>
          {#if startingBlueprint && skillIconFrame}
            <span class="ind-cv-skill" role="img" aria-label={summaryWord("UI/Industry/RequiredSkills", {}, "Required skills")} data-job-skill-icon={skillIconFrame}
              onmouseenter={openSkillTip} onmouseleave={leaveSkillTip}>
              <span class="pattern"></span><span class="fill"></span>
              <img alt="" src={`/client-res/ui/texture/classes/skills/${skillIconFrame.toLowerCase()}.png`} />
            </span>
            {#if skillTip && shownRequiredSkills}
              <div class="ind-summary-tip ind-skill-tip" role="tooltip" use:portal style:top={`${skillTip.top}px`} style:left={`${skillTip.left}px`} data-job-skill-tip
                style:pointer-events="auto" onmouseenter={keepSkillTip} onmouseleave={leaveSkillTip}>
                {#if shownRequiredSkills.length === 0}
                  <p class="none">{summaryWord("UI/Industry/NoSkillRequirements", {}, "No skill requirements")}</p>
                {:else}
                  <p>{summaryWord("UI/Industry/RequiredSkills", {}, "Required skills")}</p>
                  <ul>
                    {#each shownRequiredSkills as skill (skill.typeID)}
                      <RequiredSkillRow skill={skill.typeID} level={skill.level} mark={skillMark(skill.typeID, skill.level)} boxes={skillTipBars?.get(skill.typeID) ?? []} word={summaryWord} onShowInfo={() => skillRowInfo(skill.typeID)} onMenu={(event) => void openSkillRowMenu(skill.typeID, event)} />
                    {/each}
                  </ul>
                  {#if skillTipOmega}
                    <!-- OmegaTooltipPanelCell, 6 above and below: RequiresOmegaClone bold in COLOR_OMEGA_ORANGE, 256 wide, and the
                         clone grade button, which opens the clone upgrade window (the page has no store). -->
                    <p class="ind-omega-line" data-job-skill-omega><b>{summaryWord("UI/CloneState/RequiresOmegaClone", {}, "Requires Omega clone state")}</b>
                      <span class="ind-omega-button" title="Upgrade to Omega (The page has no store.)" aria-hidden="true"></span></p>
                  {/if}
                {/if}
              </div>
            {/if}
          {/if}
          {#if startingBlueprint}
            <svg class="ind-cv-gauge" width="136" height="136" viewBox="-68 -68 136 136" data-runs-gauge={runsGaugeValue.toFixed(3)} aria-hidden="true"
              onmouseenter={() => void playUiEvent("ind_circleMouseEnter")} onmouseleave={() => void playUiEvent("ind_circleMouseExit")}>
              <defs><linearGradient id="ind-runs-gauge-grad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="var(--job)" /><stop offset="1" stop-color="var(--job)" stop-opacity="0.5" /></linearGradient></defs>
              <circle class="track" r="62" />
              <circle class="value" r="62" stroke="url(#ind-runs-gauge-grad)" stroke-dasharray={`${2 * Math.PI * 62 * runsGaugeValue} ${2 * Math.PI * 62}`} transform="rotate(-90)" />
              <rect class="marker" x="-1" y="-69" width="2" height="9" transform={`rotate(${360 * runsGaugeValue})`} />
            </svg>
            <span class="ind-cv-icon" role="img" data-center-blueprint title={typeName(startingBlueprint.typeID)} onmouseenter={() => void playUiEvent("ui_button_soft1_play")} oncontextmenu={(event) => void openCenterBlueprintMenu(event)}><BlueprintIcon typeID={startingBlueprint.typeID} name={typeName(startingBlueprint.typeID)} size="lg" style={blueprintStyle(startingBlueprint.typeID, startingBlueprint.original)} /></span>
            {#if runsRemainingCaption && runsRemainingValue !== 0 && viewJobID === null}
              <!-- OnRunsRemainingContClicked (blueprintCenter.py 79 to 81): while the runs edit takes input, its value set to the
                   job's maxRuns. -->
              <div class="ind-cv-remaining" role="button" tabindex="-1" data-runs-remaining onclick={() => { if (busy || viewJobID !== null) return; runsBlank = false; chosenRuns = maxRuns; rePreview(); }} onkeydown={() => {}}><small>{runsRemainingCaption}</small><span>{runsRemainingValue}</span></div>
            {/if}
            <label class="ind-cv-runs"><small>{industryWord("UI/Industry/JobRuns") || "Job Runs"}</small>
              <input type="number" min="1" max={maxRuns} value={runsBlank ? "" : chosenRuns} data-runs-blank={runsBlank || undefined} bind:this={runsEditEl} disabled={busy || viewJobID !== null} oninput={runsInput} onchange={rePreview} onblur={runsBlur} /></label>
            {#if chosenActivity === "copying"}
              <label class="ind-cv-runs percopy"><small>{industryWord("UI/Industry/RunsPerCopy") || "Runs per Copy"}</small>
                <input type="number" min="1" max={mostLicensedRuns(startingBlueprint)} value={perCopyBlank ? "" : chosenLicensedRuns} data-runs-blank={perCopyBlank || undefined} disabled={busy || viewJobID !== null} oninput={perCopyInput} onchange={rePreview} onblur={perCopyBlur} /></label>
            {/if}
          {/if}
          {#if showEfficiency}
            {#each EFFICIENCIES as { key, icon, label, own, min, max } (key)}
              {@const value = key === "materialEfficiency" ? effectiveME : effectiveTE}
              {@const name = industryWord(`UI/Industry/${label}`) || own}
              {@const hint = industryWord(`UI/Industry/${label}Hint`)}
              {@const editing = efficiencyPreview[key] !== undefined}
              <!-- BaseContainerMETE.OnMouseEnter / OnClick (containersMETE.py 112 to 126): SOUND_BUTTON_HOVER on entering the
                   box, its bgMETE sprite faded to 1.5 while the preview can be entered (IsPreviewEnabled) and back to 1 on
                   leaving; SOUND_BUTTON_CLICK on the click that enters it. -->
              <div class={`ind-cv-mete ${icon}`} class:editing role="group" onmouseenter={() => void playUiEvent("ui_button_soft1_play")}>
                <img alt="" src={`/client-res/ui/texture/classes/industry/icon${icon}.png`} />
                {#if editing}
                  <input class="ind-cv-mete-edit" type="number" aria-label={name}
                    min="0" {max} step="1" {value} use:focusEfficiencyEditor
                    oninput={(event) => {
                      const input = event.currentTarget;
                      if (input.value !== "" && input.validity.valid) efficiencyPreview[key] = input.valueAsNumber;
                    }}
                    onblur={(event) => {
                      if (event.currentTarget.value === "" || !event.currentTarget.validity.valid) event.currentTarget.value = String(value);
                    }}
                    onkeydown={(event) => { if (event.key === "Escape") closeEfficiencyPreview(key); }} />
                  <button class="ind-cv-mete-reset" type="button" aria-label={`Reset ${name} preview`}
                    title={previewModeHint}
                    onclick={() => closeEfficiencyPreview(key)}>×</button>
                {:else if canEditEfficiency}
                  <button class="ind-cv-mete-open" type="button" data-own-sound aria-label={`${name} ${value}%`}
                    title={[name, hint, industryWord("UI/Industry/EnterPreviewModeHint") || "Click to preview"].filter(Boolean).join("\n")}
                    onclick={() => { void playUiEvent("ui_button_soft4_play"); efficiencyPreview[key] = value; }}>
                    <b class:ready={value > 0} class:negative={value < 0}>{value}%</b>
                  </button>
                {:else}
                  <b class:ready={value > 0} class:negative={value < 0} title={[name, hint].filter(Boolean).join("\n")}>{value}%</b>
                {/if}
                <span class="gauge" class:negative={value < 0} aria-hidden="true">
                  <span style:width={`${Math.min(1, value / (value < 0 ? min : max)) * 100}%`}></span>
                </span>
              </div>
            {/each}
          {/if}
        </div>
      </div>
    </div>
    <div class="ind-js">
      <div class="ind-js-summary" role="group" data-jobs-summary onmouseenter={(e) => { keepTip("summary"); openSummaryTip(e); }} onmouseleave={() => leaveTip("summary")}>
        {#if startingBlueprint}
          <small>{industryWord(`UI/Industry/${stripKind === "manufacturing" ? "Manufacturing" : stripKind === "reaction" ? "Reaction" : "Science"}Jobs`)}</small><span data-jobs-count={stripKind} data-slots-full={slotsFull || undefined}>{jobsOf(stripKind)} / <span style:color={SUMMARY_COLORS[stripKind]}>{slotLimit(stripKind)}</span>{#if slotsFull}<i class="ind-js-error"></i>{/if}</span>
          <small>{industryWord("UI/Industry/ControlRange") || "Control Range"}</small><span data-jobs-range data-facility-distance={facilityTooFar || undefined} style={`color: ${viewColor}`}>{jobsSummary ? controlRange(jobsSummary.ranges[stripKind]) : "-"}{#if facilityTooFar}<i class="ind-js-error range"></i>{/if}</span>
        {:else}
          {#each [["manufacturing", "UI/Industry/ManufacturingJobs", "Manufacturing Jobs"], ["science", "UI/Industry/ScienceJobs", "Science Jobs"], ["reaction", "UI/Industry/ReactionJobs", "Reaction Jobs"]] as const as [kind, label, own] (kind)}
            <small>{industryWord(label) || own}</small><span data-jobs-count={kind}>{jobsOf(kind)} / <span style:color={SUMMARY_COLORS[kind]}>{slotLimit(kind)}</span></span>
          {/each}
        {/if}
      </div>
      {#if summaryTip && jobsSummary}
        <div class="ind-summary-tip" role="tooltip" use:portal style:top={`${summaryTip.top}px`} style:left={`${summaryTip.left}px`} data-jobs-summary-tip
          style:pointer-events="auto" onmouseenter={() => keepTip("summary")} onmouseleave={() => leaveTip("summary")}>
          {#each INDUSTRY_SUMMARY_SKILLS.filter((entry) => !startingBlueprint || entry.kind === stripKind) as entry, at (entry.kind)}
            <p class:gap={at > 0}>{summaryWord(SUMMARY_LINES[entry.kind][0], { used: jobsOf(entry.kind), max: slotLimit(entry.kind) }, `${jobsOf(entry.kind)} / ${slotLimit(entry.kind)}`)}</p>
            <ul>
              {#each entry.slots as skill (skill)}
                <RequiredSkillRow {skill} level={1} mark={null} boxes={jobsSummary.boxes.get(skill) ?? []} name={typeName(skill)} word={summaryWord} onShowInfo={() => skillRowInfo(skill)} onMenu={(event) => void openSkillRowMenu(skill, event)} />
              {/each}
            </ul>
            {#if startingBlueprint}
              <p class="gap">{summaryWord(SUMMARY_LINES[entry.kind][1], { range: controlRange(jobsSummary.ranges[entry.kind]) }, controlRange(jobsSummary.ranges[entry.kind]))}</p>
              <ul><RequiredSkillRow skill={entry.range} level={1} mark={null} boxes={jobsSummary.boxes.get(entry.range) ?? []} name={typeName(entry.range)} word={summaryWord} onShowInfo={() => skillRowInfo(entry.range)} onMenu={(event) => void openSkillRowMenu(entry.range, event)} /></ul>
            {/if}
          {/each}
        </div>
      {/if}
      {#if skillRowMenu !== null}
        {@const menuFor = skillRowMenu}
        <SkillRowMenu {store} {flow} skill={menuFor.typeID} entries={menuFor.entries} x={menuFor.x} y={menuFor.y}
          onClose={() => { skillRowMenu = null; }} onApplied={() => { if (shownRequiredSkills) void flow.industrySkillBars(shownRequiredSkills.map((skill) => skill.typeID), new Map(shownRequiredSkills.map((skill) => [skill.typeID, skill.level]))).then((bars) => { skillTipBars = bars; }).catch(() => {}); }} />
      {/if}
      <!-- ActivitySelectionButtons' ToggleButtonGroupButtonIcon: OnMouseEnter SOUND_BUTTON_HOVER where neither selected nor
           disabled; a click on another selects it with the group's select sound (ToggleButtonGroup default_selectSound
           SOUND_BUTTON_CLICK), none on the selected one. -->
      <div class="ind-js-acts" class:locked={viewJobID !== null} data-activities-locked={viewJobID !== null || undefined}>
        {#each CLIENT_ACTIVITIES as a (a.id)}
          {@const on = startingBlueprint !== null && blueprintActivities(startingBlueprint).includes(a.id)}
          {@const unsupported = on && activityUnsupported(a.id)}
          <button type="button" class:sel={on && chosenActivity === a.id} class:unsupported class:on disabled={!on || busy || viewJobID !== null} data-ui-pointer={a.id === "reaction" ? undefined : INDUSTRY_ACTIVITY_POINTERS[a.id]}
            data-activity-unsupported={unsupported || undefined}
            style={`--sel: ${ACTIVITY_DIM[a.id] ?? "#1a3a5b"}; --act-error: ${ACTIVITY_ERROR_COLORS[a.id] ?? "#3678bf"}`} title={activityHint(a.id, a.label, ACTIVITY_LABELS[a.id] ?? a.id, unsupported)}
            onmouseenter={() => { if (on && !(chosenActivity === a.id) && !busy && viewJobID === null) void playUiEvent("ui_button_soft1_play"); }}
            onclick={() => { if (!startingBlueprint) return; if (chosenActivity !== a.id) void playUiEvent("ui_button_soft4_play"); chooseBlueprintActivity(startingBlueprint, a.id); }}>
            <img alt="" src={`/client-res/ui/texture/classes/industry/activity/${ACTIVITY_LARGE[a.id]}.png`} />
          </button>
        {/each}
      </div>
      {#if startingBlueprint}
        <!-- The errors' tooltip (SubmitButton.LoadTooltipPanel) over the button only while the job has errors: then the
             button is disabled and takes no pointer; else the button itself takes the pointer (its click and sounds). -->
        {#if jobErrors.length > 0 && viewJobID === null}<span class="ind-js-submit-hover" role="group" data-job-submit onmouseenter={openSubmitTip} onmouseleave={() => (submitTip = null)}></span>{/if}
        {#if submitTip && jobErrors.length}
          <div class="ind-summary-tip ind-submit-tip" role="tooltip" use:portal style:top={`${submitTip.top}px`} style:left={`${submitTip.left}px`} data-job-errors-tip>
            {#each jobErrors as [label, own, args] (label)}<p class="ind-error-row" data-job-error={label}>{summaryWord(label, args ?? {}, own)}</p>{/each}
          </div>
        {/if}
        {#if viewedRow && !viewJob}
        <button type="button" class="ind-js-submit client-btn" data-job-state={viewedRow.status} disabled>
          {STATUS_LABELS[viewedRow.status]}
        </button>
      {:else if viewJob}
        <button type="button" class="ind-js-submit client-btn" class:ready={shownStatus(viewJob) === "ready"} data-job-state={shownStatus(viewJob)} style={`--job: ${viewColor}`} disabled={busy}
          onmouseenter={(event) => { if (!event.currentTarget.disabled) void playUiEvent("ui_button_soft1_play"); }}
          onclick={() => { void playUiEvent("ui_button_soft4_play"); pressJobButton(); }}>{shownStatus(viewJob) === "ready" ? industryWord("UI/Industry/Deliver") || "Deliver" : stopPending ? industryWord("UI/Common/Confirm") || "Confirm" : industryWord("UI/Industry/Stop") || "Stop"}</button>
        {:else}
        <button type="button" class="ind-js-submit client-btn" class:errors={jobErrors.length > 0} data-job-errors={jobErrors.length || undefined} style={`--job: ${jobErrors.length ? "#4d0000" : viewColor}`} disabled={busy || cannotAsk || !confirming || efficiencyOpen || jobErrors.length > 0}
          title={typePreview || efficiencyOpen ? previewModeHint : confirming || viewJobID !== null ? "" : "Waiting for the job's preview"}
          onmouseenter={(event) => { if (!event.currentTarget.disabled) void playUiEvent("ui_button_soft1_play"); }}
          onclick={() => { void playUiEvent("ui_button_soft4_play"); confirmInstall(); }}>{industryWord("UI/Industry/Start") || "Start"}</button>
        {/if}
      {/if}
    </div>
    {#if !viewCollapsed}<button type="button" class="ind-expand-bottom" class:up={!browserCollapsed} data-industry-expand-browser aria-label={browserCollapsed ? "Show industry browser" : "Hide industry browser"} aria-expanded={!browserCollapsed} onclick={() => setBrowserCollapsed(!browserCollapsed)}><img alt="" src={clientTexture("res:/UI/Texture/classes/Neocom/arrowDown.png")} width="7" height="7" /></button>{/if}
    <nav class="ind-tabs client-tabs">
      {#each INDUSTRY_TABS as t (t.id)}
        {#key t.id === "jobs" ? jobsTabBlink : 0}
        <button type="button" class:active={browserTab === t.id} class:ind-tab-blink={t.id === "jobs" && jobsTabBlink > 0 && browserTab !== "jobs"} data-industry-tab={t.id} title={industryWord(t.hint) || undefined} data-ui-pointer={INDUSTRY_TAB_POINTERS[t.id]} onclick={() => chooseBrowserTab(t.id)}>{industryWord(t.label) || t.own}</button>
        {/key}
      {/each}
    </nav>
    {#if browserTab === "research"}<IndustryResearch {store} {flow} {showAgents} />{/if}
  {/if}
  {#snippet boxOpenButton(kind: "input" | "output" | null)}
    <button type="button" class="ind-box-open" data-box-open={kind ?? "facility"} aria-label={kind === "input" ? "Open input location" : kind === "output" ? "Open output location" : "Facility"} disabled={!kind || !chosenPlaceOf(kind)} onclick={(event) => { event.stopPropagation(); if (kind) openPlace(kind); }}><img alt="" src={clientTexture("res:/UI/Texture/Vgs/Search_icon.png")} width="16" height="16" /></button>
  {/snippet}
  {#snippet placeCombo(kind: "input" | "output", chosen: string | null)}
    {#if startingBlueprint && viewJobID === null}
      {#if optionsFor(kind).length}
        <span class="ind-combo"><img alt="" src={placeIcon(chosen)} width="16" height="16" /><select class="combo client-combo" data-job-place={kind} value={chosen ?? ""} onchange={(event) => choosePlace(kind, event)}>
          {#each optionsFor(kind) as o (o.key)}<option value={o.key}>{o.container ? "\u00a0\u00a0\u00a0" : ""}{o.name}</option>{/each}
        </select></span>
      {:else}<span class="combo" data-job-place={kind}>{industryWord("UI/Industry/NoInventoryContainersFound") || "No inventory containers found"}</span>{/if}
    {/if}
  {/snippet}
  {#snippet ownerCombo(mark: "data-job-owner-combo" | "data-blueprint-owner-combo", width: number)}
    <select class="client-combo" style:width={`${width}px`} {...{ [mark]: "" }} value={corporationShown ? "2" : "1"} onchange={chooseOwner}>
      <option value="1">{industryWord("UI/Industry/OwnedByMe") || "Owned by me"}</option>
      {#if corporationOffered}<option value="2">{industryWord("UI/Industry/OwnedByCorp") || "Owned by my corporation"}</option>{/if}
    </select>
  {/snippet}
  {#snippet columnHeaders(id: ScrollID, columns: readonly ScrollColumn[])}
    <!-- scroll.py ColumnHeader: a click sorts; the sorted one's caret at its right, up or down, 0.75; the ScaleHandle at its
         right edge drags the column wider. -->
    {@const sorted = sortOf(id, columns)}
    <thead><tr>
      {#each columns as column (column.id)}
        {@const sort = sorted.column === column.id ? sorted : undefined}
        <th class:sorted={sort !== undefined} data-sort-column={column.id} data-sort-dir={sort ? (sort.reversed ? "descending" : "ascending") : undefined}
          title={columnName(column) || undefined} onclick={() => sortScroll(id, columns, column.id)}><span class="text">{columnName(column)}</span>{#if sort}<img class="ind-caret" class:down={sort.reversed} alt="" src={clientTexture("res:/UI/Texture/eveicon/system_icons/caret_up_16px.png")} width="16" height="16" />{/if}{#if !column.fixed}<span class="ind-scale" role="presentation" onclick={(event) => event.stopPropagation()} ondblclick={() => setColumnWidth(id, column, null)} onpointerdown={(event) => dragColumn(event, id, column)}></span>{/if}</th>
      {/each}
    </tr></thead>
  {/snippet}
  {#snippet viewModeButtons()}
    <span class="ind-viewmode" role="group">
      <button type="button" class:sel={viewMode === 1} data-view-mode-button="1" title={industryWord("UI/Inventory/Details") || "Details"} onclick={() => setViewMode(1)}><img alt="" src={clientTexture("res:/UI/Texture/Icons/38_16_189.png")} width="16" height="16" /></button>
      <button type="button" class:sel={viewMode === 2} data-view-mode-button="2" title={industryWord("UI/Inventory/List") || "List"} onclick={() => setViewMode(2)}><img alt="" src={clientTexture("res:/UI/Texture/Icons/38_16_190.png")} width="16" height="16" /></button>
    </span>
  {/snippet}
  {#if retail}
  <section class="ind-jobs ind-jobs-client" class:ind-listmode={viewMode === 2} data-view-mode={viewMode}>
    <div class="ind-fac-top">
      {@render ownerCombo("data-job-owner-combo", 128)}
      <select class="client-combo" style:width="134px" bind:value={jobStatus} onchange={saveJobStatus} data-job-status>
        <option value="active">{industryWord("UI/Industry/StatusAllActiveJobs") || "All Active Jobs"}</option>
        <option value="running">{industryWord("UI/Industry/StatusInProgress") || "In Progress"}</option>
        <option value="ready">{industryWord("UI/Industry/StatusReady") || "Ready"}</option>
        <option value="paused">{industryWord("UI/Industry/StatusHalted") || "Halted"}</option>
        <option value="history">{industryWord("UI/Industry/StatusHistory") || "History"}</option>
      </select>
      <select class="client-combo" style:width="120px" value={jobActivity} onchange={chooseJobActivity} data-job-activity>
        <option value="">{industryWord("UI/Industry/AllActivities") || "All Activities"}</option>
        {#each jobActivityOptions as a (a.id)}<option value={a.id}>{industryWord(a.label) || ACTIVITY_LABELS[a.id]}</option>{/each}
      </select>
      <!-- UpdateInstallerCombo: the installer combo shows only while the owner is the corporation (IsCorpSelected). -->
      {#if corporationShown}
        <select class="client-combo" style:width="140px" value={jobInstaller} onchange={chooseJobInstaller} data-job-installer>
          {#each INSTALLERS as [value, label, own] (value)}<option {value}>{industryWord(label) || own}</option>{/each}
        </select>
      {/if}
      <span class="ind-quick-filter" data-job-filter>
        <img class="lens" alt="" src={clientTexture("res:/UI/Texture/eveicon/system_icons/search_16px.png")} width="16" height="16" />
        <input type="text" class="client-field" aria-label={industryWord("UI/Common/Search") || "Search"} placeholder={industryWord("UI/Common/Search") || "Search"} maxlength="64" value={jobFilterInput}
          oninput={typeJobFilter} onblur={applyJobFilter} onkeydown={(event) => { if (event.key === "Enter") applyJobFilter(); }} />
        {#if jobFilterInput}<button type="button" class="ind-quick-filter-clear" data-job-filter-clear title={industryWord("UI/Calendar/Hints/Clear") || "Clear"} onclick={clearJobFilter}>×</button>{/if}
      </span>
      {@render viewModeButtons()}
    </div>
    {#if corporationShown ? corporationRows?.jobsError : $industry.jobsError}<p class="error">{corporationShown ? corporationRows?.jobsError : $industry.jobsError}</p>{/if}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="ind-scroll" tabindex="0" role="grid" onkeydown={jobsKeydown}>
      <table class="ind-cols" style:--cols={columnTemplate("JobBrowser", jobColumns)}>
        {#if shownJobs.length}{@render columnHeaders("JobBrowser", jobColumns)}{/if}
        <tbody>
          {#each shownJobs as job (job.jobID)}
            {@const st = shownStatus(job)}
            {@const sec = securityBySystem.get(job.solarSystemID)}
            {@const act = CLIENT_ACTIVITIES.find((a) => a.id === job.activity)}
            {@const jobJumps = job.solarSystemID === facilityOrigin ? 0 : jobSystems?.get(job.solarSystemID)?.jumps}
            <tr class:selected={selectedJobIDs.has(job.jobID)} class:ind-job-changed={changedJobs.has(job.jobID)} data-job-row={job.jobID} data-job-changed={changedJobs.has(job.jobID) || undefined} style={changedJobs.has(job.jobID) ? `--sweep-color: ${changedJobs.get(job.jobID)}` : undefined} onclick={(event) => selectJob(event, job.jobID)} oncontextmenu={(event) => void openJobMenu(event, job)}>
              {#if changedJobs.has(job.jobID)}<td class="ind-job-sweep-cell" aria-hidden="true"><span class="ind-job-sweep" use:jobRowSweep></span></td>{/if}
              <td class="ic"><img class="ind-status" alt="" src={`/client-res/ui/texture/classes/industry/status/${jobStatusIcon(job)}.png`} /></td>
              <td class="ind-job-state">
                {#if st === "ready"}
                  <button type="button" class="ind-deliver" disabled={busy} onclick={(event) => { event.stopPropagation(); deliver(job.jobID); }}><b>{industryWord("UI/Industry/Deliver") || "Deliver"}</b></button>
                {:else if isActiveJob(job.status)}
                  <span data-job-time><LabelText markup={jobTimeMarkup(job)} /></span>
                  {#if st === "running"}<span class={`ind-job-gauge ${job.activity === "manufacturing" ? "mfg" : job.activity === "reaction" ? "rx" : "sci"}`} data-job-gauge style={`--flash-delay: ${shownJobs.indexOf(job) * 0.1}s`}><span style={`width: ${jobProgress(job) * 100}%`}></span></span>{/if}
                {:else}
                  <span class={job.status === "cancelled" || (job.activity === "invention" && job.successfulRuns === 0) ? "ind-not-ready" : ""}>{jobOutcomeText(job)}</span>
                {/if}
              </td>
              <td>x {job.runs}</td>
              <td class="ic">{#if act}<img class="ind-act" alt="" title={industryWord(act.label) || ACTIVITY_LABELS[act.id]} src={`/client-res/ui/texture/classes/industry/${act.icon}.png`} />{/if}</td>
              <td><span class="ind-bp-name">{#if rowTech(job.blueprintTypeID)}{@const jobTech = rowTech(job.blueprintTypeID)!}<img class="ind-row-tech" data-row-tech alt="" title={jobTech.hint} src={clientTexture(jobTech.path)} />{/if}<BlueprintIcon typeID={job.blueprintTypeID} name={typeName(job.blueprintTypeID)} style={blueprintStyle(job.blueprintTypeID, !job.blueprintCopy, job.activity)} />{typeName(job.blueprintTypeID)}</span></td>
              <td data-job-jumps={job.jobID}>
                {#if jobJumps === null}
                  <img alt={industryWord("UI/Common/LocationTypes/Unreachable") || "Unreachable"} width="11" height="6" src="/client-res/ui/texture/classes/industry/infinity.png" />
                {:else}{jobJumps ?? ""}{/if}
              </td>
              <td>{#if sec !== undefined}<span style={`color: ${securityStatusColor(sec)}`}>{shownSecurity(sec).toFixed(1)}</span>{/if}</td>
              <td>{facilityName(job.facilityID)}</td>
              <td data-job-output={job.jobID}>{jobOutputName(job)}</td>
              {#if corporationShown}<td data-job-installer-name={job.jobID}>{installerName(job)}</td>{/if}
              <td>{jobDateText(job.startDate)}</td><td>{jobDateText(job.endDate)}</td>
            </tr>
          {:else}
            <tr class="ind-none-row"><td colspan="12" class="ind-none">{industryWord("UI/Industry/NoJobsFound") || "No jobs found"}</td></tr>
          {/each}
        </tbody>
      </table>
    </div>
    {#if readyJobs.length}
      <div class="ind-jobs-bottom"><div class="ind-jobs-bottom-group">
        {#if selectedReadyJobs.length}
          <button type="button" class="client-btn" data-deliver="selected" disabled={busy} onclick={() => deliverAll(selectedReadyJobs.map((job) => job.jobID))}>{industryWord("UI/Industry/DeliverSelectedJobs") || "Deliver Selected"}</button>
        {/if}
        <button type="button" class="client-btn" data-deliver="all" disabled={busy} onclick={() => deliverAll(readyJobs.map((job) => job.jobID))}>{industryWord("UI/Industry/DeliverAllJobs") || "Deliver All Jobs"}</button>
      </div></div>
    {/if}
  </section>
  {:else}
  <section class="ind-jobs">
    <h2>Jobs you have running</h2>
    {#if $industry.jobsError}
      <p class="error">Your jobs could not be loaded: {$industry.jobsError}</p>
    {/if}
    {#if slotRows.length > 0}
      <p class="note">
        Job slots in use:
        {#each slotRows as row, index (row.activity)}{index > 0
            ? ", "
            : ""}{ACTIVITY_LABELS[row.activity]} {row.used}{/each}.
      </p>
    {/if}
    {#if activeJobs.length === 0}
      <p class="empty">Nothing in progress right now.</p>
    {:else}
      <div class="table-wrap overflow-x-auto">
        <table class="guests reflow">
          <thead>
            <tr>
              <th>Making</th>
              <th>Work</th>
              <th class="num">Runs</th>
              <th>Where</th>
              <th>Status</th>
              <th class="num">Time left</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {#each activeJobs as job (job.jobID)}
              <tr>
                <td data-label="Making">{typeName(job.productTypeID)}</td>
                <td data-label="Work">
                  {job.activity ? ACTIVITY_LABELS[job.activity] : "Unknown work"}
                </td>
                <td class="num" data-label="Runs">{job.runs}</td>
                <td data-label="Where">
                  {facilityName(job.facilityID)}
                  <PlaceRouteMenu {store} {flow} placeID={job.facilityID} heading={FACILITY_HEADING} />
                </td>
                <td data-label="Status">{STATUS_LABELS[shownStatus(job)]}</td>
                <td class="num" data-label="Time left">{jobTimeText(job)}</td>
                <td data-label="Action">
                  <div class="row-actions">
                    <!-- One or the other, as the client's own button is (submitButton.ClickFunc): a job
                         that is ready is collected, and only a job that is not is stopped. -->
                    {#if shownStatus(job) === "ready"}
                      <button type="button" disabled={busy} onclick={() => deliver(job.jobID)}>
                        Collect the results
                      </button>
                    {:else if cancellingJobID === job.jobID}
                      <button
                        type="button"
                        class="danger"
                        disabled={busy}
                        onclick={() => cancelJob(job.jobID)}
                      >
                        Yes, stop it and lose the materials
                      </button>
                      <button
                        type="button"
                        class="minor"
                        disabled={busy}
                        onclick={() => (cancellingJobID = null)}
                      >
                        Keep it running
                      </button>
                    {:else}
                      <button
                        type="button"
                        class="minor"
                        disabled={busy}
                        onclick={() => (cancellingJobID = job.jobID)}
                      >
                        Stop this job…
                      </button>
                    {/if}
                  </div>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      {#if cancellingJobID !== null}
        <p class="error">
          Stopping a job gives the blueprint back, but the materials it already
          used and the fee you paid to start it are gone for good.
        </p>
      {/if}
    {/if}
  </section>

  {#if finishedJobs.length > 0}
    <section class="ind-jobs">
      <h2>Jobs you have finished</h2>
      <div class="table-wrap overflow-x-auto">
        <table class="guests reflow">
          <thead>
            <tr>
              <th>Made</th>
              <th>Work</th>
              <th class="num">Runs</th>
              <th>Where</th>
              <th>Outcome</th>
            </tr>
          </thead>
          <tbody>
            {#each finishedJobs as job (job.jobID)}
              <tr>
                <td data-label="Made">{typeName(job.productTypeID)}</td>
                <td data-label="Work">
                  {job.activity ? ACTIVITY_LABELS[job.activity] : "Unknown work"}
                </td>
                <td class="num" data-label="Runs">
                  {job.status === "cancelled" ? "—" : job.successfulRuns || job.runs}
                </td>
                <td data-label="Where">
                  {facilityName(job.facilityID)}
                  <PlaceRouteMenu {store} {flow} placeID={job.facilityID} heading={FACILITY_HEADING} />
                </td>
                <td data-label="Outcome">{STATUS_LABELS[job.status]}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </section>
  {/if}
  {/if}

  {#if retail}
  <section class="ind-blueprints ind-bp-client" class:ind-listmode={viewMode === 2} data-view-mode={viewMode}>
    <div class="ind-fac-top">
      <button type="button" class="ind-bp-cog" data-blueprint-settings title={industryWord("UI/Common/Settings") || "Settings"} onclick={openBpSettings}><img alt="" src={clientTexture("res:/UI/Texture/SettingsCogwheel.png")} width="16" height="16" /></button>
      {@render ownerCombo("data-blueprint-owner-combo", 126)}
      <select class="client-combo" style:width="200px" data-blueprint-facility-combo value={bpFacility === null ? "" : String(bpFacility)} onchange={chooseBpFacility}>
        {#each bpFacilityOptions as o (o.id ?? "all")}<option value={o.id === null ? "" : String(o.id)}>{o.label}</option>{/each}
      </select>
      <span class="ind-combo" class:plain={bpLocation === null} style:width="180px">{#if bpLocation !== null}<img alt="" src={placeIcon(bpLocation)} width="16" height="16" />{/if}<select class="client-combo" data-blueprint-location-combo value={bpLocation ?? ""} onchange={chooseBpLocation}>
        {#each bpLocationOptions as o (o.id ?? "all")}<option value={o.id ?? ""}>{o.label}</option>{/each}
      </select></span>
      <select class="client-combo" style:width="124px" data-blueprint-type-combo value={bpKind} onchange={chooseBpKind}>
        {#each BP_KINDS as k (k.kind)}<option value={k.kind}>{industryWord(k.label) || k.own}</option>{/each}
      </select>
      <select class="client-combo" style:width="104px" data-blueprint-group-combo value={bpGroupShown} onchange={chooseBpGroup}>
        {#each bpGroupOptions as o (o.value)}<option value={o.value}>{o.indent ? "\u00a0\u00a0\u00a0" : ""}{o.label}</option>{/each}
      </select>
      <span class="ind-quick-filter" data-blueprint-filter>
        <img class="lens" alt="" src={clientTexture("res:/UI/Texture/eveicon/system_icons/search_16px.png")} width="16" height="16" />
        <input type="text" class="client-field" aria-label={industryWord("UI/Common/Search") || "Search"} placeholder={industryWord("UI/Common/Search") || "Search"} maxlength="64" value={bpFilterInput}
          oninput={typeBpFilter} onblur={applyBpFilter} onkeydown={(event) => { if (event.key === "Enter") applyBpFilter(); }} />
        {#if bpFilterInput}<button type="button" class="ind-quick-filter-clear" data-blueprint-filter-clear title={industryWord("UI/Calendar/Hints/Clear") || "Clear"} onclick={clearBpFilter}>×</button>{/if}
      </span>
      {@render viewModeButtons()}
    </div>
    {#if corporationShown ? corporationRows?.blueprintsError : $industry.blueprintsError}<p class="error">{corporationShown ? corporationRows?.blueprintsError : $industry.blueprintsError}</p>{/if}
    <div class="ind-scroll" tabindex="0" role="grid" onkeydown={blueprintsKeydown}>
      <table class="ind-cols" style:--cols={columnTemplate("BlueprintBrowser", bpColumns)}>
        <!-- BrowserBlueprints.UpdateScroll 466 to 470: with no blueprints at the chosen facility the scroll is loaded with
             the noContentHint alone; LoadContent (1075 to 1077) puts no headers over the hint when the filters leave none either. -->
        {#if shownBlueprints.length}{@render columnHeaders("BlueprintBrowser", bpColumns)}{/if}
        <tbody>
          {#each shownBlueprints as b (b.itemID)}
            {@const acts = blueprintActivities(b)}
            {@const product = $industry.definitions[b.typeID]?.productTypeID}
            <!-- BrowserBlueprints.OnActivitySelected: the view's blueprint row selected, and in it the view's activity's
                 button selected (ActivityButtonIcon: the icon in colorSelected, the activity's colour). -->
            {@const inView = chosenActivity !== null && startingBlueprint?.itemID === b.itemID}
            {@const picked = startingBlueprint?.itemID != null && selectedBlueprintIDs.has(startingBlueprint.itemID) ? selectedBlueprintIDs.has(b.itemID!) : inView}
            <tr class={b.jobID !== null ? "ind-busy" : ""} class:selected={picked} data-blueprint-selected={picked || undefined} data-blueprint-row={b.itemID} draggable="true" ondragstart={(event) => dragBlueprints(event, b)} onclick={(event) => selectBlueprintAt(shownBlueprints.indexOf(b), event.ctrlKey, event.shiftKey)} oncontextmenu={(event) => void openBlueprintMenu(event, b)} ondblclick={() => { if (b.jobID === null) chooseBlueprint(b); }}>
              <td><span class="ind-bp-name">{#if rowTech(b.typeID)}{@const bpTech = rowTech(b.typeID)!}<img class="ind-row-tech bp" data-row-tech alt="" title={bpTech.hint} src={clientTexture(bpTech.path)} />{/if}<BlueprintIcon typeID={b.typeID} name={typeName(b.typeID)} style={blueprintStyle(b.typeID, b.original)} />{typeName(b.typeID)}</span></td>
              <!-- BlueprintEntry._AddColumnMETE: ContainerME / ContainerTE (views/containersMETE.py), showBG False, half opacity
                   at nought; the icon and the "N%" label over the gauge in Details, the gauge alone in List (isCompact). -->
              <td class="ind-mete-cell"><span class="ind-mete" class:zero={!b.materialEfficiency} data-mete="me" data-mete-value={b.materialEfficiency}>
                <img class="ic" alt="" src={clientTexture("res:/UI/Texture/Classes/Industry/iconME.png")} width="17" height="17" />
                <span class="val" class:on={b.materialEfficiency > 0}>{b.materialEfficiency}%</span>
                <span class="bar"><span style={`width: ${Math.min(100, b.materialEfficiency * 10)}%`}></span></span>
              </span></td>
              <td class="ind-mete-cell"><span class="ind-mete" class:zero={!b.timeEfficiency} data-mete="te" data-mete-value={b.timeEfficiency}>
                <img class="ic" alt="" src={clientTexture("res:/UI/Texture/Classes/Industry/iconTE.png")} width="16" height="16" />
                <span class="val" class:on={b.timeEfficiency > 0}>{b.timeEfficiency}%</span>
                <span class="bar"><span style={`width: ${Math.min(100, b.timeEfficiency * 5)}%`}></span></span>
              </span></td>
              <td>{#if b.original}<img class="ind-inf" alt="∞" src="/client-res/ui/texture/classes/industry/infinity.png" />{:else}{b.runs}{/if}</td>
              <td class="ind-acts">
                {#each CLIENT_ACTIVITIES as a (a.id)}
                  {@const on = acts.includes(a.id)}
                  {@const sel = inView && chosenActivity === a.id}
                  <!-- AddColumnActivities asks for 0.4 where the facility cannot do it, but ButtonIcon never reads iconEnabledOpacity:
                       every activity the blueprint has shows the idle colour. -->
                  <button type="button" class:on class:sel disabled={!on || b.jobID !== null || busy} data-activity={a.id}
                    title={on ? industryWord(a.label) || ACTIVITY_LABELS[a.id] : industryWord("UI/Industry/ActivityNotAvailable") || "Activity not available"}
                    onclick={() => chooseBlueprintActivity(b, a.id)}>{#if sel}<span class="ind-act-sel" style={`--act: ${JOB_COLORS[a.id] ?? "#3372b6"}; --icon: url(/client-res/ui/texture/classes/industry/${a.icon}.png)`}></span>{:else}<img alt="" src={`/client-res/ui/texture/classes/industry/${a.icon}.png`} />{/if}</button>
                {/each}
              </td>
              {#if bpFacility === null}{@const bpJumps = blueprintJumps(b)}<td data-blueprint-jumps={b.itemID}>{#if bpJumps === null}<img alt={industryWord("UI/Common/LocationTypes/Unreachable") || "Unreachable"} width="11" height="6" src="/client-res/ui/texture/classes/industry/infinity.png" />{:else}{bpJumps ?? ""}{/if}</td><td>{b.facilityID !== null ? facilityName(b.facilityID) : "—"}</td>{/if}
              {#if bpShowLocation}<td data-blueprint-location={b.itemID}>{blueprintLocationName(b)}</td>{/if}
              <td>{resolvedName($names.resolved, "typeGroup", product || b.typeID, "")}</td>
              {#if bpShowAvailability}<td data-blueprint-availability={b.itemID}>{blueprintAvailability(b)}</td>{/if}
            </tr>
          {:else}
            <tr class="ind-none-row"><td colspan="11" class="ind-none">{industryWord("UI/Industry/NoBlueprintsFound") || "No blueprints found"}</td></tr>
          {/each}
        </tbody>
      </table>
    </div>
    {#if bpSettings.counter}
      <div class="ind-bp-counter" data-blueprint-counter>
        <span class="cur"><LabelText markup={bpCounterMarkup("UI/Industry/NumShowingBpInLocation", { numVisible: shownBlueprints.length, numInLocation: bpInFacility, locationName: bpLocationLabel, color: "#FF9A9A9A" }, `${shownBlueprints.length} / ${bpInFacility} in ${bpLocationLabel}`)} /></span>
        <span class="tot"><LabelText markup={bpCounterMarkup("UI/Industry/NumTotalBlueprints", { numBp: ownerBlueprints.length, color: "#FF9A9A9A" }, `${ownerBlueprints.length} blueprints`)} /></span>
      </div>
    {/if}
  </section>
  {:else}
  <section class="ind-blueprints">
    <h2>Your blueprints</h2>
    {#if $industry.blueprintsError}
      <p class="error">Your blueprints could not be loaded: {$industry.blueprintsError}</p>
    {/if}
    {#if $industry.blueprints.length === 0}
      <p class="empty">You do not own any blueprints.</p>
    {:else}
      <div class="table-wrap overflow-x-auto">
        <table class="guests reflow">
          <thead>
            <tr>
              <th>Blueprint</th>
              <th>Makes</th>
              <th class="num">Runs</th>
              <th class="num">Material efficiency</th>
              <th class="num">Time efficiency</th>
              <th>Where</th>
              <th>Can be used for</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {#each $industry.blueprints as blueprint (blueprint.itemID)}
              <tr class={startingBlueprint?.itemID === blueprint.itemID ? "self" : ""}>
                <td data-label="Blueprint">
                  <span class="cell-item">
                    <BlueprintIcon typeID={blueprint.typeID} name={typeName(blueprint.typeID)} style={blueprintStyle(blueprint.typeID, blueprint.original)} />
                    {typeName(blueprint.typeID)}
                  </span>
                  {#if blueprint.jobID !== null}
                    <small class="note">in use by a job</small>
                  {/if}
                </td>
                <td data-label="Makes">{productName(blueprint.typeID) ?? "—"}</td>
                <td class="num" data-label="Runs">{runsText(blueprint)}</td>
                <!-- Spelled out, never "ME"/"TE" (R9a). -->
                <td class="num" data-label="Material efficiency">
                  {blueprint.materialEfficiency}% saved
                </td>
                <td class="num" data-label="Time efficiency">{blueprint.timeEfficiency}% faster</td>
                <!-- Its facility, as the client's blueprint list has it (blueprintEntry.py, the Facility column), with its
                     route entries. -->
                <td data-label="Where">
                  {#if blueprint.facilityID !== null}
                    {facilityName(blueprint.facilityID)}
                    <PlaceRouteMenu {store} {flow} placeID={blueprint.facilityID} heading={FACILITY_HEADING} />
                  {:else}
                    <span class="note">—</span>
                  {/if}
                </td>
                <td data-label="Can be used for">
                  {#if blueprintActivities(blueprint).length === 0}
                    <span class="note">—</span>
                  {:else}
                    {blueprintActivities(blueprint)
                      .map((activity) => ACTIVITY_LABELS[activity])
                      .join(", ")}
                  {/if}
                </td>
                <td data-label="Action">
                  {#if blueprint.jobID !== null}
                    <span class="note">Busy</span>
                  {:else if startingBlueprint?.itemID === blueprint.itemID}
                    <button type="button" class="minor" disabled={busy} onclick={neverMind}>
                      Never mind
                    </button>
                  {:else}
                    <button type="button" disabled={busy} onclick={() => chooseBlueprint(blueprint)}>
                      Start a job…
                    </button>
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </section>
  {/if}

  {#if startingBlueprint && !retail}
    <section class="bulk ind-view">
      <h2>{typePreview ? "Blueprint preview" : "Start a job with"} {typeName(startingBlueprint.typeID)}</h2>
      {#if blueprintActivities(startingBlueprint).length === 0}
        <p class="note">
          Nothing is known about what this blueprint can be used for, so a job
          cannot be set up for it here.
        </p>
      {:else}
        <p class="controls">
          <label>
            Work
            <select bind:value={chosenActivity} disabled={busy || confirming}>
              {#each blueprintActivities(startingBlueprint) as activity (activity)}
                <option value={activity}>{ACTIVITY_LABELS[activity]}</option>
              {/each}
            </select>
          </label>
          <label>
            Where
            <select bind:value={chosenFacilityID} disabled={busy || confirming}>
              <option value={null}>Choose a facility…</option>
              {#each facilityChoices as facility (facility.facilityID)}
                <option value={facility.facilityID}>
                  {facilityName(facility.facilityID)} — {systemName(facility.solarSystemID)}
                </option>
              {/each}
            </select>
          </label>
          <label>
            {chosenActivity === "copying" ? "Copies" : research ? "Levels" : "Runs"}
            <input
              type="number"
              min="1"
              max={maxRuns}
              bind:value={chosenRuns}
              disabled={busy || confirming}
            />
          </label>
          {#if chosenActivity === "copying"}
            <label>
              Runs on each copy
              <input
                type="number"
                min="1"
                max={mostLicensedRuns(startingBlueprint)}
                bind:value={chosenLicensedRuns}
                disabled={busy || confirming}
                data-job-licensed-runs
              />
            </label>
          {/if}
          {#if chosenActivity === "invention"}
            <label>
              Decryptor
              <select bind:value={chosenDecryptorTypeID} disabled={busy || confirming || decryptors === null}>
                <option value={null}>{decryptors === null ? "Reading decryptors…" : "No decryptor"}</option>
                {#each decryptors ?? [] as decryptor (decryptor.typeID)}
                  <option value={decryptor.typeID}>{decryptorEffectWords(decryptor)}</option>
                {/each}
              </select>
            </label>
          {/if}
          {#if productChoices.length > 0}
            <label>
              To invent
              <select bind:value={chosenProductTypeID} disabled={busy || confirming} data-job-product>
                <option value={null}>Choose a blueprint…</option>
                {#each productChoices as typeID (typeID)}
                  <option value={typeID}>{typeName(typeID)}</option>
                {/each}
              </select>
            </label>
          {/if}
        </p>

        {#if facilityChoices.length === 0}
          <p class="note">
            No facility where you are will take that kind of work.
          </p>
        {/if}

        {#if research}
          <p class="note" data-job-research={research.finished ? "finished" : "left"}>
            {#if research.finished}
              It cannot be researched any further.
            {:else}
              This takes its {chosenActivity === "research_time" ? "time efficiency" : "material efficiency"} from
              {research.from}% to {research.to}%.
            {/if}
          </p>
        {/if}

        {#if !confirming}
          <p class="controls">
            <button
              type="button"
              disabled={busy || cannotAsk}
              onclick={askToConfirm}
            >
              See what this will take
            </button>
          </p>
        {:else}
          <h3>What this job will use</h3>
          {#if materialLines.length === 0}
            <p class="empty">This job does not use any materials.</p>
          {:else}
            <div class="table-wrap overflow-x-auto">
              <table class="guests reflow" data-job-materials={materialsForJob.exact ? "reckoned" : "rough"}>
                <thead>
                  <tr><th>Material</th><th class="num">{materialsForJob.exact ? "It will use" : "It will use about"}</th><th class="num">You have</th></tr>
                </thead>
                <tbody>
                  {#each materialLines as line (line.typeID)}
                    <tr class={line.short ? "self" : ""}>
                      <td data-label="Material">
                        <span class="cell-item">
                          <TypeIcon typeID={line.typeID} name={typeName(line.typeID)} />
                          {typeName(line.typeID)}
                        </span>
                      </td>
                      <td class="num" data-label={materialsForJob.exact ? "It will use" : "It will use about"}>{line.need}</td>
                      <td class="num" data-label="You have">
                        {line.have === null ? "—" : line.have}
                        {#if line.short}
                          <small class="note">not enough</small>
                        {/if}
                      </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}
          <p class="note">
            {#if reckonedSeconds !== null}
              <span data-job-time="reckoned">It will take {formatDuration(reckonedSeconds)}.</span>
            {:else}
              <span data-job-time="rough">It should take about {formatDuration(previewTime)}.</span>
            {/if}
            {#if feeWords !== null}
              <span data-job-fee="reckoned">{feeWords}</span>
              {#if !materialsForJob.exact}
                The amounts above are an estimate — the facility you picked may work
                out cheaper, which the server works out when you confirm.
              {/if}
            {:else if materialsForJob.exact}
              <span data-job-fee="unknown">The station also charges a fee to start
              the job, which the server works out when you confirm, and you will see
              what was actually charged straight afterwards.</span>
            {:else}
              <span data-job-fee="unknown">The amounts above
              are an estimate — the facility you picked may work out cheaper, and
              the station also charges a fee to start the job. Both are worked out
              by the server when you confirm, and you will see what was actually
              charged straight afterwards.</span>
            {/if}
          </p>
          <p class="error">
            Starting this job spends the materials and the fee immediately.
            Stopping it later does not give either back.
          </p>
          <p class="controls">
            <button type="button" class="danger" disabled={busy} onclick={confirmInstall}>
              Yes, start the job
            </button>
            <button
              type="button"
              class="minor"
              disabled={busy}
              onclick={() => (confirming = false)}
            >
              Go back
            </button>
          </p>
        {/if}
      {/if}
    </section>
  {/if}

  {#if retail}
  <!-- BrowserFacilities' ViewModeButtons (browserFacilities.py 60: the same IndustryBlueprintBrowserViewMode setting):
       FacilityEntry 28 high with 20 px activity icons in Details, 20 high with 14 px in List. -->
  <section class="ind-facilities ind-fac-client" class:ind-listmode={viewMode === 2} data-view-mode={viewMode}>
    <div class="ind-fac-top">
      <select class="client-combo" style:width="120px" bind:value={facOwner} onchange={() => keepFacChoice("Owner")}>
        <option value="any">{industryWord("UI/Industry/AllFacilities") || "All Facilities"}</option>
        <option value="npc">{industryWord("UI/Industry/PublicFacilities") || "Public Facilities"}</option>
        <option value="corp">{industryWord("UI/Industry/CorpOwnedFacilities") || "Corp-Owned Facilities"}</option>
      </select>
      <select class="client-combo" style:width="120px" bind:value={facActivity} onchange={() => keepFacChoice("Activity")}>
        <option value="">{industryWord("UI/Industry/AllActivities") || "All Activities"}</option>
        {#each facilityActivities as a (a.id)}<option value={a.id}>{industryWord(a.label) || ACTIVITY_LABELS[a.id]}</option>{/each}
      </select>
      <select class="client-combo" style:width="140px" aria-label="Facility range" value={facRange} onchange={(event) => selectFacilityRange(event.currentTarget.value)}>
        {#each FACILITY_RANGES as range (range.value)}
          <option value={range.value}>{industryWord(range.label) || range.fallback}</option>
        {/each}
      </select>
      <span class="ind-quick-filter" data-facility-filter>
        <img class="lens" alt="" src={clientTexture("res:/UI/Texture/eveicon/system_icons/search_16px.png")} width="16" height="16" />
        <input type="text" class="client-field" aria-label={industryWord("UI/Common/Search") || "Search"} placeholder={industryWord("UI/Common/Search") || "Search"} maxlength="64" bind:value={facFilter} />
        {#if facFilter}<button type="button" class="ind-quick-filter-clear" title={industryWord("UI/Calendar/Hints/Clear") || "Clear"} onclick={() => { facFilter = ""; }}>×</button>{/if}
      </span>
      {@render viewModeButtons()}
    </div>
    <div class="ind-scroll">
      <table class="ind-cols" style:--cols={columnTemplate("InstallationBrowser", facColumns)}>
        {#if shownFacilities.length}{@render columnHeaders("InstallationBrowser", facColumns)}{/if}
        <tbody>
          {#each shownFacilities as f (f.facilityID)}
            {@const sec = securityBySystem.get(f.solarSystemID)}
            {@const jumps = f.solarSystemID === facilityOrigin ? 0 : facilitySystems?.get(f.solarSystemID)?.jumps}
            <tr class:ind-sel={startingBlueprint !== null && chosenFacilityID === f.facilityID} data-facility-row={f.facilityID} draggable="true" ondragstart={(event) => dragFacility(event, f.facilityID, f.typeID)} onclick={() => chooseFacility(f.facilityID)} oncontextmenu={(event) => openFacilityMenu(event, f.facilityID)}>
              <td>
                {#if jumps === null}
                  <img alt={industryWord("UI/Common/LocationTypes/Unreachable") || "Unreachable"} width="11" height="6" src="/client-res/ui/texture/classes/industry/infinity.png" />
                {:else}{jumps ?? ""}{/if}
              </td>
              <td>{#if sec !== undefined}<span style={`color: ${securityStatusColor(sec)}`}>{shownSecurity(sec).toFixed(1)}</span>{/if}</td>
              <td>{facilityName(f.facilityID)}{#if !f.online}<small class="note"> offline</small>{/if}</td>
              {#each facilityActivities as a (a.id)}
                {@const enabled = f.activities.includes(a.id)}
                {@const amount = f.systemCostIndexes?.[a.id]}
                {@const activity = industryWord(a.label) || ACTIVITY_LABELS[a.id]}
                {@const label = amount === undefined ? activity : `${activity} · ${industryWord("UI/Industry/SystemCostIndex") || "System cost index"} ${(amount * 100).toFixed(2)}%`}
                {@const detail = amount === undefined ? "" : industryWord("UI/Industry/SystemCostIndexHint")}
                <td class="ic ind-fac-activity" data-fac-activity={a.id} onmouseenter={(event) => { keepTip("facility"); openFacTip(event, f.facilityID, a.id); }} onmouseleave={() => leaveTip("facility")}>
                  {#if amount !== undefined && amount > 0}
                    <span class="ind-fac-cost-index" style:width={`${facilityCostFill(a.id, amount)}%`} aria-hidden="true"></span>
                  {/if}
                  <img class:enabled class:dim={enabled && facActivity !== "" && facActivity !== a.id}
                    src={`/client-res/ui/texture/classes/industry/${a.icon}.png`} alt={label} />
                  {#if hasFacilityModifiers(f, a.id)}<img class="ind-fac-plus" data-fac-plus alt="" src={clientTexture("res:/UI/Texture/Icons/plus.png")} width="6" height="6" />{/if}
                </td>
              {/each}
              {#if facActivity}<td data-fac-tax={f.facilityID}>{facilityTaxTexts.get(`${f.facilityID}:${facActivity}`) ?? ""}</td>{/if}
              <td data-fac-type={f.facilityID}>{facilityTypeName(f)}</td><td>{resolvedName($names.resolved, "owner", f.ownerID, "")}</td>
            </tr>
          {:else}
            <tr class="ind-none-row"><td colspan="12" class="ind-none">{industryWord("UI/Industry/NoFacilitiesFound") || "No facilities found"}</td></tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>
  {:else}
  <section class="ind-facilities">
    <h2>Places you can work</h2>
    {#if $industry.facilitiesError}
      <p class="error">Nearby facilities could not be loaded: {$industry.facilitiesError}</p>
    {/if}
    {#if usableFacilities.length === 0}
      <p class="empty">No industry facilities are available where you are.</p>
    {:else}
      <div class="table-wrap overflow-x-auto">
        <table class="guests reflow">
          <thead>
            <tr>
              <th>Facility</th>
              <th>System</th>
              <th class="num">Work it takes</th>
              <th class="num">Fee</th>
            </tr>
          </thead>
          <tbody>
            {#each usableFacilities as facility (facility.facilityID)}
              <tr>
                <td data-label="Facility">
                  {facilityName(facility.facilityID)}
                  {#if !facility.online}
                    <small class="note">offline</small>
                  {/if}
                </td>
                <td data-label="System">{systemName(facility.solarSystemID)}</td>
                <td class="num" data-label="Work it takes">
                  {facility.activities.map((activity) => ACTIVITY_LABELS[activity]).join(", ")}
                </td>
                <td class="num" data-label="Fee">{taxText(facility.tax)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </section>
  {/if}
  </div>
{/if}

{#if facTip && facTipRow}
  {@const supported = facTipRow.activities.includes(facTip.activity as never)}
  {@const products = facTipRow.products?.[facTip.activity as keyof NonNullable<typeof facTipRow.products>]}
  {@const own = facTipRow.modifiers[facTip.activity as keyof typeof facTipRow.modifiers]}
  {@const index = facTipRow.systemCostIndexes?.[facTip.activity as keyof NonNullable<typeof facTipRow.systemCostIndexes>]}
  <div class="ind-summary-tip ind-time-tip ind-fac-tip" role="tooltip" use:portal style:top={`${facTip.top}px`} style:left={`${facTip.left}px`} data-fac-activity-tip
    style:pointer-events="auto" onmouseenter={() => keepTip("facility")} onmouseleave={() => leaveTip("facility")}>
    <p><b>{industryWord(CLIENT_ACTIVITIES.find((a) => a.id === facTip!.activity)?.label ?? "") || (ACTIVITY_LABELS as Readonly<Record<string, string>>)[facTip.activity] || facTip.activity}</b></p>
    {#if !supported}
      <p data-fac-not-supported>{summaryWord("UI/Industry/ActivityNotSupported", {}, "Activity not supported at this facility")}</p>
    {:else}
      {#if (facTip.activity === "manufacturing" || facTip.activity === "reaction") && products && (products.categories.length || products.groups.length)}
        <p class="ind-tip-caption">{summaryWord("UI/Industry/ManufacturingTypesHint", {}, "Can manufacture the following types")}</p>
        <ul class="ind-fac-types" data-fac-types>
          {#each products.categories.filter((id) => id !== 9) as id (`c${id}`)}
            {@const me = rigLine(own?.material, "categoryID", id)}{@const te = rigLine(own?.time, "categoryID", id)}
            <li>{resolvedName($names.resolved, "category", id, String(id))}{#if me !== null}<small>{summaryWord("UI/Industry/MaterialConsumption", {}, "Material consumption")}: {modifierPercent(me).text} ({summaryWord("UI/Industry/Specialities/Rigs", {}, "Rigs")})</small>{/if}{#if te !== null}<small>{industryWord("UI/Industry/JobDuration") || "Job duration"} {modifierPercent(te).text} ({summaryWord("UI/Industry/Specialities/Rigs", {}, "Rigs")})</small>{/if}</li>
          {/each}
          {#each products.groups as id (`g${id}`)}
            {@const me = rigLine(own?.material, "groupID", id)}{@const te = rigLine(own?.time, "groupID", id)}
            <li>{resolvedName($names.resolved, "group", id, String(id))}{#if me !== null}<small>{summaryWord("UI/Industry/MaterialConsumption", {}, "Material consumption")}: {modifierPercent(me).text} ({summaryWord("UI/Industry/Specialities/Rigs", {}, "Rigs")})</small>{/if}{#if te !== null}<small>{industryWord("UI/Industry/JobDuration") || "Job duration"} {modifierPercent(te).text} ({summaryWord("UI/Industry/Specialities/Rigs", {}, "Rigs")})</small>{/if}</li>
          {/each}
        </ul>
      {/if}
      {#each [["time", "UI/Industry/ModifierTimeCaption", "Job duration modifiers"], ["material", "UI/Industry/ModifierMaterialCaption", "Material modifiers"]] as const as [kind, caption, fallback] (kind)}
        {@const rows = (own?.[kind] ?? []).filter((modifier) => modifier.categoryID === null && modifier.groupID === null && modifier.typeID === null)}
        {#if rows.length}
          <p class="ind-tip-caption">{summaryWord(caption, {}, fallback)}</p>
          <dl>{#each rows as modifier, at (at)}{@const shown = modifierPercent(modifier.value)}<dt>{summaryWord(MODIFIER_NAMES[modifier.reference ?? 5]?.[0] ?? "", {}, MODIFIER_NAMES[modifier.reference ?? 5]?.[1] ?? "Facility")}</dt><dd style:color={shown.color}>{shown.text}</dd>{/each}</dl>
        {/if}
      {/each}
      {#if index}
        <dl><dt class="dim">{industryWord("UI/Industry/SystemCostIndex") || "System cost index"}</dt><dd><span class="ind-fac-gauge"><span style:width={`${facilityCostFill(facTip.activity as never, index)}%`}></span></span></dd></dl>
      {/if}
      {#if facTipTaxes.length}
        <dl data-fac-taxes>{#each facTipTaxes as tax (tax.serviceID)}<dt class="dim">{summaryWord(SERVICE_LABELS[tax.serviceID] ?? "", {}, String(tax.serviceID))} {summaryWord("UI/Industry/Tax", {}, "Tax")}:</dt><dd style:color={tax.rate !== null && tax.rate > 0 ? "#ff454b" : "#8dc169"}>{tax.rate === null ? "" : `${tax.rate.toFixed(2)}%`}</dd>{/each}</dl>
      {/if}
    {/if}
  </div>
{/if}

{#if facilityBookmark}
  <BookmarkWindow {store} {flow} place={facilityBookmark} onDone={() => facilityBookmark = null} />
{/if}
{#if facilityHomeStationID !== null}
  {#key facilityHomeStationID}
    <HomeStationPanel {store} {flow} targetStationID={facilityHomeStationID} onClose={() => facilityHomeStationID = null} />
  {/key}
{/if}

<style>
  .ind-fac-activity { position: relative; }
  /* InstallationActivityIcon's plusIcon: 6 px at the icon's top right (-3, -1), white. */
  .ind-fac-activity img.ind-fac-plus { position: absolute; top: 1px; left: calc(50% + 4px); width: 6px; height: 6px; opacity: 1; pointer-events: none; }
  .ind-fac-cost-index {
    position: absolute;
    inset: 0 auto 0 0;
    background: linear-gradient(to top, rgb(255, 13, 0) 7.5%, rgba(255, 13, 0, 0.2) 7.5%, transparent 80%);
    pointer-events: none;
  }
  .ind-fac-activity img {
    position: relative;
    width: 14px;
    height: 14px;
    vertical-align: middle;
    opacity: 0.3;
  }
  :global(.ind-fac-client:not(.ind-listmode)) .ind-fac-activity img:not(.ind-fac-plus) { width: 20px; height: 20px; }
  .ind-fac-activity img:not(.ind-fac-plus) { max-width: none; }
  /* FacilityEntry.GetFixedColumns: each activity's column 36 wide in Details, 22 in List. */
  :global(.ind-fac-client:not(.ind-listmode)) td.ind-fac-activity { width: 36px; min-width: 36px; padding: 0; text-align: center; }
  :global(.ind-fac-client.ind-listmode) td.ind-fac-activity { width: 22px; min-width: 22px; padding: 0; text-align: center; }
  .ind-fac-activity img.enabled { opacity: 1; }
  .ind-fac-activity img.dim { opacity: 0.7; }
  /* industryWnd.Industry: the view 418 high, the JobsStrip 50, the browser below them taking what is left, its scroll
     inside it. The page's window is the size; nothing here makes it higher. */
  :global {
    .fly-windows .win-body:has(> .ind-layout.retail) { display: flex; flex-direction: column; overflow: hidden; }
    .fly-windows .ind-notes { flex: none; }
    .fly-windows .ind-notes p { margin: 0 0 4px; }
    .fly-windows .ind-layout.retail.retail { position: relative; display: flex; flex-direction: column; flex: 1 1 0; min-height: 0; gap: 0; color: rgba(255, 255, 255, 0.75); font-size: 13.5px;
      & button { letter-spacing: 0; text-transform: none; }
      & .ind-cv, & .ind-js { flex: none; }
      & .ind-cv { height: 418px; margin: 0 2px; background: none; border: 0; }

      /* The browsers: 14 px under the tabs a row 32 high, 6 under it the scroll. */
      & > section:not(.ind-notes), & > .ind-research { flex: 1 1 0; min-height: 0; min-width: 0; margin: 14px 0 0; padding: 0; border: 0; background: none; }
      & > section::before, & > section::after { content: none; }
      & > section.ind-bp-client, & > section.ind-fac-client, & > section.ind-jobs-client, & > .ind-research { display: flex; flex-direction: column; }
      &[data-tab="blueprints"] > section:is(.ind-jobs, .ind-facilities),
      &[data-tab="facilities"] > section:is(.ind-jobs, .ind-blueprints),
      &[data-tab="jobs"] > section:is(.ind-blueprints, .ind-facilities),
      &[data-tab="research"] > section:is(.ind-jobs, .ind-blueprints, .ind-facilities),
      &.browser-collapsed > :is(.ind-tabs, section, .ind-research) { display: none; }
      & .ind-expand-bottom { float: none; align-self: flex-end; flex: none; margin: -2px 2px -14px 0; }
      & .ind-tabs { align-self: flex-start; flex: none; height: 28px; margin: 0; border: 0; }
      & .ind-tabs > button { height: 28px; padding: 0; border: 0; font-size: 14px; }
      & .ind-tabs > button:hover { background: none; border: 0; }
      & .ind-fac-top { display: flex; align-items: center; gap: 4px; height: 32px; margin: 0 0 6px; flex: none; }
      & .ind-fac-top select { flex: none; padding: 0 28px 0 8px; font-size: 13.5px; }
      & .ind-fac-top .ind-bp-cog { width: 20px; height: 18px; margin-right: -4px; padding: 0 2px 0 0; opacity: 0.8; }
      & .ind-fac-top .ind-bp-cog:hover { opacity: 1; }

      /* Combo with an icon before its value (Combo.UpdateLeftIcon): 16 px at 8, the value at 32. */
      & .ind-combo { position: relative; display: inline-block; flex: none; }
      & .ind-combo > img { position: absolute; left: 8px; top: 50%; width: 16px; height: 16px; margin-top: -8px; opacity: 0.9; pointer-events: none; z-index: 1; }
      & .ind-combo > select { width: 100%; }
      & .ind-combo:not(.plain) > select { padding-left: 32px; }
      /* QuickFilterEdit: 144 wide, its 16 px glass 8 in at 0.5, the text at 32. */
      & .ind-quick-filter { position: relative; flex: none; width: 144px; margin-left: auto; }
      & .ind-quick-filter > .lens { position: absolute; left: 8px; top: 8px; width: 16px; height: 16px; opacity: 0.5; pointer-events: none; }
      & .ind-quick-filter > input { width: 144px; height: 32px; margin: 0; padding: 0 20px 0 32px; font-size: 13.5px; }
      & .ind-viewmode { margin-left: 4px; flex: none; }
      & .ind-viewmode button { width: 16px; height: 32px; min-width: 0; min-height: 0; opacity: 0.75; }
      & .ind-viewmode button:hover { opacity: 1; }
      & .ind-viewmode img { filter: none; }
      & .ind-viewmode button.sel { opacity: 1; }
      & .ind-viewmode button.sel img { filter: brightness(0.55) sepia(1) hue-rotate(152deg) saturate(5) brightness(1.4); }

      /* Scroll (carbonui scroll.py): no panel behind it; headers 24 high, 12 px, 8 in, over rows on their own columns. */
      & .ind-scroll { flex: 1 1 0; min-height: 0; max-height: none; overflow: auto hidden; border: 0; background: none; outline: 0; }
      & table.ind-cols { display: flex; flex-direction: column; width: max-content; min-width: 100%; height: 100%; border-collapse: collapse; font-size: 13.5px; table-layout: auto; }
      & table.ind-cols thead { display: block; flex: none; background: none; }
      & table.ind-cols tbody { display: block; flex: 1 1 0; min-height: 0; overflow: hidden auto; scrollbar-gutter: stable; }
      & table.ind-cols tr { position: relative; display: grid; grid-template-columns: var(--cols); background: none; border: 0; }
      & table.ind-cols th { position: relative; display: block; box-sizing: border-box; width: auto; min-width: 0; height: 24px; padding: 0 4px 0 8px; overflow: hidden; white-space: nowrap; background: none; border: 0;
        color: rgba(255, 255, 255, 0.5); font-family: var(--font-small); font-size: 12px; font-weight: 400; line-height: 24px; letter-spacing: 0; text-align: left; text-transform: none; cursor: pointer; user-select: none; }
      & table.ind-cols th:hover { color: rgba(255, 255, 255, 0.9); }
      & table.ind-cols th .text { display: block; overflow: hidden; }
      & table.ind-cols th.sorted { padding-right: 16px; }
      & table.ind-cols th .ind-caret { position: absolute; right: 2px; top: 4px; width: 16px; height: 16px; opacity: 0.75; }
      & table.ind-cols th .ind-caret.down { transform: rotate(180deg); }
      & table.ind-cols th .ind-scale { position: absolute; right: 0; top: 0; width: 5px; height: 100%; cursor: col-resize; touch-action: none; }
      & table.ind-cols th .ind-scale:hover { border-right: 1px solid rgba(255, 255, 255, 0.3); }
      & table.ind-cols td { display: flex; align-items: center; box-sizing: border-box; width: auto; min-width: 0; padding: 0 4px 0 8px; overflow: hidden; white-space: nowrap; background: none; border: 0; color: rgba(255, 255, 255, 0.75); font-size: 13.5px; line-height: 16px; }
      & .ind-bp-client:not(.ind-listmode) table.ind-cols tbody tr, & .ind-jobs-client:not(.ind-listmode) table.ind-cols tbody tr { height: 36px; }
      /* SE_BaseClassCore: the entry lit white 0.05 under the pointer, in the accent while it is the selected one. */
      & table.ind-cols tbody tr:not(.ind-none-row):hover { background: rgba(255, 255, 255, 0.05); }
      & table.ind-cols tbody tr:not(.ind-none-row):is(.selected, .ind-sel) { background: color-mix(in srgb, var(--theme-focus, #58a7bf) 28%, transparent); }
      & table.ind-cols tbody tr:is(.selected, .ind-sel) td { background: none; }
      & table.ind-cols tbody tr.ind-none-row { display: block; height: auto; background: none; }
      /* Scroll.ShowHint: EveCaptionMedium, centred at the top. */
      & .ind-none-row td.ind-none { display: block; width: 100%; padding: 16px 12px; color: rgba(255, 255, 255, 0.5); font-family: "EVE Sans Neue Condensed", "EVE Sans Neue", sans-serif; font-size: 25px; line-height: 30px; text-align: center; }

      /* BlueprintEntry: the icon 32 at 2, the name at 36. */
      & table.ind-cols td:has(> .ind-bp-name) { padding: 0; }
      & .ind-bp-name { position: relative; display: flex; align-items: center; gap: 2px; padding-left: 2px; }
      & .ind-listmode .ind-bp-name { padding-left: 4px; }
      & table.ind-cols td.ind-mete-cell { display: block; min-width: 0; padding: 0; }
      & .ind-mete { height: 28px; margin: 2px 4px 6px 3px; }
      & table.ind-cols .ind-mete .ic { left: 2px; top: 3px; width: 17px; height: 17px; }
      & table.ind-cols .ind-mete[data-mete="te"] .ic { width: 16px; height: 16px; }
      & .ind-mete .val { font-size: 13.5px; }
      & .ind-listmode table.ind-cols td.ind-mete-cell { display: flex; }
      & .ind-listmode .ind-mete { flex: 1; height: 6px; margin: 0 4px 0 3px; }
      & table.ind-cols td.ind-acts { gap: 0; padding: 0 0 0 6px; }
      & table.ind-cols td.ind-acts button { width: 24px; height: 24px; padding: 0; display: grid; place-items: center; opacity: 1; }
      /* ActivityButtonIcon (ButtonIcon): NORMAL idle, DISABLED 0.3 where the blueprint has none; the view's activity in its
         own colour, lit. */
      & table.ind-cols td.ind-acts button.on, & table.ind-cols td.ind-acts button.on:disabled { opacity: 0.85; }
      & table.ind-cols td.ind-acts button.sel { opacity: 1; }
      & table.ind-cols td.ind-acts button:not(.on) { opacity: 0.3; }
      & table.ind-cols td.ind-acts button.on:hover { filter: brightness(1.4); }
      & table.ind-cols td.ind-acts .ind-act-sel { width: 20px; height: 20px; filter: drop-shadow(0 0 4px var(--act)); }
      & .ind-listmode table.ind-cols td.ind-acts button { width: 18px; height: 18px; }
      & .ind-listmode table.ind-cols td.ind-acts :is(.ind-act-sel, img) { width: 14px; height: 14px; }
      & .ind-inf { margin: 0; }
      /* counterLabels: EveLabelSmall 8 under the scroll, the words SECONDARY. */
      & .ind-bp-counter { flex: none; box-sizing: border-box; height: 22px; padding: 8px 0 0; font-family: var(--font-small); font-size: 11px; line-height: 14px; }

      /* FacilityEntry: the six costs side by side, 36 wide (22 in List), each with its cost index rising behind it. */
      & table.ind-cols td.ind-fac-activity { position: relative; justify-content: center; padding: 0; width: auto; min-width: 0; }
      & table.ind-cols .ind-fac-activity img:not(.enabled, .ind-fac-plus) { opacity: 0.14; }

      /* JobEntry: the gauge under the time left. */
      & table.ind-cols td.ic { justify-content: center; padding: 0; width: auto; }
      & table.ind-cols td.ind-job-state { display: flex; flex-direction: column; align-items: stretch; justify-content: center; min-width: 0; }
      & .ind-jobs-bottom { flex: none; margin: 8px 0 0; }
      & .ind-jobs-bottom button.client-btn { height: 32px; font-size: 13.5px; padding: 0 16px; }
      & button.ind-deliver { min-height: 0; height: 24px; }
      & table.ind-cols td.ind-job-sweep-cell { display: block; position: absolute; }

      /* The view's frame: the dotted fill with its corners lit (BaseView's bgFrame). */
      & .ind-cv-main { background: rgba(255, 255, 255, 0.035); box-shadow: none; }
      & .ind-cv-main::after { content: ""; position: absolute; inset: 0; pointer-events: none;
        background: linear-gradient(#fff, #fff) 0 0 / 2px 1px, linear-gradient(#fff, #fff) 100% 0 / 2px 1px, linear-gradient(#fff, #fff) 0 100% / 2px 1px, linear-gradient(#fff, #fff) 100% 100% / 2px 1px; background-repeat: no-repeat; }
      & .ind-cv-top { left: 22px; top: 1px; font-size: 13.5px; line-height: 16px; text-transform: uppercase; color: rgba(255, 255, 255, 0.75); }
      & .ind-cv-cog { left: 0; }
      & .ind-cv .ind-cv-circle { opacity: 1; z-index: 0; }
      & .ind-cv:not(.job) .ind-cv-circle { animation: ind-cv-breathe 10s ease-in-out infinite; }
      & .ind-cv-outputs { opacity: 1; left: 50%; right: 0; transition: none; }
      & .ind-cv-inputs { left: 0; width: 50%; }
      & .ind-cv-outputs > :not(.bgflip) { transition: opacity 0.6s; }
      & .ind-cv-outputs:not(.on) > :not(.bgflip) { opacity: 0; pointer-events: none; }
      & .ind-cv-noitems { left: 0; right: auto; width: 282px; padding: 0; font-family: "EVE Sans Neue Condensed", "EVE Sans Neue", sans-serif; font-size: 18.7px; line-height: 26px; opacity: 1; }
      & .ind-cv-group { left: -6px; }
      & [data-job-material]:focus-visible, & [data-job-outcome]:focus-visible {
        outline: 2px solid currentColor;
        outline-offset: 2px;
      }
      & .ind-cv-mat small { bottom: 0; font-family: var(--font-small); font-size: 10.5px; line-height: 13px; color: rgba(255, 255, 255, 0.75); }
      /* MaterialBase: the count sits on the plate's dark foot, the gauge over it. */
      & .ind-cv-mat .gauge { top: 44px; bottom: auto; }

      /* BlueprintCenter.dashesCont: four BlueDashes from the centre, pi / 4 and quarters of a turn; each sprite 49 x 6 runs
         from 100 to the centre in 0.22 s x 1, 2, 3 and lights to 1.5 and out in 0.44 s; twice 0.88 s, then 1 s of rest. */
      & .ind-cv-dashes { position: absolute; left: 0; top: 0; width: 0; height: 0; pointer-events: none; }
      & .ind-cv-dashes .dash { position: absolute; left: 0; top: -3px; width: 100px; height: 6px; transform-origin: 0 50%; }
      & .ind-cv-dashes i { position: absolute; left: 0; top: 0; width: 49px; height: 6px; opacity: 0; background: url(/client-res/ui/texture/classes/industry/center/bluedash.png) center / 100% 100%; mix-blend-mode: plus-lighter;
        animation: ind-dash-1 2.76s linear infinite, ind-dash-light 2.76s linear infinite; filter: brightness(1.5); }
      & .ind-cv-dashes i:nth-child(2) { animation-name: ind-dash-2, ind-dash-light; }
      & .ind-cv-dashes i:nth-child(3) { animation-name: ind-dash-3, ind-dash-light; }

      /* BlueprintGaugeCircular: the ring under it in the job's colour, a marker 2 x 9 at its value. */
      & .ind-cv-gauge .track { stroke: var(--job); stroke-opacity: 0.3; }
      & .ind-cv-gauge .marker { fill: var(--job); }

      /* RunsCont: EveLabelSmall over a SingleLineEditInteger 76 x 32, its arrows at the right. */
      & .ind-cv-remaining { top: -110px; }
      & :is(.ind-cv-remaining, .ind-cv-runs) small { margin-bottom: 2px; font-family: var(--font-small); font-size: 10.2px; line-height: 13px; letter-spacing: 0; color: rgba(255, 255, 255, 0.75); opacity: 0.75; white-space: nowrap; }
      & .ind-cv-remaining span { font-size: 13.5px; line-height: 16px; }
      & .ind-cv-runs { top: 77px; text-align: center; }
      & .ind-cv-runs small { margin: 0 -20px 1px; }
      & .ind-cv-runs input { width: 76px; height: 32px; min-height: 0; padding: 0 6px 0 8px; border: 1px solid rgba(255, 255, 255, 0.1); background: rgba(0, 0, 0, 0.4); color: rgba(255, 255, 255, 0.9); font: inherit; font-size: 13.5px; text-align: left; outline: 0; }
      & .ind-cv-runs input:disabled { text-align: center; color: rgba(255, 255, 255, 0.75); opacity: 1; }
      & .ind-cv-runs input::-webkit-inner-spin-button { appearance: none; opacity: 1; width: 12px; height: 18px; margin: 0; cursor: pointer;
        background: url(/client-res/ui/texture/eveicon/system_icons/caret_up_16px.png) center -2px / 12px 12px no-repeat, url(/client-res/ui/texture/eveicon/system_icons/caret_down_16px.png) center 8px / 12px 12px no-repeat; }
      /* runsCont is centred at 100: with runsPerCopyCont (padTop 8) both move up. */
      & .ind-cv-runs:has(~ .percopy) { top: 50px; }
      & .ind-cv-runs.percopy { top: 104px; }

      /* BaseFramedContainer: boxPattern in the job's colour (corner 5), a frame at 0.3 and a fill at 0.5; the caption 5 in. */
      & .ind-cv-box { right: 13px; border: 0; padding: 4px 5px 0; background: rgba(8, 11, 13, 0.5); }
      & .ind-cv-box::before { content: ""; position: absolute; inset: 0; pointer-events: none; background: var(--job);
        -webkit-mask-box-image: url(/client-res/ui/texture/classes/industry/output/boxpattern.png) 5 fill / 5px; }
      & .ind-cv-box > small { padding: 0; font-family: var(--font-small); font-size: 10.2px; line-height: 13px; letter-spacing: 0; color: rgba(255, 255, 255, 0.75); opacity: 0.75; text-transform: uppercase; }
      & .ind-cv-box .name { margin: 1px 0 0 3px; max-width: 237px; font-family: var(--font-small); font-size: 11px; line-height: 14px; color: rgba(255, 255, 255, 0.9); text-overflow: clip; -webkit-mask-image: linear-gradient(to right, #000 88%, transparent); mask-image: linear-gradient(to right, #000 88%, transparent); }
      & .ind-cv-box.fac > small { margin: 3px 0 0 3px; }
      & .ind-cv-box.fac .ind-box-open { display: none; }
      & .ind-cv-box .ind-combo { position: absolute; left: 1px; right: 1px; bottom: 0; display: block; }
      & .ind-cv-box .ind-combo > select.client-combo { display: block; width: 100%; height: 23px; margin: 0; padding: 0 28px 0 31px; border: 0; font-size: 13.5px; line-height: 22px; background: url(/client-res/ui/texture/icons/38_16_229.png) right 8px center / 16px 16px no-repeat, rgba(0, 0, 0, 0.45); }
      & .ind-cv-box span.combo { position: absolute; left: 1px; right: 1px; bottom: 0; height: 22px; margin: 0; padding: 0 8px; line-height: 22px; border: 0; }
      & .ind-cv-box .ind-box-open { top: 1px; right: 1px; opacity: 0.75; }
      & .ind-cv-box .facpic { right: 1px; top: 1px; }
      & .ind-cv-outcome .cap b { font-size: 13.5px; line-height: 16px; }
      & .ind-cv-outcome .cap span { margin-top: 2px; font-size: 13.5px; line-height: 16px; }
      & .ind-cv-outcome .cap { text-shadow: 0 0 3px #000; }
      /* OutcomeItemContainer.previewCont: TOALL in the outcome, the scene behind the product. */
      & .ind-cv-outcome .preview3d { left: 1px; top: 1px; width: 325px; height: 200px; }
      & .ind-cv-outcome .pattern::after { z-index: 1; }
      & .ind-cv-outcome:has(.preview3d) .pattern { z-index: 1; pointer-events: none; background: none; }
      & .ind-cv-outcome:has(.preview3d) :is(.vignette, .itemcolor) { display: none; }
      & .ind-cv-outcome .qty { z-index: 1; font-size: 14px; font-weight: 700; text-shadow: 0 0 3px #000; pointer-events: none; }
      & .ind-cv-labels { bottom: 4px; height: 34px; gap: 0; }
      & .ind-cv-labels > div:last-of-type { position: relative; padding-left: 0; }
      & .ind-cv-labels small { font-family: var(--font-small); font-size: 10.2px; line-height: 13px; letter-spacing: 0; color: rgba(255, 255, 255, 0.75); opacity: 0.75; }
      & .ind-cv-labels > div > span:not(.ind-combo) { margin-top: 2px; font-size: 14px; line-height: 17px; color: rgba(255, 255, 255, 0.9); }
      & .ind-cv-labels > div > span span { display: inline; margin: 0; font-size: inherit; white-space: nowrap; }
      & .ind-cv-labels .ind-combo.wallet { position: absolute; right: 0; top: 0; width: 48px; }
      & .ind-cv-labels .ind-combo.wallet > select { height: 32px; padding: 0 0 0 48px; background-position: right 4px center, right 0 bottom 0, 0 0; }

      /* JobsStrip: 50 high, the summary 10 in, the toggles 248 wide in the middle, the button 7 from the right. */
      & .ind-js { height: 49px; margin: 0 2px 1px; border: 0; background: linear-gradient(to bottom, rgba(255, 255, 255, 0.07), rgba(255, 255, 255, 0.02)); }
      & .ind-js-summary { grid-template-columns: auto auto; column-gap: 8px; align-items: center; }
      & .ind-js-summary :is(small, span) { font-family: var(--font-small); font-size: 11px; line-height: 14px; }
      & .ind-js-summary small { color: rgba(255, 255, 255, 0.5); }
      & .ind-js-summary span { color: rgba(255, 255, 255, 0.9); }
      & .ind-cv.job + .ind-js .ind-js-summary > :is(small, span) { line-height: 20px; }
      & .ind-cv.job + .ind-js .ind-js-summary > span { font-family: inherit; font-size: 13.5px; }
      /* ToggleButtonGroupButton: toggle_button_frame in a fill (left, middle, right), 4 apart. */
      & .ind-js-acts { width: 248px; height: 34px; margin: -18px 0 0 -124px; gap: 4px; }
      & .ind-js-acts button { position: relative; isolation: isolate; flex: 1 1 0; min-width: 0; min-height: 0; margin: 0; padding: 0; border: 0; background: none;
        --toggle: url(/client-res/ui/texture/classes/togglebuttongroup/toggle_button_frame_32px.png); }
      & .ind-js-acts button:first-child { --toggle: url(/client-res/ui/texture/classes/togglebuttongroup/toggle_button_frame_left_32px.png); }
      & .ind-js-acts button:last-child { --toggle: url(/client-res/ui/texture/classes/togglebuttongroup/toggle_button_frame_right_32px.png); flex-grow: 1.1; }
      & .ind-js-acts button::after { content: ""; position: absolute; inset: 0; z-index: -2; background: rgba(255, 255, 255, 0.07); -webkit-mask-box-image: var(--toggle) 9 fill / 9px; }
      & .ind-js-acts button.on::after { background: color-mix(in srgb, var(--theme-focus-dark, #305665) 45%, transparent); }
      & .ind-js-acts button.on:hover:not(:disabled)::after { background: color-mix(in srgb, var(--theme-focus-dark, #305665) 80%, transparent); }
      & .ind-js-acts button.sel { background: none; }
      & .ind-js-acts button.sel::after { background: var(--sel); }
      & .ind-js-acts button.unsupported::before { inset: 0; z-index: -1; }
      & .ind-js-acts button img { opacity: 1; }
      & .ind-js-acts button:disabled:not(.on) img { opacity: 0.35; }
      & button.ind-js-submit { position: absolute; right: 7px; top: 9px; width: auto; min-width: 58px; height: 32px; margin: 0; padding: 0 16px; border: 0; background: none; font-size: 13.5px;
        --btn-bg: color-mix(in srgb, var(--job) 30%, transparent); --btn-stroke: var(--job); }
      & button.ind-js-submit:hover:not(:disabled) { --btn-bg: color-mix(in srgb, var(--job) 60%, transparent); }
      & button.ind-js-submit:disabled { color: rgba(255, 255, 255, 0.3); opacity: 1; --btn-bg: rgba(255, 255, 255, 0.05); --btn-stroke: rgba(255, 255, 255, 0.1); }
      & button.ind-js-submit.errors { background: none; }
      & .ind-js-submit-hover { right: 7px; top: 9px; width: 58px; height: 32px; margin: 0; }

      /* BrowserResearch's scroll */
      & .ind-research .ind-scroll { overflow: auto; }
      & .ind-research table { width: auto; min-width: 0; font-size: 13.5px; }
      & .ind-research table:has(.ind-none-row) { width: 100%; }
      & .ind-research th { height: 24px; padding: 0 12px 0 8px; background: none; border: 0; color: rgba(255, 255, 255, 0.5); font-family: var(--font-small); font-size: 12px; text-transform: none; text-align: left; }
      & .ind-research th button { min-height: 0; }
      & .ind-research td { height: 24px; padding: 0 12px 0 5px; border: 0; text-align: left; }
      & .ind-research tr.ind-sel td { background: color-mix(in srgb, var(--theme-focus, #58a7bf) 28%, transparent); }
      & .ind-research td.ind-none { height: auto; padding: 16px 12px; color: rgba(255, 255, 255, 0.5); font-family: "EVE Sans Neue Condensed", "EVE Sans Neue", sans-serif; font-size: 25px; line-height: 30px; text-align: center; }
    }
  }
  @keyframes -global-ind-dash-1 { 0%, 31.9% { left: 100px; } 8%, 31.8% { left: 0; } 40%, 100% { left: 0; } }
  @keyframes -global-ind-dash-2 { 0%, 31.9% { left: 100px; } 16%, 31.8% { left: 0; } 48%, 100% { left: 0; } }
  @keyframes -global-ind-dash-3 { 0%, 31.9% { left: 100px; } 24%, 31.8% { left: 0; } 56%, 100% { left: 0; } }
  @keyframes -global-ind-dash-light { 0%, 16%, 31.9%, 48%, 100% { opacity: 0; } 8%, 40% { opacity: 1; } }
  /* BaseView with no job: its circle between 0.98 and 0.95 of its size, 1 and 0.9 of its light, over 10 s. */
  @keyframes -global-ind-cv-breathe { 0%, 100% { transform: scale(0.98); opacity: 1; } 50% { transform: scale(0.95); opacity: 0.9; } }
</style>
