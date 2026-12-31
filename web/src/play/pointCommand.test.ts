import assert from "node:assert/strict";
import test from "node:test";
import { Ray, Vector3 } from "three";
import { bindPointInput, pickPoint, pointAnchors, pointDestination, pointOrigin } from "./pointCommand.ts";
import { ModuleTargetOrders } from "./moduleTargetOrders.ts";

const carrier = { itemID: 5, position: { x: 7e12, y: -7e12, z: 3e12 } };
const fighter = (itemID: number, x: number, y: number, z: number) => ({
  itemID, position: { x: carrier.position.x + x, y: carrier.position.y + y, z: carrier.position.z + z },
});
const wing = [fighter(11, 1200, 500, 9400), fighter(12, 800, -300, 3400)];
const both = { ids: [11, 12], ship: false };

test("the Q guide stays on the carrier for a home view, or for a ship order with no fighters", () => {
  assert.deepEqual(pointAnchors(5, null, wing, both), [5]);
  assert.deepEqual(pointAnchors(5, 5, wing, both, [11]), [5]);
  assert.deepEqual(pointAnchors(5, 11, wing, { ship: true, ids: [] }), [5]);
  assert.deepEqual(pointAnchors(5, 11, wing, { ship: false, ids: [91] }), [5]);
  assert.deepEqual(pointOrigin(carrier, wing, [5])?.toArray(), [0, 0, 0]);
});

test("while looking away the anchor follows the same participating balls, including the carrier only when selected", () => {
  const anchors = pointAnchors(5, 11, wing, both);
  assert.deepEqual(anchors, [11, 12]);
  assert.deepEqual(pointOrigin(carrier, wing, anchors)?.toArray(), [1000, 100, -6400]);
  assert.deepEqual(pointOrigin(carrier, [wing[1]!, fighter(11, 1300, 300, -200)], anchors)?.toArray(), [1050, 0, -1600]);
  const mixed = pointAnchors(5, 91, wing, { ship: true, ids: [11, 11, 91] });
  assert.deepEqual(pointOrigin(carrier, wing, mixed)?.toArray(), [600, 250, -4700]);
  assert.equal(pointOrigin(carrier, [wing[0]!], anchors), null, "a disappearing anchor cancels the pick");
});

test("aim uses the squadrons assigned to that point ability even with the ship and other fighters selected", () => {
  const anchors = pointAnchors(5, 11, wing, { ...both, ship: true }, [12]);
  const origin = pointOrigin(carrier, wing, anchors)!;
  assert.deepEqual(origin.toArray(), [800, -300, -3400]);
  const goal = pointDestination(carrier, origin, new Vector3(30, 40, -100));
  assert.deepEqual(goal, [7e12 + 830, -7e12 - 260, 3e12 + 3500]);
  assert.deepEqual(origin.toArray(), [800, -300, -3400]);
});

test("a horizontal pick uses the fighters' plane and the upright pick keeps its distance as they move", () => {
  const origin = pointOrigin(carrier, wing, [11, 12])!;
  const start = origin.clone().add(new Vector3(300, 800, 400));
  const flat = pickPoint(new Ray(start, new Vector3(0, -1, 0)), origin, null)!;
  assert.deepEqual(flat.toArray(), [300, 0, 400]);
  assert.deepEqual(start.toArray(), [1300, 900, -6000]);
  const next = origin.clone().add(new Vector3(60, 40, -30));
  const eye = next.clone().add(new Vector3(980, 400, -360));
  const raised = pickPoint(new Ray(eye, new Vector3(-0.8, 0, 0.6)), next, flat)!;
  assert.ok(raised.distanceTo(new Vector3(180, 400, 240)) < 1e-8);
  assert.equal(Math.round(raised.length()), 500);
  assert.deepEqual(pointDestination(carrier, next, raised), [7e12 + 1240, -7e12 + 540, 3e12 + 6190]);
});

test("both signed intersections, the 4,000 km limit and parallel rays use the moving origin", () => {
  const p = new Vector3(2000, 500, -3500);
  const ray = (x: number, y: number, z: number, d: Vector3) => new Ray(p.clone().add(new Vector3(x, y, z)), d);
  const far = pickPoint(ray(6e6, 10, 0, new Vector3(0, -1, 0)), p, null)!;
  const away = pickPoint(ray(500, 10, 0, new Vector3(0, 1, 0)), p, null)!;
  assert.equal(far.x, 4e6);
  assert.equal(away.x, -4e6);
  const vertical = pickPoint(ray(3, 4, 30, new Vector3(0, 0, 1)), p, far)!;
  assert.ok(vertical.distanceTo(new Vector3(-2.4e6, -3.2e6, 0)) < 1e-7);
  assert.equal(pickPoint(ray(0, 10, 0, new Vector3(1, 0, 0)), p, null), null);
  assert.equal(pickPoint(ray(0, 10, 0, new Vector3(0, 1, 0)), p, far), null);
});

function flightSurface(steps: number) {
  const surface = new EventTarget() as HTMLElement, events: string[] = [];
  const detach = bindPointInput(surface, () => steps > 0, () => {
    events.push("pick");
    steps--;
  }, () => { steps = 0; events.push("cancel"); });
  for (const type of ["click", "dblclick", "contextmenu"]) {
    surface.addEventListener(type, () => events.push(type));
  }
  const send = (type: string, detail: number) => surface.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { detail }));
  const twice = () => { send("click", 1); send("click", 2); send("dblclick", 2); };
  return { send, twice, events, detach };
}

test("the double-click completing a point order cannot also fly the ship or activate a bracket", () => {
  const s = flightSurface(2);
  s.twice();
  assert.deepEqual(s.events, ["pick", "pick"]);
  s.twice();
  assert.deepEqual(s.events, ["pick", "pick", "click", "click", "dblclick"]);
  s.detach();
});

test("an elevation click followed by an extra click stays with the order, and a later single click selects normally", () => {
  const s = flightSurface(2);
  s.send("click", 1);
  s.twice();
  s.send("click", 1);
  assert.deepEqual(s.events, ["pick", "pick", "click"]);
  s.detach();
});

test("a three-point sweep keeps the guide after a double-click and still accepts the rotation", () => {
  const s = flightSurface(3);
  s.twice();
  s.send("click", 3);
  assert.deepEqual(s.events, ["pick", "pick", "pick"]);
  s.detach();
});

test("right-click over a model only cancels the guide, and the next right-click opens the menu", () => {
  const s = flightSurface(2);
  s.send("click", 1);
  assert.equal(s.send("contextmenu", 0), false);
  assert.equal(s.send("contextmenu", 0), true);
  assert.deepEqual(s.events, ["pick", "cancel", "contextmenu"]);
  const removed = flightSurface(2);
  removed.detach();
  removed.twice();
  assert.deepEqual(removed.events, ["click", "click", "dblclick"]);
  s.detach();
});

test("a right-click cancels the target cursor before an object menu can start a lock", () => {
  const model = new EventTarget() as HTMLElement;
  const orders = new ModuleTargetOrders();
  const detach = bindPointInput(model, () => false, () => assert.fail("unexpected point"),
    () => orders.release(null), () => orders.waitingForClick);
  let menus = 0;
  model.addEventListener("contextmenu", () => { menus++; orders.choose(42); });
  model.addEventListener("click", () => orders.choose(42));
  const right = () => model.dispatchEvent(new Event("contextmenu", { cancelable: true }));

  orders.prepare(1)("lock", true);
  orders.prepare(2)("passive", true);
  assert.equal(right(), false);
  assert.equal(orders.size, 0);
  assert.equal(menus, 0);
  assert.equal(right(), true);
  assert.equal(menus, 1);

  orders.prepare(3)("lock", true);
  model.dispatchEvent(Object.assign(new Event("click"), { detail: 1 }));
  assert.equal(orders.waitingForClick, false);
  assert.equal(orders.waiting(3), true);
  orders.release(42);
  assert.equal(orders.size, 0);
  detach();
});
