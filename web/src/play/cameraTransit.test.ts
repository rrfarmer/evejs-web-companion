import test from "node:test";
import assert from "node:assert/strict";
import { MathUtils, PerspectiveCamera, Vector3 } from "three";
import { defaultTacticalEye, restoredOrbitDistance, tacticalDirection } from "./cameraTransit.ts";
import { FlightCamera } from "./flightCamera.ts";

const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} vs ${expected}`);
const close = (actual: Vector3, expected: Vector3) => near(actual.distanceTo(expected), 0);
function setup() {
  const camera = new PerspectiveCamera(60);
  camera.position.set(300, -200, 400);
  const controls = {
    target: new Vector3(), enablePan: false, enableRotate: true, enableZoom: true,
    minDistance: 30, maxDistance: 800_000,
  };
  return { camera, controls, flight: new FlightCamera() };
}

test("Tactical keeps azimuth, rises above the plane and has a stable vertical fallback", () => {
  const expected = new Vector3(3, 5, 4).normalize();
  for (const y of [-1e6, 0, 1e6]) close(tacticalDirection(new Vector3(3, y, 4)), expected);
  for (const direction of [new Vector3(), new Vector3(0, -1, 0), new Vector3(NaN, 2, 1)]) {
    close(tacticalDirection(direction), new Vector3(-1, Math.SQRT2, -1).normalize());
  }
});

test("Tactical and Orbit have independent zoom memories and share the new bearing", () => {
  const { camera, controls, flight } = setup();
  const initial = camera.position.length();
  flight.change("tactical", camera, controls);
  close(camera.position, new Vector3(3, 5, 4).setLength(40_000 * Math.sqrt(3)));
  camera.position.set(-4, -8, 3).setLength(23_000);
  flight.change("orbit", camera, controls);
  close(camera.position, new Vector3(-4, -8, 3).setLength(initial));
  camera.position.set(1, -8, 0).setLength(6_000);
  flight.change("tactical", camera, controls);
  close(camera.position, new Vector3(1, 1, 0).setLength(23_000));
  flight.change("orbit", camera, controls);
  near(camera.position.length(), 6_000);
});

test("returning to a new hull maps Orbit zoom to the new range and enforces the minimum", () => {
  const limits = { minDistance: 15_000, maxDistance: 800_000 };
  near(restoredOrbitDistance(400_015, 30, 800_000, limits), 407_500);
  near(restoredOrbitDistance(0, 30, 800_000, limits), 15_000 + (.2 + 30 / 800_000) ** 9 * 785_000);
  near(restoredOrbitDistance(1e7, 30, 800_000, limits), 800_000);
  const { camera, controls, flight } = setup();
  flight.change("tactical", camera, controls, { limits: { minDistance: 77_000, maxDistance: 700_000 } });
  near(camera.position.length(), 77_000);
  flight.change("orbit", camera, controls, { limits });
  near(camera.position.length(), restoredOrbitDistance(Math.sqrt(290000), 30, 800_000, limits));
});

test("the moving focus is applied once and the eye and aim offsets follow wall time", () => {
  const { camera, controls, flight } = setup();
  const start = new Vector3(1100, 123, -5000);
  controls.target.copy(start);
  const offset = camera.position.clone();
  const original = camera.position.add(start).clone();
  flight.change("tactical", camera, controls, { focus: start, animateAt: 500 });
  const end = camera.position.clone();
  const duration = 400 + original.distanceTo(end) * .002;
  const originalAim = start.clone().sub(offset.setLength(defaultTacticalEye().length() / 5));
  flight.transit.render(camera, controls.target, 500);
  close(camera.position, original);
  close(controls.target, originalAim);
  flight.transit.restore(camera, controls.target);
  const moved = new Vector3(50, -24, 100);
  close(flight.pivotShift(start.clone().add(moved), controls.target, false), moved);
  camera.position.add(moved);
  controls.target.add(moved);
  for (const t of [.25, .5, .75]) {
    flight.transit.render(camera, controls.target, 500 + t * duration);
    const smooth = t * t * (3 - 2 * t);
    close(camera.position, original.clone().lerp(end, smooth).add(moved));
    close(controls.target, originalAim.clone().lerp(start, smooth).add(moved));
  }
  flight.transit.render(camera, controls.target, 501 + duration);
  close(camera.position, end.clone().add(moved));
  close(controls.target, start.clone().add(moved));
  assert.equal(flight.transit.active, false);
});

test("rapid reversal starts at the visible pose and never saves the transitional distance", () => {
  const { camera, controls, flight } = setup();
  const orbit = camera.position.length();
  flight.change("tactical", camera, controls, { animateAt: 0 });
  flight.transit.render(camera, controls.target, 150);
  const eye = camera.position.clone(), aim = controls.target.clone();
  flight.change("orbit", camera, controls, { animateAt: 150 });
  flight.transit.render(camera, controls.target, 150);
  close(camera.position, eye);
  close(controls.target, aim);
  flight.transit.render(camera, controls.target, 800);
  near(camera.position.length(), orbit);
  close(controls.target, new Vector3());
  flight.change("tactical", camera, controls);
  near(camera.position.length(), defaultTacticalEye().length());
});

test("the longest handoff lasts 600 ms and an explicit stop leaves no offsets", () => {
  const { camera, controls, flight } = setup();
  camera.position.set(0, 0, 750_000);
  flight.change("tactical", camera, controls, { animateAt: 0 });
  const destination = camera.position.clone();
  flight.transit.render(camera, controls.target, 599);
  assert.ok(flight.transit.active);
  assert.ok(flight.transit.blocksManual(599));
  assert.ok(!flight.transit.blocksManual(600));
  flight.transit.render(camera, controls.target, 600);
  assert.ok(!flight.transit.active);
  close(camera.position, destination);
  flight.change("orbit", camera, controls, { animateAt: 600 });
  flight.transit.render(camera, controls.target, 750);
  flight.transit.stop(camera, controls.target);
  flight.transit.render(camera, controls.target, 800);
  near(camera.position.length(), 750_000);
  close(controls.target, new Vector3());
  assert.ok(!flight.transit.active);
});

test("Orbit returns along the current first-person sight line at the saved Orbit distance", () => {
  const { camera, controls, flight } = setup();
  const distance = camera.position.length();
  flight.change("pov", camera, controls);
  camera.position.set(60, 0, 20);
  controls.target.set(120, 0, 40);
  flight.change("orbit", camera, controls, { animateAt: 200 });
  assert.ok(!flight.transit.active);
  close(camera.position, new Vector3(-3, 0, -1).setLength(distance));
  close(controls.target, new Vector3());
  near(camera.fov, 60);
});

test("Tactical ignores the cockpit sight line and reduced motion bypasses transit", () => {
  const { camera, controls, flight } = setup();
  flight.change("pov", camera, controls, { animateAt: 0 });
  camera.position.set(0, 0, 20);
  controls.target.set(0, 0, 30);
  flight.change("tactical", camera, controls, { animateAt: 200 });
  assert.ok(!flight.transit.active);
  close(camera.position, tacticalDirection(defaultTacticalEye()).setLength(defaultTacticalEye().length()));
  near(camera.fov, MathUtils.radToDeg(1));
  flight.change("orbit", camera, controls);
  assert.ok(!flight.transit.active);
  near(camera.fov, 60);
});
