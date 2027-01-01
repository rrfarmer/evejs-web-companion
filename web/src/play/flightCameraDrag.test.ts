import assert from "node:assert/strict";
import test from "node:test";
import { FlightCameraDrag } from "./flightCameraDrag.ts";

const mouse = (buttons: number, clientX = 0, clientY = 0, pointerId = 7) =>
  ({ pointerType: "mouse", pointerId, buttons, clientX, clientY });
const orbit = { mode: "orbit", sensitivity: 1, invertY: false, invertZoom: false, tracking: false, lookingAround: false } as const;

test("a right drag turns the orbit camera only without tracking and pans the tactical camera", () => {
  const drag = new FlightCameraDrag();
  drag.start(mouse(2));
  assert.equal(drag.move(mouse(2, 12, 8), { ...orbit, tracking: true }), null);
  assert.deepEqual(drag.move(mouse(2, 42, 14), { ...orbit, sensitivity: 2, invertY: true }),
    { kind: "look", x: 60, y: -12 });
  assert.deepEqual(drag.move(mouse(2, 60, 20), { ...orbit, mode: "tactical", invertY: true }),
    { kind: "pan", x: 18, y: 6 });
  assert.equal(drag.move(mouse(2, 80, 20), { ...orbit, mode: "pov" }), null);
  assert.ok(drag.draggedRight);
  drag.stop();
  assert.equal(drag.right, false);
  assert.ok(drag.draggedRight);
  drag.start(mouse(2));
  assert.equal(drag.draggedRight, false);
});

test("detached tactical orbit uses half the rate and two-button zoom no longer yaws", () => {
  const drag = new FlightCameraDrag();
  const free = { ...orbit, mode: "tactical", detached: true } as const;
  drag.start(mouse(1));
  assert.deepEqual(drag.move(mouse(1, 10, 2), free), { kind: "orbit", x: .06, y: .006 });
  assert.deepEqual(drag.move(mouse(3, 20, 4), free), { kind: "zoom", amount: -20, yaw: 0, fov: false });
  assert.deepEqual(drag.move(mouse(3, 30, 6), { ...free, detached: false }),
    { kind: "zoom", amount: -20, yaw: .1, fov: false });
});

test("the mouse can switch from orbit to zoom to orbit again without a jump or a spurious click", () => {
  const drag = new FlightCameraDrag();
  drag.start(mouse(1));
  assert.deepEqual(drag.move(mouse(1, 10, 1), orbit), { kind: "orbit", x: .12, y: .006 });
  assert.deepEqual(drag.move(mouse(3, 20, 5), orbit), { kind: "zoom", amount: -40, yaw: .1, fov: false });
  assert.deepEqual(drag.move(mouse(3, 21, 8), { ...orbit, invertZoom: true, sensitivity: 2 }),
    { kind: "zoom", amount: 30, yaw: 0, fov: false });
  assert.deepEqual(drag.move(mouse(1, 25, 9), { ...orbit, invertY: true }),
    { kind: "orbit", x: .048, y: -.006 });
  assert.equal(drag.right, false);
  drag.stop();
  assert.ok(drag.usedBoth);
  assert.equal(drag.move(mouse(1, 42, 12), orbit), null);
  drag.start(mouse(2));
  assert.equal(drag.usedBoth, false);
  assert.deepEqual(drag.move(mouse(3, 20, 6), { ...orbit, lookingAround: true }),
    { kind: "zoom", amount: -60, yaw: 0, fov: true });
});

test("the right-button context menu only resumes an active two-button drag on the same pointer", () => {
  const drag = new FlightCameraDrag();
  drag.start(mouse(1));
  assert.equal(drag.continuesAfterMenu(mouse(1)), false);
  drag.move(mouse(3, 37, 21), orbit);
  drag.move(mouse(1, 37, 21), orbit);
  assert.equal(drag.continuesAfterMenu(mouse(1, 42, 24)), true);
  assert.equal(drag.continuesAfterMenu(mouse(0)), false);
  assert.equal(drag.continuesAfterMenu(mouse(2)), false);
  assert.equal(drag.continuesAfterMenu(mouse(1, 42, 24, 8)), false);
  assert.deepEqual(drag.move(mouse(1, 42, 24), orbit), { kind: "orbit", x: .06, y: 3 * .006 });
  drag.stop();
  assert.equal(drag.continuesAfterMenu(mouse(1)), false);
});

test("only a drag begun on the canvas owns the camera and first-person left drag keeps precedence", () => {
  const drag = new FlightCameraDrag();
  assert.equal(drag.move(mouse(2, 20, 12), orbit), null);
  drag.start({ ...mouse(1), pointerType: "touch" });
  assert.equal(drag.move(mouse(1, 20, 12), orbit), null);
  drag.start(mouse(1));
  assert.equal(drag.move(mouse(1, 20, 12, 8), orbit), null);
  assert.deepEqual(drag.move(mouse(3, 44, 12), { ...orbit, mode: "pov" }), { kind: "look", x: 44, y: 12 });
});
