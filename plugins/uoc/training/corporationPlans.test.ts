import assert from "node:assert/strict";
import test from "node:test";
import { corporationPlanTargets, listCorporationPlans, readCorporationPlan } from "./corporationPlans.ts";

const planID = "AAAAAAAAAAAAAAAAAAAAAQ==";
const secondID = "AAAAAAAAAAAAAAAAAAAAAg==";
const requirements = (rows: readonly [number, number][]) =>
  rows.map(([typeID, level]) => ({ skill_type: { sequential: String(typeID) }, level }));

test("the corporation plan expands prerequisites at each goal and keeps interleaved levels in order", async () => {
  const rows: [number, number][] = [[10, 2], [20, 2], [10, 4], [10, 2]];
  const plan = await readCorporationPlan(async (path, body) => {
    assert.equal(path, "/api/public-gateway/request");
    assert.deepEqual(body, {
      request: "eve_public.corporation.skill.plan.GetRequest",
      payload: { skill_plan: { uuid: planID } },
    });
    return {
      statusCode: 200,
      payload: { skill_plan: { name: "Ordered plan", skill_requirements: requirements(rows) } },
    };
  }, planID);
  assert.deepEqual(plan.goals.map(goal => [goal.typeID, goal.level]), rows);
  const paths: string[] = [];
  const targets = await corporationPlanTargets(async path => {
    paths.push(path);
    if (path.startsWith("/api/client-data/type-prices?"))
      return { available: true, categoryID: { 10: 16, 20: 16 }, published: { 10: true, 20: true } };
    assert.match(path, /^\/api\/client-data\/required-skills\?/);
    return { available: true, required: { 10: { 40: 1 }, 20: { 30: 2 }, 30: { 40: 1 }, 40: {} } };
  }, plan);
  assert.deepEqual(paths.map(path => new URL(path, "http://local").searchParams.get("typeIDs")), ["10,20", "10,20"]);
  assert.deepEqual(targets.map(target => [target.typeID, target.toLevel]), [
    [40, 1], [10, 1], [10, 2], [30, 1], [30, 2], [20, 1], [20, 2], [10, 3], [10, 4],
  ]);
});

test("a corporation plan list retains readable entries and counts unreadable ones", async () => {
  const list = await listCorporationPlans(async (path, body) => {
    assert.equal(path, "/api/public-gateway/request");
    assert.equal(body.request, "eve_public.corporation.skill.plan.GetAllRequest");
    return {
      statusCode: 200,
      payload: {
        skill_plans: [
          { identifier: { uuid: planID }, skill_plan: { name: "First" } },
          { identifier: { uuid: "broken" }, skill_plan: { name: "Invalid ID" } },
          { identifier: { uuid: secondID }, skill_plan: {} },
          { identifier: { uuid: secondID }, skill_plan: { name: "Second" } },
        ],
      },
    };
  });
  assert.deepEqual(list, {
    choices: [{ id: planID, name: "First" }, { id: secondID, name: "Second" }],
    unavailableCount: 2,
  });
  await assert.rejects(() => listCorporationPlans(async () => ({
    statusCode: 200, payload: { skill_plans: {} },
  })), { message: "The corporation skill plan list is unreadable." });
});
