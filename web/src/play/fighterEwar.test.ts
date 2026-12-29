import test from "node:test";
import assert from "node:assert/strict";
import { decodeEwarNotice, type EwarNotice } from "../bridge/buffBar.ts";
import { FighterControls } from "../bridge/fighterControls.ts";
import { sourceRows, squadronEffects } from "./fighterEwar.ts";

const carrier = 1990000310, first = carrier + 1, second = carrier + 2, third = carrier + 3;
const row = (itemID: number, flag: number) => [flag, itemID, 23059, 6];
const list = (...items: number[][]) => ({ type: "list", items });

async function setup() {
  let target = first;
  const ctrl = new FighterControls({
    ask: async () => [list(row(third, 161)), list(row(target, 159), row(second, 160)), { type: "dict", entries: [] }],
    act: async () => { throw Error("unexpected write"); }, refusal: () => "", bay: async () => null,
    dialog: () => { throw Error("unexpected warning"); },
  });
  await ctrl.attach(carrier, 3, true);
  assert.equal(ctrl.state.get().error, null);
  return { ctrl, swap: (newID: number) => { target = newID; return ctrl.refresh(); } };
}
const start = (targetID = first, sourceID = 20, moduleID = 9, kind = "webify"): EwarNotice =>
  decodeEwarNotice("OnEwarStart", [sourceID, moduleID, targetID, kind])!;
const stop = (notice: EwarNotice) => ({ ...notice, started: false });

test("squadron effects follow a controlled item, independently of hull and other tubes", async () => {
  const { ctrl, swap } = await setup();
  const effects = () => ctrl.state.get().incoming;
  for (const id of [carrier, third, 42]) ctrl.ewar(start(id));
  assert.deepEqual(effects(), []);
  const a = start(), b = start(second);
  ctrl.ewar(a);
  const prior = ctrl.state.get();
  ctrl.ewar(a);
  assert.equal(ctrl.state.get(), prior);
  ctrl.ewar(b);
  assert.deepEqual(effects(), [a, b]);
  ctrl.ewar(stop(a));
  ctrl.ewar(stop(a));
  assert.deepEqual(effects(), [b]);
  ctrl.ewar(start(first, 10, 102));
  ctrl.ewar(start(first, 10, 102, "fighterTackle"));
  assert.deepEqual(effects().map(n => n.jammingType), ["webify", "fighterTackle"]);
  await ctrl.refresh();
  assert.equal(effects().length, 2);
  await swap(first + 11);
  assert.deepEqual(effects(), [b]);
  ctrl.ewar(a);
  ctrl.notice("OnFighterRemovedFromController", [second, 160]);
  assert.deepEqual(effects(), []);
  await ctrl.attach(null, 0, false);
});

test("recall keeps ongoing effects until landing, release, object loss or session change", async () => {
  const { ctrl } = await setup();
  const a = start(), b = start(second, 28, 28, "fighterTackle");
  const effects = () => ctrl.state.get().incoming;
  ctrl.ewar(a);
  ctrl.ewar(b);
  ctrl.notice("OnFighterTubeTaskStatus", [159, "RECALLING"]);
  assert.deepEqual(effects(), [a, b]);
  ctrl.retainEffects(id => id !== 28);
  assert.deepEqual(effects(), [a]);
  ctrl.notice("OnFighterTubeTaskStatus", [159, "REFUELLING"]);
  assert.deepEqual(effects(), []);
  ctrl.ewar(start(second, 16, 42));
  ctrl.retainEffects(id => id !== 42);
  assert.deepEqual(effects(), []);
  ctrl.ewar(b);
  ctrl.retainEffects(id => id !== second);
  assert.deepEqual(effects(), []);
  ctrl.ewar(b);
  await ctrl.attach(null, 0, false);
  assert.deepEqual(effects(), []);
});

test("one icon per graphic, six attacker lines and the full sorted list for the context menu", () => {
  const events = Array.from({ length: 8 }, (_, i) => start(first, 100 - i, i + 1));
  events.push(start(first, 100, 72), start(second), start(first, 100, 80, "fighterTackle"), start(first, 100, 81, "unknown"));
  const [web, tackle, extra] = squadronEffects(events, first);
  assert.equal(extra, undefined);
  assert.ok(web && tackle);
  assert.equal(web.iconID, 1284);
  assert.equal(web.sources.size, 8);
  assert.equal(web.sources.get(100), 2);
  assert.equal(tackle.slot, "fighterTackle");
  assert.equal(tackle.sources.get(100), 1);
  assert.equal(squadronEffects(events, second).length, 1);
  const { all, lines, more } = sourceRows(web, (itemID, count) => ({
    itemID, name: "Source " + String.fromCharCode(65 + itemID - 93), text: itemID + " × " + count,
  }));
  assert.equal(all.length, 8);
  assert.equal(all[7]?.text, "100 × 2");
  assert.equal(lines.length, 6);
  assert.equal(more, 2);
  assert.deepEqual(sourceRows(web, () => null), { all: [], lines: [], more: 0 });
});
