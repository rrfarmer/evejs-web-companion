import assert from "node:assert/strict";
import test from "node:test";
import { abilityArgs, abilityUpdate, cooldownRemaining, cycleRemaining, readAbilityStates, restrictedAbility, slotKey } from "./fighterAbilities.ts";
import { FighterControls } from "./fighterControls.ts";
import { targetFighterWeapons } from "../play/targetWeapons.ts";
import type { FighterAbilitySlot } from "./dogma/fighters.ts";
import type { JsonValue } from "./wire.ts";

const now = 1798506675708, ship = 1990000516, a = 1990000520, b = 1990000521, typeID = 23059;
const time = (ms: number) => ({ type: "long", value: String(116444736000000000n + BigInt(ms) * 10000n) });
const dict = (...entries: JsonValue[][]) => ({ type: "dict", entries });
const list = (...items: JsonValue[]) => ({ type: "list", items });
const drive: FighterAbilitySlot = { abilityID: 4, targetMode: "untargeted", cooldownSeconds: 60, chargeCount: null, rearmTimeSeconds: null };
const gun = { ...drive, abilityID: 24, targetMode: "itemTargeted", cooldownSeconds: null } as const;
const bombs = { ...drive, abilityID: 5, targetMode: "pointTargeted", chargeCount: 18, disallowInHighSec: true } as const;
const volley = [a, b];
const squad = { tubeFlagID: 159, itemID: a, typeID, squadronSize: 6 };
const cooldown = [time(now + 10_000), time(now + 70_000)];
const deployed = [list(), list([159, a, typeID, 6], [160, b, typeID, 6]), dict(
  [a, [dict([2, 17]), dict()]], [b, [dict([2, 0]), dict()]],
)];

test("slot data joins the installed targeting effects and accepts only local ability art", async () => {
  const { getFighterAbilities } = await import("../app/api.ts");
  const result = await getFighterAbilities([typeID], { token: null, fetch: async url => {
    const parts = new URL(String(url), "http://127.0.0.1");
    assert.equal(parts.pathname, "/api/client-data/fighter-abilities");
    assert.equal(parts.searchParams.get("typeIDs"), String(typeID));
    assert.ok(parts.searchParams.get("effectIDs")?.split(",").includes("6465"));
    return Response.json({
      ok: true, available: true, offensiveTargetEffects: [6465],
      iconFiles: { 111: "res:/ui/texture/icons/shot.png", 112: "https://invalid.example/drive.png" },
      types: { [typeID]: [{ ...gun, iconID: 111 }, { ...drive, iconID: 112 }, null] },
    });
  } });
  const slots = result.types[typeID]!;
  assert.equal(slots[0]?.offensiveTarget, true);
  assert.equal(slots[0]?.iconFile, "res:/ui/texture/icons/shot.png");
  assert.equal(slots[1]?.offensiveTarget, false);
  assert.equal(slots[1]?.iconFile, undefined);
  assert.equal(slots[2], null);
});

test("the squadron ramp wraps on simulation time even after skipped cycles", () => {
  const cycle = { start: now, duration: 5000 };
  assert.equal(cycleRemaining(cycle, now - 400), 5000);
  assert.equal(cycleRemaining(cycle, now + 2000), 3000);
  assert.equal(cycleRemaining(cycle, now + 5000), 5000);
  assert.equal(cycleRemaining(cycle, now + 17_000), 3000);
});

test("a fighter slot determines the target shape and system restrictions", () => {
  assert.deepEqual(abilityArgs(drive, 1, volley), [list(a, b), 1]);
  assert.deepEqual(abilityArgs(gun, 0, [a], 123), [list(a), 0, 123]);
  assert.deepEqual(abilityArgs(bombs, 2, [b], [10, -15, 7.5]), [list(b), 2, [10, -15, 7.5]]);
  assert.equal(abilityArgs(gun, 0, [a]), null);
  assert.equal(abilityArgs(drive, 1, [a], ship), null);
  assert.equal(abilityArgs(bombs, 2, [a], [0, 0, Infinity]), null);
  assert.equal(abilityArgs(gun, 0, [a, a], ship), null);
  assert.equal(restrictedAbility(bombs, .45), true);
  assert.equal(restrictedAbility(bombs, .449), false);
  assert.equal(restrictedAbility({ ...bombs, disallowInLowSec: true }, .05), true);
  assert.equal(restrictedAbility({ ...bombs, disallowInLowSec: true }, .049), false);
});

test("a roster rehydrates charge and cooldown dictionaries, preserves early notices and removes landed fighters", () => {
  const early = abilityUpdate(new Map(), true, [a, 1, null, time(now), 10000, cooldown])!;
  const restored = readAbilityStates([[], [], dict([a, [dict([2, 0]), dict([1, cooldown])]])], [squad], early);
  assert.equal(restored.get(slotKey(a, 2))?.charges, 0);
  const active = restored.get(slotKey(a, 1))!;
  assert.deepEqual(active.cycle, { start: now, duration: 10000 });
  assert.equal(cooldownRemaining(active, now + 10000), 60000);
  const stopped = abilityUpdate(restored, false, [a, 1, null])!.get(slotKey(a, 1))!;
  assert.equal(stopped.cycle, null);
  assert.equal(cooldownRemaining(stopped, now + 70001), 0);
  assert.equal(abilityUpdate(restored, true, [a, 7, 1, time(now), 1000, null]), null);
  assert.equal(readAbilityStates([[], [], dict()], [], restored).size, 0);
});

const rearm = (count: number, second: number, end?: number): JsonValue => [deployed[0]!, deployed[1]!,
  dict(...([[a, count], [b, second]] as const).map(([id, charges]) => [id, [dict([2, charges]),
    end ? dict([2, [time(end - 4000), time(end)]]) : dict()]]))];

function magazines(initial: JsonValue) {
  let answer: Promise<JsonValue> = Promise.resolve(initial);
  const requests: unknown[][] = [], holds: number[] = [];
  const panel = new FighterControls({
    ask: async (service, method, args) => { requests.push([service, method, args]); return answer; },
    bay: async (hull) => { holds.push(hull); return []; },
    act: async () => { throw new Error("reading charges must never fire an ability"); },
    slots: async () => new Map([[typeID, [gun, drive, bombs]]]),
    dialog: () => {}, refusal: () => "Refused",
  });
  const slot = (id = a, index = 2) => panel.state.get().abilities.get(slotKey(id, index));
  return { panel, slot, requests, holds, reply(next: JsonValue | Promise<JsonValue>) { answer = Promise.resolve(next); } };
}

test("the first recharge after an empty magazine and later rounds use the next server deadline for both squadrons", async () => {
  const { panel, slot, requests, holds, reply } = magazines(rearm(0, 5, now));
  await panel.attach(ship, 2, true);
  panel.toggle(159);
  await panel.refreshRearmed(now - 1);
  assert.equal(slot()?.charges, 0);
  assert.equal(requests.length, 1);
  reply(rearm(1, 6, now + 4000));
  await Promise.all([panel.refreshRearmed(now), panel.refreshRearmed(now + 1)]);
  assert.deepEqual(requests, Array(2).fill(["fighterMgr", "GetFightersForShip", []]));
  assert.deepEqual(holds, [ship]);
  assert.equal(slot()?.charges, 1);
  assert.equal(slot(b)?.charges, 6);
  assert.equal(slot()?.cooldown?.[1], now + 4000);
  assert.ok(panel.state.get().selected.has(a));
  await panel.refreshRearmed(now + 3999);
  assert.equal(requests.length, 2);
  reply(rearm(18, 18));
  await panel.refreshRearmed(now + 90_000);
  assert.equal(slot()?.charges, 18);
  assert.equal(slot()?.cooldown, null);
  await panel.refreshRearmed(now + 140_000);
  assert.equal(requests.length, 3);
});

test("charge refresh preserves newer cycles and ignores a reply after a ship swap", async () => {
  const { panel, slot, reply, requests } = magazines(rearm(16, 17, now));
  await panel.attach(ship, 2, true);
  let resolve!: (data: JsonValue) => void;
  reply(new Promise<JsonValue>(send => { resolve = send; }));
  const read = panel.refreshRearmed(now + 9);
  assert.equal(panel.state.get().loading, false);
  panel.notice("OnFighterAbilitySlotActivated", [a, 2, 15, time(now + 13), 10000, cooldown]);
  resolve(rearm(17, 18));
  await read;
  assert.equal(slot()?.charges, 15);
  assert.equal(slot()?.cycle?.start, now + 13);
  assert.equal(slot(b)?.charges, 18);
  await panel.refreshRearmed(now + 75_000);
  assert.equal(requests.length, 2);
  panel.notice("OnFighterAbilitySlotDeactivated", [a, 2, null]);
  reply(new Promise<JsonValue>(send => { resolve = send; }));
  const last = panel.refreshRearmed(now + 75_001);
  assert.equal(requests.length, 3);
  await panel.attach(null, 0, false);
  resolve(rearm(18, 18));
  await last;
  assert.equal(panel.state.get().abilities.size, 0);
});

test("a stale or failed charge read is retried once on simulation time, with no speculative ammunition", async () => {
  const { panel, slot, requests, reply } = magazines(rearm(0, 17, now));
  await panel.attach(ship, 2, true);
  await panel.refreshRearmed(now);
  await panel.refreshRearmed(now + 500);
  assert.equal(requests.length, 2);
  reply(Promise.reject(new Error("offline")));
  await panel.refreshRearmed(now + 2_000);
  await panel.refreshRearmed(now + 22_000);
  assert.equal(slot()?.charges, 0);
  assert.equal(slot(b)?.charges, 17);
  assert.equal(requests.length, 3);
  assert.match(panel.state.get().warning ?? "", /[Rr]efresh/);
  reply(rearm(18, 18));
  await panel.refresh();
  assert.equal(slot()?.charges, 18);
  assert.equal(slot()?.cooldown, null);
  assert.equal(panel.state.get().warning, null);
});

test("no recharge reads for propulsion or charged slots without a timer", async () => {
  const { panel, requests } = magazines(deployed);
  await panel.attach(ship, 2, true);
  panel.notice("OnFighterAbilitySlotActivated", [a, 1, null, time(now), 10000, cooldown]);
  panel.notice("OnFighterAbilitySlotDeactivated", [a, 1, null]);
  await panel.refreshRearmed(now + 80_000);
  assert.equal(requests.length, 1);
});

function fixture(result: JsonValue = dict([a, null], [b, null])) {
  const writes: unknown[][] = [], errors: unknown[][] = [];
  const panel = new FighterControls({
    ask: async () => deployed,
    act: async (service, method, args) => { writes.push([service, method, args]); return result; },
    slots: async () => new Map([[typeID, [gun, drive, bombs]]]),
    bay: async () => [], dialog: (...values) => errors.push(values), refusal: () => "Refused",
  });
  return { panel, writes, errors };
}

const disruptor = { ...gun, abilityID: 10 };
const afterburner = { ...drive, abilityID: 9 };
async function mixedWing(support: FighterAbilitySlot = afterburner) {
  const writes: unknown[][] = [];
  const panel = new FighterControls({
    ask: async () => [list(), list([159, a, typeID, 6], [160, b, 40346, 3]), dict()],
    act: async (service, method, args) => { writes.push([service, method, args]); return dict([a, null], [b, null]); },
    slots: async () => new Map([[typeID, [gun, drive]], [40346, [disruptor, support]]]),
    bay: async () => [], dialog: () => {}, refusal: () => "Refused",
  });
  await panel.attach(ship, 3, true);
  return { panel, writes, group: [{ id: a, spec: drive }, { id: b, spec: support }] };
}

test("a mixed attack uses one lock and the original slot for both weapon types", async () => {
  const { panel, writes } = await mixedWing();
  const group = [{ id: a, spec: gun }, { id: b, spec: disruptor }];
  try {
    await panel.abilityGroup(group, 0, false, now, .91);
    assert.deepEqual(writes, []);
    await panel.abilityGroup(group, 0, false, now, .91, 9991);
    assert.deepEqual(writes, [["fighterMgr", "CmdActivateAbilitySlots", [list(a, b), 0, 9991]]]);
    for (const id of [a, b]) assert.equal(panel.state.get().abilities.get(slotKey(id, 0))?.pending?.targetID, 9991);
  } finally {
    await panel.attach(null, 0, false);
  }
});

test("different propulsion abilities use one request in each direction with independent notifications", async () => {
  const { panel, group, writes } = await mixedWing();
  try {
    const state = (id: number) => panel.state.get().abilities.get(slotKey(id, 1));
    await panel.abilityGroup(group, 1, false, now, .91);
    assert.deepEqual(writes, [["fighterMgr", "CmdActivateAbilitySlots", [list(a, b), 1]]]);
    panel.notice("OnFighterAbilitySlotActivated", [b, 1, null, time(now), 10000, cooldown]);
    assert.equal(state(b)?.pending, null);
    assert.equal(state(a)?.pending?.kind, "start");
    await panel.abilityGroup(group, 1, true, now, .91);
    assert.equal(writes.length, 1);
    panel.notice("OnFighterAbilitySlotActivated", [a, 1, null, time(now), 10000, cooldown]);
    await panel.abilityGroup(group, 1, true, now, .91);
    assert.deepEqual(writes[1], ["fighterMgr", "CmdDeactivateAbilitySlots", [list(a, b), 1]]);
    for (const id of [a, b]) panel.notice("OnFighterAbilitySlotDeactivated", [id, 1, null]);
    await panel.abilityGroup(group, 1, false, now + 10001, .91);
    assert.equal(writes.length, 2);
  } finally {
    await panel.attach(null, 0, false);
  }
});

test("one restricted, mismatched or differently targeted member prevents an invalid mixed order", async () => {
  for (const support of [{ ...drive, abilityID: 9, disallowInHighSec: true }, gun, bombs]) {
    const { panel, group, writes } = await mixedWing(support);
    await panel.abilityGroup(group, 1, false, now, .91);
    await panel.abilityGroup([group[0]!, { id: b, spec: drive }], 1, false, now, .01);
    assert.deepEqual(writes, []);
    for (const id of [a, b]) assert.equal(panel.state.get().abilities.get(slotKey(id, 1))?.pending, null);
    await panel.attach(null, 0, false);
  }
});

test("activation waits for the server, ignores double clicks and stops with only the selected slot", async () => {
  const { panel, writes } = fixture();
  await panel.attach(ship, 3, true);
  const fire = () => panel.ability(volley, 1, drive, false, now, .91);
  await Promise.all([fire(), fire()]);
  const status = () => panel.state.get().abilities.get(slotKey(a, 1));
  assert.equal(status()?.pending?.kind, "start");
  assert.equal(status()?.cycle, null);
  for (const id of volley) panel.notice("OnFighterAbilitySlotActivated", [id, 1, null, time(now), 10000, cooldown]);
  assert.equal(status()?.pending, null);
  await panel.refresh();
  assert.equal(status()?.cycle?.start, now);
  await panel.ability([a], 1, drive, true, now, .91);
  assert.equal(status()?.pending?.kind, "stop");
  panel.notice("OnFighterAbilitySlotDeactivated", [a, 1, null]);
  await panel.ability([a], 1, drive, false, now + 10001, .91);
  assert.deepEqual(writes, [
    ["fighterMgr", "CmdActivateAbilitySlots", [list(a, b), 1]],
    ["fighterMgr", "CmdDeactivateAbilitySlots", [list(a), 1]],
  ]);
  await panel.attach(null, 0, false);
  panel.notice("OnFighterAbilitySlotActivated", [a, 1, null, time(now), 10000, cooldown]);
  assert.equal(panel.state.get().abilities.size, 0);
});

test("ability orders reject stale fighters, mismatched slots, no charges, restricted areas and missing targets", async () => {
  const { panel, writes } = fixture();
  await panel.attach(ship, 3, true);
  await panel.ability([a + 10], 1, drive, false, now, .01);
  await panel.ability([a], 0, drive, false, now, .01);
  await panel.ability([a], 0, gun, false, now, .01);
  await panel.ability([b], 2, bombs, false, now, .01, [1, 2, 3]);
  await panel.ability([a], 2, bombs, false, now, .91, [1, 2, 3]);
  assert.deepEqual(writes, []);
  await panel.ability([a], 2, bombs, false, now, .01, [1, 2, 3]);
  assert.deepEqual(writes, [["fighterMgr", "CmdActivateAbilitySlots", [list(a), 2, [1, 2, 3]]]]);
  await panel.attach(null, 0, false);
});

test("a partial refusal clears only the affected squadron and reports the native reason", async () => {
  const args = dict(["notify", "Outside control range."]);
  const refusal = { type: "objectex1", header: [{ type: "token", value: "eveexceptions.UserError" }, ["CustomNotify", args]] };
  const { panel, writes, errors } = fixture(dict([a, refusal], [b, null]));
  await panel.attach(ship, 3, true);
  await panel.ability(volley, 0, gun, false, now, .8, 136);
  assert.deepEqual(writes, [["fighterMgr", "CmdActivateAbilitySlots", [list(a, b), 0, 136]]]);
  assert.deepEqual(errors, [["CustomNotify", args, "Outside control range."]]);
  assert.equal(panel.state.get().abilities.get(slotKey(a, 0))?.pending, null);
  assert.equal(panel.state.get().abilities.get(slotKey(b, 0))?.pending?.kind, "start");
  panel.notice("OnFighterAbilitySlotActivated", [b, 0, null, time(now), 10000, null]);
  assert.equal(panel.state.get().abilities.get(slotKey(a, 0))?.cycle, null);
  assert.equal(panel.state.get().abilities.get(slotKey(b, 0))?.cycle?.targetID, 136);
  await panel.attach(null, 0, false);
});

test("a target-bar click stops just that fighter and slot, even with another target or tube selected", async () => {
  const { panel, writes } = fixture();
  await panel.attach(ship, 3, true);
  await panel.ability(volley, 0, gun, false, now, .9, 136);
  const icons = (target: number) => targetFighterWeapons(panel.state.get(), target, () => "");
  assert.deepEqual(icons(136), []);
  for (const id of volley) panel.notice("OnFighterAbilitySlotActivated", [id, 0, null, time(now), 5000, null]);
  panel.toggle(159);
  assert.deepEqual(icons(136).map(x => [x.itemID, x.fighter?.slot, x.fighter?.squadron]), [[a, 0, 1], [b, 0, 2]]);
  assert.deepEqual(icons(137), []);
  await panel.stopAtTarget(b, 0, 137, now);
  await panel.stopAtTarget(b, 1, 136, now);
  assert.equal(writes.length, 1);
  await panel.stopAtTarget(b, 0, 136, now);
  await panel.stopAtTarget(b, 0, 136, now);
  assert.deepEqual(writes.slice(1), [["fighterMgr", "CmdDeactivateAbilitySlots", [list(b), 0]]]);
  assert.deepEqual(icons(136).map(x => x.fighter?.disabled), [false, true]);
  panel.notice("OnFighterAbilitySlotDeactivated", [b, 0, null]);
  assert.deepEqual(icons(136).map(x => x.itemID), [a]);
  await panel.attach(null, 0, false);
  assert.deepEqual(icons(136), []);
});

test("an assigned fighter target follows the confirmed cycle across replays and clears on stop", async () => {
  const { panel } = fixture();
  await panel.attach(ship, 3, true);
  const status = (id: number) => panel.state.get().abilities.get(slotKey(id, 0));
  const started = (id: number, at: number) => panel.notice("OnFighterAbilitySlotActivated", [id, 0, null, time(at), 5000, null]);
  const first = panel.ability([a], 0, gun, false, now, .9, 136);
  assert.equal(status(a)?.cycle, null);
  started(a, now); // Notice arrives before the method returns.
  await first;
  await panel.ability([b], 0, gun, false, now, .9, 137);
  started(b, now);
  await panel.refresh();
  started(a, now + 5000);
  assert.deepEqual(status(a)?.cycle, { start: now + 5000, duration: 5000, targetID: 136 });
  assert.equal(status(b)?.cycle?.targetID, 137);
  await panel.ability([a], 0, gun, true, now + 5001, .9);
  started(a, now + 5000);
  assert.equal(status(a)?.pending?.kind, "stop");
  assert.equal(status(a)?.cycle?.targetID, 136);
  panel.notice("OnFighterAbilitySlotDeactivated", [a, 0, null]);
  assert.equal(status(a)?.cycle, null);
  started(a, now + 10000);
  assert.equal(status(a)?.cycle?.targetID, undefined);
  assert.equal(status(b)?.cycle?.targetID, 137);
  await panel.attach(null, 0, false);
  assert.equal(status(b), undefined);
});

test("a squadron loss only changes the affected deployed flight", async () => {
  const { panel } = fixture();
  await panel.attach(ship, 3, true);
  panel.notice("OnInSpaceSquadronSizeChanged", [a, 4]);
  panel.notice("OnInSpaceSquadronSizeChanged", [ship, 1]);
  assert.deepEqual(panel.state.get().tubes.map(t => t.squadron?.squadronSize), [4, 6, undefined]);
});

test("an early stop reads the new cooldown once, even when two squadrons stop together", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const revised = [time(now + 2_000), time(now + 62_000)];
  let reads = 0;
  const panel = new FighterControls({
    ask: async () => ++reads === 1 ? deployed :
      [deployed[0]!, deployed[1]!, dict(...volley.map(id => [id, [dict(), dict([1, revised])]]))],
    act: async () => dict([a, null], [b, null]),
    slots: async () => new Map([[typeID, [gun, drive]]]),
    bay: async () => [], dialog: () => {}, refusal: () => "Refused",
  });
  await panel.attach(ship, 3, true);
  for (const id of volley) panel.notice("OnFighterAbilitySlotActivated", [id, 1, null, time(now), 10000, cooldown]);
  await panel.ability(volley, 1, drive, true, now, .91);
  for (const id of volley) panel.notice("OnFighterAbilitySlotDeactivated", [id, 1, null]);
  t.mock.timers.tick(101);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(reads, 2);
  for (const id of volley) assert.equal(cooldownRemaining(panel.state.get().abilities.get(slotKey(id, 1)), now + 2000), 60_000);
  t.mock.timers.tick(6000);
  assert.equal(reads, 2);
});

test("a missing confirmation recovers after an intervening roster refresh", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { panel } = fixture();
  await panel.attach(ship, 3, true);
  await panel.ability([a], 2, bombs, false, now, .01, [1, 2, 3]);
  await panel.refresh();
  const status = () => panel.state.get().abilities.get(slotKey(a, 2));
  assert.equal(status()?.pending?.kind, "start");
  t.mock.timers.tick(5000);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(status()?.pending, null);
  assert.equal(status()?.cycle, null);
  assert.match(panel.state.get().warning ?? "", /delayed/);
});
