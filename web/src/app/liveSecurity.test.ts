import test from "node:test";
import assert from "node:assert/strict";
import { decodeFlightStatus } from "../bridge/flight.ts";
import { rawSecurityRgb, securityStatusRgb, shownSecurity } from "../bridge/systemSecurity.ts";
import { createLiveSecurity, securityModifier } from "./liveSecurity.ts";

const home = 30002187, next = 30003491;
const fallback = () => "";

test("the local flight projection keeps finite indexed values including zero and negative security", () => {
  const status = decodeFlightStatus({ modifiedSecurity: [
    [home, 0.023], [next, 0], [30000142, -0.4], [0, 0.7], ["1", 0.4], [1, "0.6"],
    [1.5, 0], [1, NaN], [3, Infinity], [4], [4, 1, 0], null,
  ] });
  assert.deepEqual(status.modifiedSecurity, [[home, 0.05], [next, 0], [30000142, -0.4]]);
  assert.equal(decodeFlightStatus({}).modifiedSecurity, undefined);
});

test("a pushed modifier wins when flight status is late and resets on a new pilot", () => {
  const s = createLiveSecurity();
  s.notice(home, 0.001);
  s.seed([[home, 0.6], [next, 0.8]]);
  assert.deepEqual([...s.levels.get()], [[home, 0.05], [next, 0.8]]);
  const same = s.levels.get();
  s.seed([[home, 0.6], [next, 0.8]]);
  s.notice(home, 0.025);
  s.notice(home, "0.5"); s.notice(next, Infinity); s.notice(null, 0.1);
  assert.equal(s.levels.get(), same);
  s.resync();
  s.notice(next, 0);
  s.seed([[home, 0.75], [next, 0.95]]);
  assert.deepEqual([...s.levels.get()], [[home, 0.75], [next, 0]]);
  s.reset();
  assert.equal(s.levels.get().size, 0);
  s.seed([[next, 0.6]]);
  assert.equal(s.levels.get().get(next), 0.6);
});

test("a marker keeps its base number and shows the appropriate change glyph in each direction", () => {
  for (const [base, level, glyph, color] of [
    [0.91, 0, "a", "red"], [0.2, -0.3, "b", "red"], [1, 0.34, "b", "orange"],
    [-0.13, 0.3, "c", "orange"], [0.4, 0.66, "c", "aqua"], [0, 0.96, "d", "aqua"],
    [0.82, 0.7, "e", "grey"], [0.9, 1, "e", "grey"],
  ] as const) {
    const change = securityModifier(base, level, fallback)!;
    assert.deepEqual([change.glyph, change.color], [glyph, color]);
    assert.ok(change.hint.endsWith(shownSecurity(level).toFixed(1)));
  }
  assert.equal(securityModifier(null, 0.7, fallback), null);
  assert.equal(securityModifier(0, undefined, fallback), null);
  assert.equal(securityModifier(0.72, 0.73, fallback), null);
});

test("security change hints use the rounded difference and the client label's signed argument", () => {
  const words: unknown[] = [];
  const say = (key: string, args: Record<string, number>) => { words.push(key, args); return "Local hint"; };
  assert.equal(securityModifier(0.86, 0.21, say)?.hint, "Local hint");
  securityModifier(0.21, 0.86, say);
  assert.deepEqual(words, [
    "UI/Map/StarMap/SecurityStatusNegativeModifier", { decrease: 0.7, modifiedStatus: 0.2 },
    "UI/Map/StarMap/SecurityStatusPositiveModifier", { increase: 0.7, modifiedStatus: 0.9 },
  ]);
});

test("sky lines use raw security while the HUD uses a displayed tenth and pseudo-security", () => {
  assert.deepEqual(rawSecurityRgb(0.89), securityStatusRgb(0.8));
  assert.notDeepEqual(rawSecurityRgb(0.89), securityStatusRgb(0.89));
  assert.deepEqual(rawSecurityRgb(0.012), securityStatusRgb(0));
  assert.equal(shownSecurity(0.012), 0.1);
});
