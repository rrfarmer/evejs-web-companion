import assert from "node:assert/strict";
import test from "node:test";
import type { StarMapData } from "../app/api.ts";
import { eligibleJumpSystem, jumpDrive, jumpTargets, METRES_PER_LIGHT_YEAR as LY, readCynoBeacons, travelToBeacon } from "./capitalNavigation.ts";

const drive = { range: 7, fuelID: 17887, unitsPerLY: 1500 };
const source = 30000001;
const systems: StarMapData = {
  jumps: [],
  systems: [
    [source, 0, 0, 0, 0, 10000001, 0, "Start", 0.95],
    [30000002, 3 * LY, 4 * LY, 0, 0, 10000001, 0, "Near", 0.449],
    [30000003, 0, 0, 7 * LY, 0, 10000001, 0, "Boundary", 0.1],
    [30000004, 7.0002 * LY, 0, 0, 0, 10000001, 0, "Outside", -1],
    [30000005, LY, LY, 0, 0, 10000001, 0, "Restricted", 0.45],
    [30000006, LY, 0, 0, 0, 10000070, 0, "Pochven", -1],
  ],
};
const beacon = { structureID: 1030000000005, typeID: 35840, ownerID: 98000001, solarSystemID: 30000002, state: 1, itemName: "Alpha" };

test("capital navigation uses the fitted drive and the unrounded 3D distance for range and fuel", () => {
  assert.equal(jumpDrive({ 866: 1, 867: 0, 868: 1 }), null);
  assert.deepEqual(jumpDrive({ 866: 17887, 867: 7, 868: 1500 }), drive);
  assert.deepEqual(jumpTargets(systems, source, drive, null).map(t => [t.id, t.distance, t.fuel]), [
    [30000002, 5, 7500], [30000003, 7, 10500],
  ]);
  assert.deepEqual(jumpTargets(systems, source, drive, []), []);
  const rows = jumpTargets(systems, source, drive, [beacon, { ...beacon, solarSystemID: source },
    { ...beacon, structureID: 333, solarSystemID: 30000004 }]);
  assert.deepEqual(rows.map(row => [row.id, row.fuel, row.withinRange]), [[30000002, 7500, true], [30000004, 10500, false]]);
  assert.deepEqual(jumpTargets(systems, 31000001, drive, null), []);
  assert.equal(eligibleJumpSystem(30100000, 10000001, 0, -1), false);
  assert.equal(eligibleJumpSystem(31000001, 11000001, 0, -1), false);
  assert.equal(eligibleJumpSystem(30000002, 10000001, 0, undefined), false);
});

test("structure beacons decode the server's positional tuple, preserve a long ID and reject malformed replies", async () => {
  const read = await readCynoBeacons(async (service, method, args) => {
    assert.deepEqual([service, method, args], ["structureDirectory", "GetMyAccessibleOnlineCynoBeaconStructures", []]);
    return { type: "list", items: [[{ type: "long", value: "1030000000005" }, 35840, 98000001, 30000002, 1, { type: "wstring", value: "Alpha" }]] };
  });
  assert.deepEqual(read, [beacon]);
  await assert.rejects(readCynoBeacons(async () => null), /list/);
  await assert.rejects(readCynoBeacons(async () => ({ type: "list", items: [[1, 2]] })), /incomplete/);
  assert.deepEqual(await readCynoBeacons(async () => ({ type: "list", items: [] })), []);
});

test("structure travel is named, carries two IDs, and refuses stale ships, systems and docked orders", async () => {
  const calls: unknown[] = [];
  const act = async (...args: unknown[]) => { calls.push(args); return null; };
  const now = async () => ({ inSpace: true, shipID: 22, solarSystemID: source });
  await assert.rejects(travelToBeacon(act, now, 44, source, beacon, "jump"), /changed/);
  await assert.rejects(travelToBeacon(act, now, 22, source + 2, beacon, "jump"), /changed/);
  await assert.rejects(travelToBeacon(act, now, 22, source, { ...beacon, solarSystemID: source }, "jump"), /another/);
  await assert.rejects(travelToBeacon(act, async () => ({ ...await now(), inSpace: false }), 22, source, beacon, "bridge"), /Undock/);
  assert.deepEqual(calls, []);
  for (const how of ["bridge", "jump", "group"] as const) await travelToBeacon(act, now, 22, source, beacon, how);
  assert.deepEqual(calls, [
    ["structureCynoBeaconMgr", "CmdBridgeToStructureBeacon", [beacon.structureID, beacon.solarSystemID]],
    ["structureCynoBeaconMgr", "CmdJumpToStructureBeacon", [beacon.structureID, beacon.solarSystemID]],
    ["structureCynoBeaconMgr", "CmdGroupJumpToStructureBeacon", [beacon.structureID, beacon.solarSystemID]],
  ]);
});
