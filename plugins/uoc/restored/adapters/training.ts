import { nextLocalID } from "../app/localID.ts";
import { trainingPlanTargets, trainingTargets } from "../../shared/trainingTargets.ts";
import { readHullCatalogue, readRequiredSkills, readTypePrices } from "../../shared/pilotTypeData.ts";
import {
  corporationPlanID,
  corporationPlanTargets,
  type CorporationPlan,
  type CorporationPlanList,
} from "../../training/corporationPlans.ts";
import { isListValue, readKeyVal } from "../../shared/wire.ts";
import {
  FITTING_TIERS,
  haulingSkillCandidates,
  legacyMasteryGoals,
  recommendFittingSkills,
  type PlanDepth,
  type SkillGoal,
  type FittingItem,
  type FittingDogma,
  type Recommendation,
} from "../training/planner.ts";
import {
  estimateAdditionalTraining,
  estimateTrainingFunding,
  type TrainingFundingEstimate,
} from "../training/estimate.ts";
import {
  cents,
  isTrainingFundingPolicy,
  resolveTrainingFundingPolicy,
  type FundingPolicy,
} from "../../training/funding.ts";
import { fittingNames } from "./fittingNames.ts";
import type { ApiOptions, JsonValue } from "../../../../web/src/plugin-api/index.ts";
import type {
  TrainingCharacter,
  TrainingQueue,
  TrainingSheet,
} from "../training/types.ts";
import {
  currentTrainingRequirements,
  expandTrainingInspection,
  pendingTrainingQueue,
  queueIdentity,
  skillReviewKey,
  trainingQueueAdditions,
  trainingSheetFromProof,
} from "../../training/queue.ts";
import type { TrainingSettingsContext, TrainingWallet } from "../training/settings.ts";
export type { ApiOptions };
export type TrainingEnrollment = {
  state: string;
  enrollmentState?: string;
  recordedReason?: string | null;
  corporationID?: number;
  corporationName?: string | null;
  rights?: string;
  roleMasks?: Record<string, string>;
  reason?: string;
  message?: string;
};
type TrainingOnboardingOutcome = {
  verified: true;
  rights: "NONE" | "FULL_ACCESS_EXCEPT_CEO";
  enrollment: TrainingEnrollment;
};
export type TrainingAccountOutcome = {
  status: "ACCOUNT_CREATED" | "ACCOUNT_RECOVERED" | "ACCOUNT_CONFIRMED" | "RECOVERY_REQUIRED";
  account: { username: string; accountID: number } | null;
  message?: string;
};
export type TrainingFitChoice = {
  fittingID: number;
  name: string;
  shipTypeID: number;
  fingerprint: string;
  hullName: string;
  groupID: number | null;
  groupName: string;
  issue?: string | null;
};
type ReviewRecommendation = Recommendation & {
  name: string;
  enabled: boolean;
  bookNeeded: boolean;
  bookCostISK: number | null;
};
export type TrainingGoalOutcome = {
  phase: string;
  requirements: {
    typeID: number;
    name: string;
    level: number;
    currentLevel: number;
    bookMissing: boolean;
    queuedLevel?: number;
    bookCostISK?: number;
    mandatoryLevel?: number;
    reviewState?: string;
  }[];
  requirementsUnavailable?: boolean;
  totalISK?: string;
  fundedISK?: string;
  fundingSource?: string;
  fundingEstimate?: TrainingFundingEstimate;
  trainingTimeReason?: string | null;
  estimatedCost?: boolean;
  queueVerified?: boolean;
  remainingTrainingMs?: number | null;
  queue?: TrainingQueue;
  sheet?: TrainingSheet;
  additionalSP?: number | null;
  additionalTrainingMs?: number | null;
  recommendations?: ReviewRecommendation[];
  reviewKey?: string;
  blockers?: string[];
};
export type HostedResult = {
  botID: string;
  phase: string;
  status: string;
  why: string | null;
  readout: unknown;
};
export interface TrainingAdapterContext {
  authenticatedJson: (path: string, options: ApiOptions, body?: unknown) => Promise<any>;
  runHosted: (
    characterID: number,
    kind: string,
    setup: JsonValue,
    options: ApiOptions,
  ) => Promise<HostedResult>;
  worldID?: (options: ApiOptions) => Promise<string | null>;
}
type FundingSetup = {
  corporationID?: number;
  corporateFunding?: true;
  fundingPolicy?: "CORPORATION_WALLET_ONLY";
};
type FundingQuote = {
  corporationID: number;
  totalISK: number;
  balanceISK?: unknown;
  corporateWallet?: { balanceISK?: unknown; reason?: string | null } | null;
};
let context: TrainingAdapterContext | null = null;
let skillCatalogue: {
  baseUrl: string;
  fetch: ApiOptions["fetch"];
  result: Promise<CatalogueSkill[] | null>;
} | null = null;
const skillReviews = new Map<
  string,
  {
    characterID: number;
    typeID: number;
    level: number;
    corporationPlan?: { id: string; corporationID: number };
    token: string;
    baseUrl: string;
    identity: string;
    totalISK: number;
    funding: FundingSetup;
    reviewedCorporateCents: number;
    names: ReadonlyMap<number, string>;
  }
>();
const onboardingReviews = new Map<
  string,
  {
    traineeID: number;
    authorityID: number;
    corporationID: number;
    rights: "NONE" | "FULL_ACCESS_EXCEPT_CEO";
    authorityToken: string;
    traineeToken: string;
    worldID: string;
    used: boolean;
    existingMember: boolean;
  }
>();
export function installTrainingAdapter(value: TrainingAdapterContext | null) {
  context = value;
  skillCatalogue = null;
  skillReviews.clear();
  onboardingReviews.clear();
}
export function trainingAdapterContext() {
  if (!context) throw Error("Training adapter is not connected to the current pilot context.");
  return context;
}
export async function checkPendingFunding(
  characterID: number,
  options: ApiOptions,
  confirmedAbsent?: string,
) {
  const setup: JsonValue = confirmedAbsent
    ? { verifyFunding: true, confirmedAbsent }
    : { verifyFunding: true };
  const result = await trainingAdapterContext().runHosted(characterID, "training", setup, options);
  if (result.status !== "stopped" || result.phase !== "Funding checked" || !result.why)
    throw Error(result.why ?? "The pending transfer could not be checked.");
  const ref = (result.readout as { reference?: unknown } | null)?.reference;
  return { message: result.why, reference: typeof ref === "string" ? ref : null };
}
const positive = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const unsupported = (name: string): never => {
  throw Error(`${name} is not connected to a supported UOC adapter.`);
};
export async function loginFactoryAccount(
  username: string,
  options: ApiOptions = {},
  password?: string,
): Promise<{ account: string; token: string }> {
  const r = await trainingAdapterContext().authenticatedJson("/api/pilot-training/login", options, {
    username,
    password: password ?? "",
  });
  if (
    typeof r?.account?.username !== "string" ||
    typeof r.sessionToken !== "string" ||
    !r.sessionToken
  )
    throw Error("Account authentication is unreadable.");
  return { account: r.account.username, token: r.sessionToken };
}
export async function loadTrainingCharacters(
  options: ApiOptions = {},
): Promise<{ account: string; characters: readonly TrainingCharacter[] }> {
  const r = await trainingAdapterContext().authenticatedJson(
    "/api/pilot-training/characters",
    options,
  );
  if (
    typeof r?.account !== "string" ||
    !Array.isArray(r.characters) ||
    r.characters.some((x: any) => !positive(x?.characterID) || typeof x.name !== "string")
  )
    throw Error("Training roster is unreadable.");
  return { account: r.account, characters: r.characters };
}
export async function readTrainingActiveShip(
  characterID: number,
  options: ApiOptions,
): Promise<string | null> {
  if (!positive(characterID)) throw Error("Pilot identity unavailable.");
  const read = trainingAdapterContext().authenticatedJson;
  const { result } = await read("/api/roster/characters", options);
  const characters = Array.isArray(result) && result.length === 4 ? result[2] : null;
  if (!isListValue(characters)) return null;
  const pilot = characters.items.find((row) => readKeyVal(row, "characterID") === characterID);
  const shipName = readKeyVal(pilot, "shipName");
  if (typeof shipName === "string" && shipName.trim()) return shipName.trim();
  const typeID = readKeyVal(pilot, "shipTypeID");
  if (!positive(typeID)) return null;
  const { names } = await read("/api/names", options, { items: [{ kind: "type", id: typeID }] });
  const typeName = names?.[`type:${typeID}`];
  return typeof typeName === "string" && typeName.trim() ? typeName.trim() : null;
}
async function readTrainingSettingsRoster(options: ApiOptions) {
  const result = await trainingAdapterContext().authenticatedJson(
    "/api/pilot-training/settings-context",
    options,
  );
  if (!Array.isArray(result?.authorities) || !Array.isArray(result?.corporations))
    throw Error("Corporation authority is unreadable.");
  return { authorities: result.authorities, corporations: result.corporations };
}
/** Restore the saved HR picker from account-level observations without a pilot session. */
export async function readSavedTrainingAuthority(
  options: ApiOptions,
  authorityID: number,
): Promise<TrainingSettingsContext> {
  const result = await readTrainingSettingsRoster(options);
  const authority = result.authorities.find((row: any) => row?.characterID === authorityID);
  const corporation = result.corporations.find(
    (row: any) => row?.corporationID === authority?.corporationID,
  );
  if (
    !authority ||
    !corporation ||
    !positive(corporation.corporationID) ||
    typeof authority.name !== "string" ||
    typeof authority.eligible !== "boolean" ||
    typeof corporation.name !== "string" ||
    !Array.isArray(corporation.divisions)
  )
    throw Error("The saved HR pilot is missing from the verified corporation roster.");
  return { authorities: [authority], corporations: [corporation] };
}
function knownCorporationName(value: unknown, corporationID: TrainingCharacter["corporationID"]) {
  const name = typeof value === "string" ? value.trim() : null;
  return name && name !== `Corporation ${corporationID}` ? name : null;
}
export async function readRosterCorporationNames(
  pilots: readonly TrainingCharacter[],
  options: ApiOptions,
): Promise<ReadonlyMap<number, string>> {
  const names = new Map<number, string>();
  const unresolved = pilots.filter((pilot) => {
    const name = knownCorporationName(pilot.corporationName, pilot.corporationID);
    if (name) names.set(pilot.characterID, name);
    return !name && positive(pilot.corporationID);
  });
  if (!unresolved.length) return names;
  const roster = await readTrainingSettingsRoster(options).catch(() => null);
  if (!roster) return names;
  for (const { characterID, corporationID } of unresolved) {
    const verified = roster.authorities.some(
      (row: any) => row?.characterID === characterID && row.corporationID === corporationID,
    );
    if (!verified) continue;
    const corporation = roster.corporations.find((row: any) => row?.corporationID === corporationID);
    const name = knownCorporationName(corporation?.name, corporationID);
    if (name) names.set(characterID, name);
  }
  return names;
}
export async function readTrainingCorporationName(
  pilot: TrainingCharacter,
  options: ApiOptions,
): Promise<string | null> {
  return (await readRosterCorporationNames([pilot], options)).get(pilot.characterID) ?? null;
}
export async function loadTrainingSettingsContext(
  options: ApiOptions,
  authorityID: number,
  rosterPilot?: TrainingCharacter,
): Promise<TrainingSettingsContext> {
  if (!positive(authorityID)) throw Error("Choose an HR pilot from the authenticated roster.");
  const pilot =
    rosterPilot ??
    (await loadTrainingCharacters(options)).characters.find((p) => p.characterID === authorityID);
  if (pilot?.characterID !== authorityID)
    throw Error("Choose an HR pilot from the authenticated roster.");
  const result = await trainingAdapterContext().runHosted(
    authorityID,
    "training-hr",
    { stage: "inspect", authorityID },
    options,
  );
  const r = result.readout as any;
  if (
    result.phase !== "Corporation authority inspected" ||
    r?.characterID !== authorityID ||
    !positive(r.corporationID) ||
    typeof r.eligible !== "boolean" ||
    !r.roleMasks ||
    typeof r.roleMasks !== "object" ||
    ![
      "roles",
      "grantableRoles",
      "rolesAtHQ",
      "grantableRolesAtHQ",
      "rolesAtBase",
      "grantableRolesAtBase",
      "rolesAtOther",
      "grantableRolesAtOther",
    ].every((k) => typeof r.roleMasks[k] === "string" && /^\d+$/.test(r.roleMasks[k]))
  )
    throw Error(result.why ?? "Corporation authority inspection is unverified.");
  return {
    corporations: [
      {
        corporationID: r.corporationID,
        name:
          typeof r.corporationName === "string" && r.corporationName.trim()
            ? r.corporationName
            : `Corporation ${r.corporationID}`,
        divisions: [{ accountKey: 1000, name: "Master Wallet" }],
      },
    ],
    authorities: [
      {
        characterID: authorityID,
        name: pilot.name,
        corporationID: r.corporationID,
        eligible: r.eligible,
        reason: typeof r.reason === "string" ? r.reason : undefined,
      },
    ],
  };
}
export async function trainingAccount(
  action: "create" | "recover",
  username: string,
  options: ApiOptions = {},
): Promise<TrainingAccountOutcome> {
  const r = await trainingAdapterContext().authenticatedJson(
    `/api/pilot-training/accounts/${action}`,
    { ...options, token: null },
    { username, ...(action === "create" ? { confirm: true } : {}) },
  );
  if (!r || typeof r.status !== "string" || !Object.hasOwn(r, "account"))
    throw Error("Account creation outcome is unavailable.");
  return r as TrainingAccountOutcome;
}
export function trainingWorldIdentity(value: unknown): string | null {
  return typeof value === "string" && /^(?:wc-install:)?[a-f0-9]{64}$/.test(value) ? value : null;
}
export async function readTrainingWorld(
  options: ApiOptions = {},
): Promise<{ worldID: string | null }> {
  const id = context?.worldID
    ? await context.worldID(options)
    : (await trainingAdapterContext().authenticatedJson("/api/plugins/uoc/world", options)).worldID;
  return { worldID: trainingWorldIdentity(id) };
}
async function inspect(id: number, options: ApiOptions, selection: JsonValue = {}) {
  if (!positive(id)) throw Error("Pilot identity unavailable.");
  const result = await trainingAdapterContext().runHosted(
      id,
      "training-inspect",
      selection,
      options,
    ),
    raw = result.readout as any;
  if (
    result.phase !== "Training inspected" ||
    raw?.characterID !== id ||
    !positive(raw.corporationID) ||
    !Array.isArray(raw.choices)
  )
    throw Error(result.why ?? "Training inspection is unverified.");
  const r = expandTrainingInspection(raw);
  if (!Array.isArray(r.skills) || !r.queue)
    throw Error("The native training sheet or queue is unreadable.");
  return {
    ...r,
    characterID: id,
    corporationID: r.corporationID,
    choices: r.choices,
    corporationPlan: raw.corporationPlan as CorporationPlan | undefined,
    skills: r.skills,
    queue: r.queue,
    balanceISK: r.balanceISK,
    corporateWallet: r.corporateWallet,
    characterAttributes: r.characterAttributes,
    cloneGrade: r.cloneGrade,
  };
}
export async function readTrainingFittingGoals(
  id: number,
  options: ApiOptions,
): Promise<{
  corporationID: number;
  corporationName: string | null;
  choices: TrainingFitChoice[];
  unavailableFittingIDs: number[];
}> {
  if (!positive(id)) throw Error("Pilot identity unavailable.");
  const api = trainingAdapterContext().authenticatedJson;
  const query = new URLSearchParams({
    characterID: String(id),
    providerCharacterID: String(id),
    fittingID: "0",
    sourceKind: "hangar",
    division: "1",
  });
  const { definitions } = await api(`/api/ship-provisioning/review?${query}`, options);
  if (
    definitions?.status !== "READY" ||
    definitions.providerCharacterID !== id ||
    !positive(definitions.corporationID) ||
    !Array.isArray(definitions.contracts)
  )
    throw Error("The corporation fitting library is unavailable.");
  const corporationID = definitions.corporationID;
  const fits = definitions.contracts.map((fit: any) => {
    const def = fit?.definition;
    if (
      !positive(def?.fittingID) ||
      def.characterID !== id ||
      def.corporationID !== corporationID ||
      !positive(fit.shipTypeID) ||
      typeof fit.name !== "string" ||
      typeof def.fingerprint !== "string" ||
      !/^[a-f0-9]{64}$/.test(def.fingerprint)
    )
      throw Error("The corporation fitting identity is unavailable.");
    return {
      corporationID,
      fittingID: def.fittingID,
      goalTypeID: fit.shipTypeID,
      name: fit.name,
      fingerprint: def.fingerprint,
    };
  });
  const unavailableFittingIDs = Array.isArray(definitions.invalid)
    ? definitions.invalid.flatMap((row: { fittingID?: unknown } | null) =>
        positive(row?.fittingID) ? [row.fittingID] : [],
      )
    : [];
  const choices = await fittingNames(fits, options, api);
  return {
    corporationID,
    corporationName: null,
    unavailableFittingIDs,
    choices: choices.map((x: any) => ({
      fittingID: x.fittingID,
      name: x.name,
      shipTypeID: x.goalTypeID,
      fingerprint: x.fingerprint,
      hullName: x.hullName,
      groupID: x.hullGroupID,
      groupName: x.hullGroupName ?? "Unknown ship group",
    })),
  };
}
function fittingRequirements(
  fit: any,
  prior: { skills: any[]; queue: any },
): TrainingGoalOutcome["requirements"] | null {
  if (
    !Array.isArray(fit.prerequisites) ||
    !Array.isArray(prior.skills) ||
    !Array.isArray(prior.queue?.entries)
  )
    return null;
  const learned = new Map<number, number>();
  for (const skill of prior.skills) {
    if (
      !positive(skill?.typeID) ||
      !Number.isInteger(skill.level) ||
      skill.level < 0 ||
      skill.level > 5 ||
      learned.has(skill.typeID)
    )
      return null;
    learned.set(skill.typeID, skill.level);
  }
  const targets = new Map<number, number>();
  for (const target of fit.prerequisites) {
    if (
      !positive(target?.typeID) ||
      !Number.isInteger(target.toLevel) ||
      target.toLevel < 1 ||
      target.toLevel > 5
    )
      return null;
    targets.set(target.typeID, Math.max(targets.get(target.typeID) ?? 0, target.toLevel));
  }
  return [...targets].map(([typeID, level]) => ({
    typeID,
    name: `Skill ${typeID}`,
    level,
    currentLevel: learned.get(typeID) ?? 0,
    bookMissing: !learned.has(typeID),
    ...(prior.queue.entries.some(
      (e: any) => e?.typeID === typeID && Number.isInteger(e.toLevel) && e.toLevel >= level,
    )
      ? { reviewState: "ALREADY_QUEUED" }
      : {}),
  }));
}
async function hullQuote(
  characterID: number,
  goalTypeID: number,
  options: ApiOptions,
  skill?: { level: number; policy: FundingPolicy },
) {
  if (!positive(goalTypeID)) throw Error(skill ? "Choose an exact skill." : "Choose an exact ship type.");
  const api = trainingAdapterContext().authenticatedJson;
  const read = (path: string) => api(path, options);
  const [hull, graph] = await Promise.all([
    readTypePrices(read, [goalTypeID]),
    readRequiredSkills(read, [goalTypeID]),
  ]);
  if (
    hull?.available !== true ||
    hull.categoryID?.[goalTypeID] !== (skill ? 16 : 6) ||
    hull.published?.[goalTypeID] !== true
  )
    throw Error(`The selected ${skill ? "skill" : "ship type"} is unavailable or unpublished.`);
  if (graph?.available !== true || !graph.required || typeof graph.required !== "object")
    throw Error("Required skill data is unavailable.");
  const r = skill?.policy === "CHARACTER_WALLET_ONLY"
    ? await inspectIndependentSkill(characterID, options)
    : await inspect(characterID, options);
  const targets = trainingTargets(goalTypeID, graph.required);
  if (skill)
    for (let n = 1; n <= skill.level; n++) targets.push({ typeID: goalTypeID, toLevel: n });
  return quoteTrainingTargets(targets, r, options, !!skill);
}
async function directBookPrices(
  ids: number[],
  options: ApiOptions,
): Promise<Record<number, number>> {
  const api = trainingAdapterContext().authenticatedJson,
    result: Record<number, number> = {};
  for (let at = 0; at < ids.length; at += 50) {
    const batch = ids.slice(at, at + 50),
      query = batch.join(",");
    const [prices, lists] = await Promise.all([
      readTypePrices(path => api(path, options), batch),
      api(`/api/types/type-lists?typeIDs=${query}&listIDs=93`, options),
    ]);
    if (prices?.available !== true || !prices.basePrice || !prices.published || !lists?.lists)
      throw Error("Skill prices are unavailable.");
    for (const id of batch) {
      const base = prices.basePrice[id],
        value = typeof base === "number" ? base * 1.3 : NaN,
        cents = Math.round(value * 100);
      if (
        Number.isFinite(value) &&
        base > 0 &&
        prices.published[id] === true &&
        Array.isArray(lists.lists[id]) &&
        lists.lists[id].includes(93) &&
        Number.isSafeInteger(cents) &&
        Math.abs(value * 100 - cents) <= 0.001
      )
        result[id] = cents / 100;
    }
  }
  return result;
}
async function quoteTrainingTargets(
  targets: { typeID: number; toLevel: number }[],
  r: any,
  options: ApiOptions,
  allowUnquoted = false,
  inspectedBookPricesCents?: Readonly<Record<number, number>>,
) {
  const requirements = fittingRequirements({ prerequisites: targets }, r);
  if (requirements === null) throw Error("Pilot skill sheet is unreadable.");
  const missing = requirements.filter((x) => x.bookMissing).map((x) => x.typeID);
  if (!allowUnquoted && missing.length > 32)
    throw Error("The required skill list is too large to quote.");
  const pricesByType: Record<number, number> = {};
  const unquoted = missing.filter((id) => {
    const price = inspectedBookPricesCents?.[id];
    if (typeof price !== "number" || price < 0 || !Number.isSafeInteger(price)) return true;
    pricesByType[id] = price / 100;
    return false;
  });
  Object.assign(pricesByType, await directBookPrices(unquoted, options));
  const unpriced = missing.filter((id) => pricesByType[id] === undefined);
  if (!allowUnquoted && unpriced.length)
    throw Error(`Required skillbook ${unpriced[0]} cannot be quoted for direct purchase.`);
  let total = 0;
  for (const id of missing) {
    const value = pricesByType[id];
    if (value !== undefined) total += Math.round(value * 100);
  }
  if (!Number.isSafeInteger(total)) throw Error("The skillbook quote is not representable.");
  return {
    corporationID: r.corporationID,
    requirements,
    targets,
    totalISK: total / 100,
    pricesByType,
    unpriced,
    missingCount: missing.length,
    skills: r.skills,
    queue: r.queue,
    balanceISK: r.balanceISK,
    corporateWallet: r.corporateWallet,
    characterAttributes: r.characterAttributes,
    cloneGrade: r.cloneGrade,
  };
}
export function verifiedTrainingOutcome(
  readout: any,
  requirements: TrainingGoalOutcome["requirements"],
  totalISK: number,
  reviewedQueue?: TrainingQueue,
): TrainingGoalOutcome {
  const names = new Map(requirements.map((skill) => [skill.typeID, skill.name]));
  for (const entry of reviewedQueue?.entries ?? [])
    if (entry.name) names.set(entry.typeID, entry.name);
  const q = readout?.queue,
    queue =
      q &&
      typeof q.active === "boolean" &&
      Number.isSafeInteger(q.maxEntries) &&
      Array.isArray(q.entries) &&
      q.entries.every((e: any) => positive(e.typeID) && positive(e.toLevel) && e.toLevel <= 5)
        ? namedTrainingQueue(
            {
              active: q.active,
              maxEntries: q.maxEntries,
              entries: q.entries.map((e: any) => ({
                typeID: e.typeID,
                toLevel: e.toLevel,
                startTimeMs: e.startTimeMs ?? null,
                endTimeMs: e.endTimeMs ?? null,
              })),
            },
            names,
          )
        : undefined;
  const reconciledRequirements = requirements.map((r) => {
    const queued = queue?.entries.some(
      (e: { typeID: number; toLevel: number }) => e.typeID === r.typeID && e.toLevel >= r.level,
    );
    return queued
      ? {
          ...r,
          bookMissing: false,
          reviewState:
            queue?.active && queue.entries[0]?.typeID === r.typeID ? "TRAINING" : "ALREADY_QUEUED",
        }
      : r;
  });
  const sheet = trainingSheetFromProof(readout, readout?.characterID),
    receipt = readout?.transferReceipt,
    shortfall = receipt?.shortfall;
  return {
    phase: "QUEUE_VERIFIED",
    requirements: reconciledRequirements,
    queueVerified: true,
    totalISK: String(
      Number.isSafeInteger(readout?.totalCents) ? readout.totalCents / 100 : totalISK,
    ),
    estimatedCost: !Number.isSafeInteger(readout?.totalCents),
    ...(queue ? { queue } : {}),
    ...(sheet ? { sheet: { ...sheet, queue: namedTrainingQueue(sheet.queue, names) } } : {}),
    ...(queue?.active &&
    typeof q.endTimeMs === "number" &&
    Number.isFinite(q.endTimeMs) &&
    q.endTimeMs > 0
      ? { remainingTrainingMs: Math.max(0, q.endTimeMs - Date.now()) }
      : {}),
    ...(Number.isSafeInteger(shortfall) &&
    shortfall > 0 &&
    positive(receipt?.personalTransactionID) &&
    positive(receipt?.corporateTransactionID)
      ? { fundedISK: String(shortfall / 100), fundingSource: "Corporation" }
      : {}),
  };
}
function trainingWalletIssue(
  policy: FundingPolicy,
  corporationID: number,
  wallet?: TrainingWallet | null,
) {
  if (policy === "CHARACTER_WALLET_ONLY" || wallet === undefined) return null;
  if (!wallet)
    return "Configure the corporation Master Wallet in Corporation HR Pilot to fund skillbooks.";
  if (wallet.accountKey !== 1000 || wallet.corporationID !== corporationID)
    return "The configured Master Wallet must be Division 1 of the trainee’s current corporation.";
  return null;
}

function trainingFundingEstimate(
  quote: FundingQuote,
  policy: FundingPolicy,
  wallet?: TrainingWallet | null,
) {
  const reason = trainingWalletIssue(policy, quote.corporationID, wallet);
  return estimateTrainingFunding(
    quote.totalISK,
    quote.balanceISK,
    policy,
    reason ? { reason } : (quote.corporateWallet ?? undefined),
  );
}

function trainingFundingSetup(
  quote: FundingQuote,
  policy: FundingPolicy,
  wallet?: TrainingWallet | null,
): FundingSetup {
  if (policy === "CHARACTER_WALLET_ONLY") return {};
  const reason = trainingWalletIssue(policy, quote.corporationID, wallet);
  if (reason && quote.totalISK > 0) throw Error(reason);
  return policy === "CORPORATION_WALLET_ONLY"
    ? { corporationID: quote.corporationID, fundingPolicy: policy }
    : { corporationID: quote.corporationID, corporateFunding: true };
}

export async function runTrainingGoal(
  body: {
    characterID: number;
    goalTypeID: number;
    mode: "PREVIEW" | "START";
    planDepth?: PlanDepth | "MASTERY";
    excludedOptionalTypeIDs?: number[];
    reviewKey?: string;
    goalFitting?: { corporationID: number; fittingID: number; fingerprint: string };
    corporateFundingEnabled?: boolean;
    fundingPolicy?: FundingPolicy;
    worldID?: string | null;
    trainingWallet?: TrainingWallet | null;
  },
  options: ApiOptions,
): Promise<{ outcome: TrainingGoalOutcome }> {
  const policy = resolveTrainingFundingPolicy(body.fundingPolicy, body.corporateFundingEnabled),
    wallet = body.trainingWallet;
  if (!body.goalFitting) {
    const quote = await hullQuote(body.characterID, body.goalTypeID, options);
    const plan = await planOutcome(quote, options, policy, wallet, body.mode === "PREVIEW");
    if (body.mode === "PREVIEW") return { outcome: plan };
    const setup = {
      goalTypeID: body.goalTypeID,
      maxSpendISK: quote.totalISK,
      ...trainingFundingSetup(quote, policy, wallet),
    };
    const result = await trainingAdapterContext().runHosted(
      body.characterID,
      "training",
      setup,
      options,
    );
    if (result.phase !== "Training queued" || (result.readout as any)?.queueVerified !== true)
      throw Error(result.why ?? "Training outcome needs reconciliation.");
    return {
      outcome: verifiedTrainingOutcome(result.readout, plan.requirements, quote.totalISK, plan.queue),
    };
  }
  const prior = await inspect(body.characterID, options, {
    ...body.goalFitting,
    goalTypeID: body.goalTypeID,
  });
  const fit = prior.choices.find(
    (x: any) =>
      x.fittingID === body.goalFitting!.fittingID &&
      x.goalTypeID === body.goalTypeID &&
      x.corporationID === body.goalFitting!.corporationID &&
      x.fingerprint === body.goalFitting!.fingerprint,
  );
  if (
    !fit ||
    typeof fit.estimatedCostISK !== "number" ||
    !Number.isFinite(fit.estimatedCostISK) ||
    fit.estimatedCostISK < 0
  )
    throw Error(fit?.issue ?? "The exact fitting or book quote is unavailable.");
  if (body.planDepth) {
    const quote = await fittingDepthQuote(
      fit,
      prior,
      body.planDepth,
      body.excludedOptionalTypeIDs ?? [],
      options,
      policy,
      body.mode === "PREVIEW",
      wallet,
    );
    if (body.mode === "PREVIEW") return { outcome: quote.outcome };
    if (quote.outcome.blockers?.length) throw Error(quote.outcome.blockers.join(" "));
    if (body.planDepth !== "MASTERY" && body.reviewKey !== quote.outcome.reviewKey)
      throw Error(
        "The fitting plan or funding quote changed. Review the current selection before starting training.",
      );
    const setup = {
      goalTypeID: fit.goalTypeID,
      maxSpendISK: quote.totalISK,
      corporationID: fit.corporationID,
      fittingID: fit.fittingID,
      fingerprint: fit.fingerprint,
      ...(quote.skillGoals.length ? { skillGoals: quote.skillGoals } : {}),
      ...trainingFundingSetup(quote, policy, wallet),
    };
    const result = await trainingAdapterContext().runHosted(
      body.characterID,
      "training",
      setup,
      options,
    );
    if (result.phase !== "Training queued" || (result.readout as any)?.queueVerified !== true)
      throw Error(result.why ?? "The reviewed training queue remains unverified.");
    return {
      outcome: verifiedTrainingOutcome(
        result.readout, quote.outcome.requirements, quote.totalISK, quote.outcome.queue,
      ),
    };
  }
  const requirements = fittingRequirements(fit, prior);
  const plan = requirements
    ? await planOutcome(
        { ...prior, requirements, totalISK: fit.estimatedCostISK, pricesByType: {} },
        options, policy, wallet, body.mode === "PREVIEW",
      )
    : null;
  if (body.mode === "PREVIEW")
    return {
      outcome: plan ?? {
        phase: "PREVIEW",
        requirements: [],
        requirementsUnavailable: true,
        totalISK: String(fit.estimatedCostISK),
        estimatedCost: true,
        trainingTimeReason: "Native fitting prerequisites are unavailable.",
      },
    };
  const setup = {
    goalTypeID: fit.goalTypeID,
    maxSpendISK: fit.estimatedCostISK,
    corporationID: fit.corporationID,
    fittingID: fit.fittingID,
    fingerprint: fit.fingerprint,
    ...trainingFundingSetup(
      { corporationID: fit.corporationID, totalISK: fit.estimatedCostISK },
      policy,
      wallet,
    ),
  };
  const result = await trainingAdapterContext().runHosted(
    body.characterID,
    "training",
    setup,
    options,
  );
  if (result.phase !== "Training queued" || (result.readout as any)?.queueVerified !== true)
    throw Error(result.why ?? "Training outcome needs reconciliation.");
  return {
    outcome: {
      ...verifiedTrainingOutcome(
        result.readout, plan?.requirements ?? [], fit.estimatedCostISK, plan?.queue,
      ),
      requirementsUnavailable: requirements === null,
    },
  };
}
export async function readTrainingHullGoals(
  query: string,
  options: ApiOptions,
): Promise<{ goals: { typeID: number; name: string }[]; unavailableTypeIDs: number[] }> {
  const q = query.trim();
  if (q.length < 2) return { goals: [], unavailableTypeIDs: [] };
  const api = trainingAdapterContext().authenticatedJson,
    data = await api(`/api/market/find?q=${encodeURIComponent(q)}&limit=100`, options);
  if (
    !Array.isArray(data?.matches) ||
    data.matches.some(
      (x: any) => !positive(x?.typeID) || typeof x.name !== "string" || !x.name.trim(),
    ) ||
    new Set(data.matches.map((x: any) => x.typeID)).size !== data.matches.length
  )
    throw Error("Ship catalogue is unreadable.");
  if (data.capped === true) throw Error("Too many market matches; refine the ship search.");
  const goals: { typeID: number; name: string }[] = [];
  const unavailableTypeIDs: number[] = [];
  for (let i = 0; i < data.matches.length; i += 50) {
    const batch = data.matches.slice(i, i + 50);
    const qualifications = await readHullCatalogue(
      (path) => api(path, options),
      batch.map((x: any) => x.typeID),
    );
    options.signal?.throwIfAborted();
    for (const { typeID, name } of batch) {
      const qualification = qualifications.get(typeID);
      if (qualification === "PUBLISHED_HULL") goals.push({ typeID, name });
      else if (qualification !== "INELIGIBLE") unavailableTypeIDs.push(typeID);
    }
  }
  if (!goals.length && unavailableTypeIDs.length)
    throw Error("Ship catalogue qualification is unavailable. No ships could be confirmed. Try the search again.");
  return { goals, unavailableTypeIDs };
}
export function trainingOnboarding(
  action: "review",
  body: any,
  options: ApiOptions,
): Promise<{ reviewID: string }>;
export function trainingOnboarding(
  action: "apply",
  body: any,
  options: ApiOptions,
): Promise<TrainingOnboardingOutcome>;
export async function trainingOnboarding(
  action: "review" | "apply",
  body: any,
  options: ApiOptions,
): Promise<{ reviewID: string } | TrainingOnboardingOutcome> {
  if (action === "review") {
    const traineeID = body?.characterID,
      authorityID = body?.authority?.characterID,
      corporationID = body?.corporationID,
      authorityToken = body?.authority?.token,
      traineeToken = options.token,
      rights = body?.rights;
    if (
      body?.enabled !== true ||
      !positive(traineeID) ||
      !positive(authorityID) ||
      traineeID === authorityID ||
      !positive(corporationID) ||
      typeof authorityToken !== "string" ||
      !authorityToken ||
      typeof traineeToken !== "string" ||
      !traineeToken ||
      (rights !== "NONE" && rights !== "FULL_ACCESS_EXCEPT_CEO")
    )
      throw Error("The exact trainee, director, corporation and permissions are required.");
    if (!positive(body.currentCorporationID))
      throw Error("The trainee corporation is unavailable.");
    const existingMember = body.currentCorporationID === corporationID;
    if (existingMember) await verifyTrainingMembership(traineeID, corporationID, options);
    const worldID = (await readTrainingWorld(options)).worldID;
    if (!worldID || body.worldID !== worldID)
      throw Error("Current world identity is unavailable or changed.");
    const reviewID = nextLocalID();
    onboardingReviews.set(reviewID, {
      traineeID,
      authorityID,
      corporationID,
      rights,
      authorityToken,
      traineeToken,
      worldID,
      used: false,
      existingMember,
    });
    return { reviewID };
  }
  const r = onboardingReviews.get(body?.reviewID);
  if (
    !r ||
    r.used ||
    body?.confirm !== true ||
    body?.authority?.characterID !== r.authorityID ||
    body?.authority?.token !== r.authorityToken ||
    options.token !== r.traineeToken
  )
    throw Error("Onboarding review is unavailable, changed or already dispatched.");
  if (body?.worldID !== r.worldID || (await readTrainingWorld(options)).worldID !== r.worldID)
    throw Error("Current world identity changed after review.");
  if (r.used) throw Error("Onboarding review was already dispatched.");
  r.used = true;
  const setup = {
    traineeID: r.traineeID,
    authorityID: r.authorityID,
    corporationID: r.corporationID,
  };
  const stage = async (
    actor: number,
    kind: string,
    name: string,
    credential: ApiOptions,
    accepted: readonly string[],
  ) => {
    const result = await trainingAdapterContext().runHosted(
        actor,
        kind,
        { ...setup, stage: name } as JsonValue,
        credential,
      ),
      proof = result.readout as any;
    if (
      !accepted.includes(result.phase) ||
      proof?.traineeID !== r.traineeID ||
      proof?.corporationID !== r.corporationID
    )
      throw Error(result.why ?? `Onboarding ${name} needs reconciliation.`);
    return { phase: result.phase, proof };
  };
  let enrollment: TrainingEnrollment = { state: "READY", corporationID: r.corporationID };
  if (!r.existingMember) {
    await stage(r.authorityID, "training-hr", "invite", { token: r.authorityToken }, [
      "Invitation verified",
    ]);
    const joined = await stage(r.traineeID, "training-join", "join", options, [
      "Membership verified",
      "Membership check needed",
    ]);
    if (joined.phase === "Membership verified") {
      enrollment = {
        ...enrollment,
        enrollmentState: "JOINED",
        corporationName: knownCorporationName(joined.proof.corporationName, r.corporationID),
      };
    } else if (r.rights === "NONE") throw Error("Membership needs read-only reconciliation.");
  }
  if (r.rights === "FULL_ACCESS_EXCEPT_CEO") {
    const grant = await stage(
      r.authorityID,
      "training-hr",
      r.existingMember ? "grant-existing" : "grant",
      { token: r.authorityToken },
      ["Onboarding verified"],
    );
    if (grant.proof.roleMasksVerified !== true) throw Error("Role masks are unverified.");
    enrollment = {
      ...enrollment,
      enrollmentState: "DONE",
      corporationName:
        knownCorporationName(grant.proof.corporationName, r.corporationID) ??
        enrollment.corporationName,
      rights: r.rights,
      roleMasks: grant.proof.roleMasks,
    };
  }
  return { verified: true, rights: r.rights, enrollment };
}
export async function loadTrainingEnrollment(
  id: number,
  options: ApiOptions,
): Promise<TrainingEnrollment> {
  if (!positive(id)) throw Error("Pilot identity unavailable.");
  const result = await trainingAdapterContext().runHosted(
      id,
      "training-hr",
      { stage: "member-inspect", authorityID: id },
      options,
    ),
    r = result.readout as any;
  const world = await readTrainingWorld(options);
  if (
    result.phase !== "Training membership inspected" ||
    r?.characterID !== id ||
    !positive(r.corporationID) ||
    !world.worldID ||
    r.worldID !== world.worldID ||
    !r.roleMasks ||
    ![
      "roles",
      "grantableRoles",
      "rolesAtHQ",
      "grantableRolesAtHQ",
      "rolesAtBase",
      "grantableRolesAtBase",
      "rolesAtOther",
      "grantableRolesAtOther",
    ].every((k) => typeof r.roleMasks[k] === "string" && /^\d+$/.test(r.roleMasks[k])) ||
    !["FULL_ACCESS_EXCEPT_CEO", "OTHER", "UNKNOWN"].includes(r.rights) ||
    typeof r.enrollmentState !== "string"
  )
    throw Error(result.why ?? "Training membership is unavailable.");
  return {
    state: "READY",
    corporationID: r.corporationID,
    corporationName: typeof r.corporationName === "string" ? r.corporationName : null,
    rights: r.rights,
    roleMasks: r.roleMasks,
    enrollmentState: r.enrollmentState,
  };
}
export async function verifyTrainingMembership(
  id: number,
  corp: number,
  options: ApiOptions,
): Promise<TrainingEnrollment> {
  if (!positive(corp)) throw Error("Corporation identity is unavailable.");
  const r = await inspect(id, options);
  if (r.corporationID !== corp) throw Error("The pilot is not in the selected corporation.");
  return { state: "READY", corporationID: corp };
}
export async function loadMinerTraining(..._args: any[]): Promise<any> {
  return unsupported("Miner training plan");
}
async function inspectSkillSheet(
  id: number,
  options: ApiOptions,
  skillReview?: "queue" | "purchase",
) {
  const result = await trainingAdapterContext().runHosted(
    id,
    "training-inspect",
    { skillSheetOnly: true, ...(skillReview ? { skillReview } : {}) },
    options,
  );
  const sheet = trainingSheetFromProof(result.readout, id);
  if (result.phase !== "Training skills read" || !sheet)
    throw Error(result.why ?? "Native skills and queue are unavailable.");
  return { sheet, readout: result.readout as { corporationID?: unknown; balanceISK?: unknown } };
}
async function inspectIndependentSkill(
  id: number,
  options: ApiOptions,
) {
  const { sheet, readout } = await inspectSkillSheet(id, options, "purchase");
  if (!positive(readout.corporationID)) throw Error("The pilot corporation is unavailable.");
  return {
    ...sheet,
    corporationID: readout.corporationID,
    balanceISK: readout.balanceISK,
    corporateWallet: null,
    characterAttributes: null,
    cloneGrade: null,
  };
}
type CatalogueSkill = {
  typeID: number;
  name: string;
  groupID: number;
  groupName: string;
  published: boolean;
};

function readTrainingCatalogue(options: ApiOptions): Promise<CatalogueSkill[] | null> {
  const baseUrl = options.baseUrl ?? "";
  if (skillCatalogue?.baseUrl === baseUrl && skillCatalogue.fetch === options.fetch)
    return skillCatalogue.result;
  const result = fetchTrainingCatalogue(options);
  skillCatalogue = { baseUrl, fetch: options.fetch, result };
  void result.then((catalogue) => {
    if (catalogue === null && skillCatalogue?.result === result) skillCatalogue = null;
  });
  return result;
}

async function fetchTrainingCatalogue(options: ApiOptions): Promise<CatalogueSkill[] | null> {
  try {
    const data = await trainingAdapterContext().authenticatedJson(
      "/api/static/skill-catalogue",
      options,
    );
    if (
      !Array.isArray(data?.skills) ||
      data.skills.some(
        (x: any) =>
          !positive(x?.typeID) ||
          typeof x.name !== "string" ||
          !x.name.trim() ||
          !Number.isInteger(x.groupID) ||
          typeof x.groupName !== "string" ||
          typeof x.published !== "boolean",
      ) ||
      new Set(data.skills.map((x: any) => x.typeID)).size !== data.skills.length
    )
      return null;
    return data.skills;
  } catch {
    return null;
  }
}

async function readTrainingSkillNames(
  rows: readonly { typeID: number }[],
  options: ApiOptions,
  catalogue?: readonly CatalogueSkill[],
) {
  const wanted = new Set(rows.map((row) => row.typeID));
  const names = new Map<number, string>();
  for (const skill of catalogue ?? [])
    if (wanted.has(skill.typeID)) names.set(skill.typeID, skill.name);
  const ids = [...wanted].filter((id) => !names.has(id));
  const read = trainingAdapterContext().authenticatedJson;
  for (let at = 0; at < ids.length; at += 500) {
    const batch = ids.slice(at, at + 500);
    try {
      const result = await read("/api/names", options, {
        items: batch.map((id) => ({ kind: "type", id })),
      });
      for (const id of batch) {
        const name = result?.names?.[`type:${id}`];
        if (typeof name !== "string") continue;
        const label = name.trim();
        if (label && label !== `Type ${id}` && label !== `Skill ${id}` && label !== String(id))
          names.set(id, label);
      }
    } catch {
      // The static catalogue can still name skills when the names endpoint is unavailable.
    }
  }
  if (!catalogue && ids.some((id) => !names.has(id))) {
    const unresolved = new Set(ids.filter((id) => !names.has(id)));
    for (const skill of (await readTrainingCatalogue(options)) ?? [])
      if (unresolved.has(skill.typeID)) names.set(skill.typeID, skill.name);
  }
  return names;
}

function namedTrainingQueue(queue: TrainingQueue, names: ReadonlyMap<number, string>): TrainingQueue {
  return {
    ...queue,
    entries: queue.entries.map((entry) => {
      const name = names.get(entry.typeID);
      return name ? { ...entry, name } : entry;
    }),
  };
}

export async function readTrainingProgress(
  id: number,
  options: ApiOptions,
  catalogue?: readonly CatalogueSkill[],
): Promise<TrainingSheet> {
  const { sheet } = await inspectSkillSheet(id, options);
  const names = await readTrainingSkillNames(sheet.queue.entries, options, catalogue);
  return { ...sheet, queue: namedTrainingQueue(sheet.queue, names) };
}

export async function readTrainingSkillSheet(id: number, options: ApiOptions) {
  const [{ sheet }, catalogue] = await Promise.all([
    inspectSkillSheet(id, options),
    readTrainingCatalogue(options),
  ]);
  const names = await readTrainingSkillNames(sheet.queue.entries, options, catalogue ?? []);
  return {
    sheet: { ...sheet, queue: namedTrainingQueue(sheet.queue, names) },
    catalog: catalogue?.filter((skill) => skill.published) ?? [],
    catalogUnavailable: catalogue === null,
  };
}

export async function clearTrainingQueue(
  sheet: TrainingSheet,
  options: ApiOptions,
): Promise<TrainingSheet> {
  const result = await trainingAdapterContext().runHosted(
    sheet.characterID,
    "training",
    { clearQueue: queueIdentity(sheet.queue) },
    options,
  );
  const observed = trainingSheetFromProof(result.readout, sheet.characterID);
  if (
    result.phase !== "Training queue cleared" ||
    !observed ||
    observed.queue.entries.length ||
    observed.queue.active
  )
    throw Error(result.why ?? "Native readback did not verify that the training queue stopped.");
  return observed;
}
export async function reviewIndependentTraining(
  input: {
    characterID: number;
    typeID: number;
    level: number;
    policy: FundingPolicy;
    trainingWallet: TrainingWallet | null;
  },
  options: ApiOptions,
  catalogue?: readonly CatalogueSkill[],
) {
  const { characterID, typeID, level, policy, trainingWallet } = input;
  if (
    !positive(characterID) ||
    !positive(typeID) ||
    !positive(level) ||
    level > 5 ||
    !isTrainingFundingPolicy(policy)
  )
    throw Error("Choose an exact pilot, skill, level and funding policy.");
  const quote = await hullQuote(characterID, typeID, options, { level, policy });
  return reviewSkillTargets(quote, input, options, catalogue);
}

export async function readTrainingCorporationPlans(characterID: number, options: ApiOptions): Promise<CorporationPlanList> {
  const result = await trainingAdapterContext().runHosted(characterID, "training-inspect", { corporationPlans: true }, options),
    raw = result.readout as (CorporationPlanList & { characterID?: unknown }) | null;
  if (result.phase !== "Corporation skill plans read" || raw?.characterID !== characterID ||
    !Array.isArray(raw.choices) || raw.choices.some(plan => !corporationPlanID(plan?.id) || typeof plan.name !== "string") ||
    !Number.isSafeInteger(raw.unavailableCount) || raw.unavailableCount < 0)
    throw Error(result.why ?? "The corporation skill plans could not be verified.");
  return { choices: raw.choices, unavailableCount: raw.unavailableCount };
}

export async function reviewCorporationTraining(
  input: { characterID: number; planID: string; policy: FundingPolicy; trainingWallet: TrainingWallet | null },
  options: ApiOptions,
) {
  const { characterID, planID, policy } = input;
  if (!positive(characterID) || !corporationPlanID(planID) || !isTrainingFundingPolicy(policy))
    throw Error("Choose an exact corporation skill plan, pilot and funding policy.");
  const inspection = await inspect(characterID, options, { corporationPlans: true, planID });
  const plan: CorporationPlan | undefined = inspection.corporationPlan;
  if (!plan || !Array.isArray(plan.goals) || typeof plan.name !== "string")
    throw Error("The selected corporation plan could not be verified.");
  const api = trainingAdapterContext().authenticatedJson;
  const targets = await corporationPlanTargets(path => api(path, options), plan);
  const quote = await quoteTrainingTargets(targets, inspection, options, true);
  const first = plan.goals[0];
  const reviewed = await reviewSkillTargets(quote, { ...input, typeID: first?.typeID ?? 0, level: first?.level ?? 0 }, options,
    undefined, { id: planID, corporationID: inspection.corporationID });
  const skills = new Map(reviewed.requirements.map(skill => [skill.typeID, skill]));
  const targetsByType = new Map<number, number>();
  const goals = plan.goals.map(goal => {
    const skill = skills.get(goal.typeID);
    targetsByType.set(goal.typeID, Math.max(goal.level, targetsByType.get(goal.typeID) ?? 0));
    return {
      ...goal,
      name: skill?.name ?? `Skill ${goal.typeID}`,
      currentLevel: skill?.currentLevel ?? 0,
      bookMissing: skill?.bookMissing ?? false,
    };
  });
  return {
    ...reviewed,
    plan: { name: plan.name, goals: currentTrainingRequirements(goals, reviewed.sheet) },
    prerequisites: reviewed.requirements.filter(skill => (targetsByType.get(skill.typeID) ?? 0) < skill.level),
  };
}

async function reviewSkillTargets(
  quote: Awaited<ReturnType<typeof hullQuote>>,
  input: { characterID: number; typeID: number; level: number; policy: FundingPolicy; trainingWallet: TrainingWallet | null },
  options: ApiOptions,
  catalogue?: readonly CatalogueSkill[],
  corporationPlan?: { id: string; corporationID: number },
) {
  const { characterID, typeID, level, policy, trainingWallet } = input;
  const additions = trainingQueueAdditions(quote, quote.targets);
  const names = await readTrainingSkillNames(
    [...quote.requirements, ...quote.queue.entries],
    options,
    catalogue,
  );
  const nameOf = (id: number) => names.get(id) ?? `Skill ${id}`;
  const sheet: TrainingSheet = {
    characterID,
    skills: quote.skills,
    queue: namedTrainingQueue(pendingTrainingQueue(quote), names),
  };
  const requirements = currentTrainingRequirements(quote.requirements, sheet).map((skill) => ({
    ...skill,
    name: nameOf(skill.typeID),
  }));
  const books = requirements.filter((skill) => skill.bookMissing).map((skill) => ({
    typeID: skill.typeID,
    name: skill.name,
    priceISK: quote.pricesByType[skill.typeID] ?? null,
  }));
  const blockers: string[] = [];
  if (sheet.queue.entries.length + additions.length > sheet.queue.maxEntries)
    blockers.push("The skill queue has insufficient capacity.");
  if (books.length > 32) blockers.push("Training supports up to 32 skillbooks per review.");
  for (const book of books)
    if (book.priceISK === null) blockers.push(`No direct purchase quote for ${book.name}.`);
  const fundingEstimate = quote.unpriced.length
    ? undefined
    : trainingFundingEstimate(quote, policy, trainingWallet);
  const baseUrl = options.baseUrl ?? "";
  for (const [id, review] of skillReviews) {
    if (
      review.characterID === characterID &&
      review.token === options.token &&
      review.baseUrl === baseUrl &&
      Boolean(review.corporationPlan) === Boolean(corporationPlan)
    )
      skillReviews.delete(id);
  }
  let reviewID: string | null = null;
  if (
    additions.length &&
    !blockers.length &&
    fundingEstimate?.reason === null &&
    fundingEstimate.corporateISK !== null
  ) {
    if (!options.token) throw Error("Authenticated pilot account is required.");
    reviewID = nextLocalID();
    skillReviews.set(reviewID, {
      characterID,
      typeID,
      level,
      corporationPlan,
      token: options.token,
      baseUrl,
      identity: skillReviewKey(
        quote.corporationID, quote.targets, quote, cents(quote.totalISK), additions,
      ),
      totalISK: quote.totalISK,
      funding:
        fundingEstimate.corporateISK === 0 ? {} : trainingFundingSetup(quote, policy, trainingWallet),
      reviewedCorporateCents: cents(fundingEstimate.corporateISK),
      names,
    });
  }
  return {
    reviewID,
    target: { typeID, level, name: nameOf(typeID) },
    requirements,
    prerequisites: requirements.filter((skill) => skill.typeID !== typeID),
    books,
    totalISK: quote.unpriced.length ? undefined : String(quote.totalISK),
    fundingEstimate,
    additions: additions.map((entry) => ({ ...entry, name: nameOf(entry.typeID) })),
    blockers,
    sheet,
  };
}

export async function confirmIndependentTraining(id: string, options: ApiOptions) {
  const review = skillReviews.get(id);
  if (!review || review.token !== options.token || review.baseUrl !== (options.baseUrl ?? ""))
    throw Error("The training review is unavailable or already dispatched.");
  skillReviews.delete(id);
  const result = await trainingAdapterContext().runHosted(
    review.characterID,
    "training",
    {
      goalTypeID: review.typeID,
      maxSpendISK: review.totalISK,
      skillLevel: review.level,
      skillAction: "purchase-and-queue",
      skillReviewKey: review.identity,
      reviewedCorporateCents: review.reviewedCorporateCents,
      ...review.funding,
      ...(review.corporationPlan ? {
        corporationPlanID: review.corporationPlan.id, corporationID: review.corporationPlan.corporationID,
      } : {}),
    },
    options,
  );
  const readout = result.readout as { queueVerified?: boolean } | null;
  const sheet = trainingSheetFromProof(readout, review.characterID);
  if (
    result.status !== "stopped" ||
    result.phase !== "Training queued" ||
    readout?.queueVerified !== true ||
    !sheet
  )
    throw Error(result.why ?? "The training queue remains unverified. Refresh skills before trying again.");
  return { ...sheet, queue: namedTrainingQueue(sheet.queue, review.names) };
}

async function expandedGoals(types: number[], goals: SkillGoal[], options: ApiOptions) {
  const all = [...new Set([...types, ...goals.map((g) => g.typeID)])],
    required: Record<string, unknown> = {},
    api = trainingAdapterContext().authenticatedJson,
    requirementsRead = new Map<number, Record<number, number>>();
  for (let at = 0; at < all.length; at += 50) {
    const r = await readRequiredSkills(path => api(path, options), all.slice(at, at + 50), requirementsRead);
    if (r.available !== true) throw Error("Native prerequisites are unavailable.");
    Object.assign(required, r.required);
  }
  return trainingPlanTargets(types, required, goals);
}
async function planOutcome(
  quote: Pick<
    Awaited<ReturnType<typeof quoteTrainingTargets>>,
    | "requirements"
    | "totalISK"
    | "pricesByType"
    | "queue"
    | "skills"
    | "balanceISK"
    | "corporateWallet"
    | "characterAttributes"
    | "cloneGrade"
    | "corporationID"
  >,
  options: ApiOptions,
  policy: FundingPolicy,
  wallet?: TrainingWallet | null,
  preview = true,
  names?: ReadonlyMap<number, string>,
): Promise<TrainingGoalOutcome> {
  const labels = names ?? await readTrainingSkillNames(
    [...quote.requirements, ...quote.queue.entries], options,
  );
  const requirements = quote.requirements.map((row) => ({
    ...row,
    name: labels.get(row.typeID) ?? row.name,
  }));
  const api = trainingAdapterContext().authenticatedJson;
  const targets = requirements.map((r) => {
    const queuedLevel = Math.max(
      0,
      ...quote.queue.entries.filter((e: any) => e.typeID === r.typeID).map((e: any) => e.toLevel),
    );
    const head = quote.queue.entries[0];
    r.reviewState =
      r.currentLevel >= r.level
        ? "TRAINED"
        : queuedLevel >= r.level
          ? quote.queue.active && head?.typeID === r.typeID && head.toLevel >= r.level
            ? "TRAINING"
            : "ALREADY_QUEUED"
          : "MISSING";
    if (queuedLevel) r.queuedLevel = queuedLevel;
    const bookCost = quote.pricesByType[r.typeID];
    if (bookCost !== undefined) r.bookCostISK = bookCost;
    return { ...r, queuedLevel };
  });
  const uncovered = preview
    ? targets
        .filter((r) => r.level > Math.max(r.queuedLevel, r.currentLevel))
        .map((r) => r.typeID)
    : [];
  let metadata: Record<number, Record<number, number>> = {};
  if (uncovered.length)
    try {
      for (let at = 0; at < uncovered.length; at += 500) {
        const reply = await api("/api/types/dogma", options, {
          typeIDs: uncovered.slice(at, at + 500),
          attributeIDs: [275, 180, 181],
        });
        Object.assign(metadata, reply.attributes);
      }
    } catch {
      /* Per-skill missing native data is reported by the estimate. */
    }
  return {
    phase: "PREVIEW",
    requirements,
    requirementsUnavailable: false,
    totalISK: String(quote.totalISK),
    estimatedCost: true,
    queue: namedTrainingQueue(quote.queue, labels),
    fundingEstimate: trainingFundingEstimate(quote, policy, wallet),
    ...(preview
      ? estimateAdditionalTraining(
          targets,
          quote.skills,
          quote.cloneGrade,
          quote.characterAttributes ?? {},
          metadata,
        )
      : {}),
  };
}
async function readFittingDogma(ids: number[], options: ApiOptions): Promise<FittingDogma> {
  const api = trainingAdapterContext().authenticatedJson,
    result: FittingDogma = { types: {}, effects: {} };
  for (let at = 0; at < ids.length; at += 50) {
    const native = await api(
      `/api/client-data/dogma-types?typeIDs=${ids.slice(at, at + 50).join(",")}`,
      options,
    );
    if (native.available !== true || !native.types || !native.effects)
      throw Error("Effective fitting Dogma is unavailable.");
    Object.assign(result.types, native.types);
    Object.assign(result.effects, native.effects);
  }
  return result;
}
async function fittingDepthQuote(
  fit: any,
  prior: any,
  depth: PlanDepth | "MASTERY",
  excluded: number[],
  options: ApiOptions,
  policy: FundingPolicy,
  preview: boolean,
  wallet?: TrainingWallet | null,
) {
  if ((depth !== "MASTERY" && !FITTING_TIERS.includes(depth)) || !Array.isArray(fit.prerequisites))
    throw Error("Inspect the selected fitting requirements.");
  const hard: { typeID: number; toLevel: number }[] = fit.prerequisites;
  let recommendations: Recommendation[] = [],
    skillGoals: SkillGoal[] = [];
  if (depth === "MASTERY") {
    const native = await readFittingDogma([fit.goalTypeID], options),
      attributes = native.types[fit.goalTypeID]?.attributes;
    if (!attributes) throw Error("The selected hull support attributes are unavailable.");
    skillGoals = legacyMasteryGoals(hard, attributes);
  } else if (depth !== "FAST") {
    const items: FittingItem[] = fit.items;
    if (
      !Array.isArray(items) ||
      !items.length ||
      items.some((i) => !Array.isArray(i) || i.length !== 3 || !i.every(positive))
    )
      throw Error("The selected fitting equipment could not be verified.");
    const ids = [...new Set([fit.goalTypeID, ...items.filter((i) => i[1] !== 5).map((i) => i[0])])],
      native = await readFittingDogma(ids, options);
    if (
      ids.some(
        (id) =>
          !native.types[id] ||
          !Array.isArray(native.types[id]!.effects) ||
          !Array.isArray(native.types[id]!.requiredSkills) ||
          !Array.isArray(native.types[id]!.attributes),
      )
    )
      throw Error("The selected fitting contains equipment without effective Dogma metadata.");
    const hullSkills = haulingSkillCandidates(fit.goalTypeID, native).filter(
      (id) => !Object.hasOwn(native.types, id),
    );
    if (hullSkills.length) {
      const skillDogma = await readFittingDogma(hullSkills, options);
      Object.assign(native.types, skillDogma.types);
      Object.assign(native.effects, skillDogma.effects);
    }
    recommendations = recommendFittingSkills(fit.goalTypeID, items, hard, depth, native);
  }
  if (
    !Array.isArray(excluded) ||
    new Set(excluded).size !== excluded.length ||
    excluded.some((id) => !recommendations.some((r) => r.typeID === id))
  )
    throw Error("The optional fitting recommendations changed. Review the fitting again.");
  const ignored = new Set(excluded);
  if (depth !== "MASTERY")
    skillGoals = recommendations
      .filter((r) => !ignored.has(r.typeID))
      .map(({ typeID, level }) => ({ typeID, level }));
  const targets = skillGoals.length ? await expandedGoals([], skillGoals, options) : [];
  const quote = await quoteTrainingTargets(
    [...hard, ...targets],
    prior,
    options,
    depth !== "MASTERY",
    fit.bookPricesCents,
  );
  const names = await readTrainingSkillNames(
    [...quote.requirements, ...quote.queue.entries, ...(preview ? recommendations : [])],
    options,
  );
  const outcome = await planOutcome(quote, options, policy, wallet, preview, names);
  const floors = new Map<number, number>();
  for (const { typeID, toLevel } of hard)
    floors.set(typeID, Math.max(floors.get(typeID) ?? 0, toLevel));
  for (const row of outcome.requirements) row.mandatoryLevel = floors.get(row.typeID) ?? 0;
  if (quote.unpriced.length) {
    const books = outcome.requirements
      .filter((r) => quote.unpriced.includes(r.typeID))
      .map((r) => r.name);
    outcome.blockers = [
      `No direct purchase quote for ${books.join(", ")}. Remove optional goals requiring those books or inject them first.`,
    ];
    delete outcome.totalISK;
    delete outcome.fundingEstimate;
  }
  if (quote.missingCount > 32)
    (outcome.blockers ??= []).push(
      "The hosted purchase can cover 32 skillbooks in one reviewed plan. Remove optional goals or inject some books first.",
    );
  if (preview && recommendations.length) {
    const known = new Set(prior.skills.map((s: { typeID: number }) => s.typeID));
    const extraPrices = await directBookPrices(
      recommendations
        .filter((r) => !known.has(r.typeID) && quote.pricesByType[r.typeID] === undefined)
        .map((r) => r.typeID),
      options,
    );
    outcome.recommendations = recommendations.map((r) => ({
      ...r,
      name: names.get(r.typeID) ?? `Skill ${r.typeID}`,
      enabled: !ignored.has(r.typeID),
      bookNeeded: !known.has(r.typeID),
      bookCostISK: known.has(r.typeID)
        ? 0
        : (quote.pricesByType[r.typeID] ?? extraPrices[r.typeID] ?? null),
    }));
  }
  outcome.reviewKey = JSON.stringify([
    prior.characterID,
    fit.corporationID,
    fit.fittingID,
    fit.fingerprint,
    depth,
    skillGoals,
    policy,
    wallet,
    quote.totalISK,
    outcome.fundingEstimate,
    outcome.requirements.map((r) => [r.typeID, r.level]).sort((a, b) => a[0]! - b[0]!),
  ]);
  return { ...quote, skillGoals, outcome };
}
export async function reviewShipMastery(
  characterID: number,
  shipTypeID: number,
  level: number,
  options: ApiOptions,
  policy: FundingPolicy = "CHARACTER_WALLET_ONLY",
  wallet?: TrainingWallet | null,
) {
  const data = await trainingAdapterContext().authenticatedJson(
    `/api/client-data/ship-mastery?typeID=${shipTypeID}`,
    options,
  );
  if (data.available !== true)
    throw Error(data.reason ?? "Native Ship Mastery definitions are unavailable.");
  const profile = data.levels.find((r: any) => r.level === level);
  if (!profile || !Array.isArray(profile.skillGoals))
    throw Error("Select a native Mastery level I–V.");
  const prior = await inspect(characterID, options),
    targets = await expandedGoals([shipTypeID], profile.skillGoals, options),
    quote = await quoteTrainingTargets(targets, prior, options);
  return {
    characterID,
    shipTypeID,
    level,
    corporationID: prior.corporationID,
    source: data.source,
    definitionTypeID: data.definitionTypeID,
    certificates: profile.certificates,
    skillGoals: profile.skillGoals as SkillGoal[],
    totalISK: quote.totalISK,
    policy,
    wallet,
    outcome: await planOutcome(quote, options, policy, wallet),
  };
}
export async function applyShipMastery(
  review: Awaited<ReturnType<typeof reviewShipMastery>>,
  options: ApiOptions,
) {
  const data = await trainingAdapterContext().authenticatedJson(
      `/api/client-data/ship-mastery?typeID=${review.shipTypeID}`,
      options,
    ),
    profile = data.levels?.find((r: any) => r.level === review.level);
  if (
    data.available !== true ||
    JSON.stringify(profile?.skillGoals) !== JSON.stringify(review.skillGoals)
  )
    throw Error("The native Mastery definition changed. Review again.");
  const result = await trainingAdapterContext().runHosted(
    review.characterID,
    "training",
    {
      goalTypeID: review.shipTypeID,
      maxSpendISK: review.totalISK,
      skillGoals: review.skillGoals,
      ...trainingFundingSetup(review, review.policy, review.wallet),
    },
    options,
  );
  if (result.phase !== "Training queued" || (result.readout as any)?.queueVerified !== true)
    throw Error(result.why ?? "The native queue is not verified.");
  return verifiedTrainingOutcome(
    result.readout, review.outcome.requirements, review.totalISK, review.outcome.queue,
  );
}
