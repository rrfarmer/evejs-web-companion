import assert from "node:assert/strict";
import test from "node:test";
import { ALIGN_LABELS, INDICATION_LABELS } from "../space/actionIndication.ts";
import { flightCaption, maneuverIndication, TemporaryCaption, WarpArrival } from "./flightCaption.ts";

test("the pending order uses the same verb and distance as the ship's later update", () => {
  const name = (id: number | null) => id === 71 ? "A moon" : null;
  for (const [mode, range, kind] of [
    ["FOLLOW", 0, "approach"], ["FOLLOW", 50, "approach"], ["FOLLOW", 600, "keepAtRange"], ["ORBIT", 50, "orbit"],
  ] as const) {
    const order = maneuverIndication({ mode, range, targetID: 71 });
    assert.ok(order);
    assert.deepEqual(flightCaption(order, name, {}), flightCaption({ kind, range, followID: 71 }, name, {}));
  }
  const words = {
    [INDICATION_LABELS.alignPoint.header]: "Aligning",
    [ALIGN_LABELS.location]: "toward {targetName}",
    [ALIGN_LABELS.bookmark]: "Saved location",
  };
  const align = maneuverIndication({ mode: "GOTO", targetID: 71, bookmarkID: null });
  const bookmark = maneuverIndication({ mode: "GOTO", targetID: null, bookmarkID: 71 });
  assert.ok(align && bookmark);
  assert.deepEqual(flightCaption(align, name, words), { header: "Aligning", sub: "toward A moon" });
  assert.deepEqual(flightCaption(bookmark, name, words), { header: "Aligning", sub: "Saved location" });
});

test("temporary captions last two seconds and repeats do not restart the glow or lifetime", () => {
  const state = new TemporaryCaption();
  const text = { header: "Stopping", sub: "" };
  assert.ok(state.show(text, 100));
  assert.equal(state.show({ ...text }, 1600), null);
  assert.deepEqual(state.current(2099), text);
  assert.equal(state.current(2100), null);
  assert.ok(state.show(text, 2100));
});

test("late refusals and arrivals cannot replace a newer order, shortcut or grid", () => {
  const state = new TemporaryCaption();
  const site = state.beginArrival();
  const old = state.show({ header: "Orbit", sub: "Moon" }, 5);
  assert.ok(old);
  assert.equal(site(), false);
  const next = state.show({ header: "Approach", sub: "Gate" }, 7);
  assert.ok(next);
  assert.equal(old(), false);
  assert.equal(state.current(12)?.sub, "Gate");
  assert.equal(next(), true);
  assert.equal(state.current(12), null);
  const station = state.beginArrival();
  const belt = state.beginArrival();
  assert.equal(station(), false);
  assert.equal(belt(), true);
  state.clear();
  assert.equal(belt(), false);
});

test("only a warp that activated on this ship and grid signals an arrival, once", () => {
  const track = new WarpArrival();
  const stop = { itemID: 1, mode: "STOP" };
  const warp = (effectStamp: number, destinationID: number | null = null) => ({
    itemID: 1, mode: "WARP", warp: { effectStamp, destinationID, point: null, preparing: effectStamp < 0 },
  });
  for (const stamp of [-5, 0]) {
    track.observe(warp(stamp, 99), false);
    assert.equal(track.destinationID, 99);
    assert.equal(track.observe(stop, false), null);
    assert.equal(track.inWarp, false);
    assert.equal(track.destinationID, null);
  }
  assert.equal(track.observe(warp(-1, 88), false), null);
  assert.equal(track.observe(warp(33), false), null);
  assert.deepEqual(track.observe(stop, false), { destinationID: 88 });
  assert.equal(track.observe(stop, false), null);
  track.observe(warp(51), false);
  assert.deepEqual(track.observe(stop, false), { destinationID: null }); // site or nearby belt
  track.observe(warp(71, 99), false);
  assert.equal(track.observe(stop, true), null);
  track.observe(warp(72, 99), false);
  assert.equal(track.observe({ ...stop, itemID: 2 }, false), null);
  track.observe(warp(73, 99), false);
  assert.equal(track.observe(null, false), null);
  assert.equal(track.observe(stop, false), null);
});
