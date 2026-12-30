import test from "node:test";
import assert from "node:assert/strict";
import { AU } from "../bridge/probeFormations.ts";
import { ROLE_GML, ROLE_WORLDMOD } from "../bridge/gmWrites.ts";
import { probeMapMenu, PROBE_MENU_WORDS } from "./probeMapMenu.ts";

function makeMenu(role?: string, expired = false) {
  const calls: unknown[] = [];
  const rangeSteps = Array.from({ length: 8 }, (_, i) => AU * 0.25 * 2 ** i);
  const menu = probeMapMenu({ probeID: 3500000028, rangeSteps }, {
    role, current: id => id === 3500000028 && !expired, word: () => null,
    copy: async id => { calls.push(["copy", id]); },
    setStep: async (id, step) => { calls.push([id, step]); },
    recover: async id => { calls.push(["recover", id]); },
    error: reason => { calls.push(reason); },
  });
  return { menu, calls };
}

test("the probe menu selects one ID and the one-based fitted range", () => {
  const { menu, calls } = makeMenu();
  assert.deepEqual(menu.map(row => row?.label), ["Scan Range", "Recover Probe"]);
  const sub = menu[0]!.sub!;
  assert.equal(sub.length, 8);
  assert.equal(sub[0]!.label, "0.25 AU");
  assert.equal(sub[7]!.label, "32.00 AU");
  sub[0]!.run!();
  sub[7]!.run!();
  menu[1]!.run!();
  assert.deepEqual(calls, [[3500000028, 1], [3500000028, 8], ["recover", 3500000028]]);
});

test("CopyID checks either authorized role in the whole session mask", () => {
  for (const role of [ROLE_GML, ROLE_WORLDMOD, ROLE_GML | ROLE_WORLDMOD | 1n]) {
    const { menu, calls } = makeMenu(String(role));
    assert.equal(menu[0]!.label, "CopyID");
    menu[0]!.run!();
    assert.deepEqual(calls, [["copy", "3500000028"]]);
  }
  for (const mask of ["1", "0", "invalid"]) assert.equal(makeMenu(mask).menu[0]?.label, "Scan Range");
});

test("a closed session or a retired probe cannot act on a stale entry", () => {
  const { menu, calls } = makeMenu(String(ROLE_WORLDMOD), true);
  menu[0]!.run!();
  menu[2]!.sub![0]!.run!();
  menu[3]!.run!();
  assert.deepEqual(calls, []);
});

test("a refused recovery reports once and no ranges are invented without a profile", async () => {
  let failure: unknown;
  const menu = probeMapMenu({ probeID: 11 }, {
    role: null, current: () => true,
    word: key => key === PROBE_MENU_WORDS[1] ? "Recall this probe" : null,
    copy: async () => assert.fail(), setStep: async () => assert.fail(),
    recover: async () => { throw new Error("Too close"); }, error: e => { failure = e; },
  });
  assert.deepEqual(menu.map(r => r?.label), ["Recall this probe"]);
  menu[0]!.run!();
  await Promise.resolve();
  assert.match(String(failure), /Too close/);
});
