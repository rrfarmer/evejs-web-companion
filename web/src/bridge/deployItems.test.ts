import test from "node:test";
import assert from "node:assert/strict";
import { deployableSelection, deploymentSource, deploymentStacks, launchForSelf } from "./deployItems.ts";

const flight = { inSpace: true, shipID: 504, solarSystemID: 30002249 };
const cargo = { kind: "cargo" } as const;
const types = new Map([[59630, true], [33474, false]]);
const device = { itemID: 203, typeID: 59630 };
const depot = { itemID: 1054657192170, typeID: 33474 };
const other = { itemID: 205, typeID: 16274 };

test("only the current ship and its own holds can supply a deployment", () => {
  assert.deepEqual(deploymentSource(flight, cargo), { shipID: 504, systemID: 30002249, hold: "cargo" });
  assert.equal(deploymentSource(flight, { kind: "shipBay", bay: "fuel" })?.hold, "fuel");
  for (const place of [{ kind: "container", itemID: 3 }, { kind: "hangar" }, { kind: "shipBay", bay: "other" },
    { kind: "hangarShip", shipID: 504 }] as const) assert.equal(deploymentSource(flight, place), null);
  for (const status of [null, { ...flight, inSpace: false }, { ...flight, structureID: 504 }, { ...flight, shipID: 0 }]) {
    assert.equal(deploymentSource(status, cargo), null);
  }
});

test("mixed drags keep one unit of each deployable stack and put singleton stacks first", () => {
  const selection = deployableSelection([device, other, depot, device], types);
  assert.deepEqual(selection, [device, depot]);
  assert.deepEqual(deploymentStacks(selection, [{ ...device, quantity: 4 }, { ...depot, quantity: -1 }]),
    [[depot.itemID, 1], [device.itemID, 1]]);
  assert.deepEqual(deployableSelection([device, { ...device, itemID: -1 }], types), []);
  assert.deepEqual(deployableSelection([other], types), []);
});

test("losing any selected item, its type or the hold invalidates the batch", () => {
  const present = { ...device, quantity: 2 };
  for (const rows of [null, [], [{ ...present, typeID: 10 }], [{ ...present, quantity: 0 }]]) {
    assert.throws(() => deploymentStacks([device], rows), /cargo changed/);
  }
  assert.throws(() => deploymentStacks([device, depot], [present]), /cargo changed/);
});

test("one list of pairs is sent on behalf of the pilot and each named error is displayed once", async () => {
  const calls: unknown[] = [];
  const notify = { type: "dict", entries: [["notify", "Too close to the station."]] };
  const { refusals: errors, byStack } = await launchForSelf(async (...call) => {
    calls.push(call);
    return { type: "dict", entries: [
      [203, { type: "list", items: [711] }],
      [204, { type: "list", items: [["CustomNotify", {}]] }],
      [205, { type: "list", items: [["CantInHighSecSpace", {}]] }],
      [206, { type: "list", items: [["CustomNotify", notify]] }],
    ] };
  }, [[203, 1], [204, 1], [205, 1], [206, 1]], 710);
  assert.deepEqual(calls, [["ship", "Drop", [{ type: "list", items: [[203, 1], [204, 1], [205, 1], [206, 1]] }, 710, false]]]);
  assert.deepEqual([...byStack], [[203, [711]], [204, []], [205, []], [206, []]]);
  assert.equal(errors.size, 2);
  assert.deepEqual(errors.get("CustomNotify"), { values: notify, fallback: "Too close to the station." });
  assert.match(errors.get("CantInHighSecSpace")!.fallback, /high security/);
});
