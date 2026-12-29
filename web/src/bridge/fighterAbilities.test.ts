import assert from "node:assert/strict";
import test from "node:test";
import { abilityArgs, abilityUpdate, cooldownRemaining, readAbilityStates, restrictedAbility, slotKey } from "./fighterAbilities.ts";
import { FighterControls } from "./fighterControls.ts";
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
  await panel.attach(null, 0, false);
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
