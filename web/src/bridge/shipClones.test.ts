import assert from "node:assert/strict";
import test from "node:test";
import type { Ask } from "./ask.ts";
import type { JsonValue } from "./wire.ts";
import { cloneFacility, cloneInvitees, ShipClones } from "./shipClones.ts";

const host = 140000001, guest = 140000002, ship = 1990000520, system = 30002187;
const fields = [[host, guest, ship, 0]];
const offered = "OnShipJumpCloneInstallationOffered", canceled = "OnShipJumpCloneInstallationCanceled";
const done = "OnShipJumpCloneInstallationDone";
const tick = () => new Promise<void>(resolve => setTimeout(resolve, 0));

function mocks(ask: Ask = async () => ({ type: "real", value: 900000 })) {
  const events: unknown[] = [];
  let answer: (yes: boolean) => void = () => assert.fail("Missing question");
  const controller = new ShipClones({
    ask, act: async (service, method, args) => { events.push([service, method, args]); return null; },
    prepare: async () => {},
    prompt: (offer, price) => {
      events.push([offer, price]);
      return { answer: new Promise<boolean>(resolve => { answer = resolve; }), close() { events.push("closed"); answer(false); } };
    },
    error: () => events.push("refused"),
  });
  return { controller, events, respond: (yes: boolean) => answer(yes) };
}

test("only a clone-capable hull exposes capacity and range, including the trained ship bonus", () => {
  assert.equal(cloneFacility({ 979: 75, 715: 5_000 }), null);
  assert.deepEqual(cloneFacility({ 982: 1, 979: 131.25, 715: 5_000 }), { capacity: 131, range: 5_000 });
  assert.deepEqual(cloneFacility({ 982: 1 }), { capacity: null, range: null });
});

test("clone invites use surface range, excluding NPCs, structures, unknown geometry and the pilot", () => {
  const contact = (characterID: number, x: number, categoryID = 6, isSelf = false) => ({
    characterID, categoryID, isSelf, position: { x, y: 0, z: 0 }, radius: 100,
  });
  const contacts = [contact(host, 0, 6, true), contact(guest, 5200), contact(guest, 4800), contact(guest + 1, 5200.01),
    contact(guest + 2, 100, 65), contact(3_000_123, 10), contact(host, 10),
    { ...contact(guest + 3, 1), geometryAvailable: false }];
  assert.deepEqual(cloneInvitees(contacts, host, 5000), [guest]);
  assert.deepEqual(cloneInvitees(contacts.slice(1), host, 5000), []);
  assert.deepEqual(cloneInvitees(contacts, host, null), []);
});

test("only the guest sees the invitation and must answer the current price before a write", async () => {
  for (const yes of [false, true]) {
    const { controller, events, respond } = mocks();
    controller.attach(host, ship, system);
    controller.notice(offered, fields);
    controller.attach(guest, ship + 1, system);
    controller.notice(offered, [[host, guest, ship]]);
    await tick();
    assert.deepEqual(events, []);
    controller.notice(offered, fields);
    controller.notice(offered, fields);
    await tick();
    assert.deepEqual(events, [[{ host, guest, ship }, 900000]]);
    respond(yes);
    await tick();
    assert.deepEqual(events.slice(1), [["jumpCloneSvc", yes ? "AcceptShipCloneInstallation" : "CancelShipCloneInstallation", []]]);
  }
});

test("cancellation, a new location or a malformed quote cannot accept a stale offer", async () => {
  for (const action of ["canceled", "move", "quote", "late"]) {
    const { controller, events, respond } = mocks(action === "quote" ? async () => null : undefined);
    controller.attach(guest, ship + 1, system);
    controller.notice(offered, fields);
    if (action === "late") controller.notice(canceled, fields);
    await tick();
    if (action === "late") { assert.deepEqual(events, []); continue; }
    if (action === "quote") { assert.deepEqual(events, ["refused"]); continue; }
    if (action === "canceled") controller.notice(canceled, fields);
    else controller.attach(guest, ship + 1, null);
    respond(true);
    await tick();
    assert.deepEqual(events.slice(1), ["closed"]);
  }
});

test("the host can cancel a single pending offer and only matching notifications retire it", async () => {
  const { controller, events } = mocks();
  controller.attach(host, ship, null);
  await assert.rejects(controller.offer(ship, guest));
  controller.attach(host, ship, system);
  await controller.offer(ship, guest);
  await assert.rejects(controller.offer(ship, guest + 1));
  const pending = controller.outgoing.get()!;
  controller.notice(canceled, [[host, guest + 1, ship, 0]]);
  assert.equal(controller.outgoing.get(), pending);
  await controller.cancel(pending);
  await controller.offer(ship, guest);
  await controller.cancel(pending);
  controller.notice(done, fields);
  assert.equal(controller.outgoing.get(), null);
  assert.equal(controller.changed.get(), 1);
  assert.deepEqual(events, [
    ["jumpCloneSvc", "OfferShipCloneInstallation", [guest]], ["jumpCloneSvc", "CancelShipCloneInstallation", []],
    ["jumpCloneSvc", "OfferShipCloneInstallation", [guest]],
  ]);
});

test("ship clones refresh from the bound roster and confirm ownership before removing an installed clone", async () => {
  const calls: string[] = [];
  const { controller, events } = mocks(async (service, method): Promise<JsonValue> => {
    calls.push(service + "." + method);
    if (method === "GetShipConfiguration") return { type: "dict", entries: [] };
    return { type: "objectex2", header: [[{ type: "token", value: "carbon.common.script.sys.crowset.CRowset" }], {}],
      list: [{ type: "packedrow", fields: { jumpCloneID: 316, locationID: ship, ownerID: guest } }] };
  });
  controller.attach(host, ship, null);
  const roster = await controller.load(ship, true);
  assert.deepEqual(calls, ["ship.GetShipConfiguration", "jumpCloneSvc.GetShipCloneState"]);
  await assert.rejects(controller.remove(ship, { id: 316, ownerID: host }));
  assert.deepEqual(events, []);
  await controller.remove(ship, roster[0]!);
  assert.deepEqual(events, [["jumpCloneSvc", "DestroyInstalledClone", [316]]]);
  const read = controller.load(ship, false);
  controller.attach(host, ship + 1, null);
  await assert.rejects(read, /active ship/);
  controller.notice("OnJumpCloneCacheInvalidated", []);
  assert.equal(controller.personalChanged.get(), 1);
});
