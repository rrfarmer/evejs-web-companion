import test from "node:test";
import assert from "node:assert/strict";
import { createGateWarnings, invasionSystems } from "./gateWarnings.ts";
import { createStarterTravel, entryFlag } from "./starterTravel.ts";
import { starterSystem } from "../bridge/systemSecurity.ts";

const yulai = 30005204, manifest = 30100032;

function setup() {
  const trace: string[] = [];
  const state = { current: true, academy: false, school: false, seen: false, war: false,
    approve: false, flagged: false, retire: "", securityAnswer: true };
  function mark(name: string) {
    trace.push(name);
    if (state.retire === name) state.current = false;
  }
  const starter = createStarterTravel({
    flagged: () => state.flagged,
    notify: () => mark("flag"),
    academyShip: async () => { mark("hull"); return state.academy; },
    starterSchool: async () => { mark("school"); return state.school; },
    atWarOrInMilitia: async () => { mark("war"); return state.war; },
    seen: () => state.seen,
    markSeen() { mark("seen"); state.seen = true; },
    confirm: async panel => { mark(panel ? panel.atWar ? "banner" : "first" : "regular"); return state.approve; },
  });
  const approve = createGateWarnings({
    starter, graph: async () => ({ security: id => starterSystem(id) ? 1 : 0.949 }),
    modified: () => undefined, criminal: () => false, changed: () => mark("security"),
    invasions: invasionSystems(async () => []),
    ask: async key => { mark(key); if (state.retire === "flag") state.flagged = true; return state.securityAnswer; },
  });
  return { state, starter, trace, run: (from = manifest, to = yulai) => approve(from, to, () => state.current) };
}

test("only the pilot's own suspect or criminal flags prevent entering starter systems", async () => {
  const me = 140000001;
  const sets = (criminals: number[], suspects: string[]) => ({ criminals: { members: criminals }, suspects: { members: suspects } });
  assert.equal(entryFlag(me, sets([], [String(me)])), true);
  assert.equal(entryFlag(me, sets([me], [])), true);
  assert.equal(entryFlag(me, sets([me + 1], [String(me + 2)])), false);
  assert.equal(entryFlag(me, undefined), false);
  assert.equal(entryFlag(null, sets([me], [])), false);
  const { state, run, trace } = setup();
  state.flagged = true;
  for (const id of [30100031, manifest, 30100084, 30100085]) {
    assert.equal(await run(yulai, id), id === 30100031 || id === 30100085);
  }
  assert.deepEqual(trace, ["flag", "flag"]);
});

test("receiving a flag during the elevated-security warning prevents a late entry", async () => {
  const { state, run, trace } = setup();
  state.retire = "flag";
  assert.equal(await run(yulai, manifest), false);
  assert.deepEqual(trace, ["ConfirmJumpToSafeSec", "flag"]);
});

test("intra-region travel does not ask about departure, including a system classified by map parents", async () => {
  const { starter, run, trace } = setup();
  assert.ok(await run(manifest, 30100084));
  assert.ok(await starter.leave({ parentOf: id => id === 20010001 ? 10001004 : 20010001 }, manifest, 30100085, () => true));
  assert.ok(await run(yulai, 30002187));
  assert.deepEqual(trace, []);
});

test("Academy hulls have their own refusal and the exit prompt leaves that order to the server", async () => {
  const { state, run, trace } = setup();
  state.academy = true;
  assert.ok(await run());
  assert.deepEqual(trace, ["hull"]);
  assert.equal(state.seen, false);
});

test("the first departure can be declined and retried, then falls back to the regular question", async () => {
  const { state, run, trace } = setup();
  state.school = true;
  assert.equal(await run(), false);
  assert.deepEqual(trace.splice(0), ["hull", "school", "war", "first"]);
  assert.equal(state.seen, false);
  state.approve = state.war = true;
  assert.ok(await run());
  assert.deepEqual(trace.splice(0), ["hull", "school", "war", "banner", "seen"]);
  assert.equal(state.seen, true);
  state.approve = false;
  assert.equal(await run(), false);
  assert.deepEqual(trace, ["hull", "regular"]);
});

test("a standard school skips the introductory screen and war read", async () => {
  const { state, run, trace } = setup();
  state.approve = true;
  assert.ok(await run());
  assert.deepEqual(trace, ["hull", "school", "regular", "seen"]);
});

test("a replaced route or changed ship cannot consume the first departure", async () => {
  for (const step of ["hull", "school", "war", "first"]) {
    const { state, run, trace } = setup();
    state.retire = step;
    state.school = state.approve = true;
    assert.equal(await run(), false);
    assert.equal(state.seen, false);
    assert.equal(trace.at(-1), step);
  }
});
