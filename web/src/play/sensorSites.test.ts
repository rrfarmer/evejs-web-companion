import test from "node:test";
import assert from "node:assert/strict";
import type { ScanSite } from "../bridge/boundSmallServices.ts";
import { EMPTY_RESULTS_HISTORY, lastResults, registerResults, sitesAsProbeResults, type ProbeResultEntry } from "../bridge/probeResults.ts";
import {
  sensorLocations, sensorSignatures, sensorSiteNames, sensorOrders, sensorWarpTarget, siteCorners, siteDisplay, siteKinds, visibleSensorLocations, waitsForSweep,
} from "./sensorSites.ts";

const rig: ScanSite = {
  siteID: 1990026318, position: [500_698_590_000, 0, 0], targetID: "ZVM-318",
  fields: { typeID: 35835, categoryID: 65, groupID: 1406 },
};
const landmark: ScanSite = {
  siteID: 401, position: [0, 1, 2], targetID: null, fields: { dungeonNameID: 48 },
};

function locations(access: ReadonlySet<number> | null, row: ScanSite = rig) {
  return sensorLocations({ structures: [row], staticSites: [landmark] }, access,
    (id, type) => id === rig.siteID && type === 35835 ? "Refinery" : null,
    id => id === 48 ? "Ancient ruin" : null);
}

test("the compass has all seven filters and only personal, shared and agent locations skip the sweep", () => {
  assert.deepEqual(siteKinds.map(kind => siteDisplay[kind].fallback),
    ["Anomalies", "Landmarks", "Personal", "Shared", "Signatures", "Structures", "Agent Objectives"]);
  assert.deepEqual(siteKinds.filter(waitsForSweep), ["anomaly", "landmark", "signature", "structure"]);
  assert.equal(siteCorners("structure"), "bracket_structure");
  assert.equal(siteCorners("landmark"), "bracket_landmark");
  assert.equal(siteCorners("signature", false), "bracket_sig_inaccurate");
  assert.equal(siteCorners("signature", true), "bracket_sig_accurate");
});

test("sites retain separate celestial IDs, scan codes and resolved names without duplicating visible structures", () => {
  const sites = locations(new Set());
  assert.deepEqual(sites.map(s => [s.kind, s.itemID, s.targetID, s.code]), [
    ["landmark", 401, "landmark:401", "Ancient ruin"],
    ["structure", 1990026318, "ZVM-318", "Refinery"],
  ]);
  assert.deepEqual(visibleSensorLocations(sites, [{ itemID: 1990026318 }]), [sites[0]]);
  assert.deepEqual(visibleSensorLocations(sites, []), sites);
  assert.deepEqual(locations(null), [sites[0]]);
  assert.deepEqual(locations(new Set([1990026318])), [sites[0]]);
});

test("incomplete locations introduce no synthetic targets", () => {
  for (const patch of [{ siteID: "9007199254740993" }, { targetID: null }, { position: [1, NaN, 3] },
    { position: [1, 2] }, { fields: { categoryID: 6, typeID: 601 } }]) {
    assert.equal(locations(new Set(), { ...rig, ...patch }).length, 1);
  }
  assert.deepEqual(sensorLocations({ structures: [], staticSites: [] }, new Set(), () => null, () => null), []);
});
test("structure wheels and shortcuts use the scan code, while celestial menus and landmarks warp by item", () => {
  const [a, b] = locations(new Set());
  const ruin = { ...a!, location: a! };
  const structure = { ...b!, location: b! };
  for (const source of ["menu", "bracket"] as const) {
    assert.deepEqual(sensorWarpTarget(ruin, source), { kind: "item", id: 401 });
    assert.deepEqual(sensorWarpTarget({ kind: "anomaly", targetID: "HOC-001", dungeonName: "" }, source),
      { kind: "scan", id: "HOC-001" });
  }
  assert.deepEqual(sensorWarpTarget(structure, "menu"), { kind: "item", id: 1990026318 });
  assert.deepEqual(sensorWarpTarget(structure, "bracket"), { kind: "scan", id: "ZVM-318" });
});


test("unresolved signatures have no travel orders and the warp limit does not hide Align or Save Location", () => {
  const own = { x: 0, y: 0, z: 0 };
  const signature = { kind: "signature", targetID: "ABC-123", dungeonName: "", position: [0, 0, 150_001] } as const;
  const accurate = { ...signature, accurate: true };
  assert.deepEqual(sensorOrders(signature, own, true), { warp: false, align: false, bookmark: false });
  assert.deepEqual(sensorOrders(accurate, own, true), { warp: true, align: true, bookmark: true });
  assert.deepEqual(sensorOrders(accurate, { ...own, z: 1 }, true), { warp: false, align: true, bookmark: true });
  assert.deepEqual(sensorOrders(accurate, own, false), { warp: false, align: false, bookmark: true });
  assert.deepEqual(sensorOrders(locations(new Set())[1]!, own, true), { warp: true, align: true, bookmark: true });
});

const sig: ScanSite = {
  siteID: 82, targetID: "ABC-032", position: [50, 20, -10],
  fields: { dungeonNameID: 87, deviation: 15555 },
};
const initial = sitesAsProbeResults([], [sig])[0]!;
const scan = {
  ...initial, certainty: .8, dungeonNameID: 456, strengthAttributeID: 211,
  data: [250_000, 10, -10] as const, pos: [1, 2, 3] as const,
};
const sense = (result: ProbeResultEntry, system = 22) =>
  sensorSignatures([sig], 22, { solarSystemID: system, results: [result] },
    id => id === 456 ? "Glass Nebula" : "Other")[0]!;

test("only a matching probe result can reveal the signature name on a tracked site", () => {
  assert.equal(initial.dungeonNameID, null);
  for (const row of [
    sense(initial), sense(scan, 23), sense({ ...scan, id: "XYZ-123" }),
    sense({ ...scan, scanGroupID: 8 }), sense({ ...scan, data: null }),
  ]) {
    assert.equal(row.dungeonName, "");
    assert.equal(row.accurate, false);
    assert.deepEqual(row.position, sig.position);
  }
});

test("a named partial signature stays on its tracker bearing and cannot be used for navigation", () => {
  for (const result of [scan, { ...scan, certainty: 1, data: 300 },
    { ...scan, certainty: 1, data: [scan.data, scan.pos] }, { ...scan, certainty: 1, data: [1, NaN, 3] as const }]) {
    const row = sense(result);
    assert.equal(row.dungeonName, "Glass Nebula");
    assert.equal(row.strength, 211);
    assert.deepEqual(row.position, sig.position);
    assert.equal(siteCorners("signature", row.accurate), "bracket_sig_inaccurate");
    assert.deepEqual(sensorOrders({ kind: "signature", ...row }, { x: 0, y: 0, z: 0 }, true),
      { align: false, bookmark: false, warp: false });
  }
});

test("a perfect hit moves the bracket to the returned point and preserves its name across later scans", () => {
  const history = registerResults(EMPTY_RESULTS_HISTORY, [scan]);
  const fix = registerResults(history, [{ ...scan, certainty: 1, dungeonNameID: null }]);
  const held = lastResults(registerResults(fix, []))[0]!;
  const row = sense({ ...held, pos: [0, 0, 0] });
  assert.equal(row.dungeonName, "Glass Nebula");
  assert.deepEqual(row.position, scan.data);
  assert.equal(siteCorners("signature", row.accurate), "bracket_sig_accurate");
  assert.deepEqual(sensorOrders({ kind: "signature", ...row }, { x: 0, y: 0, z: 0 }, true),
    { align: true, bookmark: true, warp: true });
});

test("one flight frame batches local name lookups and retries only unanswered messages", async () => {
  let now = 0;
  const batches: (readonly number[])[] = [];
  const read = sensorSiteNames(async ids => {
    batches.push(ids);
    if (batches.length === 1) return new Map<number, string | null>([[456, "Glass Nebula"], [42, null]]);
    return new Map([[84, "Landmark"]]);
  }, () => now);
  const turn = () => new Promise<void>(resolve => queueMicrotask(() => queueMicrotask(resolve)));
  for (const id of [456, 42, 84, 456, null, -1]) assert.equal(read(id), null);
  await turn();
  assert.deepEqual(batches, [[456, 42, 84]]);
  assert.equal(read(456), "Glass Nebula");
  now = 9_999;
  assert.equal(read(84), null);
  await turn();
  assert.equal(batches.length, 1);
  now++;
  assert.equal(read(42), null);
  assert.equal(read(84), null);
  await turn();
  assert.deepEqual(batches[1], [84]);
  assert.equal(read(84), "Landmark");
});
