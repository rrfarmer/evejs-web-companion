import test from "node:test";
import assert from "node:assert/strict";

import { CloakTransitions } from "./cloakTransition.ts";

const hull = 41;
const start = (guid: string) => [hull, null, null, null, null, new TextEncoder().encode(guid), 0, 1, 0];
const balls = new Map([[hull, { isCloaked: 1 }]]);

test("the covert subtype replaces the generic graphic without restarting a cloak or its sound", () => {
  const c = new CloakTransitions();
  c.hear("OnSpecialFX", start("effects.Cloak"), 100);
  assert.equal(c.takeSound(hull), "ship_cloak_play");
  c.hear("OnSpecialFX", start("effects.CloakingCovertOps"), 115);
  assert.equal(c.takeSound(hull), null);
  c.hear("CloakBall", [hull, 1, 2000], 300);
  assert.deepEqual(c.sample(hull, 1600), { graphic: "effects.CloakingCovertOps", time: 1.5, revealing: false });
  c.hear("OnSpecialFX", start("effects.Cloak"), 5000);
  assert.equal(c.sample(hull, 6100)?.time, 6);
  assert.equal(c.sample(hull, 33200)?.time, 33.1);
  c.hear("UncloakBall", [hull], 37100);
  assert.equal(c.takeSound(hull), "ship_uncloak_play");
  c.hear("OnSpecialFX", start("effects.Uncloak"), 37110);
  assert.equal(c.takeSound(hull), null);
  assert.deepEqual(c.sample(hull, 40100), { graphic: "effects.CloakingCovertOps", time: 3, revealing: true });
  assert.equal(c.sample(hull, 43100), null);
});

test("decloak reverses a partial transition and the private stop does not replay it", () => {
  const c = new CloakTransitions();
  c.hear("OnSpecialFX", start("effects.CloakingPrototype"), 1000);
  c.hear("OnSpecialFX", start("effects.Uncloak"), 3000);
  c.hear("UncloakBall", [hull], 3050);
  c.hear("OnSpecialFX", [hull, null, null, null, null, "effects.CloakingPrototype", 0, 0, 0], 3100);
  assert.deepEqual(c.sample(hull, 3500), { graphic: "effects.CloakingPrototype", time: 1.5, revealing: true });
  c.adjustTimes(500);
  assert.equal(c.sample(hull, 4000)?.time, 1.5);
  assert.equal(c.sample(hull, 5500), null);
});

test("an arrival and a recovered grid start concealed, and missing hulls and park resets clear their effects", () => {
  const c = new CloakTransitions();
  c.hear("OnSpecialFX", start("effects.CloakNoAmim"), 200);
  assert.equal(c.sample(hull, 200)?.time, 60);
  c.prune(new Map(), 400);
  assert.equal(c.sample(hull, 500), null);
  c.recover(hull, 600);
  assert.equal(c.sample(hull, 600)?.time, 60);
  assert.equal(c.takeSound(hull), null);
  c.prune(balls, 700);
  assert.ok(c.sample(hull, 700));
  c.reset();
  assert.equal(c.sample(hull, 800), null);
  c.hear("OnSpecialFX", start("effects.TargetPaint"), 900);
  assert.equal(c.takeSound(hull), null);
  c.hear("CloakBall", [hull, 0], 900);
  assert.equal(c.takeSound(hull), null);
  assert.equal(c.sample(hull, 900), null);
});

test("a concealed model becoming visible skips a pending sweep without playing a second opening", () => {
  const c = new CloakTransitions();
  c.hear("CloakBall", [hull, 1], 100);
  assert.equal(c.takeSound(hull), "ship_cloak_play");
  c.hear("OnSpecialFX", start("effects.CloakNoAmim"), 150);
  assert.deepEqual(c.sample(hull, 150), { graphic: "effects.CloakNoAmim", time: 60, revealing: false });
  assert.equal(c.takeSound(hull), null);
  c.hear("UncloakBall", [hull], 400);
  assert.equal(c.sample(hull, 1400)?.time, 5);
});

test("an observer can first see a ship in a reveal batch and lose it again before reveal completes", () => {
  const c = new CloakTransitions();
  c.hear("OnSpecialFX", start("effects.Uncloak"), 5000);
  assert.equal(c.takeSound(hull), "ship_uncloak_play");
  assert.equal(c.sample(hull, 7000)?.time, 4);
  c.hear("OnSpecialFX", start("effects.CloakRegardless"), 7000);
  assert.equal(c.sample(hull, 7000)?.time, 4);
  assert.equal(c.sample(hull, 7250)?.time, 4.25);
  c.prune(new Map(), 7300);
  assert.equal(c.takeSound(hull), null);
});
