import test from "node:test";
import assert from "node:assert/strict";
import { FrameWindow } from "./frameStats.ts";

test("frame rate is based on the time across render intervals, including the first interval in a new sample", () => {
  const sample = new FrameWindow();
  assert.equal(sample.take(0), null);
  sample.frame("Space", 900, 700, 0);
  assert.equal(sample.take(0), null);
  for (const at of [10, 20, 20, 60]) sample.frame("Space", 900, 700, at);
  assert.deepEqual(sample.take(65), { scene: "Space", width: 900, height: 700, fps: 50, ms: 20 });
  sample.frame("Space", 1440, 900, 100);
  assert.deepEqual(sample.take(110), { scene: "Space", width: 1440, height: 900, fps: 25, ms: 40 });
});

test("changing scenes and resuming from a background tab start fresh samples", () => {
  const sample = new FrameWindow();
  sample.frame("Space", 640, 480, 0);
  sample.frame("Space", 640, 480, 16);
  sample.frame("Hangar", 640, 480, 32);
  assert.equal(sample.take(34), null);
  sample.frame("Hangar", 640, 480, 82);
  assert.equal(sample.take(83)?.fps, 20);
  assert.equal(sample.take(4000), null);
  sample.frame("Hangar", 640, 480, 4100);
  assert.equal(sample.take(4100), null);
  sample.frame("Hangar", 640, 480, 4110);
  assert.equal(sample.take(4111)?.fps, 100);
});
