import assert from "node:assert/strict";
import test from "node:test";
import { createCorporationWealth, type CorporationWealthChange } from "./corporationWealth.ts";

const corporationID = 98_000_004;
const membership = { corporationID, corpRole: String(134217728n | 268435456n) };

function pilot() {
  const calls: { key: unknown; resolve(value: number): void; reject(reason: unknown): void }[] = [];
  const notices: CorporationWealthChange[] = [];
  const wealth = createCorporationWealth({
    capture: () => ({
      corporationID,
      current() {},
      ask(service, method, args, kwargs) {
        assert.equal(service, "account");
        assert.equal(method, "GetCashBalance");
        assert.deepEqual(args, [1]);
        return new Promise<number>((resolve, reject) => {
          calls.push({ key: kwargs?.accountKey, resolve, reject });
        });
      },
    }),
    changed: change => notices.push(change),
  });
  return {
    wealth, calls, notices,
    notice: (balance: number) => wealth.accountChanged("cash", corporationID, balance, membership),
  };
}

test("23 pilots handle both corporate balance notices with one read each", async () => {
  const pilots = Array.from({ length: 23 }, () => pilot());
  const firstNotices = pilots.map(x => x.notice(120));
  const secondNotices = pilots.map(x => x.notice(110));
  const count = pilots.reduce((total, x) => total + x.calls.length, 0);
  for (const x of pilots) for (const call of x.calls) call.resolve(100);
  await Promise.all([...firstNotices, ...secondNotices]);

  assert.equal(count, 23);
  for (const x of pilots) {
    assert.deepEqual(x.notices, [
      { corporationID, balance: 120, accountKey: 1000, difference: 20 },
      { corporationID, balance: 110, accountKey: 1000, difference: -10 },
    ]);
    assert.equal(await x.wealth.cached(1000), 110);
    assert.deepEqual(x.calls.map(call => call.key), [1000]);
  }
});

test("a fresh finance check and a different Division keep their own reads", async () => {
  const x = pilot();
  const notice = x.notice(120);
  const otherDivision = x.wealth.accountChanged("cash2", corporationID, 305, membership);
  const finance = x.wealth.fresh(1000);
  assert.deepEqual(x.calls.map(call => call.key), [1000, 1001, 1000]);
  x.calls[2]!.resolve(130);
  assert.equal(await finance, 130);
  x.calls[0]!.resolve(100);
  x.calls[1]!.resolve(300);
  await Promise.all([notice, otherDivision]);
  assert.deepEqual(x.notices.map(change => [change.accountKey, change.difference]), [[1000, 20], [1001, 5]]);
  assert.equal(await x.wealth.cached(1000), 120);
});

test("session reset retires the pending balance and a rejected read can be retried", async () => {
  const x = pilot();
  const retiredNotice = x.notice(150);
  x.wealth.forget();
  const faultedNotices = Promise.allSettled([x.notice(220), x.notice(230)]);
  assert.equal(x.calls.length, 2);
  x.calls[0]!.resolve(100);
  await retiredNotice;
  assert.equal(x.notices.length, 0);

  const error = new Error("temporary connection error");
  x.calls[1]!.reject(error);
  assert.deepEqual(await faultedNotices, [
    { status: "rejected", reason: error }, { status: "rejected", reason: error },
  ]);
  const retriedNotice = x.notice(250);
  assert.equal(x.calls.length, 3);
  x.calls[2]!.resolve(225);
  await retriedNotice;
  assert.equal(x.notices[0]?.difference, 25);
  assert.equal(await x.wealth.cached(1000), 250);
});
