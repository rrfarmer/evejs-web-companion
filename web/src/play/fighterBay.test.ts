import test from "node:test";
import assert from "node:assert/strict";
import type { FighterControls, FighterTube } from "../bridge/fighterControls.ts";
import { dropGauge, dropGaugeData, endGaugeDrag, startGaugeDrag } from "../ui/fighterGaugeDrag.ts";
import { fighterTypesKey, fighterDragSource, fighterDragOrder, squadronSlots, fighterMenuOrder } from "./fighterBay.ts";

const full = { tubeFlagID: 159, itemID: 1990000522, typeID: 23059, squadronSize: 6 };
const ready: FighterTube = { flag: 159, squadron: full, task: "READY" };
const support: FighterTube = { flag: 160, squadron: { ...full, tubeFlagID: 160, itemID: 1990000523, typeID: 40346, squadronSize: 3 }, task: "INSPACE" };
const empty: FighterTube = { flag: 161, squadron: null, task: "EMPTY" };
const roster = { shipID: 1990000520, inSpace: true, structure: false, error: null, loading: false, busy: false,
  tubes: [ready, support, empty] };
const types = { 23059: { 2212: 1 }, 40346: { 2213: 1 }, 800: { 2742: 1 } };

test("moving a stack in or out of a tube keeps one stable set of metadata keys", () => {
  const stock = [{ itemID: 32, typeID: 23059, quantity: 4 }, { itemID: 31, typeID: 800, quantity: 5 }];
  assert.equal(fighterTypesKey({ tubes: roster.tubes, stock }), "800,23059,40346");
  assert.equal(fighterTypesKey({ tubes: [support, empty], stock: stock.reverse() }), "800,23059,40346");
  assert.equal(fighterTypesKey({ tubes: [], stock: null }), "");
  assert.equal(fighterTypesKey(null), "");
});

test("class counters include launched squadrons exactly once and skip unsupported classes", () => {
  const limits = { 2217: 3, 2218: 2, 2219: 0 };
  const byClass = (tubes: FighterTube[]) => squadronSlots(tubes, types, limits).map(g => [g.name, g.used, g.total]);
  assert.deepEqual(byClass(roster.tubes), [["Light", 1, 3], ["Support", 1, 2]]);
  assert.deepEqual(byClass([{ ...ready, task: "LAUNCHING" }, { ...support, task: "LANDING" }]), byClass(roster.tubes));
  assert.deepEqual(byClass([empty]), [["Light", 0, 3], ["Support", 0, 2]]);
  assert.deepEqual(squadronSlots(roster.tubes, {}, limits).map(g => g.used), [null, null]);
  assert.deepEqual(squadronSlots(roster.tubes, types, undefined), []);
});

test("structure and hull slots add per class and reserve menus list the heavy groups first", () => {
  const heavy: FighterTube = { ...ready, squadron: { ...full, typeID: 800 } };
  const counts = squadronSlots([heavy], types, { 2737: 1, 2738: 2, 2739: 1, 2219: 2 });
  assert.deepEqual(counts.map(g => [g.name, g.used, g.total]), [["Light", 0, 1], ["Support", 0, 2], ["Heavy", 1, 3]]);
  assert.deepEqual([types[800], types[23059], types[40346], {}, undefined].map(fighterMenuOrder), [0, 1, 2, 3, 3]);
});

test("ready and flying portraits can only cross their own tube", () => {
  const onDeck = fighterDragSource(roster, ready);
  const outside = fighterDragSource(roster, support);
  assert.equal(fighterDragOrder(roster, onDeck, { zone: "space", flag: 159 }), "launch");
  assert.equal(fighterDragOrder(roster, outside, { zone: "tube", flag: 160 }), "recall");
  assert.equal(fighterDragOrder(roster, onDeck, { zone: "space", flag: 160 }), null);
  assert.equal(fighterDragOrder(roster, outside, { zone: "tube", flag: 159 }), null);
  assert.equal(fighterDragOrder(roster, outside, { zone: "space", flag: 160 }), null);
  assert.equal(fighterDragOrder(roster, onDeck, { zone: "tube", flag: 159 }), null);
  assert.equal(fighterDragOrder(roster, outside, "bay"), null);
  assert.equal(fighterDragSource(roster, empty), null);
});

test("a docked portrait can unload into the fighter bay but cannot launch", () => {
  const docked = { ...roster, inSpace: false };
  const origin = fighterDragSource(docked, ready);
  assert.equal(fighterDragOrder(docked, origin, "bay"), "unload");
  assert.equal(fighterDragOrder(docked, origin, { zone: "space", flag: ready.flag }), null);
  assert.equal(fighterDragSource(docked, support), null);
});

test("a held portrait cannot outlive control, assignment or readiness", () => {
  const held = fighterDragSource(roster, ready);
  for (const changes of [
    { shipID: null }, { shipID: 27 }, { structure: true }, { inSpace: false },
    { busy: true }, { loading: true }, { error: "Unavailable" },
    { tubes: [empty] }, { tubes: [{ ...ready, task: "REFUELLING" as const }] },
    { tubes: [{ ...ready, squadron: { ...full, itemID: 100 } }] },
    { tubes: [{ ...ready, squadron: { ...full, typeID: 100 } }] },
  ]) {
    const next = { ...roster, ...changes };
    assert.equal(fighterDragOrder(next, held, "bay"), null);
    assert.equal(fighterDragOrder(next, held, { zone: "space", flag: 159 }), null);
  }
});

function gaugeDrag() {
  const values = new Map<string, string>();
  const data = {
    get types() { return [...values.keys()]; },
    setData(key: string, value: string) { values.set(key, value); },
    getData(key: string) { return values.get(key) ?? ""; },
  };
  const event = { dataTransfer: data, preventDefault() {}, stopPropagation() {} } as unknown as DragEvent;
  const unloaded: number[] = [];
  const panel = { ...roster };
  const controls = {
    state: { get: () => panel },
    unload: (flag: number) => unloaded.push(flag),
  } as unknown as FighterControls;
  startGaugeDrag(event, controls, ready);
  return { data, event, panel, controls, unloaded };
}

test("the legacy cargo button and an inventory consume the same ready portrait at most once", () => {
  const a = gaugeDrag(), b = gaugeDrag();
  assert.equal(dropGaugeData(a.data, a.controls, "bay"), true);
  assert.equal(dropGauge(a.event, a.controls, "bay"), true);
  assert.deepEqual(a.unloaded, [159]);
  assert.equal(dropGauge(b.event, b.controls, "bay"), true);
  assert.equal(dropGaugeData(b.data, b.controls, "bay"), true);
  assert.deepEqual(b.unloaded, [159]);
});

test("a missing, altered, canceled or outdated fighter drag cannot send an unload", () => {
  const canceled = gaugeDrag(), changed = gaugeDrag(), stale = gaugeDrag();
  endGaugeDrag(canceled.controls);
  changed.data.setData(changed.data.types[0]!, "{}");
  stale.panel.busy = true;
  for (const { controls, data, unloaded } of [canceled, changed, stale]) {
    assert.equal(dropGaugeData({ types: [], getData: () => "" }, controls, "bay"), false);
    assert.equal(dropGaugeData(data, controls, "bay"), true);
    assert.deepEqual(unloaded, []);
  }
  stale.panel.busy = false;
  dropGaugeData(stale.data, stale.controls, "bay");
  assert.deepEqual(stale.unloaded, []);
});
