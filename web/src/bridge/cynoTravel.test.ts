import test from "node:test";
import assert from "node:assert/strict";
import { createClientStore } from "../store/clientStore.ts";
import { currentCynoDestination, sendCynoOrder, type CynoDestination } from "./cynoTravel.ts";
import { cynoDirectory } from "./capitalNavigation.ts";
import type { JsonValue } from "./wire.ts";

const flight = { shipID: 123, inSpace: true, solarSystemID: 30002246 };
const origin = { shipID: flight.shipID, source: flight.solarSystemID };
const field = { solarSystemID: 30002249, beaconID: 900001 };
const mobile = { kind: "mobile", fleetID: 88, deployableID: 1990000160, beacon: { ...field, ownerID: 140000002 } } as const;
const member = { kind: "member", fleetID: 88, characterID: 140000002, beacon: { ...field, typeID: 21094 } } as const;
const structure = { kind: "structure", beacon: { solarSystemID: 30002249, structureID: 1020000012345, typeID: 35840,
  ownerID: 98000001, state: 1, itemName: "Ruchy" } } as const;

test("mobile and member beacons never interchange the system, device, character or field", async () => {
  const calls: unknown[] = [];
  const act = async (...args: unknown[]) => { calls.push(args); return null; };
  for (const how of ["jump", "bridge", "group"] as const) {
    for (const destination of [member, mobile, structure]) {
      await sendCynoOrder(act, async () => flight, { ...origin, how, destination });
    }
  }
  assert.deepEqual(calls, ["Jump", "Bridge", "GroupJump"].flatMap(verb => [
    ["beyonce", "Cmd" + verb + "ToFleetModuleBeacon", [140000002, 900001, 30002249]],
    ["beyonce", "Cmd" + verb + "ToFleetDeployableBeacon", [1990000160, 30002249, 900001]],
    ["structureCynoBeaconMgr", "Cmd" + verb + "ToStructureBeacon", [1020000012345, 30002249]],
  ]));
});

test("changing ship, system, structure seat or field invalidates orders from an open menu", async () => {
  const calls: unknown[] = [];
  const act = async (...args: unknown[]) => { calls.push(args); return null; };
  for (const destination of [mobile, member, structure]) {
    const order = { ...origin, how: "jump" as const, destination };
    for (const patch of [{ shipID: 124 }, { solarSystemID: 30002247 }, { inSpace: false }, { structureID: 123 }]) {
      await assert.rejects(sendCynoOrder(act, async () => ({ ...flight, ...patch }), order), /ship|Undock/);
    }
    await assert.rejects(sendCynoOrder(act, async () => ({ ...flight, solarSystemID: field.solarSystemID }),
      { ...order, source: field.solarSystemID }), /another solar system/);
  }
  const wrong: CynoDestination[] = [{ ...mobile, deployableID: 0 }, { ...mobile, beacon: { ...mobile.beacon, beaconID: -1 } },
    { ...mobile, beacon: { ...mobile.beacon, ownerID: NaN } }];
  for (const destination of wrong) await assert.rejects(sendCynoOrder(act, async () => flight, { ...origin, how: "jump", destination }), /unavailable/);
  assert.deepEqual(calls, []);

  const fleet = { ...createClientStore().fleet.get(), authoritativeFleetID: 88, jumpBeacons: { [member.characterID]: member.beacon },
    deployableBeacons: { [mobile.deployableID]: mobile.beacon } };
  for (const target of [mobile, member]) {
    assert.equal(currentCynoDestination(fleet, target), true);
    assert.equal(currentCynoDestination({ ...fleet, authoritativeFleetID: 89 }, target), false);
    assert.equal(currentCynoDestination({ ...fleet, jumpBeacons: {}, deployableBeacons: {} }, target), false);
  }
  assert.equal(currentCynoDestination(fleet, { ...mobile, beacon: { ...mobile.beacon, beaconID: 900002 } }), false);
  assert.equal(currentCynoDestination(fleet, { ...mobile, beacon: { ...mobile.beacon, ownerID: 3 } }), false);
  assert.equal(currentCynoDestination(fleet, { ...member, beacon: { ...member.beacon, solarSystemID: 30002247 } }), false);
});

test("the directory shares a pending read, expires at one minute and clears with the selected pilot", async () => {
  let time = 0, calls = 0;
  const directory = cynoDirectory(async () => { calls++; return { type: "list", items: [] }; }, () => time);
  const first = directory.read();
  assert.equal(directory.read(true), first);
  assert.deepEqual(await first, []);
  time = 59_999;
  assert.equal(directory.read(), first);
  time++;
  assert.notEqual(directory.read(), first);
  await directory.read();
  assert.equal(calls, 2);
  await directory.read(true);
  directory.clear();
  await directory.read();
  assert.equal(calls, 4);
});

test("a failed read can retry and an old pilot's late result cannot replace it", async () => {
  let finish!: (reply: JsonValue) => void, calls = 0;
  const directory = cynoDirectory(async () => {
    calls++;
    if (calls === 1) return new Promise<JsonValue>(resolve => { finish = resolve; });
    if (calls === 2) throw Error("Service unavailable");
    return { type: "list", items: [] };
  });
  const old = directory.read();
  directory.clear();
  await assert.rejects(directory.read(), /unavailable/);
  const fresh = directory.read();
  await fresh;
  finish({ type: "list", items: [[10, 35840, 98000001, 30000002, 1, "Old"]] });
  assert.equal((await old).length, 1);
  assert.equal(directory.read(), fresh);
  assert.deepEqual(await directory.read(), []);
});
