import assert from "node:assert/strict";
import test from "node:test";
import { droneWindowShouldClose } from "./droneWindow.ts";

const empty = { loaded: true, error: null, bay: [], inSpace: [] };

test("the drone window closes after five consecutive empty samples", () => {
  const close = droneWindowShouldClose();
  assert.deepEqual(Array.from({ length: 5 }, () => close(empty)), [false, false, false, false, true]);
});

test("unknown, failed and populated reads interrupt the empty window countdown", () => {
  const close = droneWindowShouldClose();
  for (const update of [{ loaded: false }, { bay: null }, { inSpace: null }, { error: "unavailable" },
    { bay: [Object.create(null)] }, { inSpace: [Object.create(null)] }]) {
    for (let i = 0; i < 4; i++) assert.equal(close(empty), false);
    assert.equal(close({ ...empty, ...update }), false);
  }
  assert.equal(close(empty), false);
});
