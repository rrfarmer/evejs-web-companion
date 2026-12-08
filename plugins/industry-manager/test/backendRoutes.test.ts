// The Industry Manager's backend routes over a database in memory: the same
// shapes the BFF answered at /api/industry/plans, the store's refusals mapped to
// a status with the store's own sentence, the revision carried through, and the
// one-time handover of the rows the companion's database kept.

import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

import { adoptRows, industryRoutes } from "../backend.ts";
import type { BackendRequest } from "../../../web/src/plugin-api/backend.ts";

const require = createRequire(import.meta.url);
const { lazyIndustryDb } = require("../backend/industryDb.cjs");

type Plan = { planID: string; productTypeID: number; runs: number; choices: unknown; rev: number };

function call(routes: ReturnType<typeof industryRoutes>, key: string, params: Record<string, string> = {}, body: unknown = null) {
  const request: BackendRequest = { method: key.split(" ")[0]!, path: "", params, query: {}, body, account: { accountID: 1, username: "tester" } };
  return routes[key]!(request);
}

function memoryRoutes() {
  return industryRoutes(lazyIndustryDb({ filename: ":memory:" }));
}

test("create, list, update with choices, and delete a plan", async () => {
  const routes = memoryRoutes();
  const created = await call(routes, "POST /plans", {}, { productTypeID: 2456, runs: 10, note: "drones" });
  assert.equal(created.status ?? 200, 200);
  const plan = (created.body as { plan: Plan }).plan;
  assert.equal(plan.productTypeID, 2456);
  assert.equal(plan.runs, 10);
  assert.deepEqual(plan.choices, { buy: [], jobs: {}, blueprints: {}, decryptors: {} });
  assert.equal(plan.rev, 1);

  const updated = (await call(routes, "POST /plans/:planID", { planID: plan.planID }, {
    baseRev: 1,
    runs: 20,
    choices: { buy: [11399, 11399], jobs: { 11688: 2 } },
  })).body as { ok: boolean; plan: Plan };
  assert.equal(updated.ok, true);
  assert.equal(updated.plan.runs, 20);
  assert.deepEqual(updated.plan.choices, { buy: [11399], jobs: { 11688: 2 }, blueprints: {}, decryptors: {} });
  assert.equal(updated.plan.rev, 2);

  const listed = (await call(routes, "GET /plans")).body as { ok: boolean; plans: Plan[] };
  assert.equal(listed.ok, true);
  assert.deepEqual(listed.plans.map((row) => row.planID), [plan.planID]);

  assert.deepEqual((await call(routes, "POST /plans/:planID/delete", { planID: plan.planID }, {})).body, { ok: true, removed: true });
  assert.deepEqual((await call(routes, "GET /plans")).body, { ok: true, plans: [] });
});

test("refusals keep the store's code and sentence, with the status the BFF used", async () => {
  const routes = memoryRoutes();

  const invalid = await call(routes, "POST /plans", {}, { runs: 1 });
  assert.equal(invalid.status, 400);
  assert.deepEqual(invalid.body, { ok: false, error: "INDUSTRY_PLAN_INVALID", message: "Choose something to build." });

  const plan = ((await call(routes, "POST /plans", {}, { productTypeID: 1, runs: 1 })).body as { plan: Plan }).plan;
  await call(routes, "POST /plans/:planID", { planID: plan.planID }, { baseRev: 1, runs: 2 });
  const stale = await call(routes, "POST /plans/:planID", { planID: plan.planID }, { baseRev: 1, runs: 3 });
  assert.equal(stale.status, 409);
  assert.equal((stale.body as { error: string }).error, "INDUSTRY_PLAN_REV_CONFLICT");

  const missing = await call(routes, "POST /plans/:planID", { planID: "nope" }, { baseRev: 1 });
  assert.equal(missing.status, 404);
  assert.equal((missing.body as { error: string }).error, "INDUSTRY_PLAN_NOT_FOUND");
});

const OLD_ROW = {
  id: "p1",
  product_type_id: 2456,
  runs: 10,
  choices: JSON.stringify({ buy: [11399], jobs: {}, blueprints: {}, decryptors: {} }),
  note: "drones",
  status: "active",
  rev: 3,
  created_at: "2026-10-01T00:00:00.000Z",
  updated_at: "2026-10-02T00:00:00.000Z",
};

test("the companion's rows are taken over once, and a second handover changes nothing", async () => {
  const db = lazyIndustryDb({ filename: ":memory:" });
  adoptRows(db, { plans: [OLD_ROW] });
  adoptRows(db, { plans: [{ ...OLD_ROW, runs: 999 }, { ...OLD_ROW, id: "p2" }] });
  const plans = ((await call(industryRoutes(db), "GET /plans")).body as { plans: Plan[] }).plans;
  assert.deepEqual(plans.map((plan) => [plan.planID, plan.runs, plan.rev, plan.choices]), [
    ["p1", 10, 3, { buy: [11399], jobs: {}, blueprints: {}, decryptors: {} }],
  ]);
});

test("⚠ a plan deleted after the handover stays gone when the rows are handed over again", async () => {
  const db = lazyIndustryDb({ filename: ":memory:" });
  adoptRows(db, { plans: [OLD_ROW] });
  await call(industryRoutes(db), "POST /plans/:planID/delete", { planID: "p1" });
  adoptRows(db, { plans: [OLD_ROW] });
  assert.deepEqual((await call(industryRoutes(db), "GET /plans")).body, { ok: true, plans: [] });
});

test("an empty handover still counts as the one handover", async () => {
  const db = lazyIndustryDb({ filename: ":memory:" });
  adoptRows(db, { plans: [] });
  adoptRows(db, { plans: [OLD_ROW] });
  assert.deepEqual((await call(industryRoutes(db), "GET /plans")).body, { ok: true, plans: [] });
});
