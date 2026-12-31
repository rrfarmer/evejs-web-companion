import test from "node:test";
import assert from "node:assert/strict";
import { FlightVoiceQueue } from "./flightVoiceQueue.ts";

function clip() {
  let resolve!: () => void;
  const promise = new Promise<void>(end => { resolve = end; });
  return { promise, resolve };
}

test("one active announcement plays to completion before the next, with active and waiting duplicates suppressed", async () => {
  const queue = new FlightVoiceQueue();
  const heard: string[] = [];
  const playing = clip();
  const first = queue.enqueue("warp", async () => { heard.push("warp"); await playing.promise; });
  await Promise.resolve();
  const jump = () => queue.enqueue("jump", async () => { heard.push("jump"); });
  const next = jump();
  await Promise.all([queue.enqueue("warp", async () => assert.fail()), jump()]);
  assert.deepEqual(heard, ["warp"]);
  playing.resolve();
  await Promise.all([first, next, queue.enqueue("dock", async () => { heard.push("dock"); })]);
  await jump();
  assert.deepEqual(heard, ["warp", "jump", "dock", "jump"]);
});

test("a cancelled warp cannot speak late or discard the next warp", async () => {
  const queue = new FlightVoiceQueue();
  const abort = new AbortController();
  const prior = clip();
  const heard: string[] = [];
  const enabled = queue.enqueue("enabled", () => prior.promise);
  const stale = queue.enqueue("warp", async () => assert.fail(), abort.signal);
  abort.abort();
  const fresh = queue.enqueue("warp", async () => { heard.push("warp"); });
  prior.resolve();
  await Promise.all([enabled, stale, fresh]);
  assert.deepEqual(heard, ["warp"]);
});

test("a rejected clip frees the queue for the next voice", async () => {
  const queue = new FlightVoiceQueue();
  const events: string[] = [];
  const failed = queue.enqueue("dock", async () => { throw Error("no clip"); });
  const next = queue.enqueue("jump", async () => { events.push("jump"); });
  await assert.rejects(failed, /no clip/);
  await next;
  await queue.enqueue("dock", async () => { events.push("dock"); });
  assert.deepEqual(events, ["jump", "dock"]);
});
