import test from "node:test";
import assert from "node:assert/strict";
import { Euler, Quaternion, Vector3 } from "three";
import { FLIGHT_KEYS, FlightSteering, steeringDirection } from "./flightSteering.ts";
import { commandForKey } from "./shortcutKeys.ts";

const near = (a: Vector3, b: Vector3) => assert.ok(a.distanceTo(b) < 1e-7, `${a.toArray()} differs from ${b.toArray()}`);
const hull = (yaw: number, pitch: number, roll: number) =>
  new Quaternion().setFromEuler(new Euler(-pitch, -yaw, roll, "YXZ")).multiply(new Quaternion(0, 1, 0, 0));
const key = (code: string, shiftKey = false, altKey = false) => ({ code, ctrlKey: false, metaKey: false, altKey, shiftKey });

test("first-person controls follow the ship's bank while orbit and tactical remain level", () => {
  const q = hull(0, 0, Math.PI / 2);
  const up = { pitch: -.2, yaw: 0 };
  const left = { pitch: 0, yaw: .35 };
  near(steeringDirection(q, up, true), new Vector3(-Math.sin(.2), 0, Math.cos(.2)));
  near(steeringDirection(q, up, false), new Vector3(0, Math.sin(.2), Math.cos(.2)));
  near(steeringDirection(q, left, true), new Vector3(0, Math.sin(.35), Math.cos(.35)));
  near(steeringDirection(q, left, false), new Vector3(Math.sin(.35), 0, Math.cos(.35)));
});

test("combined steering in a bank matches local yaw and pitch in the server's coordinates", () => {
  const local = new Euler(-.4, .17, 0, "YXZ");
  for (const yaw of [-2, .45]) for (const pitch of [-Math.PI / 2, .76, Math.PI / 2]) for (const bank of [-.6, .4]) {
    const expected = new Vector3(0, 0, 1).applyEuler(local).applyEuler(new Euler(pitch, yaw, bank, "YXZ"));
    const q = hull(yaw, pitch, bank);
    near(steeringDirection(q, { pitch: local.x, yaw: local.y }, true), expected);
    near(steeringDirection(q, { pitch: 0, yaw: 0 }, true), new Vector3(0, 0, 1).applyEuler(new Euler(pitch, yaw, bank, "YXZ")));
    assert.ok(Math.abs(steeringDirection(q, { pitch: -.5, yaw: -.35 }, false).length() - 1) < 1e-7);
  }
  const vertical = hull(1, -Math.PI / 2, 0);
  near(steeringDirection(vertical, { pitch: -.5, yaw: 0 }, false), new Vector3(0, 1, 0));
  assert.ok(steeringDirection(vertical, { pitch: -.5, yaw: 0 }, true).y < .9);
});

test("the steering interval follows the park clock and emits only during controllable flight", () => {
  const keys = new FlightSteering();
  const right = key("ArrowRight");
  keys.keyDown(right, FLIGHT_KEYS[commandForKey(right)!]);
  assert.equal(keys.step("STOP", 50), null);
  const first = keys.step("GOTO", 100)!;
  assert.ok(first.yaw < 0 && first.pitch === 0);
  for (let t = 100; t <= 500; t += 20) assert.equal(keys.step("GOTO", t), null);
  assert.ok(keys.step("ORBIT", 501)!.yaw < first.yaw);
  assert.equal(keys.step("WARP", 552), null);
  assert.equal(keys.step("WARP", 1100), null);
  const fresh = keys.step("FOLLOW", 1150)!;
  assert.equal(fresh.yaw, first.yaw);
  keys.keyUp(right);
  assert.equal(keys.step("FOLLOW", 1300), null);
  assert.equal(keys.step("FOLLOW", 1900), null);
});

test("modified bindings require their exact modifiers, including after another key is released", () => {
  const keys = new FlightSteering();
  const shifted = key("KeyW", true);
  keys.step("GOTO", 100);
  keys.keyDown(shifted, "up");
  keys.keyDown(key("AltLeft", true, true));
  assert.equal(keys.step("GOTO", 200), null);
  keys.keyUp(key("AltLeft", true));
  assert.ok(keys.step("GOTO", 250)!.pitch < 0);
  keys.keyUp(key("ShiftLeft"));
  assert.equal(keys.step("GOTO", 500), null);
  assert.equal(keys.step("GOTO", 950), null);
  keys.keyDown(key("ShiftLeft", true));
  assert.ok(keys.step("GOTO", 1000)!.pitch < 0);
  keys.clear();
  assert.equal(keys.step("GOTO", 1500), null);
});

test("holding two axes saturates both, pausing the sim freezes input and release decays to level", () => {
  const keys = new FlightSteering();
  const down = key("ArrowDown"), left = key("ArrowLeft");
  keys.step("GOTO", 500);
  keys.keyDown(down, "down");
  keys.keyDown(left, "left");
  for (let i = 0; i < 80; i++) assert.equal(keys.step("GOTO", 500), null);
  const calls = [];
  for (let i = 1; i <= 100; i++) {
    const axes = keys.step("GOTO", 500 + i * 20);
    if (axes) calls.push(axes);
  }
  assert.equal(calls.length, 5);
  assert.deepEqual(calls.at(-1), { yaw: 1.3, pitch: 1.3 });
  keys.keyUp(down);
  keys.keyUp(left);
  for (let i = 1; i <= 80; i++) keys.step("GOTO", 2500 + i * 20);
  assert.equal(keys.active, false);
  assert.equal(keys.step("GOTO", 6000), null);
});

test("a tap between calls queues the return to neutral, and clock or session changes clear held input", () => {
  const keys = new FlightSteering();
  const left = key("ArrowLeft");
  keys.step("ORBIT", 0);
  keys.keyDown(left, "left");
  assert.ok(keys.step("ORBIT", 20)!.yaw > 0);
  keys.keyUp(left);
  assert.equal(keys.step("ORBIT", 30), null);
  const neutral = keys.step("ORBIT", 421)!;
  assert.ok(neutral.yaw === 0 && neutral.pitch === 0);
  assert.equal(keys.step("ORBIT", 910), null);
  keys.keyDown(left, "left");
  assert.ok(keys.step("ORBIT", 990));
  assert.equal(keys.step("ORBIT", 10), null);
  assert.equal(keys.step("ORBIT", 1240), null);
  keys.keyDown(left, "left");
  keys.reset();
  keys.step("GOTO", 4000);
  assert.equal(keys.step("GOTO", 4500), null);
});
