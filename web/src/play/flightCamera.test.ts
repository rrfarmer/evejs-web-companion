import test from "node:test";
import assert from "node:assert/strict";
import { MathUtils, PerspectiveCamera, Quaternion, Vector3 } from "three";
import { alternateCamerasAllowed, CAMERA_WORDS, flightWheelDelta, cameraHints, FlightCamera } from "./flightCamera.ts";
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

test("dynamic Orbit uses the unshifted range, inertia and each location's minimum", () => {
  const { camera, controls, flight } = setup();
  const select = (system: number, range: number, distance: number) => {
    controls.maxDistance = range;
    controls.target.set(22100, -41200, 100000);
    camera.position.copy(controls.target).add(new Vector3(0, 0, distance));
    flight.aimOrbitFov(camera, controls, system);
  };
  select(30002187, 800000, 500);
  flight.stepFov(camera, .05);
  assert.ok(Math.abs(camera.fov - (60 + MathUtils.radToDeg(.8)) / 2) < 1e-9);
  flight.stepFov(camera, .1);
  assert.equal(camera.fov, MathUtils.radToDeg(.8));
  select(30100000, 120000, 500);
  flight.stepFov(camera, .1);
  assert.equal(camera.fov, MathUtils.radToDeg(.9));
  select(32000000, 30000, 500);
  flight.stepFov(camera, .1);
  assert.equal(camera.fov, MathUtils.radToDeg(1));
  select(30002187, 800000, 400000);
  flight.stepFov(camera, .1);
  assert.equal(camera.fov, MathUtils.radToDeg(.55 + .55 * .5 ** .35));
  select(30002187, 800000, 900000);
  flight.stepFov(camera, .1);
  assert.equal(camera.fov, MathUtils.radToDeg(1.1));
  assert.equal(camera.position.distanceTo(controls.target), 900000);
});

test("Alt-wheel holds the manual angle and leaves only that camera's limits expanded", () => {
  const { camera, controls, flight } = setup();
  controls.maxDistance = 800000;
  const auto = (system = 30002187) => {
    flight.aimOrbitFov(camera, controls, system);
    flight.stepFov(camera, .1);
  };
  auto();
  flight.zoomFov(camera, 400, 30002187);
  auto();
  assert.ok(Math.abs(camera.fov - MathUtils.radToDeg(1)) < 1e-9);
  camera.position.z = 300;
  auto();
  assert.ok(Math.abs(camera.fov - MathUtils.radToDeg(1)) < 1e-9);
  flight.resetOrbitFov();
  auto();
  const released = MathUtils.radToDeg(.55 + .55 * (300 / 800000) ** .35);
  assert.equal(camera.fov, released);
  controls.maxDistance = 120000;
  auto(30100000);
  assert.equal(camera.fov, MathUtils.radToDeg(.9));
  controls.maxDistance = 800000;
  auto(30000142);
  assert.equal(camera.fov, released);
});

test("dynamic Orbit leaves other lenses alone and resumes after a camera change", () => {
  const { camera, controls, flight } = setup();
  controls.maxDistance = 800000;
  const auto = () => {
    flight.aimOrbitFov(camera, controls, 30002187);
    flight.stepFov(camera, .1);
  };
  for (const mode of ["tactical", "pov"] as const) {
    flight.zoomFov(camera, -2000, 30002187);
    auto();
    assert.equal(camera.fov, MathUtils.radToDeg(.3));
    flight.change(mode, camera, controls);
    auto();
    assert.equal(camera.fov, MathUtils.radToDeg(1));
    flight.change("orbit", camera, controls);
    auto();
    const expected = .55 + .55 * (camera.position.distanceTo(controls.target) / 800000) ** .35;
    assert.ok(Math.abs(camera.fov - MathUtils.radToDeg(expected)) < 1e-9);
  }
});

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

test("legacy camera hints use the current bindings, including unbound commands and local labels", () => {
  for (const name of ["POV", "Tactical", "Orbit"]) {
    assert.ok(CAMERA_WORDS.includes("Tooltips/Hud/" + name + "Camera"));
    assert.ok(CAMERA_WORDS.includes("Tooltips/Hud/" + name + "Camera_description"));
  }
  const words = new Map([["UI/Commands/CmdFlightControlsLeft", "Port"], ["Tooltips/Hud/Pan", "Move view"]]);
  const local = (key: string) => {
    assert.ok(CAMERA_WORDS.includes(key), "missing camera localization " + key);
    return words.get(key) ?? null;
  };
  const keys = new Map([["CmdFlightControlsUp", "W"], ["CmdFlightControlsLeft", "A"], ["CmdToggleAutoTracking", "Ctrl-T"]]);
  const key = (cmd: string) => keys.get(cmd) ?? "";
  assert.deepEqual(cameraHints("pov", local, key), [
    { label: "Steer up", value: "W" }, { label: "Steer down", value: "" },
    { label: "Port", value: "A" }, { label: "Steer right", value: "" },
  ]);
  assert.deepEqual(cameraHints("tactical", local, key), [{ label: "Move view", value: "Right mouse button" }]);
  assert.deepEqual(cameraHints("orbit", local, key).map(row => row.value), ["Alt + Zoom", "Ctrl-T"]);
  keys.set("CmdToggleAutoTracking", "B");
  assert.equal(cameraHints("orbit", local, key)[1]!.value, "B");
});

test("Alt-wheel adjusts only the viewing angle, accumulates between frames and respects each camera's limits", () => {
  const { camera, controls, flight } = setup();
  camera.setViewOffset(1440, 900, -130, 0, 1440, 900);
  const eye = camera.position.clone();
  const shift = camera.projectionMatrix.elements[8]!;
  const notch = flightWheelDelta({ deltaY: -100, deltaMode: 0 });
  assert.equal(notch, -(120 ** 1.1));
  assert.equal(flightWheelDelta({ deltaY: -100, deltaMode: 0 }, true), -notch);
  assert.equal(flightWheelDelta({ deltaY: -3, deltaMode: 1 }), notch);
  assert.equal(flightWheelDelta({ deltaY: 1, deltaMode: 2 }), -notch);
  const settle = () => { for (let frame = 0; frame < 90; frame++) flight.stepFov(camera, 1 / 60); };
  flight.zoomFov(camera, notch);
  flight.zoomFov(camera, notch);
  flight.stepFov(camera, .016);
  assert.ok(camera.fov < 60 && camera.fov > 58);
  settle();
  assert.ok(Math.abs(camera.fov - (60 + MathUtils.radToDeg(notch * .001))) < 1e-6);
  assert.ok(Math.abs(camera.projectionMatrix.elements[8]! - shift) < 1e-6);
  assert.deepEqual(camera.position, eye);
  assert.deepEqual(controls.target, new Vector3());
  flight.zoomFov(camera, -10000); settle();
  assert.equal(camera.fov, MathUtils.radToDeg(.3));
  flight.zoomFov(camera, 10000); settle();
  assert.equal(camera.fov, MathUtils.radToDeg(1.3));
  flight.zoomFov(camera, notch);
  flight.change("tactical", camera, controls);
  settle();
  assert.equal(camera.fov, MathUtils.radToDeg(1));
  flight.zoomFov(camera, -10000); settle();
  assert.equal(camera.fov, MathUtils.radToDeg(.3));
  flight.zoomFov(camera, 10000); settle();
  assert.equal(camera.fov, MathUtils.radToDeg(1));
  flight.change("pov", camera, controls);
  flight.zoomFov(camera, notch); settle();
  assert.equal(camera.fov, MathUtils.radToDeg(1));
});

test("reselecting tactical midway through a manual lens change restores the default angle", () => {
  const { camera, controls, flight } = setup();
  flight.change("tactical", camera, controls);
  flight.zoomFov(camera, -600);
  flight.stepFov(camera, .04);
  assert.ok(camera.fov < MathUtils.radToDeg(1));
  flight.requestTacticalFocus();
  flight.stepFov(camera, .25);
  assert.equal(camera.fov, MathUtils.radToDeg(1));
  flight.change("orbit", camera, controls);
  flight.requestTacticalFocus();
  flight.stepFov(camera, .25);
  assert.equal(camera.fov, 60);
});

test("orbit re-selection releases manual FOV even after visiting the sight", () => {
  const { camera, controls, flight } = setup();
  flight.zoomFov(camera, -300);
  flight.stepFov(camera, .1);
  const manual = camera.fov;
  flight.change("pov", camera, controls);
  flight.change("orbit", camera, controls);
  assert.equal(camera.fov, manual);
  flight.change("orbit", camera, controls);
  flight.stepFov(camera, .1);
  assert.ok(Math.abs(camera.fov - 60) < 1e-6);
  flight.zoomFov(camera, 180);
  flight.resetOrbitFov();
  flight.stepFov(camera, .1);
  assert.ok(Math.abs(camera.fov - 60) < 1e-6);
});

test("attached tactical panning follows the focus and a return to orbit restores the previous distance", () => {
  const { camera, controls, flight } = setup();
  flight.change("tactical", camera, controls);
  assert.equal(controls.enablePan, true);
  assert.ok(Math.abs(camera.position.length() - 40_000 * Math.sqrt(3)) < 1e-8);
  const focus = new Vector3(120, 1, -32);
  const pan = new Vector3(0, 5, 0);
  const pivot = focus.clone().add(pan);
  flight.pivotShift(focus, controls.target, true);
  const next = focus.clone().addScalar(2);
  assert.deepEqual(flight.pivotShift(next, pivot, false), new Vector3(2, 2, 2));
  assert.deepEqual(flight.pivotShift(next, pivot, true), new Vector3(2, -3, 2));
  assert.ok(flight.tactical.drag(camera, controls, 30, 0));
  flight.change("orbit", camera, controls);
  assert.ok(!flight.tactical.detached);
  assert.equal(controls.enablePan, false);
  assert.ok(camera.position.distanceTo(new Vector3(0, 1, 1).setLength(600)) < 1e-8);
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
  flight.stepLook(.2, 1);
  update();
  assert.ok(direction().distanceTo(ahead) > 0.2);
  flight.center();
  flight.stepLook(.2, 1);
  update();
  assert.ok(direction().distanceTo(ahead) < 1e-6);
  for (const [delta, fov] of [[-1, 0.625], [-1, 0.25], [-1, 0.25], [1, 0.625], [1, 1]] as const) {
    flight.zoomPOV(camera, delta);
    flight.stepFov(camera, .35);
    assert.equal(camera.fov, MathUtils.radToDeg(fov));
  }
  const saved = camera.position.clone();
  flight.updatePOV(camera, controls, holder, NaN);
  assert.deepEqual(camera.position, saved);
  flight.change("tactical", camera, controls);
  flight.change("orbit", camera, controls);
  assert.equal(controls.enableRotate && controls.enableZoom, true);
  assert.deepEqual(camera.up, new Vector3(0, 1, 0));
  assert.ok(Math.abs(camera.position.length() - 600) < 1e-8);
  assert.ok(Math.abs(camera.position.y - 600 * Math.SQRT1_2) < 1e-8);
});

test("first-person wheel input crosses a signed threshold, plays once per actual step and cancels at bounds", () => {
  const { camera, controls, flight } = setup();
  flight.change("pov", camera, controls);
  for (const dz of [-80, 20, -60, NaN]) assert.equal(flight.wheelPOV(camera, dz), false);
  assert.equal(flight.wheelPOV(camera, -1), true);
  assert.equal(camera.fov, MathUtils.radToDeg(1));
  flight.stepFov(camera, .14);
  assert.ok(Math.abs(MathUtils.degToRad(camera.fov) - .5875) < 1e-8);
  flight.stepFov(camera, .21);
  assert.equal(camera.fov, MathUtils.radToDeg(.625));
  assert.equal(flight.wheelPOV(camera, -3000, true), true);
  assert.equal(camera.fov, MathUtils.radToDeg(.25));
  assert.equal(flight.wheelPOV(camera, -220), false);
  assert.equal(flight.wheelPOV(camera, 121), true);
  flight.stepFov(camera, .08);
  const partial = camera.fov;
  assert.equal(flight.zoomPOV(camera, -1), true);
  assert.equal(camera.fov, partial);
  flight.change("orbit", camera, controls);
  flight.stepFov(camera, .4);
  assert.equal(camera.fov, 60);
  flight.change("pov", camera, controls);
  flight.wheelPOV(camera, -110);
  flight.change("pov", camera, controls);
  assert.equal(flight.wheelPOV(camera, -11), false);
});

test("inertia changes the speed of Alt zoom while the eye stays still", () => {
  const { camera, flight } = setup();
  const eye = camera.position.clone();
  const before = MathUtils.degToRad(camera.fov);
  flight.zoomFov(camera, -200);
  flight.stepFov(camera, .05, .25);
  assert.ok(Math.abs(MathUtils.degToRad(camera.fov) - (before - .0125)) < 1e-8);
  flight.stepFov(camera, .05, 4);
  assert.ok(Math.abs(MathUtils.degToRad(camera.fov) - (before - .1)) < 1e-8);
  assert.deepEqual(camera.position, eye);
});

test("orbit free look changes the direction while the pivot, bank and eye stay fixed", () => {
  const { camera, controls, flight } = setup();
  const eye = camera.position.clone(), pivot = controls.target.clone();
  const render = () => {
    camera.lookAt(controls.target);
    flight.updateOrbitLook(camera);
    return camera.getWorldDirection(new Vector3());
  };
  const forward = render();
  flight.freeLook(camera, 60, 20, controls.target);
  assert.equal(flight.lookingAround, true);
  flight.stepLook(.05, 1);
  const midway = render();
  flight.stepLook(.1, 2);
  const facing = render();
  assert.ok(midway.x > 0 && midway.x < facing.x && facing.y < midway.y && midway.y < 0);
  const angle = .005 * Math.PI / 3;
  assert.ok(Math.abs(facing.y + Math.sin(20 * angle)) < 1e-7);
  assert.ok(Math.abs(facing.x - Math.sin(60 * angle) * Math.cos(20 * angle)) < 1e-7);
  assert.ok(render().distanceTo(facing) < 1e-7);
  assert.deepEqual(camera.position, eye);
  assert.deepEqual(controls.target, pivot);
  flight.center();
  assert.equal(flight.lookingAround, false);
  flight.stepLook(.016, .25);
  assert.ok(render().distanceTo(forward) > .1);
  for (let n = 0; n < 150; n++) flight.stepLook(1 / 60, 1);
  assert.deepEqual(render(), forward);
});

test("a change of camera discards the previous look and tactical right drag is reserved for panning", () => {
  const { camera, controls, flight } = setup();
  flight.freeLook(camera, 10, 20, controls.target);
  flight.stepLook(.1, 1);
  flight.change("tactical", camera, controls);
  flight.freeLook(camera, 10, 20, controls.target);
  assert.equal(flight.lookingAround, false);
  flight.change("pov", camera, controls);
  const holder = { position: new Vector3(), quaternion: new Quaternion() };
  flight.updatePOV(camera, controls, holder, 45);
  assert.ok(camera.getWorldDirection(new Vector3()).distanceTo(new Vector3(0, 0, 1)) < 1e-6);
  flight.freeLook(camera, NaN, 15);
  assert.equal(flight.lookingAround, false);
  flight.freeLook(camera, 80, 40);
  flight.stepLook(.1, 1);
  flight.updatePOV(camera, controls, holder, 45);
  const turn = camera.getWorldDirection(new Vector3());
  assert.ok(Math.abs(turn.y + Math.sin(.04)) < 1e-7);
  flight.center();
  flight.stepLook(.2, 1);
  flight.updatePOV(camera, controls, holder, 45);
  assert.ok(camera.getWorldDirection(new Vector3()).distanceTo(new Vector3(0, 0, 1)) < 1e-6);
});
