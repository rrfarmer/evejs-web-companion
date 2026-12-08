import { trainingTargets, trainingPlanTargets } from "../shared/trainingTargets.ts";
import { readRequiredSkills, readTypePrices } from "../shared/pilotTypeData.ts";
import { corporationPlanID, corporationPlanInspection, corporationPlanTargets, listCorporationPlans, readCorporationPlan } from "./corporationPlans.ts";
export { trainingTargets } from "../shared/trainingTargets.ts";
import { randomUUID } from "node:crypto";
import { fittingItems, fittingRow } from "../shared/savedFitting.ts";
import type { BackendRun, PluginRunContext } from "../../../web/src/plugin-api/backend.ts";
import { definiteSkillPurchaseRefusal, reconcile, preDispatchRefusal, queueSaveRefused } from "./reconcile.ts";
import { trainingDocument } from "./hr.ts";
import {
  cents,
  fields,
  scalar,
  prepareTrainingTransfer,
  readTrainingTransfer,
  inspectTrainingTransfer,
  sendTrainingTransfer,
  isTrainingFundingPolicy,
  resolveTrainingFundingPolicy,
  trainingTransferAmount,
  readTrainingPersonalBalance,
  type FundingPolicy,
  type TrainingTransfer,
  type TrainingTransferReceipt,
  type WalletCall,
} from "./funding.ts";
import type { JsonValue } from "../../../web/src/plugin-api/index.ts";
import { readTrainingReviewInputs } from "./reviewInputs.ts";
import {
  clearNativeQueue,
  clearQueueSetup,
  compactTrainingInspection,
  matchesSkillReview,
  nativeTrainingQueue,
  pendingTrainingQueue,
  skillSheetInspection,
  trainingQueueAdditions,
  trainingQueueMatches,
  trainingQueueProof,
  trainingQueueUnchanged,
  verifyReviewedAdditions,
} from "./queue.ts";

type Setup = {
  goalTypeID: number;
  maxSpendISK: number;
  corporateFunding?: boolean;
  fundingPolicy?: FundingPolicy;
  corporationID?: number;
  fittingID?: number;
  fingerprint?: string;
  skillLevel?: number;
  skillAction?: "purchase-only" | "queue-only" | "purchase-and-queue";
  skillReviewKey?: string;
  corporationPlanID?: string;
  reviewedCorporateCents?: number;
  skillGoals?: { typeID: number; level: number }[];
};
type Entry = {
  typeID: number;
  toLevel: number;
  startTimeMs?: number | null;
  endTimeMs?: number | null;
};
type Skill = { typeID: number; level: number; skillPoints?: number };
type Sheet = {
  characterID: number;
  skills: Skill[];
  queue: {
    active: boolean;
    entries: Entry[];
    maxEntries: number;
    endTimeMs?: number | null;
    reckonedEndMs?: number | null;
  };
};
const positive = (n: unknown): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n > 0;
const object = (x: unknown): x is Record<string, any> =>
  !!x && typeof x === "object" && !Array.isArray(x);
const signature = (q: readonly Entry[]) => JSON.stringify(q.map((x) => [x.typeID, x.toLevel]));

export function trainingSetup(input: unknown): Setup | null {
  if (
    !object(input) ||
    Object.keys(input).some(
      (k) =>
        ![
          "goalTypeID",
          "maxSpendISK",
          "corporateFunding",
          "fundingPolicy",
          "corporationID",
          "fittingID",
          "fingerprint",
          "skillLevel",
          "skillAction",
          "skillReviewKey",
          "corporationPlanID",
          "reviewedCorporateCents",
          "skillGoals",
        ].includes(k),
    ) ||
    !positive(input.goalTypeID) ||
    typeof input.maxSpendISK !== "number" ||
    !Number.isFinite(input.maxSpendISK) ||
    input.maxSpendISK < 0 ||
    input.maxSpendISK > 1_000_000_000
  )
    return null;
  if (input.corporateFunding !== undefined && typeof input.corporateFunding !== "boolean")
    return null;
  if (
    input.fundingPolicy !== undefined &&
    (!isTrainingFundingPolicy(input.fundingPolicy) || input.corporateFunding !== undefined)
  )
    return null;
  const usesCorporation =
    resolveTrainingFundingPolicy(input.fundingPolicy, input.corporateFunding) !==
    "CHARACTER_WALLET_ONLY";
  if (
    input.skillGoals !== undefined &&
    (!Array.isArray(input.skillGoals) ||
      input.skillGoals.length > 128 ||
      input.skillGoals.some(
        (g) =>
          !object(g) ||
          Object.keys(g).sort().join(",") !== "level,typeID" ||
          !positive(g.typeID) ||
          !positive(g.level) ||
          g.level > 5,
      ) ||
      new Set(input.skillGoals.map((g) => g.typeID)).size !== input.skillGoals.length)
  )
    return null;
  const independent = input.skillLevel !== undefined || input.skillAction !== undefined;
  if (
    independent &&
    (!positive(input.skillLevel) ||
      input.skillLevel > 5 ||
      !["purchase-only", "queue-only", "purchase-and-queue"].includes(input.skillAction) ||
      input.fittingID !== undefined ||
      input.fingerprint !== undefined ||
      (input.skillAction === "queue-only" && usesCorporation))
  )
    return null;
  if (
    input.skillReviewKey !== undefined &&
    (!independent ||
      typeof input.skillReviewKey !== "string" ||
      !input.skillReviewKey.length ||
      input.skillReviewKey.length > 16 * 1024)
  )
    return null;
  const fitting = input.fittingID !== undefined || input.fingerprint !== undefined;
  if (input.corporationPlanID !== undefined && (
    !corporationPlanID(input.corporationPlanID) || !positive(input.corporationID) ||
    input.skillAction !== "purchase-and-queue" || fitting || input.skillGoals !== undefined
  )) return null;
  if ((usesCorporation || fitting) && !positive(input.corporationID)) return null;
  if (
    fitting &&
    (!positive(input.fittingID) ||
      typeof input.fingerprint !== "string" ||
      !/^[a-f0-9]{64}$/.test(input.fingerprint))
  )
    return null;
  try {
    const spendingLimit = cents(input.maxSpendISK);
    if (input.skillAction === "purchase-and-queue") {
      if (
        input.skillReviewKey === undefined ||
        input.skillGoals !== undefined ||
        !Number.isSafeInteger(input.reviewedCorporateCents) ||
        input.reviewedCorporateCents < 0 ||
        input.reviewedCorporateCents > spendingLimit ||
        (!usesCorporation && input.reviewedCorporateCents !== 0)
      )
        return null;
    } else if (input.reviewedCorporateCents !== undefined) {
      return null;
    }
  } catch {
    return null;
  }
  return {
    goalTypeID: input.goalTypeID,
    maxSpendISK: input.maxSpendISK,
    ...(input.corporateFunding === true ? { corporateFunding: true } : {}),
    ...(input.fundingPolicy === undefined ? {} : { fundingPolicy: input.fundingPolicy }),
    ...(positive(input.corporationID) ? { corporationID: input.corporationID } : {}),
    ...(input.corporationPlanID === undefined ? {} : { corporationPlanID: input.corporationPlanID }),
    ...(fitting ? { fittingID: input.fittingID, fingerprint: input.fingerprint } : {}),
    ...(independent
      ? {
          skillLevel: input.skillLevel,
          skillAction: input.skillAction,
          ...(input.skillReviewKey === undefined ? {} : { skillReviewKey: input.skillReviewKey }),
          ...(input.reviewedCorporateCents === undefined
            ? {}
            : { reviewedCorporateCents: input.reviewedCorporateCents }),
        }
      : {}),
    ...(input.skillGoals
      ? { skillGoals: input.skillGoals.map((g: any) => ({ typeID: g.typeID, level: g.level })) }
      : {}),
  };
}

function fittingTypeIDs(hull: number, items: readonly [number, number, number][]): number[] {
  return [
    ...new Set([
      hull,
      ...items
        .filter(
          ([, flag]) =>
            flag === 87 ||
            (
              [
                [11, 34],
                [92, 99],
                [125, 132],
                [164, 171],
              ] as [number, number][]
            ).some(([lo, hi]) => flag >= lo && flag <= hi),
        )
        .map(([id]) => id),
    ]),
  ];
}

export function fitTypes(value: any, setup: Setup): number[] {
  return fittingTypeIDs(setup.goalTypeID, fittingItems(value, setup));
}

type FitChoice = {
  corporationID: number;
  fittingID: number;
  name: string;
  goalTypeID: number;
  fingerprint: string;
  estimatedCostISK: number | null;
  issue: string | null;
  bookPricesCents?: Record<number, number>;
  prerequisites?: Entry[];
  items?: [number, number, number][];
};
/** Client required-skills table supplies the complete recursive dependency graph. */

function sheetOf(value: unknown, characterID: number): Sheet {
  if (
    !object(value) ||
    value.characterID !== characterID ||
    !Array.isArray(value.skills) ||
    !object(value.queue) ||
    typeof value.queue.active !== "boolean" ||
    !Array.isArray(value.queue.entries) ||
    !positive(value.queue.maxEntries)
  )
    throw Error("The held pilot's skill sheet is unreadable.");
  const skills: Skill[] = value.skills.map((s: any) => {
    if (!positive(s.typeID) || !Number.isInteger(s.level) || s.level < 0 || s.level > 5)
      throw Error("Skill levels are unreadable.");
    return {
      typeID: s.typeID,
      level: s.level,
      ...(typeof s.skillPoints === "number" && Number.isFinite(s.skillPoints) && s.skillPoints >= 0
        ? { skillPoints: s.skillPoints }
        : {}),
    };
  });
  if (new Set(skills.map((s) => s.typeID)).size !== skills.length)
    throw Error("Duplicate skills are unreadable.");
  const entries: Entry[] = value.queue.entries.map((e: any) => {
    if (!positive(e.typeID) || !positive(e.toLevel) || e.toLevel > 5)
      throw Error("The skill queue is unreadable.");
    const time = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
    return {
      typeID: e.typeID,
      toLevel: e.toLevel,
      startTimeMs: time(e.startTimeMs),
      endTimeMs: time(e.endTimeMs),
    };
  });
  const time = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
  return {
    characterID,
    skills,
    queue: {
      active: value.queue.active,
      entries,
      maxEntries: value.queue.maxEntries,
      endTimeMs: time(value.queue.endTimeMs),
      reckonedEndMs: time(value.queue.reckonedEndMs),
    },
  };
}

type FundingDocument = ReturnType<typeof trainingDocument>;
type FundingAttempt = {
  books: number[];
  total: number;
  policy: FundingPolicy;
  transfer: TrainingTransfer;
  // null is an unsent intent. Older documents lack this field and may have been sent.
  dispatchStartedAt?: number | null;
  receipt?: TrainingTransferReceipt;
};
function readFundingAttempt(doc: FundingDocument): FundingAttempt | null {
  const value = doc.read();
  if (value === null) return null;
  if (
    !object(value) ||
    !Array.isArray(value.books) ||
    !value.books.length ||
    !value.books.every(positive) ||
    !positive(value.total) ||
    !isTrainingFundingPolicy(value.policy) ||
    value.policy === "CHARACTER_WALLET_ONLY" ||
    !object(value.transfer) ||
    !positive(value.transfer.corporationID) ||
    !positive(value.transfer.shortfall) ||
    !Number.isSafeInteger(value.transfer.balance) ||
    value.transfer.balance < 0 ||
    typeof value.transfer.reason !== "string" ||
    !value.transfer.reason.startsWith("UOC Training ") ||
    (value.dispatchStartedAt != null &&
      (!positive(value.dispatchStartedAt) ||
        !Number.isFinite(new Date(value.dispatchStartedAt).getTime()))) ||
    (value.transfer.journalBefore !== undefined &&
      (!object(value.transfer.journalBefore) ||
        ![value.transfer.journalBefore.personal, value.transfer.journalBefore.corporate].every(
          (id) => id === null || positive(id),
        ))) ||
    (value.receipt !== undefined &&
      (!object(value.receipt) ||
        value.dispatchStartedAt === null ||
        !positive(value.receipt.personalTransactionID) ||
        !positive(value.receipt.corporateTransactionID) ||
        value.receipt.shortfall !== value.transfer.shortfall ||
        value.receipt.corporationID !== value.transfer.corporationID))
  )
    throw Error("The original training funding reference could not be read.");
  return value as FundingAttempt;
}

function updateFunding(
  doc: FundingDocument,
  prior: FundingAttempt | null,
  next: FundingAttempt | null,
) {
  // The plugin backend owns this synchronous SQLite document. A stale read must not clear a newer attempt.
  if (JSON.stringify(doc.read()) !== JSON.stringify(prior))
    throw Error("The funding attempt changed. Check it again.");
  doc.write(next);
}

function fundingCheck(input: unknown): { verifyFunding: true; confirmedAbsent?: string } | null {
  if (
    !object(input) ||
    input.verifyFunding !== true ||
    Object.keys(input).some((key) => key !== "verifyFunding" && key !== "confirmedAbsent") ||
    (input.confirmedAbsent !== undefined &&
      (typeof input.confirmedAbsent !== "string" ||
        !/^UOC Training [\da-f-]{36}$/i.test(input.confirmedAbsent)))
  )
    return null;
  return {
    verifyFunding: true,
    ...(input.confirmedAbsent ? { confirmedAbsent: input.confirmedAbsent } : {}),
  };
}

function fundingNotApplied(status: number, data: any) {
  if (data?.ok !== false) return false;
  if (status === 401) return data.error === "AUTH_REQUIRED" || data.error === "ACCOUNT_NOT_FOUND";
  if (status === 403) return data.error === "ACCOUNT_BANNED";
  if (status !== 409) return false;
  // These guards precede GiveCashFromCorpAccount. A generic retired tasklet can also be reported after dispatch.
  if (data.error === "SESSION_REQUEST_RETIRED")
    return data.message === "This cash transfer belongs to the pilot's previous corporation.";
  if (
    [
      "NO_LIVE_SESSION",
      "CHARACTER_IN_USE",
      "HOSTED_GENERATION_CHANGED",
      "PILOT_RELEASE_UNVERIFIED",
    ].includes(data.error)
  )
    return true;
  if (data.error !== "CALL_REFUSED") return false;
  return (
    data.message === "Corporation cash transfers require the game port." ||
    ["NotEnoughMoney", "CrpAccessDenied"].includes(data.refusal?.key ?? data.message)
  );
}

const checkFundingHint = "Open Skills and training queue and choose Check pending funding.";

async function verifyFunding(
  doc: FundingDocument,
  characterID: number,
  call: WalletCall,
  readSheet: () => Promise<Sheet>,
  confirmedAbsent?: string,
) {
  const prior = readFundingAttempt(doc);
  if (confirmedAbsent && prior?.transfer.reason !== confirmedAbsent)
    throw Error("The funding reference changed. Check the pending transfer again.");
  if (!prior) return { message: "This pilot has no pending Training transfer." };
  const { transfer } = prior;
  if (prior.dispatchStartedAt === null) {
    updateFunding(doc, prior, null);
    return { message: "The transfer command was never issued. You can review the purchase again." };
  }
  const currentCorp = async () => {
    if (
      Number(scalar(fields(await call("corpRegistry", "GetCorporation")).corporationID)) !==
      transfer.corporationID
    )
      throw Error(
        "The pilot is outside the funding corporation. Its Master Wallet cannot be verified.",
      );
  };
  await currentCorp();
  const evidence = prior.receipt
    ? ({ status: "matched", receipt: prior.receipt } as const)
    : await inspectTrainingTransfer(call, characterID, transfer);
  await currentCorp();
  if (evidence.status === "matched") {
    const sheet = await readSheet();
    const learned = prior.books.every((id) => sheet.skills.some((skill) => skill.typeID === id));
    updateFunding(doc, prior, learned ? null : { ...prior, receipt: evidence.receipt });
    return {
      message: learned
        ? "The transfer and the skillbooks are confirmed. The purchase is complete."
        : "Both wallets confirm the transfer. Resume the original purchase to use that funding.",
    };
  }
  const description = `${transfer.reason} · ${transfer.shortfall / 100} ISK from corporation ${transfer.corporationID}, Division 1, to pilot ${characterID}`;
  if (evidence.status === "conflict")
    throw Error(
      `${description}. The wallet entries are incomplete or disagree. The funding attempt remains open.`,
    );
  if (evidence.status === "incomplete")
    throw Error(
      `${description}. A journal no longer includes its pre-transfer entry. The visible history cannot establish absence.`,
    );
  if (confirmedAbsent) {
    updateFunding(doc, prior, null);
    return { message: "The verified absent transfer was released. Review the purchase again." };
  }
  return {
    reference: transfer.reason,
    message:
      `${description}. Neither visible journal shows that reference.` +
      (prior.dispatchStartedAt
        ? " The transfer was attempted at " + new Date(prior.dispatchStartedAt).toISOString() + "."
        : " This older record has no dispatch time. Check the original request and its full wallet history."),
  };
}
/** Train the selected pilot using the current skill sheet and wallet. */
export function createTrainingRun(
  options: {
    reconcileDelayMs?: number;
    fundingDocument?: (characterID: number) => ReturnType<typeof trainingDocument>;
  } = {},
): BackendRun {
  return {
    check(input) {
      const verification = fundingCheck(input);
      if (verification)
        return {
          ok: true,
          setup: verification,
          name: "Check Training funding",
          policy: {
            riskClasses: verification.confirmedAbsent ? ["financial"] : [],
            restartSafe: false,
          },
        };
      const clear = clearQueueSetup(input);
      if (clear)
        return {
          ok: true,
          setup: clear,
          name: "Clear skill queue",
          policy: { riskClasses: [], restartSafe: false },
        };
      const setup = trainingSetup(input);
      return setup
        ? {
            ok: true,
            setup: setup as unknown as JsonValue,
            name: "Ship training",
            policy: { riskClasses: ["financial"], restartSafe: false },
          }
        : {
            ok: false,
            refusal: "Choose a training goal and a spending limit up to one billion ISK.",
          };
    },
    async start(run: PluginRunContext) {
      const setup = trainingSetup(run.setup);
      const clear = clearQueueSetup(run.setup);
      const verification = fundingCheck(run.setup);
      if (
        (!setup && !clear && !verification) ||
        run.resumed ||
        !positive(run.characterID) ||
        run.held.characterID !== run.characterID
      )
        throw Error("Training ownership or setup is invalid.");
      if (clear) {
        const native = async (write = false) => {
          const response = await run.fetch(
            new URL(write ? "/api/bridge/skills/queue" : "/api/bridge/skills", run.baseUrl),
            write
              ? {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ entries: [] }),
                }
              : undefined,
          );
          const body = await response.json();
          if (!response.ok || body?.ok === false)
            throw Error(body?.message || body?.error || "Native skill queue is unavailable.");
          return sheetOf(body.skills, run.characterID);
        };
        const work = clearNativeQueue(
          clear.clearQueue,
          () => native(),
          () => native(true),
        )
          .then((sheet) => {
            run.report({
              status: "stopped",
              phase: "Training queue cleared",
              readout: trainingQueueProof(sheet) as unknown as JsonValue,
            });
          })
          .catch((error) =>
            run.report({
              status: "error",
              phase: "Training queue clear failed",
              why: error.message,
            }),
          );
        return {
          async stop() {
            await work;
          },
        };
      }
      let active = true,
        phase = "Checking skills";
      let transferReceipt: Awaited<ReturnType<typeof readTrainingTransfer>> = null;
      let totalCents: number | undefined;
      const current = () => {
        if (!active) throw Error("Training ownership ended.");
      };
      const fetchJSON = async (route: string, body?: unknown, fundingWrite = false) => {
        current();
        const response = await run.fetch(
          `${run.baseUrl}${route}`,
          body === undefined
            ? undefined
            : {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify(body),
              },
        );
        const data = (await response.json()) as any;
        if (!response.ok || data?.ok === false) {
          const error = Object.assign(
            Error(data?.message || data?.error || `Read failed (${response.status}).`),
            { status: response.status, code: data?.error, refusal: data?.refusal },
          );
          if (preDispatchRefusal(response.status, data))
            Object.assign(error, { preDispatch: true });
          if (fundingWrite && fundingNotApplied(response.status, data))
            Object.assign(error, { fundingRefused: true });
          throw error;
        }
        current();
        return data;
      };
      const call = async (
        service: string,
        method: string,
        args: unknown[] = [],
        kwargs: unknown = null,
        write = false,
        of?: number,
      ) =>
        (
          await fetchJSON(
            "/api/bridge/call",
            {
              service,
              method,
              args,
              kwargs,
              pilot: true,
              ...(write ? { confirm: true } : {}),
              ...(of ? { of } : {}),
            },
            service === "account" && method === "GiveCashFromCorpAccount",
          )
        ).result;
      const readSheet = async () =>
        sheetOf((await fetchJSON("/api/bridge/skills")).skills, run.characterID);
      const fundingDoc = () =>
        options.fundingDocument?.(run.characterID) ??
        trainingDocument("funding:" + run.characterID);
      if (verification) {
        const work = verifyFunding(
          fundingDoc(),
          run.characterID,
          call,
          readSheet,
          verification.confirmedAbsent,
        )
          .then((result) =>
            run.report({
              status: "stopped",
              phase: "Funding checked",
              why: result.message,
              readout: result.reference ? { reference: result.reference } : {},
            }),
          )
          .catch((error) => {
            if (active)
              run.report({ status: "error", phase: "Funding check failed", why: error.message });
          });
        return {
          async stop() {
            active = false;
            await work;
          },
        };
      }
      if (!setup) throw Error("Training setup is invalid.");
      const fundingPolicy = resolveTrainingFundingPolicy(
        setup.fundingPolicy,
        setup.corporateFunding,
      );
      const corporateOnly = fundingPolicy === "CORPORATION_WALLET_ONLY";
      const readFit = async () => {
        const before = fields(await call("corpRegistry", "GetCorporation"));
        if (Number(scalar(before.corporationID)) !== setup.corporationID)
          throw Error("The pilot's corporation changed; review the fitting again.");
        const types = fitTypes(
          await call("corpFittingMgr", "GetFittings", [setup.corporationID]),
          setup,
        );
        const after = fields(await call("corpRegistry", "GetCorporation"));
        if (Number(scalar(after.corporationID)) !== setup.corporationID)
          throw Error("The pilot's corporation changed; review the fitting again.");
        return types;
      };
      const verifyFit = async () => {
        if (setup.fittingID) await readFit();
      };
      const readTargets = async () => {
        if (setup.corporationPlanID) {
          const plan = await readCorporationPlan(fetchJSON, setup.corporationPlanID);
          const first = plan.goals[0];
          if (first?.typeID !== setup.goalTypeID || first.level !== setup.skillLevel)
            throw Error("The corporation skill plan changed; review again.");
          return corporationPlanTargets(fetchJSON, plan);
        }
        const fit = setup.fittingID ? await readFit() : [setup.goalTypeID];
        if (fit.length > 50)
          throw Error("The selected fitting exceeds the supported review size.");
        const types = await readTypePrices(fetchJSON, fit);
        if (
          types.available !== true ||
          types.categoryID?.[setup.goalTypeID] !== (setup.skillAction ? 16 : 6) ||
          types.published?.[setup.goalTypeID] !== true
        )
          throw Error("The selected goal type is unavailable or unpublished.");
        let goalTypes = [setup.goalTypeID];
        if (setup.fittingID) {
          if (!object(types.categoryID))
            throw Error("Fitting type categories are unavailable.");
          if (fit.some((id) => !positive(types.categoryID[id])))
            throw Error("Fitting type categories are incomplete.");
          goalTypes = fit.filter(
            (id) => id === setup.goalTypeID || [7, 18, 32].includes(types.categoryID[id]),
          );
        }
        const all = [...new Set([...goalTypes, ...(setup.skillGoals ?? []).map((g) => g.typeID)])],
          required: Record<string, unknown> = {},
          requirementsRead = new Map<number, Record<number, number>>();
        for (let at = 0; at < all.length; at += 50) {
          const ids = all.slice(at, at + 50),
            req = await readRequiredSkills(fetchJSON, ids, requirementsRead);
          if (req.available !== true) throw Error("Required skill data is unavailable.");
          Object.assign(required, req.required);
        }
        if (setup.skillGoals?.length)
          for (let at = 0; at < setup.skillGoals.length; at += 50) {
            const ids = setup.skillGoals.slice(at, at + 50).map((g) => g.typeID),
              meta = await readTypePrices(fetchJSON, ids);
            if (meta.available !== true || ids.some((id) => meta.categoryID?.[id] !== 16))
              throw Error("Reviewed skill-goal types are unavailable.");
          }
        const targets = trainingPlanTargets(goalTypes, required, setup.skillGoals);
        if (setup.skillAction)
          for (let n = 1; n <= setup.skillLevel!; n++)
            targets.push({ typeID: setup.goalTypeID, toLevel: n });
        return targets;
      };
      const work = async () => {
        const targets = await readTargets();
        let sheet = await readSheet();
        const known = new Map(sheet.skills.map((s) => [s.typeID, s.level]));
        const missing = [
          ...new Set(targets.filter((t) => !known.has(t.typeID)).map((t) => t.typeID)),
        ];
        if (missing.length > 32)
          throw Error("The skill purchase exceeds the supported review size.");
        if (missing.length && setup.skillAction === "queue-only")
          throw Error("SKILLBOOK_REQUIRED: Purchase the missing skillbooks before queueing.");
        let total = 0;
        if (missing.length) {
          const [prices, lists] = await Promise.all([
            readTypePrices(fetchJSON, missing),
            fetchJSON(`/api/types/type-lists?typeIDs=${missing.join(",")}&listIDs=93`),
          ]);
          if (
            prices.available !== true ||
            !object(prices.basePrice) ||
            !object(prices.published) ||
            !object(lists.lists)
          )
            throw Error("Skill price or sale eligibility is unavailable.");
          for (const id of missing) {
            const base = prices.basePrice[id];
            if (
              !(typeof base === "number" && base > 0) ||
              prices.published[id] !== true ||
              !Array.isArray(lists.lists[id]) ||
              !lists.lists[id].includes(93)
            )
              throw Error("A required skill is not available for direct purchase.");
            total += cents(base * 1.3);
          }
          if (!Number.isSafeInteger(total) || total > cents(setup.maxSpendISK))
            throw Error("Required books exceed the reviewed spending limit.");
        }
        const reviewedQueue = pendingTrainingQueue(sheet);
        const reviewedAdditions =
          setup.skillAction === "purchase-and-queue" ? trainingQueueAdditions(sheet, targets) : undefined;
        if (setup.skillReviewKey) {
          const corporationID = Number(
            scalar(fields(await call("corpRegistry", "GetCorporation")).corporationID),
          );
          if (
            !positive(corporationID) ||
            (setup.corporationPlanID && corporationID !== setup.corporationID) ||
            !matchesSkillReview(setup.skillReviewKey, corporationID, targets, sheet, total, reviewedAdditions)
          )
            throw Error("The skill sheet, queue or quote changed; review again.");
        }
        if (
          reviewedAdditions &&
          reviewedQueue.entries.length + reviewedAdditions.length > reviewedQueue.maxEntries
        )
          throw Error("The skill queue has insufficient capacity.");
        if (missing.length) {
          let startingBalance = await readTrainingPersonalBalance(call);
          let balance = startingBalance;
          const funds = fundingPolicy === "CHARACTER_WALLET_ONLY" ? null : fundingDoc();
          let prior = funds && readFundingAttempt(funds);
          if (funds && prior?.dispatchStartedAt === null) {
            updateFunding(funds, prior, null);
            prior = null;
          }
          if (funds && prior && prior.books.every((id) => known.has(id))) {
            const earlier = prior.transfer;
            if (!prior.receipt)
              await reconcile(
                () => readTrainingTransfer(call, run.characterID, earlier),
                current,
                "The earlier corporation transfer could not be verified. " + checkFundingHint,
                options.reconcileDelayMs,
              );
            updateFunding(funds, prior, null);
            prior = null;
          }
          const books = [...missing].sort((a, b) => a - b);
          if (
            prior &&
            (prior.transfer.corporationID !== setup.corporationID ||
              prior.policy !== fundingPolicy ||
              prior.total !== total ||
              JSON.stringify(prior.books) !== JSON.stringify(books))
          )
            throw Error(
              "An earlier corporation transfer is still assigned to another skillbook purchase. " +
                checkFundingHint,
            );
          if (prior) startingBalance = prior.transfer.balance;
          const amount = trainingTransferAmount(fundingPolicy, total, startingBalance);
          if (setup.reviewedCorporateCents !== undefined && setup.reviewedCorporateCents !== amount)
            throw Error(
              "The personal and corporate funding amounts changed. Review training again." +
                (prior ? " " + checkFundingHint : ""),
            );
          if (funds && (prior || amount > 0)) {
            if (!setup.corporationID)
              throw Error("The training corporation Master Wallet is not configured.");
            const transfer =
              prior?.transfer ??
              (await prepareTrainingTransfer(
                call,
                run.characterID,
                setup.corporationID,
                startingBalance,
                amount,
                `UOC Training ${randomUUID()}`,
              ));
            if (transfer.shortfall !== amount)
              throw Error(
                "The original training funding amount differs from the current purchase.",
              );
            phase = "Funding skillbooks";
            if (!prior) {
              prior = { books, total, policy: fundingPolicy, transfer, dispatchStartedAt: null };
              updateFunding(funds, null, prior);
              await verifyFit();
              if (
                (corporateOnly || setup.reviewedCorporateCents !== undefined) &&
                (await readTrainingPersonalBalance(call)) !== startingBalance
              )
                throw Error(
                  "The trainee's wallet changed before corporate funding. Review the skillbooks again.",
                );
              current();
              const sending = { ...prior, dispatchStartedAt: Date.now() };
              updateFunding(funds, prior, sending);
              prior = sending;
              try {
                await sendTrainingTransfer(call, run.characterID, transfer);
              } catch (error) {
                if ((error as any)?.preDispatch || (error as any)?.fundingRefused) {
                  updateFunding(funds, prior, null);
                  throw error;
                }
              }
            }
            transferReceipt =
              prior.receipt ??
              (await reconcile(
                () => readTrainingTransfer(call, run.characterID, transfer),
                current,
                "The current corporation transfer could not be verified. " + checkFundingHint,
                options.reconcileDelayMs,
              ));
            if (!prior.receipt) {
              const verified = { ...prior, receipt: transferReceipt };
              updateFunding(funds, prior, verified);
              prior = verified;
            }
            if (!corporateOnly) balance = await readTrainingPersonalBalance(call);
          }
          if (!corporateOnly && balance < total)
            throw Error(
              "INSUFFICIENT_PERSONAL_FUNDS: The trainee's personal wallet cannot cover the skillbooks.",
            );
          await verifyFit();
          if (corporateOnly) {
            // EveJS debits the trainee. Their original funds and the verified transfer must both still be present.
            balance = await readTrainingPersonalBalance(call);
            if (balance !== startingBalance + total)
              throw Error(
                "The verified corporate funding no longer covers the purchase. The skillbooks were not purchased.",
              );
          }
          phase = "Purchasing skillbooks";
          try {
            await call("skillHandler", "PurchaseSkills", [missing], null, true);
          } catch (error) {
            const refusal = definiteSkillPurchaseRefusal(error);
            if (refusal) throw refusal;
          }
          sheet = await reconcile(
            async () => {
              const after = await readSheet();
              return missing.every((id) => after.skills.some((s) => s.typeID === id))
                ? after
                : null;
            },
            current,
            "The purchased skillbooks are not visible in the current skill sheet.",
            options.reconcileDelayMs,
          );
          const afterBalance = await readTrainingPersonalBalance(call).catch(() => null);
          if (corporateOnly && afterBalance !== startingBalance)
            throw Error(
              "The skillbooks are present, but the corporate payment does not reconcile with the trainee's original wallet balance.",
            );
          if (afterBalance !== null && balance - afterBalance === total) totalCents = total;
          if (funds && prior && transferReceipt) updateFunding(funds, prior, null);
        }
        if (setup.skillAction === "purchase-only") {
          run.report({
            status: "stopped",
            phase: "Skillbooks verified",
            why: "Skillbooks are present in the held pilot's skill sheet.",
            readout: {
              goalTypeID: setup.goalTypeID,
              purchaseVerified: true,
              purchased: missing,
              transferReceipt,
              totalCents: totalCents ?? null,
              ...trainingQueueProof(sheet),
            } as unknown as JsonValue,
          });
          return;
        }
        const additions = reviewedAdditions && !missing.length
          ? reviewedAdditions
          : trainingQueueAdditions(sheet, targets);
        if (reviewedAdditions && missing.length) {
          if (!trainingQueueMatches(reviewedQueue.entries, sheet))
            throw Error("The queue or skills changed during training. Review the current plan.");
          verifyReviewedAdditions(additions, reviewedAdditions);
        }
        const pending = pendingTrainingQueue(sheet);
        if (pending.entries.length + additions.length > pending.maxEntries)
          throw Error("The skill queue has insufficient capacity.");
        let verifiedSheet = sheet;
        if (additions.length) {
          const last = await readSheet();
          const lastQueue = pendingTrainingQueue(last);
          if (!trainingQueueUnchanged(sheet, last))
            throw Error("The queue or skills changed before submission.");
          const currentAdditions = trainingQueueAdditions(last, targets);
          verifyReviewedAdditions(currentAdditions, additions);
          const merged = [...lastQueue.entries, ...currentAdditions];
          if (merged.length > lastQueue.maxEntries)
            throw Error("The skill queue has insufficient capacity.");
          await verifyFit();
          const activate = lastQueue.entries.length ? lastQueue.active : true;
          phase = "Submitting skill queue";
          try {
            await call(
              "skillHandler",
              "SaveNewQueue",
              [nativeTrainingQueue(merged)],
              { activate },
              true,
            );
          } catch (error) {
            if (queueSaveRefused(error)) throw error; /* no replay */
          }
          verifiedSheet = await reconcile(
            async () => {
              const after = await readSheet();
              return trainingQueueMatches(merged, after, activate) ? after : null;
            },
            current,
            "The submitted skill queue is not verified.",
            options.reconcileDelayMs,
          );
        }
        run.report({
          status: "stopped",
          phase: "Training queued",
          why: "The required skill queue was verified; training may still be in progress.",
          readout: {
            goalTypeID: setup.goalTypeID,
            queueVerified: true,
            ...trainingQueueProof({ ...verifiedSheet, queue: pendingTrainingQueue(verifiedSheet) }),
            transferReceipt,
            totalCents: totalCents ?? null,
          } as unknown as JsonValue,
        });
      };
      const running = work().catch((error) => {
        if (!active) return;
        const funded =
          corporateOnly && transferReceipt
            ? " Verified corporation transfer: " + transferReceipt.shortfall / 100 + " ISK."
            : "";
        run.report({ status: "error", phase, why: String(error?.message || error) + funded });
      });
      return {
        async stop() {
          active = false;
          await running;
        },
      };
    },
  };
}

export const trainingRun = createTrainingRun();

/** A temporary, read-only inspection of the selected pilot's own corporation and fitting library. */
export const trainingInspectRun: BackendRun = {
  check(input) {
    const exact =
      object(input) &&
      Object.keys(input).sort().join(",") === "corporationID,fingerprint,fittingID,goalTypeID"
        ? trainingSetup({ ...input, maxSpendISK: 0 })
        : null;
    const sheetOnly = skillSheetInspection(input);
    const plans = corporationPlanInspection(input);
    return exact || sheetOnly || plans || (object(input) && Object.keys(input).length === 0)
      ? {
          ok: true,
          setup: exact || sheetOnly || plans ? (input as JsonValue) : {},
          name: "Inspect training",
          policy: { riskClasses: [], restartSafe: false },
        }
      : { ok: false, refusal: "Choose the exact corporation fitting or inspect the skill sheet." };
  },
  async start(run) {
    if (run.resumed || !positive(run.characterID) || run.held.characterID !== run.characterID)
      throw Error("Inspection pilot identity is unavailable.");
    let active = true;
    const json = async (route: string, body?: unknown) => {
      if (!active) throw Error("Inspection stopped.");
      const res = await run.fetch(
        `${run.baseUrl}${route}`,
        body === undefined
          ? undefined
          : {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(body),
            },
      );
      const data = (await res.json()) as any;
      if (!active) throw Error("Inspection stopped.");
      if (!res.ok || data?.ok === false)
        throw Error(data?.message || data?.error || "Inspection read failed.");
      return data;
    };
    const ask = async (service: string, method: string, args: unknown[] = []) =>
      (await json("/api/bridge/call", { service, method, args, kwargs: null, pilot: true })).result;
    const work = async () => {
      const sheetOnly = skillSheetInspection(run.setup);
      if (sheetOnly) {
        const [native, corporation, cash] = await Promise.all([
          json("/api/bridge/skills"),
          sheetOnly.skillReview ? ask("corpRegistry", "GetCorporation") : null,
          sheetOnly.skillReview === "purchase" ? ask("account", "GetCashBalance", [0]) : null,
        ]);
        const sheet = sheetOf(native.skills, run.characterID);
        const corporationID = sheetOnly.skillReview
          ? Number(scalar(fields(corporation).corporationID))
          : null;
        const balance = scalar(cash);
        const readout = {
          ...trainingQueueProof(sheet),
          ...(sheetOnly.skillReview ? { corporationID } : {}),
          ...(sheetOnly.skillReview === "purchase"
            ? {
                balanceISK:
                  typeof balance === "number" && balance >= 0 ? cents(balance) / 100 : null,
              }
            : {}),
        };
        run.report({
          status: "stopped",
          phase: "Training skills read",
          readout: readout as unknown as JsonValue,
        });
        return;
      }
      const plans = corporationPlanInspection(run.setup);
      if (plans?.planID === null) {
        const list = await listCorporationPlans(json);
        run.report({
          status: "stopped",
          phase: "Corporation skill plans read",
          readout: { characterID: run.characterID, ...list },
        });
        return;
      }
      const [corporation, native, corporationPlan] = await Promise.all([
        ask("corpRegistry", "GetCorporation"),
        json("/api/bridge/skills"),
        plans?.planID ? readCorporationPlan(json, plans.planID) : null,
      ]);
      const corp = fields(corporation);
      const corporationID = Number(scalar(corp.corporationID));
      if (!positive(corporationID)) throw Error("The pilot's corporation is unavailable.");
      const sheet = sheetOf(native.skills, run.characterID);
      const choices: FitChoice[] = [];
      const setup =
        object(run.setup) && Object.keys(run.setup).length
          ? trainingSetup({ ...run.setup, maxSpendISK: 0 })
          : null;
      if (setup?.fittingID && setup.corporationID !== corporationID)
        throw Error("The selected fitting corporation changed.");
      const [review, raw] = await Promise.all([
        readTrainingReviewInputs(ask, run.characterID, corporationID, corp),
        setup?.fittingID && setup.fingerprint
          ? ask("corpFittingMgr", "GetFittings", [corporationID])
          : null,
      ]);
      if (setup?.fittingID && setup.fingerprint) {
        const row = fittingRow(raw, setup.fittingID);
        const fit = {
          corporationID,
          fittingID: setup.fittingID,
          goalTypeID: setup.goalTypeID,
          fingerprint: setup.fingerprint,
          name: row.name,
        };
        const items = fittingItems(raw, setup),
          types = fittingTypeIDs(setup.goalTypeID, items);
        if (typeof fit.name !== "string" || !fit.name.trim())
          throw Error("The selected fitting name is unavailable.");
        try {
          if (types.length > 50) throw Error("Fitting is too large to inspect.");
          const metadata = await readTypePrices(json, types);
          if (
            metadata.available !== true ||
            !object(metadata.categoryID) ||
            metadata.categoryID[fit.goalTypeID] !== 6 ||
            metadata.published?.[fit.goalTypeID] !== true ||
            types.some((id) => !positive(metadata.categoryID[id]))
          )
            throw Error("Fitting type data is unavailable.");
          const relevant = types.filter(
            (id) => id === fit.goalTypeID || [7, 18, 32].includes(metadata.categoryID[id]),
          );
          const req = await readRequiredSkills(json, relevant);
          if (req.available !== true) throw Error("Required skill data is unavailable.");
          const target = trainingTargets(relevant, req.required),
            known = new Set(sheet.skills.map((s) => s.typeID));
          const missing = [
            ...new Set(target.filter((s) => !known.has(s.typeID)).map((s) => s.typeID)),
          ];
          if (missing.length > 32) throw Error("The required skill list is too large to quote.");
          let total = 0;
          const bookPricesCents: Record<number, number> = {};
          if (missing.length) {
            const [prices, lists] = await Promise.all([
              readTypePrices(json, missing),
              json(`/api/types/type-lists?typeIDs=${missing.join(",")}&listIDs=93`),
            ]);
            if (
              prices.available !== true ||
              !object(prices.basePrice) ||
              !object(prices.published) ||
              !object(lists.lists)
            )
              throw Error("Skill prices are unavailable.");
            for (const id of missing) {
              const base = prices.basePrice[id];
              if (
                typeof base !== "number" ||
                base <= 0 ||
                prices.published[id] !== true ||
                !Array.isArray(lists.lists[id]) ||
                !lists.lists[id].includes(93)
              )
                throw Error("A required book cannot be purchased directly.");
              const price = cents(base * 1.3);
              total += price;
              bookPricesCents[id] = price;
            }
            if (!Number.isSafeInteger(total)) throw Error("Skill price is not representable.");
          }
          // Return one maximum requirement per skill. Execution expands native levels afresh.
          const levels = new Map<number, number>();
          for (const t of target)
            levels.set(t.typeID, Math.max(levels.get(t.typeID) ?? 0, t.toLevel));
          choices.push({
            ...fit,
            items,
            estimatedCostISK: total / 100,
            issue: null,
            bookPricesCents,
            prerequisites: [...levels].map(([typeID, toLevel]) => ({ typeID, toLevel })),
          });
        } catch (error) {
          choices.push({
            ...fit,
            estimatedCostISK: null,
            issue: error instanceof Error ? error.message : "Fitting inspection failed.",
          });
        }
      }
      const after = Number(
        scalar(fields(await ask("corpRegistry", "GetCorporation")).corporationID),
      );
      if (after !== corporationID)
        throw Error("The pilot's corporation changed during inspection.");
      const readout = {
        characterID: run.characterID,
        corporationID,
        ...review,
        ...compactTrainingInspection(sheet),
        choices,
        ...(corporationPlan ? { corporationPlan } : {}),
      };
      if (Buffer.byteLength(JSON.stringify(readout)) > 16 * 1024) {
        // Large sheets can still be inspected. The page reads its own prices in that case.
        for (const fit of choices) delete fit.bookPricesCents;
        if (Buffer.byteLength(JSON.stringify(readout)) > 16 * 1024)
          throw Error(corporationPlan
            ? "The native skill sheet and corporation skill plan exceed the 16 KiB hosted inspection limit."
            : "The native training sheet and fitting exceed the hosted inspection response budget.");
      }
      run.report({
        status: "stopped",
        phase: "Training inspected",
        why: "Native skill sheet and queue read.",
        readout: readout as unknown as JsonValue,
      });
    };
    const running = work().catch((error) => {
      if (active)
        run.report({
          status: "error",
          phase: "Inspection failed",
          why: String(error?.message || error),
        });
    });
    return {
      async stop() {
        active = false;
        await running;
      },
    };
  },
};
