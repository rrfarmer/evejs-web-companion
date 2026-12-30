import assert from "node:assert/strict";
import test from "node:test";
import { fullSpeedHint, speedDial, speedReading, speedValue, SPEED_HINT } from "./legacySpeed.ts";
import { SPEED_LABELS } from "../space/shipSpeed.ts";
import { AU } from "../bridge/probeFormations.ts";

test("the legacy dial and cursor use the same speed precision", () => {
  assert.equal(speedValue(0), "0.0 m/s");
  assert.equal(speedValue(27.86), "27.9 m/s");
  assert.equal(speedValue(99.97), "100.0 m/s");
  assert.equal(speedValue(100.97), "100 m/s");
  assert.equal(speedValue(3456.97), "3,456 m/s");
  assert.equal(speedDial(NaN, false), "");
  const state = { speed: 18.123, maxSpeed: 351.75 };
  assert.deepEqual(speedReading(state, .5), {
    name: "Current Speed", value: "18.1 m/s", note: "Click to set speed to 175 m/s",
  });
  assert.equal(speedReading({ ...state, speed: 27.98 }, .5).value, "28.0 m/s");
  assert.equal(speedReading(state, -1).note, "Click to set speed to 0.0 m/s");
  assert.equal(speedReading(state, 2).note, "Click to set speed to 351 m/s");
  assert.equal(fullSpeedHint(351.75), "Set full speed (351 m/s)");
});

test("the dial and hover label use different warp readings and never offer a warp throttle", () => {
  const state = { speed: AU * 3.25, maxSpeed: 200, warping: true };
  assert.equal(speedDial(state.speed, true), "(Warping)");
  assert.deepEqual(speedReading(state, .7), {
    name: "Current Speed", value: "3.25 AU/s", note: "You cannot change speed while warping",
  });
  assert.equal(speedReading({ ...state, speed: 85_000 }, 1).value, "85 km/s");
  assert.equal(speedReading({ ...state, speed: NaN }, 1).value, "—");
});

test("local speed labels receive the formatted speed with units only once", () => {
  const word = (key: string, args: Readonly<Record<string, unknown>>) => {
    switch (key) {
      case SPEED_LABELS.metresPerSecond: return args.speed + " units";
      case SPEED_LABELS.warping: return "Transit";
      case SPEED_LABELS.warpNotification: return "[" + args.warpingMessage + "]";
      case SPEED_HINT.set: return "Select " + args.speed;
      case SPEED_HINT.current: return "Now";
      case SPEED_HINT.full: return "Maximum " + args.maxSpeed;
      default: return null;
    }
  };
  assert.deepEqual(speedReading({ speed: 0, maxSpeed: 132 }, .5, word),
    { name: "Now", value: "0.0 units", note: "Select 66.0 units" });
  assert.equal(speedDial(120, false, word), "120 units");
  assert.equal(speedDial(120, true, word), "[Transit]");
  assert.equal(fullSpeedHint(145.9, word), "Maximum 145 units");
});

test("a missing maximum offers a fraction, never a made-up speed", () => {
  assert.equal(fullSpeedHint(null), "Set full speed");
  for (const maxSpeed of [null, NaN, 0]) {
    const row = speedReading({ speed: NaN, maxSpeed }, .75);
    assert.equal(row.note, "Set speed to 75%");
    assert.equal(row.value, "—");
  }
});
