import assert from "node:assert/strict";
import test from "node:test";
import { createGateWarnings, invasionSystems } from "./gateWarnings.ts";
import type { JsonValue } from "../bridge/wire.ts";
import type { GateStatus } from "../store/types.ts";

const home = 30002187, next = 30003491;

function setup(from: number, to: number) {
  const messages: { key: string; args: JsonValue; buttons: string; suppress?: string }[] = [];
  const reads: string[] = [];
  const state = {
    from, to, override: undefined as number | undefined, changed: 0, current: true, criminal: false,
    gate: undefined as GateStatus | undefined,
    trig: false, edencom: false, answer: async (_key: string) => true,
  };
  const approve = createGateWarnings({
    graph: async () => ({ security: id => id === home ? state.from : state.to }),
    modified: id => id === next ? state.override : undefined,
    invasions: {
      async triglavian() { reads.push("triglavian"); return state.trig ? [next] : []; },
      async edencom() { reads.push("edencom"); return state.edencom ? [next] : []; },
    },
    criminal: () => state.criminal,
    ask(key, args, _, buttons, prompt) {
      messages.push({ key, args, buttons, suppress: prompt?.suppressAnswer });
      return state.answer(key);
    },
    changed() { state.changed++; },
  });
  return { state, messages, reads, run: () => approve(home, next, () => state.current, () => state.gate) };
}

test("a high-to-low crossing uses the modified destination's pseudo-security and can stop before other checks", async () => {
  const { state, messages, reads, run } = setup(0.45, 0.88);
  state.override = 0.05;
  state.answer = async () => false;
  assert.equal(await run(), false);
  assert.deepEqual(messages, [{ key: "ConfirmJumpToUnsafeSS", buttons: "okcancel", suppress: undefined,
    args: { type: "dict", entries: [["ss", 0.05]] } }]);
  assert.deepEqual(reads, []);
  state.override = undefined;
  assert.equal(await run(), true);
  assert.equal(messages.length, 1);
});

test("the low-security threshold uses actual tenths and the safe-space prompt includes the unrounded ARGB colour", async () => {
  for (const [from, to, expected] of [
    [0.9, 0.44999, "ConfirmJumpToUnsafeSS"], [1.0, -0.4, "ConfirmJumpToUnsafeSS"], [0.6, 0.45, null],
    [0.34, -0.4, null], [0.3, 0.9, null], [0.92, 0.94999, null], [0.95, 1, null], [0.9, 0.95, "ConfirmJumpToSafeSec"],
  ] as const) {
    const { messages, run } = setup(from, to);
    assert.equal(await run(), true);
    assert.deepEqual(messages.map(m => m.key), expected ? [expected] : [], String(to));
    if (expected === "ConfirmJumpToSafeSec") assert.deepEqual(messages[0]?.args,
      { type: "dict", entries: [["color", "#ff3a9aeb"], ["ss", 0.95]] });
  }
});

const corruption = "ConfirmJumpToMaxCorruption", suppression = "ConfirmJumpToMaxSuppression";
const projection = (corruption: GateStatus["corruption"], suppression: GateStatus["suppression"]): GateStatus => ({
  icons: [], originOwnerID: null, destinationOwnerID: null, corruption, suppression,
});

test("the two advisories depend on positive maximum stages independently of the status icons", async () => {
  for (const [gate, expected] of [
    [undefined, []], [projection(null, null), []], [projection([0, 1], [0, 1]), []],
    [projection([0, 0], [4, 5]), []], [projection([1, 1], [2, 3]), [corruption]],
    [projection([3, 4], [5, 5]), [suppression]], [projection([4, 4], [2, 2]), [corruption, suppression]],
  ] as const) {
    const { messages, run, state } = setup(0.9, 0.5);
    state.gate = gate;
    assert.equal(await run(), true);
    assert.deepEqual(messages, expected.map(key => ({ key, args: { type: "dict", entries: [] }, buttons: "okcancel", suppress: undefined })));
  }
});

test("insurgency follows EDENCOM and precedes the criminal check, stopping immediately on cancel", async () => {
  const order = ["ConfirmJumpToEdencomSS", corruption, suppression, "JumpCriminalConfirm"];
  for (const stop of [corruption, suppression, "none"]) {
    const { messages, run, state } = setup(0.2, 0.8);
    state.gate = projection([5, 5], [5, 5]);
    state.criminal = state.edencom = true;
    state.answer = async key => key !== stop;
    assert.equal(await run(), stop === "none");
    assert.deepEqual(messages.map(m => m.key), stop === "none" ? order : order.slice(0, order.indexOf(stop) + 1));
  }
});

test("changing which stages are at maximum expires consent, a new traffic icon or intermediate stage does not", async () => {
  for (const change of ["cleared", "added", "switched", "unrelated"]) {
    const { messages, run, state } = setup(0.8, 0.2);
    state.gate = projection([5, 5], [2, 5]);
    state.answer = async key => {
      if (key === "ConfirmJumpToUnsafeSS") {
        state.gate = change === "cleared" ? undefined : change === "added" ? projection([5, 5], [5, 5])
          : change === "switched" ? projection([4, 5], [5, 5]) : { ...projection([5, 5], [4, 5]), icons: ["TRAFFIC_HIGH"] };
      }
      return true;
    };
    assert.equal(await run(), change === "unrelated", change);
    assert.equal(state.changed, change === "unrelated" ? 0 : 1);
    assert.equal(messages.length, change === "unrelated" ? 2 : 1);
  }
});

test("a second warning is only shown after consent to the previous one", async () => {
  const { state, messages, run } = setup(0.97, 0.022);
  state.trig = state.edencom = true;
  state.answer = async key => key !== "ConfirmJumpToEdencomSS";
  assert.equal(await run(), false);
  assert.deepEqual(messages.map(m => [m.key, m.suppress]), [
    ["ConfirmJumpToUnsafeSS", undefined], ["ConfirmJumpToTriglavianSS", "ok"], ["ConfirmJumpToEdencomSS", "ok"],
  ]);
  assert.deepEqual(messages[0]?.args, { type: "dict", entries: [["ss", 0.05]] });
  assert.deepEqual(messages[1]?.args, { type: "dict", entries: [["customicon", "res:/ui/Texture/WindowIcons/triglavians.png"]] });
});

test("criminal re-entry uses the base classes and needs an explicit Yes", async () => {
  const { state, messages, run } = setup(0.3, 0.8);
  state.override = 0;
  state.criminal = true;
  state.answer = async () => false;
  assert.equal(await run(), false);
  assert.equal(messages[0]?.key, "JumpCriminalConfirm");
  assert.equal(messages[0]?.buttons, "yesno");
  state.criminal = false;
  assert.equal(await run(), true);
  assert.equal(messages.length, 1);
});

test("a changed destination rating, canceled journey or second concurrent request cannot consume stale consent", async () => {
  for (const change of ["level", "plan", "overlap"]) {
    const { state, messages, run } = setup(0.8, 0.24);
    state.answer = async () => {
      if (change === "level") state.override = 0.11;
      if (change === "plan") state.current = false;
      if (change === "overlap") assert.equal(await run(), false);
      return true;
    };
    assert.equal(await run(), change === "overlap");
    assert.equal(state.changed, change === "level" ? 1 : 0);
    assert.equal(messages.length, 1);
  }
});

test("shared victory and fortress lists reuse successful reads, retry a failure and reset on logout", async () => {
  const calls: string[] = [];
  let first = true;
  const regions = invasionSystems(async method => {
    calls.push(method);
    if (method === "GetEdencomFortressSystems") {
      if (first) { first = false; throw new Error("offline"); }
      return [next];
    }
    return [home];
  });
  assert.deepEqual(await Promise.all([regions.triglavian(), regions.triglavian()]), [[home], [home]]);
  assert.deepEqual(await regions.edencom(), [home]);
  assert.deepEqual(await regions.edencom(), [next, home]);
  assert.deepEqual(await regions.edencom(), [next, home]);
  assert.deepEqual(calls, ["GetTriglavianMinorVictorySystems", "GetEdencomFortressSystems", "GetEdencomMinorVictorySystems",
    "GetEdencomFortressSystems"]);
  regions.reset();
  await regions.edencom();
  assert.equal(calls.length, 6);
});
