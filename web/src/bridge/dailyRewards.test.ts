import assert from "node:assert/strict";
import test from "node:test";
import { dailyRewardIDs } from "./dailyRewards.ts";

test("daily rewards page in batches of 25, following opaque tokens and retaining each ID once", async () => {
  const requests: string[] = [];
  const ids = await dailyRewardIDs(async ({ page }) => {
    assert.equal(page.size, 25);
    requests.push(page.token);
    return { statusCode: 200, payload: {
      ids: [{ uuid: "one" }, { uuid: page.token ? "two" : "one" }], next_page: { token: page.token ? "" : "next/==" },
    } };
  }, () => {});
  assert.deepEqual(requests, ["", "next/=="]);
  assert.deepEqual([...ids], ["one", "two"]);
});

test("reward reads stop on retirement, refusal or a repeated cursor", async () => {
  let retired = false, reads = 0;
  const ask = async () => {
    retired = true;
    reads++;
    return { statusCode: 200, payload: { next_page: { token: "repeat" } } };
  };
  await assert.rejects(dailyRewardIDs(ask, () => { if (retired) throw new Error("old pilot"); }), /old pilot/);
  assert.equal(reads, 1);
  await assert.rejects(dailyRewardIDs(ask, () => {}), /repeated/);
  assert.equal(reads, 3);
  await assert.rejects(dailyRewardIDs(async () => ({ statusCode: 403, payload: null }), () => {}), /403/);
});
