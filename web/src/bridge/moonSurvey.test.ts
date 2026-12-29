import assert from "node:assert/strict";
import test from "node:test";
import { unixMsToFiletime } from "./activity.ts";
import { decodeSurveyNotice, surveyDestination, type SurveyLaunch } from "./moonSurvey.ts";

const probeID = 4_200_000_000_000_001;
const origin = { x: 1.135e11, y: -42234.75, z: 13977 };
const launch: SurveyLaunch = { probeID, typeID: 18637, delayMs: 135000, expiryMs: 1_799_999_999_321, origin, range: 100_000_000 };
const record = (extra = {}) => ({
  type: "object", name: "utillib.KeyVal",
  args: { type: "dict", entries: Object.entries({
    probeID: { type: "long", value: String(probeID) }, typeID: 18637,
    pos: [origin.x, { type: "real", value: origin.y }, origin.z],
    delay: 135000, expiry: { type: "long", value: String(unixMsToFiletime(launch.expiryMs) + 9999n) },
    maxScanRange: 100_000_000, ...extra,
  }) },
});

test("private survey events preserve large probe IDs, precise launch coordinates, expiry and unrounded ore", () => {
  assert.deepEqual(decodeSurveyNotice("OnNewMoonProbe", [record()]), { kind: "launch", launch });
  assert.deepEqual(decodeSurveyNotice("OnRemoveMoonProbe", [{ type: "long", value: String(probeID) }]), { kind: "remove", probeID });
  assert.deepEqual(decodeSurveyNotice("OnMoonScanComplete", [40000001, { type: "dict", entries: [
    [45491, 0.4334], ["45490", { type: "real", value: 0.5666 }],
  ] }]), { kind: "result", moonID: 40000001, products: [{ typeID: 45490, fraction: 0.5666 }, { typeID: 45491, fraction: 0.4334 }] });
  assert.deepEqual(decodeSurveyNotice("OnScanNoMaterials", [40000004]), { kind: "empty", celestialID: 40000004 });
});

test("ignore malformed launches and unrecognised results without inventing empty scans", () => {
  for (const extra of [{ delay: 0 }, { typeID: -1 }, { probeID: "9007199254740992" }, { pos: [0, 0] }, { pos: [1, 2, Infinity] },
    { pos: [1, 2, "0"] }, { expiry: -1 }, { maxScanRange: 0 }]) {
    assert.equal(decodeSurveyNotice("OnNewMoonProbe", [record(extra)]), null);
  }
  assert.equal(decodeSurveyNotice("OnNewProbe", [record()]), null);
  assert.equal(decodeSurveyNotice("OnMoonScanComplete", [40000001, null]), null);
  assert.equal(decodeSurveyNotice("OnRemoveMoonProbe", [0]), null);
});

const moon = (itemID: number, x: number, radius: number, groupID = 8, y = 0) => ({
  itemID, isGlobal: true, groupID, radius, position: { ...origin, x: origin.x + x, y: origin.y + y },
});
const velocity = { x: 30_000, y: 0, z: 0 };
test("range checks the global centre, while ordering uses the nearest surface and then the ID", () => {
  const edge = moon(1, launch.range, 50_000);
  assert.equal(surveyDestination(launch, velocity, [edge, moon(2, launch.range + 1, 50_002)]), 1);
  assert.equal(surveyDestination(launch, velocity, [moon(2, 2000, 400), moon(1, 1700, 30)]), 2);
  assert.equal(surveyDestination(launch, velocity, [moon(2, 2000, 400), moon(1, 1700, 100)]), 1);
});

test("a global planet blocks the shot, local objects do not, and a tangent counts", () => {
  const target = moon(1, 50_000, 400, 8, 400);
  const planet = moon(2, 25_000, 2000, 7);
  assert.equal(surveyDestination(launch, velocity, [target, planet]), null);
  assert.equal(surveyDestination(launch, velocity, [target, { ...planet, isGlobal: false }]), 1);
  assert.equal(surveyDestination(launch, velocity, [moon(1, 50_000, 400, 8, 401)]), null);
  assert.equal(surveyDestination(launch, velocity, [moon(1, -50_000, 400)]), null);
  assert.equal(surveyDestination(launch, { ...velocity, x: 0 }, [target]), null);
});
