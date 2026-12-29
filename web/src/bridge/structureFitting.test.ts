import assert from "node:assert/strict";
import test from "node:test";
import { DogmaItem, loadSimulatedShip, type DogmaTypeFacts } from "./dogma/location.ts";
import { simulatedSlotLayout, type SimulatedShip } from "./dogma/simulation.ts";
import { missingStructureCharges, serviceQuestion, structureFuelPerDay } from "./structureFitting.ts";

test("structure fuel sums adjusted hourly rates for online modules before converting to days", () => {
  const hull = new DogmaItem("structure", 35832, null);
  const rates = [7.5, 3.125, 9, 0, NaN, -1];
  for (const [index, typeID] of [35894, 35892, 35881, 35922, 35925, 35877].entries()) {
    const item = new DogmaItem(String(index), typeID, null);
    if (index !== 2) item.activeEffects.add(16);
    hull.fitted.set(item.key, item);
  }
  assert.equal(structureFuelPerDay(hull, (item, id) => {
    assert.equal(id, 2109);
    assert.notEqual(item.key, "2");
    return rates[Number(item.key)]!;
  }), 255);
  for (const item of hull.fitted.values()) item.activeEffects.clear();
  assert.equal(structureFuelPerDay(hull, () => assert.fail("offline")), 0);
});

test("a docked structure gunner sees the service's live fuel bonus, even when the base rate differs", () => {
  const service = new DogmaItem("123", 35894, null);
  service.activeEffects.add(16);
  const ship = { fitted: new Map([[service.key, service]]) };
  const live = new Map([[service.key, new Map([[2109, 7.5]])]]);
  assert.equal(structureFuelPerDay(ship, () => 10, live), 180);
  live.get(service.key)!.set(2109, 0);
  assert.equal(structureFuelPerDay(ship, () => 10, live), 0);
  assert.equal(structureFuelPerDay(ship, () => 10), 240);
});

test("a Standup reload can reach inventory before the charge row, but must still belong to the same launcher", () => {
  const launcher = { key: "42", flagID: 27, typeID: 35922, online: true };
  const slot = { family: "high" as const, index: 0, module: {
    itemID: 42, typeID: 35922, online: true, groupID: 1562, charge: { itemID: 90, typeID: 37848, quantity: 40 },
  } };
  const slots = [slot, slot];
  assert.deepEqual(missingStructureCharges(slots, [launcher], []), [{ flagID: 27, typeID: 37848 }]);
  assert.deepEqual(missingStructureCharges(slots, [launcher], [{ flagID: 27, typeID: 111 }]), []);
  assert.deepEqual(missingStructureCharges(slots, [{ ...launcher, key: "43" }], []), []);
  assert.deepEqual(missingStructureCharges(slots, [{ ...launcher, flagID: 28 }], []), []);
  slot.module.charge.quantity = 0;
  assert.deepEqual(missingStructureCharges(slots, [launcher], []), []);
});

test("fitting questions distinguish suspending a service from removing it", () => {
  for (const action of ["Offline", "Remove"] as const) {
    assert.equal(serviceQuestion(35894, action), `Ask${action}CloneStructureService`);
    assert.equal(serviceQuestion(35892, action), `Ask${action}MarketStructureService`);
    for (const id of [35878, 35881, 35877, 35891, 45550, 35886]) {
      assert.equal(serviceQuestion(id, action), `Ask${action}IndustryStructureService`);
    }
    assert.equal(serviceQuestion(35895, action), `Ask${action}StructureService`);
  }
});

test("a simulated structure has service slots instead of subsystems and uses the same flags as a live structure", () => {
  function services(categoryID: number, count: number) {
    const hull: DogmaTypeFacts = {
      groupID: 1657, categoryID, attributes: [[2056, count]], effects: [], requiredSkills: [], published: true,
    };
    const view = loadSimulatedShip({ types: { 35832: hull }, effects: {}, attributes: {} }, 35832,
      { characterID: 1, typeID: 1373, securityStatus: 0 }, null);
    const simulation: SimulatedShip = { ...view, selectedDrones: new Map(), cargo: new Map(), changed: false, ghosts: 0 };
    const layout = simulatedSlotLayout(simulation);
    if (categoryID === 65) assert.equal(layout.some(slot => slot.family === "subsystem"), false);
    return layout.filter(slot => slot.family === "service" && slot.present).map(slot => slot.flagID);
  }
  assert.deepEqual(services(65, 3), [164, 165, 166]);
  assert.deepEqual(services(65, 9), [164, 165, 166, 167, 168, 169, 170, 171]);
  assert.deepEqual(services(6, 3), []);
});
