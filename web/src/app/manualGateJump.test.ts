import assert from "node:assert/strict";
import test from "node:test";
import { gateToll, readGateTariffs } from "../bridge/stargateToll.ts";
import { locationKind } from "../bridge/clientWords.ts";
import type { JsonValue } from "../bridge/wire.ts";
import type { GateLock } from "./gateLockFlow.ts";
import { createManualGateJump, type GateVisit } from "./manualGateJump.ts";

const turnur = 30002086, zarzakh = 30100000, gate = 50016562, exit = 50016566;
const tariff = {
  alignmentRestrictionList: [500011, 500010], pricePerKilo: Math.fround(0.015), exponent: Math.fround(1.1),
  minCost: 10000, fixedAddition: -100000, alignedDiscountMultiplier: 0,
};
const table = { 77918: tariff };

function setup(warnings?: Parameters<typeof createManualGateJump>[0]["warnings"]) {
  const events: { key: string; fields: JsonValue; buttons: string }[] = [];
  const origin: GateVisit = {
    systemID: turnur, destinationSystemID: zarzakh, destinationGateID: exit, typeID: 77918, shipID: 5, mass: 1250000,
  };
  const state = {
    gate: origin as GateVisit | null, current: true, first: true, available: true,
    lock: null as GateLock | null, faction: null as number | null, answer: async (_key: string) => true,
  };
  const approve = createManualGateJump({
    warnings, visit: () => state.gate, serverNow: () => 1000, lock: () => state.lock,
    tariffs: async () => state.available ? readGateTariffs(table) : null,
    warFactionID: () => state.faction, restricted: id => id === zarzakh,
    firstWarning() { const first = state.first; state.first = false; return first; },
    names: async (kind, ids) => ids.map(id => kind === "system" ? "Zarzakh" : "Faction " + id),
    ask(key, fields, _, buttons) { events.push({ key, fields, buttons }); return state.answer(key); },
    say(key, fields, _, buttons) { events.push({ key, fields, buttons }); },
  });
  return { state, events, origin, run: (from = gate, to = exit) => approve(from, to, () => state.current) };
}

test("a maximum stage reached while confirming the gate toll invalidates the jump", async () => {
  let reported = false;
  const { state, origin, run, events } = setup(async (_from, _to, current, gate) => {
    assert.equal(current(), true);
    assert.deepEqual(gate()?.corruption, [4, 5]);
    reported = true;
    return true;
  });
  const base = { corruption: [4, 5], suppression: null, icons: [], originOwnerID: null, destinationOwnerID: null } as const;
  state.gate = { ...origin, gateStatus: base };
  state.first = false;
  state.answer = async () => {
    state.gate = { ...origin, gateStatus: { ...base, corruption: [5, 5] } };
    return true;
  };
  assert.equal(await run(), false);
  assert.equal(reported, true);
  assert.equal(events.at(-1)?.key, "CustomNotify");
});

test("manual warnings precede any toll or first visit and expire if the ship changes", async () => {
  for (const outcome of ["decline", "accept", "ship"]) {
    let change = () => {};
    const { state, events, origin, run } = setup(async (from, to, current) => {
      assert.deepEqual([from, to, current()], [turnur, zarzakh, true]);
      change();
      return outcome !== "decline";
    });
    if (outcome === "ship") change = () => { state.gate = { ...origin, shipID: 6 }; };
    assert.equal(await run(), outcome === "accept");
    assert.equal(events.some(e => e.key.includes("Toll")), outcome === "accept");
    assert.equal(state.first, outcome !== "accept");
  }
});

test("gate prices use fitted ball mass, binary32 rates, minimum cost, discount and whole ISK", () => {
  assert.deepEqual(gateToll(tariff, 12000000, null), { amount: 503670, aligned: false });
  assert.deepEqual(gateToll(tariff, 1250000, 500001), { amount: 10000, aligned: false });
  assert.deepEqual(gateToll(tariff, 12000000, 500010), { amount: 0, aligned: true });
  assert.deepEqual(gateToll({ ...tariff, alignedDiscountMultiplier: 0.5 }, 12000000, 500011), { amount: 251835, aligned: true });
  assert.equal(gateToll(tariff, Infinity, null), null);
  assert.equal(readGateTariffs({ 77918: { ...tariff, pricePerKilo: "0.015" } }), null);
  assert.equal(readGateTariffs({ 77918: { ...tariff, alignmentRestrictionList: [null] } }), null);
  assert.equal(readGateTariffs({ 77918: { ...tariff, exponent: 0 } }), null);
});

test("a declined toll sends no warning and leaves the first-entry dialog available", async () => {
  const { state, events, run } = setup();
  state.answer = async () => false;
  assert.equal(await run(), false);
  assert.deepEqual(events, [{ key: "GateTollConfirmUnAligned", buttons: "yesno", fields: {
    type: "dict", entries: [["amount", "10,000 ISK"], ["factionNames", "Faction 500011, Faction 500010"]],
  } }]);
  assert.equal(state.first, true);
  state.answer = async () => true;
  assert.ok(await run());
  assert.deepEqual(events.at(-1), { key: "EmanationLockFirstWarning", buttons: "ok",
    fields: { type: "dict", entries: [["system", "Zarzakh"]] } });
  assert.ok(await run());
  assert.equal(events.at(-1)?.key, "EmanationLockEnterGateToRestrictedSystemNotification");
  assert.equal(events.at(-1)?.buttons, "notify");
});

test("a full militia discount needs no fee confirmation and an ordinary gate has no prompts", async () => {
  const { state, events, origin, run } = setup();
  state.faction = 500011;
  assert.ok(await run());
  assert.deepEqual(events.map(e => e.key), ["EmanationLockFirstWarning"]);
  state.gate = { ...origin, typeID: 16, destinationSystemID: 30000142 };
  assert.ok(await run());
  assert.equal(events.length, 1);
});

test("only the permitted exit can be used until the live lock expires", async () => {
  const { state, origin, events, run } = setup();
  state.gate = { ...origin, systemID: zarzakh, destinationGateID: gate, destinationSystemID: turnur, typeID: 77921 };
  state.lock = { systemID: zarzakh, gateID: exit, expiresMs: 9001 };
  assert.equal(await run(50016569, gate), false);
  assert.equal(locationKind(exit), "evelocation");
  assert.deepEqual(events[0], { key: "CantJumpEmanationLockedToAnotherGate", buttons: "warning", fields: {
    type: "dict", entries: [["gateName", [3, exit]], ["timeLeft", 80010000]],
  } });
  assert.equal(await run(exit, gate), true);
  state.lock = { ...state.lock, expiresMs: 1000 };
  assert.equal(await run(50016569, gate), true);
  assert.equal(events.length, 1);
});

test("a late answer cannot authorize a new pilot, ship, link or route", async () => {
  for (const patch of [{ shipID: 6 }, { destinationGateID: 5 }, { systemID: 30000144 }, { typeID: 16 }, null]) {
    const { state, origin, run } = setup();
    state.answer = async () => { if (patch) state.gate = { ...origin, ...patch }; else state.current = false; return true; };
    assert.equal(await run(), false);
    assert.equal(state.first, true);
  }
});

test("repeated orders cannot stack prompts and a changed quote needs another confirmation", async () => {
  const { state, origin, events, run } = setup();
  state.answer = async key => {
    assert.equal(await run(), false);
    if (key === "EmanationLockFirstWarning") state.gate = { ...origin, mass: 12000000 };
    return true;
  };
  assert.equal(await run(), false);
  assert.deepEqual(events.map(e => e.key), ["GateTollConfirmUnAligned", "EmanationLockFirstWarning", "JumpBrideCostHasChanged"]);
});

test("missing tariff data or mass cannot make a restricted entry free, and a later read can recover", async () => {
  const { state, run, origin } = setup();
  state.available = false;
  assert.equal(await run(), false);
  state.available = true;
  state.gate = { ...origin, mass: 0 };
  assert.equal(await run(), false);
  state.gate = origin;
  assert.equal(await run(), true);
});
