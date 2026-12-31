import assert from "node:assert/strict";
import test from "node:test";
import { protectionNoticed, protectionViews } from "./protectionTimers.ts";

const ship = 1990002583;
const now = 1_798_734_510_916;
const stamp = (ms: number) => ({ type: "long", value: String(116444736000000000n + BigInt(ms) * 10000n) });
const jump = { method: "OnJumpCloakUpdated", args: [ship, stamp(now + 48000), 600000000] };
const undock = { method: "OnInvulunOnUndockingUpdated", args: [ship, stamp(now + 23000), 300000000] };

test("a gate cloak resumes part way through its supplied span and ends at the original deadline", () => {
  const state = protectionNoticed({}, jump);
  const view = (remainingMs: number) => [{ kind: "jumpcloak", remainingMs, maxMs: 60000 }];
  assert.deepEqual(protectionViews(state, ship, now), view(48000));
  assert.deepEqual(protectionViews(state, ship, now + 5000), view(43000));
  assert.deepEqual(protectionViews(state, ship, now + 48000), []);
});

test("undocking and restored invulnerability share a dial and retain the server deadline", () => {
  const state = protectionNoticed({}, undock);
  assert.deepEqual(protectionViews(state, ship, now + 1000),
    [{ kind: "invulnerable", remainingMs: 22000, maxMs: 30000 }]);
  const restored = protectionNoticed(state, { method: "OnRestoringInvulnUpdated",
    args: [String(ship), stamp(now + 9000), { type: "long", value: "150000000" }] });
  assert.deepEqual(protectionViews(restored, ship, now), [{ kind: "invulnerable", remainingMs: 9000, maxMs: 15000 }]);
  assert.deepEqual(protectionNoticed(restored, { method: "OnInvulnCancelled", args: [ship] }), {});
});

test("only the current hull shows protection and moving cancels the right timer even during a replay", () => {
  const state = [jump, undock].reduce(protectionNoticed, {});
  assert.equal(protectionViews(state, ship, now).length, 2);
  assert.deepEqual(protectionViews(state, ship + 1, now), []);
  assert.deepEqual(protectionViews(state, null, now), []);
  const cancel = { method: "OnJumpCloakCancelled", args: [ship] };
  assert.equal(protectionNoticed(state, { ...cancel, args: [ship + 1] }), state);
  const after = protectionNoticed(state, cancel);
  assert.equal(protectionNoticed(after, cancel), after);
  assert.deepEqual(protectionViews(after, ship, now).map(v => v.kind), ["invulnerable"]);
  assert.deepEqual(protectionViews([jump, cancel].reduce(protectionNoticed, {}), ship, now), []);
});

test("incomplete updates, invalid tick spans and unrelated notifications cannot replace a live timer", () => {
  const state = protectionNoticed({}, jump);
  for (const args of [[], [null, stamp(now), 10000], [ship, 1.5, 10000], [ship, "-3", 10000],
    [ship, stamp(now)], [ship, stamp(now), 0], [ship, stamp(now), "9223372036854775808"]]) {
    assert.equal(protectionNoticed(state, { ...jump, args }), state);
  }
  assert.equal(protectionNoticed(state, { ...jump, method: "OnJumpTimersUpdated" }), state);
});
