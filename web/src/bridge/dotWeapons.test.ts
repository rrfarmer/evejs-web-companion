import test from "node:test";
import assert from "node:assert/strict";
import { unixMsToFiletime } from "./activity.ts";
import { dotVictimUpdated, visibleDots, type DotByTarget } from "./dotWeapons.ts";

const now = 1_800_000_000_000;
const token = (value: string) => ({ type: "token", value });
const long = (ms: number) => ({ type: "long", value: String(unixMsToFiletime(ms)) });
const set = (...items: unknown[]) => ({
  type: "objectex1", header: [token("__builtin__.set"), [{ type: "list", items }]], list: [], dict: [],
});
function application(targetID: number, attackerID: number, changes: Record<string, unknown> = {}) {
  const state = { _attackerID: attackerID, _weaponTypeID: 85085, _targetID: targetID,
    _expiryTime: long(now + 8000), _maxDamage: 120, _maxHPNormalizedRatio: 0.0075, _activityState: 2, ...changes };
  return { type: "objectex2", header: [[token("dotWeapons.common.dotAppInfo.DotApplicationInfo")],
    { type: "dict", entries: Object.entries(state) }], list: [], dict: [] };
}
const me = 1001, ship = 101, mine = application(102, me), theirs = application(ship, 1002);
const received = dotVictimUpdated(new Map(), [ship, set(theirs)]);
const view = (by: DotByTarget, at = now, present = true) => visibleDots(by, ship, me, () => present, at);

test("a complete victim update replaces just its own target, without appending replayed rows", () => {
  const both = dotVictimUpdated(received, [102, set(mine)]);
  const again = dotVictimUpdated(both, [ship, set(theirs)]);
  assert.deepEqual(again, both);
  assert.deepEqual(view(again).incoming, [{ targetID: ship, weaponTypeID: 85085, attackerID: 1002, expiresMs: now + 8000,
    maxDamage: 120, hpRatio: 0.0075, active: true }]);
  assert.equal(view(again).outgoing.length, 1);
  const empty = dotVictimUpdated(again, [102, set()]);
  assert.deepEqual(empty, received);
  assert.equal(dotVictimUpdated(empty, [102, set()]), empty);
  assert.equal(dotVictimUpdated(empty, [ship, set()]).size, 0);
});

test("the victim's final expiry includes pending hits and survives the attacker's departure", () => {
  const pending = application(ship, 1003, { _expiryTime: long(now + 24_287), _activityState: 1 });
  const renewed = dotVictimUpdated(received, [ship, set(theirs, pending)]);
  const visible = view(renewed, now + 7000, false);
  assert.equal(visible.incoming.length, 2);
  assert.equal(visible.latestExpiryMs, now + 24_287);
  assert.equal(view(renewed, now + 8000, false).incoming[0]?.active, false);
  assert.deepEqual(view(renewed, now + 24_287), { incoming: [], outgoing: [], latestExpiryMs: null });
});

test("the attacker sees only their own applications on ships still on grid", () => {
  const known = dotVictimUpdated(received, [102, set(mine, application(102, 1004))]);
  assert.deepEqual(view(known).outgoing.map(row => row.attackerID), [me]);
  assert.deepEqual(view(known, now, false).outgoing, []);
  assert.deepEqual(visibleDots(known, ship, null, () => true, now).outgoing, []);
  assert.deepEqual(view(known, now + 8000).outgoing, []);
});

test("bad frames cannot turn a live target set into a clear or a partial replacement", () => {
  const bad = { ...theirs, header: [[token("other.Type")], theirs.header[1]] };
  for (const invalid of [[], [ship, []], [ship, { type: "objectex1" }], [0, set()], [ship, set(mine)], [ship, set(theirs, bad)]]) {
    assert.equal(dotVictimUpdated(received, invalid), received);
  }
  for (const changes of [{ _activityState: 3 }, { _attackerID: 0 }, { _weaponTypeID: -1 }, { _maxDamage: NaN },
    { _maxHPNormalizedRatio: -0.25 }, { _expiryTime: "not a timestamp" }]) {
    assert.equal(dotVictimUpdated(received, [ship, set(application(ship, 1002, changes))]), received);
  }
});
