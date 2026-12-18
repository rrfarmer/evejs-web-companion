import assert from "node:assert/strict";
import { test } from "node:test";
import { assetsWaiting, hurryAsset, requestAsset } from "./assetRequests.ts";

/** Holds every fetch until the test answers it. */
function heldFetch(t: { after(fn: () => void): void }) {
  const real = globalThis.fetch;
  const asked: string[] = [];
  const answers = new Map<string, (failure?: Error) => void>();
  globalThis.fetch = ((url: string) => new Promise((resolve, reject) => {
    asked.push(url);
    answers.set(url, (failure) => failure ? reject(failure) : resolve(new Response("{}")));
  })) as typeof fetch;
  t.after(() => { globalThis.fetch = real; });
  return { asked, async answer(url: string, failure?: Error) { answers.get(url)!(failure); await settle(); } };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test("two requests at a time, the own ship beside them, the rest in order", async (t) => {
  const { asked, answer } = heldFetch(t);
  const all = ["/a", "/b", "/c", "/d"].map((url) => requestAsset(url).catch(() => null));
  await settle();
  assert.deepEqual(asked, ["/a", "/b"]);
  assert.equal(assetsWaiting(), true);
  all.push(requestAsset("/ship", true));
  await settle();
  assert.deepEqual(asked, ["/a", "/b", "/ship?first=1"]);
  // the ship's answer frees no ordinary place: it took none
  await answer("/ship?first=1");
  assert.equal(asked.length, 3);
  // a failure frees its place as an answer does
  await answer("/a", new Error("gone"));
  assert.equal(asked.at(-1), "/c");
  await answer("/b");
  assert.equal(asked.at(-1), "/d");
  assert.equal(assetsWaiting(), false);
  await answer("/c");
  await answer("/d");
  await Promise.all(all);
});

test("a hangar of many parts leaves connections for the icons", async (t) => {
  const { asked, answer } = heldFetch(t);
  const all = ["/a", "/b", "/c"].map((url) => requestAsset(url));
  all.push(...["/dock1", "/dock2", "/dock3"].map((url) => requestAsset(url, true)));
  await settle();
  assert.equal(asked.length, 4);
  await answer("/dock1?first=1");
  assert.equal(asked.at(-1), "/dock3?first=1");
  for (const url of ["/a", "/b", "/c", "/dock2?first=1", "/dock3?first=1"]) await answer(url);
  await Promise.all(all);
});

test("a waiting request can be sent at once", async (t) => {
  const { asked, answer } = heldFetch(t);
  const all = ["/a", "/b", "/c", "/d"].map((url) => requestAsset(url));
  hurryAsset("/d");
  hurryAsset("/a");
  await settle();
  assert.deepEqual([...asked].sort(), ["/a", "/b", "/d?first=1"]);
  await answer("/a");
  await answer("/b");
  await answer("/c");
  await answer("/d?first=1");
  await Promise.all(all);
});
