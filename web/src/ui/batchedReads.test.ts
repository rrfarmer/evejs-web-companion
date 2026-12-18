import assert from "node:assert/strict";
import test from "node:test";
import { batchedReads } from "./batchedReads.ts";

test("the numbers asked for in one moment are read together, and the next moment's on their own", async () => {
  const reads: number[][] = [];
  const read = batchedReads(async (ids) => {
    reads.push([...ids]);
    return (id) => id * 10;
  });
  assert.deepEqual(await Promise.all([read(1), read(2), read(1)]), [10, 20, 10]);
  assert.equal(await read(3), 30);
  assert.deepEqual(reads, [[1, 2], [3]]);
});

test("a read that fails answers null, and the next one is made again", async () => {
  let fails = true;
  const read = batchedReads(async () => {
    if (fails) throw new Error("no");
    return () => "answer";
  });
  assert.equal(await read(1), null);
  fails = false;
  assert.equal(await read(1), "answer");
});
