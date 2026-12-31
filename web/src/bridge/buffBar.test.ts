import assert from "node:assert/strict";
import test from "node:test";
import { buffClock, buffHintRows, buffSlotOf, decodeDbuffUpdate, NO_BUFFS, slotBuffEndMs, slotShows, slotTimerRings, updateBuffTimer } from "./buffBar.ts";

const sim = 1_798_600_000_000;
const wall = sim + 700_000;
const stamp = (ms: number) => ({ type: "long", value: String(BigInt(ms) * 10000n + 116444736000000000n) });

test("restored cloak disruption displays the same scene deadline in the slot and hint during dilation", () => {
  const slot = buffSlotOf("CloakDisrupt")!;
  const facts = new Map([[5, { name: "Cloak disruption", operationName: "PostPercent", showOutputValueInUI: "Hide" }]]);
  const write = { valueAndUnit: () => "hidden", interval: (t: bigint) => Number(t / 10000000n) + "s" };
  const incoming = decodeDbuffUpdate([7, [[5, [1, stamp(sim + 60_000)]]]], 7)!;
  const end = slotBuffEndMs(slot, incoming)!;
  assert.equal(end, sim + 60_000);
  const timer = updateBuffTimer(undefined, "dbuff", end, buffClock(wall, -1000, sim));
  for (const [wallStep, sceneStep, left] of [[30, 15, 45], [90, 15, 45], [120, 30, 30], [210, 61, 0]] as const) {
    const now = wall + wallStep * 1000;
    const scene = sim + sceneStep * 1000;
    const at = buffClock(now, -1000, scene);
    assert.deepEqual(slotTimerRings([], timer, now, -1000, scene), left > 0 ? [{ key: "dbuff", left: left / 60 }] : []);
    assert.equal(buffHintRows(slot, incoming, facts, write, at)[0]?.timeLeft, left + "s");
    assert.equal(updateBuffTimer(timer, "dbuff", end, at), timer);
  }
});

test("one unbounded effect hides the shared timer and the longest timed effect controls renewals", () => {
  const slot = { ...buffSlotOf("focusedWarpScrambler")!, dbuffIDs: [4, 2104] };
  const incoming = decodeDbuffUpdate([8, [[4, [1, stamp(sim + 6000)]], [2104, [1, stamp(sim + 8000)]]]], 8)!;
  const end = slotBuffEndMs(slot, incoming)!;
  assert.equal(end, sim + 8000);
  const previous = updateBuffTimer(undefined, "dbuff", end, sim);
  const renewed = updateBuffTimer(previous, "dbuff", end + 5000, sim + 3000);
  assert.deepEqual(renewed, { key: "dbuff", fromMs: sim + 3000, endMs: sim + 13000 });
  const indefinite = decodeDbuffUpdate([8, [[4, [1, null]], [2104, [1, stamp(end)]]]], 8)!;
  assert.equal(slotBuffEndMs(slot, indefinite), null);
  assert.equal(slotBuffEndMs(slot, decodeDbuffUpdate([8, null], 8)!), null);
  assert.equal(decodeDbuffUpdate([8, null], 7), null);
});

test("a fleet burst renews one ring and its icon waits for the fleet member’s removal notice", () => {
  const slot = buffSlotOf("skirmishBurst")!;
  const pulse = (end: number) => decodeDbuffUpdate([42, [
    [20, [-9.9, stamp(end)]], [60, [-9.9, stamp(end)]],
  ]], 42)!;
  const first = pulse(sim + 99_000);
  const timer = updateBuffTimer(undefined, "dbuff", slotBuffEndMs(slot, first)!, sim);
  const renewed = pulse(sim + 159_000);
  const next = updateBuffTimer(timer, "dbuff", slotBuffEndMs(slot, renewed)!, sim + 60_000);
  assert.deepEqual(slotTimerRings([], next, wall, 0, sim + 109_500), [{ key: "dbuff", left: 0.5 }]);
  assert.deepEqual(slotTimerRings([], next, wall, 0, sim + 159_000), []);
  assert.equal(slotShows(slot, { ...NO_BUFFS, incoming: renewed }, sim + 160_000), true);
  const cleared = decodeDbuffUpdate([42, []], 42)!;
  assert.equal(slotShows(slot, { ...NO_BUFFS, incoming: cleared }, sim + 160_000), false);
});

test("without a grid clock the last server offset applies, and a clock reading of zero is valid", () => {
  const timer = updateBuffTimer(undefined, "dbuff", 11000, buffClock(3000, 4000));
  assert.deepEqual(slotTimerRings(undefined, timer, 5000, 4000), [{ key: "dbuff", left: 0.5 }]);
  assert.equal(buffClock(5000, 4000, 0), 0);
  assert.equal(updateBuffTimer(timer, "dbuff", 12100, 12000).fromMs, 11900);
});
