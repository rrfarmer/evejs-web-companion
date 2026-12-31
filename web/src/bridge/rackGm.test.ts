import test from "node:test";
import assert from "node:assert/strict";
import { ROLE_GML, ROLE_WORLDMOD } from "./gmWrites.ts";
import { rackGmCommands } from "./rackGm.ts";

function fixture() {
  const state = { role: String(ROLE_GML | ROLE_WORLDMOD), present: true, damaged: false,
    quantity: 2 as number | null, failAt: 0, changeAt: 0 };
  const sent: string[] = [], asked: [string, number][] = [];
  const menu = () => rackGmCommands({
    typeID: 499, moduleID: 91007, role: () => state.role, current: () => state.present, damaged: () => state.damaged,
    quantity: async (caption, max) => { asked.push([caption, max]); return state.quantity; },
    send: async line => {
      sent.push(line);
      if (state.changeAt === sent.length) state.present = false;
      return sent.length !== state.failAt;
    },
  });
  return { state, sent, asked, menu };
}

test("an operator may load cargo while a world moderator may also create hangar stock", async () => {
  const { state, menu, sent, asked } = fixture();
  const [create, load] = menu();
  await create!.run(false);
  await load!.run(true);
  assert.deepEqual(sent, ["/create 499 1", "/load me 499 2"]);
  assert.deepEqual(asked, [["/load", 2_147_483_647]]);
  state.role = String(ROLE_GML);
  await create!.run(true);
  assert.equal(menu()[0]!.label, "GM: /load me this type");
  state.role = "1";
  assert.deepEqual(menu(), []);
  await load!.run(true);
  assert.equal(asked.length, 1);
  assert.equal(sent.length, 2);
});

test("Shift chooses up to eight independent fits, stopping on refusal or a changed rack", async () => {
  for (const [failAt, changeAt, expected] of [[0, 0, 3], [2, 0, 2], [0, 1, 1]] as const) {
    const { state, sent, menu, asked } = fixture();
    Object.assign(state, { quantity: 3, failAt, changeAt });
    await menu()[2]!.run(true);
    assert.deepEqual(sent, Array(expected).fill("/fit me 499"));
    assert.deepEqual(asked, [["/Fit", 8]]);
  }
});

test("canceling a quantity or losing permission during the question sends nothing", async () => {
  const { state, sent, menu } = fixture();
  state.quantity = null;
  for (const command of menu().slice(0, 3)) await command.run(true);
  state.quantity = 4;
  const pending = menu()[2]!.run(true);
  state.role = "0";
  await pending;
  assert.deepEqual(sent, []);
});

test("unload by item and by type are distinct, and repair follows current damage", async () => {
  const { state, sent, menu, asked } = fixture();
  assert.equal(menu().length, 5);
  state.damaged = true;
  const commands = menu();
  for (const command of commands.slice(3)) await command.run(true);
  state.damaged = false;
  await commands[5]!.run(false);
  assert.deepEqual(sent, ["/unload me 91007", "/unload me 499", "/heal 91007"]);
  assert.deepEqual(asked, []);
});
