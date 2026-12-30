import test from "node:test";
import assert from "node:assert/strict";
import type { ScanSite } from "../bridge/boundSmallServices.ts";
import {
  sensorLocations, sensorOrders, sensorWarpTarget, siteCorners, siteDisplay, siteKinds, visibleSensorLocations, waitsForSweep,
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
