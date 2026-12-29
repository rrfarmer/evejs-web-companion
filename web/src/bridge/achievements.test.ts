import test from "node:test";
import assert from "node:assert/strict";
import { decodeAchievementProgress } from "./achievements.ts";
import { bytesFromUuid } from "./skillPlans.ts";
import { achievementGoal, achievementStep } from "../ui/achievementTracking.ts";

const row = {
  visibility: 0, description: 2_000_001_024,
  milestones: [3, 10, 25].map((target, i) => ({
    id: "01234567-89ab-cdef-9876-543210fedcb" + i,
    target, points: [10, 20, 40][i]!, rewards: [],
  })),
};
const [first, next, end] = row.milestones;
const history = {
  milestone: { uuid: bytesFromUuid(first!.id) },
  reached_date: { seconds: "1767200000" }, category_points_awarded: 11,
};

test("reached milestones keep their award date and points, separate from the next goal", () => {
  const state = decodeAchievementProgress({ progress_value: "6", reached_milestones: [history, history, null, { milestone: {} }] });
  assert.deepEqual(state, { current: 6, completed: false,
    reached: [{ id: first!.id, reachedAt: 1767200000000, points: 11 }] });
  assert.deepEqual(achievementStep(row, state), {
    goal: next, value: 6, reached: false, current: true, points: 20, reachedAt: null,
  });
  assert.deepEqual(achievementStep(row, state, first!.id), {
    goal: first, value: 3, reached: true, current: false, points: 11, reachedAt: 1767200000000,
  });
  const last = achievementStep(row, state, end!.id)!;
  assert.equal(last.value, 6);
  assert.equal(last.current, false);
  assert.equal(last.reached, false);
  assert.equal(achievementGoal(row, state, { "#2000001024": "Visit {amount} {system|systems}." }, last.goal.target), "Visit 25 systems.");
  assert.equal(achievementStep(row, state, "another achievement")?.goal, next);
  assert.equal(achievementStep(row, state)?.goal, next);
});

test("checklist entries count towards progress and a missing timestamp cannot fabricate a completion date", () => {
  const state = decodeAchievementProgress({ checklist: { values: [{ values: ["one", "two"] }, null, { values: [42] }] } });
  assert.equal(state.current, 3);
  assert.equal(achievementStep(row, state)?.goal, next);
  assert.equal(achievementStep(row, state, first!.id)?.reachedAt, null);
  const invalid = decodeAchievementProgress({ progress_value: "bad", reached_milestones: [{ ...history, reached_date: { seconds: "1e99" } }] });
  assert.equal(invalid.current, 0);
  assert.equal(invalid.reached?.[0]?.reachedAt, null);
  assert.equal(achievementStep(row, invalid)?.goal, next);
  assert.equal(achievementStep({ milestones: [] }, state), null);
});

test("the completed view stays on the last goal and caps overflow at each target", () => {
  const state = decodeAchievementProgress({ completed_date: { seconds: "1" }, progress_value: 101 });
  assert.equal(achievementStep(row, state)?.goal, end);
  assert.equal(achievementStep(row, state)?.value, 25);
  assert.equal(achievementStep(row, state, next!.id)?.value, 10);
});
