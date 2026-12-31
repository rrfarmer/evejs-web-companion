import test from "node:test";
import assert from "node:assert/strict";
import type { RackInspection } from "../app/flow.ts";
import { ROLE_GML, ROLE_WORLDMOD } from "../bridge/gmWrites.ts";
import { legacyModuleExtras } from "./legacyModuleExtras.ts";

const fitted: RackInspection = {
  shipID: 9001, flag: 27, moduleID: 5001, moduleTypeID: 484, charge: { typeID: 185, itemID: [9001, 27, 185] },
  typeName: "Rail", groupID: 55, groupName: "Hybrid Weapon", categoryID: 7, categoryName: "Module",
  moduleEffect: { id: 12, name: "turretFitted" }, chargeEffect: { id: 34, name: "charge" }, current: () => true, commands: [],
};

function menu(role: string | null = String(ROLE_GML), patch: Partial<RackInspection> = {}, fail = false) {
  const reads: number[] = [], copied: string[] = [], errors: unknown[] = [];
  const entry = legacyModuleExtras(484, {
    role: () => role,
    inspect: async () => ({ ...fitted, ...patch }),
    graphic: async id => {
      reads.push(id);
      if (fail) throw new Error("Resource not indexed");
      return { graphicID: 21, graphicFile: "res:/dx9/model/turret.red" };
    },
    copy: async value => {
      if (fail) throw new Error("Clipboard unavailable");
      copied.push(value);
    },
    error: reason => errors.push(reason), commandError: reason => errors.push(reason),
  });
  return { entry, reads, copied, errors, revoke: () => { role = null; } };
}

test("only either of the two legacy menu roles offers the inspection submenu", () => {
  for (const role of [null, "0", "1", "0x1000", "4096.0", "not a role"]) assert.equal(menu(role).entry, null);
  for (const bit of [ROLE_GML, ROLE_WORLDMOD, ROLE_GML | ROLE_WORLDMOD | 1n]) {
    const m = menu(String(bit));
    assert.equal(m.entry?.label, "GM / WM Extras");
    assert.deepEqual(m.reads, []);
  }
});

test("copy the physical launcher, charge tuple, default effect IDs and local type records separately", async () => {
  const m = menu();
  const rows = await m.entry!.loadSub!();
  assert.deepEqual(m.reads, [484]);
  assert.deepEqual(rows.map(row => row?.label ?? null), [
    "Launcher: 5001", "Charge: (9001, 27, 185)", null,
    "Module defaultEffect: turretFitted (12)", "Charge defaultEffect: charge (34)", null,
    "typeID: 484 (Rail)", "groupID: 55 (Hybrid Weapon)", "categID: 7 (Module)", "graphicID: 21", "graphicFile: res:/dx9/model/turret.red",
  ]);
  for (const row of rows) row?.run?.();
  assert.deepEqual(m.copied, ["5001", "(9001, 27, 185)", "12", "34", "484", "55", "7", "21", "res:/dx9/model/turret.red"]);
});

test("a singleton charge has its own item number and the last round leaves only the remembered effect", async () => {
  const m = menu("4096", { charge: { typeID: 185, itemID: 667 } });
  const rows = await m.entry!.loadSub!();
  rows[1]?.run?.();
  assert.deepEqual(m.copied, ["667"]);
  const empty = await menu("4096", { charge: null }).entry!.loadSub!();
  assert.ok(!empty.some(row => row?.label.startsWith("Charge:")));
  assert.ok(empty.some(row => row?.label === "Charge defaultEffect: charge (34)"));
});

test("missing effects and graphics leave the module and known IDs usable, clipboard failures surface", async () => {
  const m = menu("4096", { charge: null, groupID: 43, groupName: null, moduleEffect: null, categoryID: null }, true);
  const rows = await m.entry!.loadSub!();
  assert.deepEqual(rows.map(row => row?.label ?? null), ["5001", null, "typeID: 484 (Rail)", "groupID: 43"]);
  rows[0]?.run?.();
  await Promise.resolve();
  assert.match(String(m.errors[0]), /Clipboard/);
});

test("a changed slot or role retires both a pending lookup and entries already on screen", async () => {
  for (const revoked of [false, true]) {
    let fresh = true;
    const m = menu("4096", { current: () => fresh });
    const rows = await m.entry!.loadSub!();
    const pending = m.entry!.loadSub!();
    if (revoked) m.revoke();
    else fresh = false;
    for (const row of rows) row?.run?.();
    assert.deepEqual(m.copied, []);
    assert.ok((await pending).every(row => !row?.run));
    if (revoked) {
      await m.entry!.loadSub!();
      assert.deepEqual(m.reads, [484, 484]);
    }
  }
});

test("the clicked command receives Shift and surfaces operator refusals while the slot is current", async () => {
  const clicks: boolean[] = [];
  let active = true;
  const m = menu(String(ROLE_GML), {
    current: () => active,
    commands: [{ label: "Fit", run: async shift => {
      clicks.push(shift);
      if (shift) throw new Error("Slot full");
    } }],
  });
  const rows = await m.entry!.loadSub!();
  assert.equal(rows.at(-2), null);
  const run = rows.at(-1)!.run!;
  run();
  run({ shiftKey: true } as MouseEvent);
  await Promise.resolve();
  assert.match(String(m.errors[0]), /Slot full/);
  active = false;
  run();
  active = true;
  m.revoke();
  run({ shiftKey: true } as MouseEvent);
  assert.deepEqual(clicks, [false, true]);
  assert.deepEqual(m.copied, []);
});
