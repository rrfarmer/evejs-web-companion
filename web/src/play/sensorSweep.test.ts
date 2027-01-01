import test from "node:test";
import assert from "node:assert/strict";
import { compassSwipe, SensorSweep } from "./sensorSweep.ts";
import type { SensorMark, SiteKind } from "./sensorSites.ts";

const ship = { x: 250, z: 900 };
const north = { x: 0, z: -1 };
function site(kind: SiteKind, x: number, z: number, targetID: string = kind): SensorMark {
  return { kind, targetID, dungeonName: "", position: [ship.x + x, 0, ship.z + z] };
}
function fixture() {
  const events: string[] = [];
  const sweep = new SensorSweep(name => events.push(name));
  const frame = (ms: number, sites: SensorMark[] = [], enabled = true) =>
    sweep.advance(ms, true, enabled, ship, north, sites);
  return { sweep, events, frame };
}

test("an empty grid starts one sweep as soon as the park and ship are ready", () => {
  const { sweep, frame, events } = fixture();
  assert.equal(sweep.advance(100, false, true, ship, north, []), null);
  assert.equal(sweep.advance(300, true, true, null, north, []), null);
  assert.deepEqual(events, []);
  assert.equal(frame(1240)?.elapsed, 0);
  assert.equal(frame(4240)?.elapsed, 3);
  assert.equal(frame(4130)?.elapsed, 3);
  assert.equal(frame(14239)?.elapsed, 12.999);
  assert.equal(frame(14240), null);
  assert.equal(sweep.running, false);
  frame(15239);
  assert.deepEqual(events, ["ui_scanner_start", "ui_scanner_stop"]);
  frame(15240);
  frame(35000, [site("anomaly", 1, 0)]);
  assert.deepEqual(events, ["ui_scanner_start", "ui_scanner_stop", "ui_scanner_result_negative"]);
});

test("the compass fades in and out through one eight-second pass after five simulation seconds", () => {
  assert.equal(compassSwipe(4.999), null);
  assert.deepEqual(compassSwipe(5), { angle: 0, opacity: 0 });
  assert.ok(Math.abs(compassSwipe(5.2)!.opacity - .5) < 1e-6);
  assert.deepEqual(compassSwipe(9), { angle: Math.PI, opacity: 1 });
  assert.ok(Math.abs(compassSwipe(12.8)!.opacity - .5) < 1e-6);
  assert.equal(compassSwipe(13), null);
});

test("late tracker data uses the entry heading and the original clock, even after the camera turns", () => {
  const { frame, events, sweep } = fixture();
  frame(500);
  const sites = [site("anomaly", 1, 0), site("structure", 0, -1), site("signature", -1, 0), site("landmark", 0, 1)];
  const seen = sweep.advance(3200, true, true, ship, { x: 1, z: 0 }, sites)!;
  assert.equal(seen.viewAngle, 0);
  assert.deepEqual([...seen.delays], [["anomaly", 5], ["structure", 7], ["signature", 9], ["landmark", 11]]);
  frame(5499, sites);
  assert.deepEqual(events, ["ui_scanner_start"]);
  frame(5500, sites);
  frame(7600, []);
  frame(9500, sites);
  frame(12000, sites);
  frame(13500, sites);
  frame(14501);
  assert.deepEqual(events, ["ui_scanner_start", "ui_scanner_result_anomaly", "ui_scanner_result_signature",
    "ui_scanner_stop", "ui_scanner_result_positive"]);
});

test("an immediately available site counts as a result without delaying its marker", () => {
  for (const kind of ["bookmark", "sharedBookmark", "mission"] as const) {
    const { frame, events } = fixture();
    assert.equal(frame(0, [site(kind, 100, 0)])!.delays.size, 0);
    frame(14000);
    assert.deepEqual(events, ["ui_scanner_start", "ui_scanner_stop", "ui_scanner_result_positive"]);
  }
});

test("leaving a grid cancels its pending result and releases the old scan sound", () => {
  const { frame, events, sweep } = fixture();
  frame(12000);
  sweep.reset();
  sweep.reset();
  frame(0);
  frame(13000);
  sweep.reset();
  frame(30000, [], false);
  assert.deepEqual(events, ["ui_scanner_start", "ui_scanner_stop", "ui_scanner_start", "ui_scanner_stop"]);
});

test("enabling the overlay after entry never replays the sweep, and disabling it lets the current pass finish", () => {
  const { sweep, events, frame } = fixture();
  const sites = [site("signature", 1, 0)];
  assert.equal(frame(0, [], false), null);
  assert.equal(frame(2000, sites), null);
  assert.deepEqual(events, []);
  sweep.reset();
  const first = sweep.advance(3000, true, true, ship, { x: 1, z: 0 }, sites)!;
  assert.equal(first.delays.get("signature"), 11);
  assert.equal(frame(14000, sites, false)?.elapsed, 11);
  assert.equal(frame(16000, sites, false), null);
  frame(17001, sites, true);
  assert.deepEqual(events, ["ui_scanner_start", "ui_scanner_result_signature", "ui_scanner_stop", "ui_scanner_result_positive"]);
});
