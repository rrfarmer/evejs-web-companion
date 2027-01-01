import assert from "node:assert/strict";
import test from "node:test";
import { COMBAT_LOG_WORDS, warpAttemptText } from "./combatText.ts";
import { WarpAttempts, type WarpAttempt } from "./warpAttempts.ts";

const source = 1990000023, target = 1990000087, witness = 1990000091;
const fx = (guid: unknown, start: unknown = 1, a: unknown = source, b: unknown = target) =>
  [a, 7538, 447, b, null, guid, 1, start, 1, 5000, 0, 130000000000000000n, 0, null];
const label = (id: number): string | null => id === source ? "Sera" : id === target ? "Rin" : null;
const read = (messages: WarpAttempts, hull: number, name = label) => {
  const seen: WarpAttempt[] = [];
  messages.flush(hull, name, line => seen.push(line));
  return seen;
};
const words = (key: string) => ({
  ["dialog:" + key + "/body"]: "{faintColor}{fontMarkUpStart}from{fontMarkUpEnd} {attacker} to {defender}",
});

test("tactical warp messages use separate dialogs for each role and only the witness needs notifications enabled", () => {
  for (const effect of ["WarpScramble", "WarpDisrupt"] as const) {
    for (const [id, role] of [[source, "Attacker"], [target, "Defender"], [witness, "Other"]] as const) {
      const messages = new WarpAttempts();
      messages.hear(id, fx("effects." + effect));
      const [row] = read(messages, id);
      const key = "On" + effect + role;
      assert.ok(row);
      assert.deepEqual(row, { effect, role, attacker: "Sera", defender: "Rin" });
      assert.ok(COMBAT_LOG_WORDS.includes("dialog:" + key + "/body"));
      const setup = { words: words(key), fontSize: 14, show: (setting: string) => setting !== "damageMessages" };
      const line = warpAttemptText(row, setup);
      assert.equal(line?.text, "from Sera to Rin");
      assert.match(line!.markup, /<color=0x77ffffff><font size=12>/);
      assert.equal(warpAttemptText(row, { ...setup, show: () => false }) === null, id === witness);
    }
  }
});

test("a start replayed on entry waits for the first matching grid and emits once, including a later real restart", () => {
  const messages = new WarpAttempts();
  const bytes = new TextEncoder().encode("effects.WarpDisrupt");
  messages.hear(source, fx(bytes, true, BigInt(source), BigInt(target)));
  assert.deepEqual(read(messages, source), [{ effect: "WarpDisrupt", role: "Attacker", attacker: "Sera", defender: "Rin" }]);
  assert.deepEqual(read(messages, source), []);
  messages.hear(source, fx(bytes, 0));
  assert.deepEqual(read(messages, source), []);
  messages.hear(source, fx({ data: [...bytes] }, 1n));
  messages.hear(source, fx("effects.WarpScramble"));
  messages.hear(source, fx(bytes));
  assert.deepEqual(read(messages, source).map(row => row.effect), ["WarpDisrupt", "WarpScramble", "WarpDisrupt"]);
});

test("an absent bracket, a changed hull or a replaced grid discards the attempt", () => {
  const messages = new WarpAttempts();
  const pulse = fx("effects.WarpScramble");
  for (const missing of [source, target]) {
    messages.hear(witness, pulse);
    assert.deepEqual(read(messages, witness, id => id === missing ? null : label(id)), []);
    assert.deepEqual(read(messages, witness), []);
  }
  messages.hear(source, pulse);
  assert.deepEqual(read(messages, target), []);
  messages.hear(target, pulse);
  messages.clear();
  assert.deepEqual(read(messages, target), []);
});

test("malformed effects, stops, ordinary warp, joined names and non-targeted area effects stay silent", () => {
  const messages = new WarpAttempts();
  const name = "effects.WarpDisrupt";
  for (const args of [[], fx(name, 0), fx(name, false), fx(name, 2), fx(name, null), fx("effects.Warping"),
    fx("effects.SuperWeaponAOEWarpDisruption"), fx(name + ",effects.Laser"), fx(name, 1, null),
    fx(name, 1, source, -1), fx(name, 1, 2.6), fx(name, 1, source, Infinity)]) messages.hear(source, args);
  messages.hear(null, fx(name));
  assert.deepEqual(read(messages, source, () => "valid"), []);
});

test("tackle uses bracket text, separate participant fallbacks and no unresolved template arguments", () => {
  const setup = { words: {}, fontSize: 12, show: () => true };
  const row: WarpAttempt = { effect: "WarpScramble", role: "Attacker", attacker: "Sera", defender: "<b>Rin</b><br>Caracal" };
  assert.equal(warpAttemptText(row, setup)?.text, "Warp scramble attempt from you to Rin Caracal");
  assert.equal(warpAttemptText({ ...row, role: "Defender" }, setup)?.text, "Warp scramble attempt from Sera to you!");
  assert.equal(warpAttemptText({ ...row, role: "Other", effect: "WarpDisrupt" }, setup)?.text,
    "Warp disruption attempt from Sera to Rin Caracal");
});
