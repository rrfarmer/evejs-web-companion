import { test } from "node:test";
import assert from "node:assert/strict";
import { considerNpc, NpcAttackConfirmations } from "./npcAttack.ts";

const neutral = { itemID: 310, typeID: 420, groupID: 185, ownerID: 1000009, hostileResponseThreshold: null };
const grid = { solarSystemID: 30002187, shipID: 111, entities: [neutral] };
const absent = async () => ({});
const no = async () => false;

test("NPC confirmation uses the hostile threshold and the pilot's faction standing, including zero", () => {
  const warn = (threshold: number | null, standing: number) =>
    considerNpc({ ...neutral, hostileResponseThreshold: threshold }, owner => {
      assert.equal(owner, neutral.ownerID);
      return standing;
    });
  assert.equal(warn(null, -10), true);
  assert.equal(warn(1, 10), false);
  assert.equal(warn(0, 0), false);
  assert.equal(warn(0, 1), true);
  assert.equal(warn(-2, -2), false);
  assert.equal(warn(-2, -1), true);
});

test("players, exempt NPC owners and non-combat objects never open the NPC dialog", () => {
  for (const ownerID of [null, 0, 1, 3006, 500021, 500026, 500027, 140000002]) {
    assert.equal(considerNpc({ ...neutral, ownerID }, () => 5), false, String(ownerID));
  }
  for (const groupID of [226, 925, 988, 4644]) {
    assert.equal(considerNpc({ ...neutral, groupID }, () => 5), false, String(groupID));
  }
});

test("security status kill bonus is tested for presence, even with a zero value", async () => {
  const guard = new NpcAttackConfirmations();
  for (const value of [0, 3]) {
    guard.observe(null);
    const ok = await guard.allow(1, neutral, grid, async (types, attrs) => {
      assert.deepEqual([types, attrs], [[420], [252]]);
      return { 420: { 252: value } };
    }, no);
    assert.equal(ok, true);
  }
  guard.observe(null);
  assert.equal(await guard.allow(1, neutral, grid, async () => { throw Error("no facts"); }, no), false);
});

test("one prompt covers two weapons without starting the same weapon twice, and No is never remembered", async () => {
  const guard = new NpcAttackConfirmations();
  let count = 0;
  const fire = (moduleID: number, allow: boolean) => guard.allow(moduleID, neutral, grid, absent, async id => {
    assert.equal(id, 310);
    count++;
    return allow;
  });
  assert.deepEqual(await Promise.all([fire(1, false), fire(2, true)]), [false, false]);
  assert.equal(count, 1);
  assert.deepEqual(await Promise.all([fire(1, true), fire(1, true), fire(2, false)]), [true, false, true]);
  assert.equal(count, 2);
  guard.observe({ ...grid, entities: [{ ...neutral }] });
  assert.equal(await fire(1, false), true);
  assert.equal(count, 2);
});

test("a remembered Yes expires on ball loss, replacement, invalid state, system change or boarding", async () => {
  for (const event of [null, { ...grid, entities: [] }, { ...grid, stateValid: false },
    { ...grid, solarSystemID: 5 }, { ...grid, shipID: 17 },
    { ...grid, entities: [{ ...neutral, typeID: 654 }] }, { ...grid, entities: [{ ...neutral, ownerID: 500010 }] }]) {
    const guard = new NpcAttackConfirmations();
    assert.equal(await guard.allow(1, neutral, grid, absent, async () => true), true);
    guard.observe(event);
    assert.equal(await guard.allow(1, neutral, grid, absent, no), false);
  }
});

test("a late answer cannot fire at a returned target or clear a newer confirmation", async () => {
  const guard = new NpcAttackConfirmations();
  let answer!: (ok: boolean) => void, started!: () => void;
  const open = new Promise<void>(resolve => { started = resolve; });
  const pending = guard.allow(1, neutral, grid, absent, () => new Promise(resolve => { answer = resolve; started(); }));
  await open;
  guard.observe({ ...grid, entities: [] });
  assert.equal(await guard.allow(2, neutral, grid, absent, async () => true), true);
  answer(true);
  assert.equal(await pending, false);
  assert.equal(await guard.allow(1, neutral, grid, absent, no), true);
});

test("a target lost while loading facts never brings up a stale dialog", async () => {
  const guard = new NpcAttackConfirmations();
  let asked = false;
  const ok = await guard.allow(1, neutral, grid, async () => { guard.observe(null); return {}; }, async () => (asked = true));
  assert.equal(ok, false);
  assert.equal(asked, false);
});
