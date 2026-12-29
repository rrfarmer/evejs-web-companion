import assert from "node:assert/strict";
import test from "node:test";
import { completeCourier, courierPackageActions, useCourierPackage } from "./courierPackage.ts";

const wrap = { typeID: 3468, itemID: 1990009123, ownerID: 7, locationID: 60008494, flagID: 4,
  categoryID: 2, groupID: 649, quantity: 1, singleton: true };

test("a courier package can be identified in transit and delivered directly from the pilot's docked item hangar", () => {
  assert.deepEqual(courierPackageActions(wrap, wrap, wrap.locationID, 7), { find: true, deliver: true });
  assert.deepEqual(courierPackageActions(wrap, undefined, null, 7), { find: true, deliver: false });
  for (const changed of [{ ownerID: 8 }, { locationID: 60008495 }, { flagID: 5 }, { singleton: false }, { itemID: 18 }]) {
    assert.deepEqual(courierPackageActions(wrap, { ...wrap, ...changed }, wrap.locationID, 7), { find: true, deliver: false });
  }
  for (const changed of [{ typeID: 3812 }, { groupID: 12 }]) {
    assert.deepEqual(courierPackageActions({ ...wrap, ...changed }, wrap, wrap.locationID, 7), { find: false, deliver: false });
  }
});

function scene(id: number | null = 27, confirm = true, done = true) {
  const events: unknown[] = [];
  const flow = {
    async courierWrapContractID(itemID: number) { events.push(["lookup", itemID]); return id; },
    sayDialog(key: string) { events.push(key); },
    async askClientDialogWith(key: string, _values: unknown, _fallback: string, suppress?: boolean) {
      events.push([key, suppress]);
      return confirm;
    },
    async endContract(contractID: number, status: number) { events.push(["end", contractID, status]); return done; },
  };
  const open = (contractID: number) => events.push(["show", contractID]);
  return { events, flow, open };
}

test("Find Contract uses the server's contract ID, leaving the package intact", async () => {
  const { flow, open, events } = scene();
  await useCourierPackage(flow, wrap.itemID, "find", open);
  assert.deepEqual(events, [["lookup", wrap.itemID], ["show", 27]]);
});

test("a missing package, a declined prompt and a refused delivery never report success", async () => {
  const missing = scene(null);
  await useCourierPackage(missing.flow, wrap.itemID, "deliver", missing.open);
  assert.deepEqual(missing.events, [["lookup", wrap.itemID], "ConContractNotFoundForCrate"]);
  const decline = scene(27, false);
  await completeCourier(decline.flow, 27);
  assert.deepEqual(decline.events, [["ConConfirmComplete", true]]);
  const refused = scene(27, true, false);
  await completeCourier(refused.flow, 27);
  assert.deepEqual(refused.events, [["ConConfirmComplete", true], ["end", 27, 4]]);
});

test("Deliver Courier Package asks once and reports delivery only after completion", async () => {
  const { flow, open, events } = scene();
  await useCourierPackage(flow, wrap.itemID, "deliver", open);
  assert.deepEqual(events, [
    ["lookup", wrap.itemID], ["ConConfirmComplete", true], ["end", 27, 4], "ConCourierContractDelivered",
  ]);
});
