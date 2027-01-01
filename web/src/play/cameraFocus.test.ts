import assert from "node:assert/strict";
import test from "node:test";
import { LOOK_AT_RANGE, lookAtAction } from "./cameraFocus.ts";

const origin = { x: -5e11, y: 3e10, z: 1e12 };
const pilot = { itemID: 17, position: origin, mode: "STOP", groupID: 420, kind: "ship" };
const near = { itemID: 44, position: { ...origin, x: origin.x + 3000 }, groupID: 15, kind: "station" };

test("Look At tests the center distance from the pilot, including the exact 10,000 km boundary", () => {
  const boundary = { ...near, radius: 60000, position: { x: origin.x + 6e6, y: origin.y, z: origin.z - 8e6 } };
  const beyond = { ...boundary, position: { ...boundary.position, z: boundary.position.z - 1 } };
  assert.equal(LOOK_AT_RANGE, 10_000_000);
  for (const mode of ["orbit", "tactical", "pov"] as const) {
    assert.equal(lookAtAction(mode, pilot, boundary, 38), "focus");
    assert.equal(lookAtAction(mode, pilot, beyond, 38), mode === "pov" ? "ignore" : "track");
  }
});

test("planets and moons can be tracked even inside the limit, while POV stays with the ship", () => {
  for (const [groupID, kind] of [[7, "celestial"], [8, "celestial"], [null, "planet"], [null, "moon"]] as const) {
    const target = { ...near, groupID, kind };
    assert.equal(lookAtAction("orbit", pilot, target, null), "track");
    assert.equal(lookAtAction("tactical", pilot, target, null), "track");
    assert.equal(lookAtAction("pov", pilot, target, null), "ignore");
  }
  assert.equal(lookAtAction("orbit", pilot, { ...near, groupID: 9, kind: "belt" }, null), "focus");
});

test("a second Look At on the focus returns to the ship and looking at self keeps POV", () => {
  for (const mode of ["orbit", "tactical"] as const) {
    assert.equal(lookAtAction(mode, pilot, near, 44), "ship");
    assert.equal(lookAtAction(mode, pilot, pilot, 44), "ship");
  }
  assert.equal(lookAtAction("pov", pilot, pilot, null), "ignore");
});

test("invalid or vanished targets and a warp in progress do not displace the current focus", () => {
  assert.equal(lookAtAction("orbit", pilot, undefined, 10), "ignore");
  assert.equal(lookAtAction("tactical", null, near, 10), "ignore");
  assert.equal(lookAtAction("orbit", pilot, { ...near, position: { ...origin, z: NaN } }, null), "ignore");
  const warp = { ...pilot, mode: "WARP" }, other = { ...warp, itemID: 25 };
  assert.equal(lookAtAction("orbit", warp, near, null), "ignore");
  assert.equal(lookAtAction("tactical", warp, near, null), "ignore");
  assert.equal(lookAtAction("orbit", pilot, other, null), "ignore");
  assert.equal(lookAtAction("tactical", pilot, other, null), "focus");
});
