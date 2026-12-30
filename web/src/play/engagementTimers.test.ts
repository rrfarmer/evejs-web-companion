import assert from "node:assert/strict";
import test from "node:test";
import { engagementTimer, timerCounter } from "./engagementTimers.ts";

const now = 1_798_560_000_000;
const after = (ms: number) => String(116444736000000000n + BigInt(now + ms) * 10000n);

test("a limited engagement counts down to the last expiry using server wall time", () => {
  const entries = [{ characterID: "27", expiry: after(300000) }, { characterID: 12, expiry: after(10001) }];
  const view = engagementTimer(entries, now)!;
  assert.equal(view.kind, "engagement");
  assert.equal(view.remainingMs, 300000);
  assert.equal(view.maxMs, 300000);
  assert.equal(view.count, 2);
  assert.deepEqual(view.rows, [{ characterID: 12, remainingMs: 10001 }, { characterID: 27, remainingMs: 300000 }]);
  assert.deepEqual(engagementTimer(entries, now + 10001)?.rows, [{ characterID: 27, remainingMs: 289999 }]);
  assert.equal(engagementTimer(entries, now + 300000), null);
});

test("an ongoing exchange pins the dial while the other pilot's timeout runs independently", () => {
  const ongoing = { characterID: 14, expiry: "-1" };
  const timed = { characterID: 22, expiry: after(2500) };
  const entries = [timed, ongoing];
  const view = engagementTimer(entries, now)!;
  assert.equal(view.remainingMs, null);
  assert.deepEqual(view.rows, [{ characterID: 14, remainingMs: null }, { characterID: 22, remainingMs: 2500 }]);
  assert.equal(engagementTimer(entries, now + 2500)?.count, 1);
  assert.equal(engagementTimer([timed], now + 1500)?.remainingMs, 1000);
  assert.equal(engagementTimer([], now), null);
});

test("absent pilots and bad timestamps cannot leave a permanent dial", () => {
  assert.equal(engagementTimer([
    { characterID: "0", expiry: "-1" }, { characterID: "-9", expiry: after(5) },
    { characterID: 14, expiry: "not-a-time" }, { characterID: 17, expiry: "-5" },
    { characterID: 12, expiry: "0" }, { characterID: 99, expiry: after(0) },
  ], now), null);
  assert.deepEqual([0, 1, 2, 9, 10, 23].map(timerCounter), ["", "", "2", "9", "9+", "9+"]);
});
