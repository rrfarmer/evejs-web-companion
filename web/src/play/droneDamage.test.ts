import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeLayerDamageValues, type DogmaLayerDamage } from "../bridge/boundDogma.ts";
import { readKeyVal, type JsonValue } from "../bridge/wire.ts";
import { DroneBayTracker, droneHealth, invalidatedDrones } from "./droneDamage.ts";

const then = 1798000000000;
const stamp = { type: "long", value: String(BigInt(then) * 10000n + 116444736000000000n) };
const record = (name = "utillib.KeyVal", shield: JsonValue = [{ type: "real", value: 0.25 }, 5000, stamp]) => ({
  type: "object", name, args: { type: "dict", entries: [
    ["shieldInfo", shield], ["armorDamage", { type: "real", value: 60 }], ["hullDamage", 30],
  ] },
});
const [sample] = decodeLayerDamageValues({ type: "dict", entries: [[104, record()]] }) as [DogmaLayerDamage];
const attr = (id: number) => id === 265 ? 240 : id === 9 ? 60 : null;

test("KeyVal accepts the two supported import paths and rejects unrelated objects", () => {
  for (const name of ["util.KeyVal", "utillib.KeyVal"]) assert.equal(readKeyVal(record(name), "hullDamage"), 30);
  for (const name of ["misc.KeyVal", "utillib.Other"]) assert.equal(readKeyVal(record(name), "hullDamage"), undefined);
  assert.equal(readKeyVal({ ...record(), args: { entries: [["hullDamage", 90]] } }, "hullDamage"), undefined);
});

test("a native in-bay sample recharges on simulation time and applies fitted armor and hull HP", () => {
  assert.deepEqual(sample.shieldSample, { fraction: 0.25, tauMs: 5000, atMs: then });
  assert.equal(sample.shield, null);
  assert.deepEqual(droneHealth(sample, then - 100, attr), [0.25, 0.75, 0.5]);
  assert.deepEqual(droneHealth(sample, then + 5000, attr), [(1 - 0.5 * Math.exp(-1)) ** 2, 0.75, 0.5]);
  assert.equal(droneHealth(sample, then, () => null), null);
  assert.deepEqual(droneHealth({ ...sample, armorDamage: 0, hullDamage: 0 }, null, () => null), [0.25, 1, 1]);
  assert.deepEqual(droneHealth({ ...sample, armorDamage: 250, hullDamage: -1 }, null, attr), [0.25, 0, 1]);
});

test("legacy hit point lists keep their own max HP and never become recharge samples", () => {
  const [d] = decodeLayerDamageValues({ type: "dict", entries: [[104, record("util.KeyVal", { type: "list", items: [30, 100, 2] })]] });
  assert.ok(d);
  assert.equal(d.shieldSample, null);
  assert.deepEqual(droneHealth({ ...d, armorMax: 120, hullMax: 120 }, then + 10000, () => null), [0.3, 0.5, 0.75]);
});

test("repair, control loss and damage notices target just the affected drones", () => {
  assert.deepEqual(invalidatedDrones("OnRepairDone", [{ type: "list", items: [{ type: "long", value: "104" }, 109] }]), [104, 109]);
  assert.deepEqual(invalidatedDrones("OnDroneControlLost", [104]), [104]);
  assert.deepEqual(invalidatedDrones("OnDamageStateChange", [104, {}]), [104]);
  assert.deepEqual(invalidatedDrones("OnOther", [104]), []);
});

test("launch, re-entry, repair and hull changes prevent stale replies from overwriting damage", async () => {
  const requests: number[][] = [], answers: Array<(data: Map<number, DogmaLayerDamage>) => void> = [];
  let changes = 0;
  const tracker = new DroneBayTracker(ids => {
    requests.push(ids);
    return new Promise(resolve => answers.push(resolve));
  }, () => { changes++; });
  tracker.setBay(51, []);
  tracker.setBay(51, [104, 104]);
  tracker.setBay(51, [104]);
  tracker.setBay(51, []);
  tracker.setBay(51, [104]);
  assert.deepEqual(requests, [[104], [104]]);
  const flush = () => new Promise(resolve => setImmediate(resolve));
  answers[0]!(new Map([[104, sample]]));
  await flush();
  assert.equal(changes, 0);
  answers[1]!(new Map([[104, sample]]));
  await flush();
  assert.equal(tracker.sample(104), sample);
  tracker.invalidate([104]);
  assert.equal(tracker.sample(104), undefined);
  tracker.setBay(55, [104]);
  const repaired = { ...sample, armorDamage: 0, hullDamage: 0 };
  answers[3]!(new Map([[104, repaired]]));
  answers[2]!(new Map([[104, sample]]));
  await flush();
  assert.equal(tracker.sample(104), repaired);
  tracker.clear();
  assert.equal(tracker.sample(104), undefined);
});
