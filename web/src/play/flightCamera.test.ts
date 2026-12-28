import test from "node:test";
import assert from "node:assert/strict";
import { MathUtils, PerspectiveCamera, Quaternion, Vector3 } from "three";
import { alternateCamerasAllowed, FlightCamera } from "./flightCamera.ts";
import { commandForKey, isCombatCommand } from "./shortcutKeys.ts";
import { attitude } from "./povInstrument.ts";

function setup() {
  const camera = new PerspectiveCamera(60, 1, 1, 1e13);
  camera.position.set(0, 0, 600);
  const controls = {
    target: new Vector3(), enablePan: false, enableRotate: true, enableZoom: true,
    minDistance: 30, maxDistance: 1e6,
  };
  return { camera, controls, flight: new FlightCamera() };
}

test("flight cameras respect system restrictions and the actual key bindings", () => {
  for (const system of [null, 32000000, 32999999, 34000000, 34999999, 36000000, 36999999, 30100000])
    assert.equal(alternateCamerasAllowed(system), false);
  for (const system of [30002187, 31000001]) assert.equal(alternateCamerasAllowed(system), true);
  const keys = { ctrlKey: false, shiftKey: false, altKey: true, metaKey: false };
  assert.deepEqual(["Digit1", "Digit2", "Digit3"].map(code => commandForKey({ ...keys, code })),
    ["CmdSetCameraTactical", "CmdSetCameraOrbit", "CmdSetCameraPOV"]);
  assert.equal(isCombatCommand("CmdToggleCameraTracking"), true);
  assert.equal(isCombatCommand("CmdToggleAutoTracking"), false);
});

test("tactical pan is relative to the focus and a return to orbit restores the previous distance", () => {
  const { camera, controls, flight } = setup();
  flight.change("tactical", camera, controls);
  assert.equal(controls.enablePan, true);
  assert.equal(camera.position.length(), 15000);
  const focus = new Vector3(120, 1, -32);
  const pan = new Vector3(0, 5, 0);
  const pivot = focus.clone().add(pan);
  flight.pivotShift(focus, controls.target, true);
  const next = focus.clone().addScalar(2);
  assert.deepEqual(flight.pivotShift(next, pivot, false), new Vector3(2, 2, 2));
  assert.deepEqual(flight.pivotShift(next, pivot, true), new Vector3(2, -3, 2));
  flight.change("orbit", camera, controls);
  assert.equal(controls.enablePan, false);
  assert.equal(camera.position.z, 600);
  assert.equal(camera.fov, 60);
});

test("POV follows the banked ship, supports spring return and three zoom levels, and keeps orbit intact", () => {
  const { camera, controls, flight } = setup();
  flight.change("pov", camera, controls);
  const holder = { position: new Vector3(100, 0, 0), quaternion: new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2) };
  const update = () => flight.updatePOV(camera, controls, holder, 45);
  const direction = () => camera.getWorldDirection(new Vector3());
  update();
  assert.ok(camera.position.distanceTo(new Vector3(100, -45, 0)) < 1e-6);
  assert.ok(camera.up.distanceTo(new Vector3(0, 0, 1)) < 1e-6);
  const ahead = direction();
  assert.ok(ahead.distanceTo(new Vector3(0, -1, 0)) < 1e-6);
  const pitch = attitude(camera.matrixWorld.elements);
  assert.ok(Math.abs(pitch.pitch + Math.PI / 2) < 1e-6);
  assert.equal(pitch.roll, 0);
  flight.freeLook(camera, 200, -123);
  update();
  assert.ok(direction().distanceTo(ahead) > 0.2);
  flight.center();
  update();
  assert.ok(direction().distanceTo(ahead) < 1e-6);
  for (const [delta, fov] of [[-1, 0.625], [-1, 0.25], [-1, 0.25], [1, 0.625], [1, 1]] as const) {
    flight.zoomPOV(camera, delta);
    assert.equal(camera.fov, MathUtils.radToDeg(fov));
  }
  const saved = camera.position.clone();
  flight.updatePOV(camera, controls, holder, NaN);
  assert.deepEqual(camera.position, saved);
  flight.change("tactical", camera, controls);
  flight.change("orbit", camera, controls);
  assert.equal(controls.enableRotate && controls.enableZoom, true);
  assert.deepEqual(camera.up, new Vector3(0, 1, 0));
  assert.deepEqual(camera.position, new Vector3(0, 0, 600));
});
