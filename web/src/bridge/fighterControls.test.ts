import test from "node:test";
import assert from "node:assert/strict";
import { FighterControls, fighterCommands, type FighterPorts } from "./fighterControls.ts";
import { decodeShipFighters } from "./shipFighters.ts";
import type { JsonValue } from "./wire.ts";

const ship = 1990000516, firbolg = 23059, id = 1990000517, deployed = 1990000518;
const tube = [159, id, firbolg, 9], outside = [160, deployed, firbolg, 5];
const list = (...items: JsonValue[]) => ({ type: "list", items });
const dict = (...entries: JsonValue[][]) => ({ type: "dict", entries });
const read = (inside: JsonValue[] = [tube], space: JsonValue[] = [outside]) => [list(...inside), list(...space), dict()];

function make(overrides: Partial<FighterPorts> = {}) {
  const writes: unknown[][] = [], dialogs: unknown[][] = [];
  let reads = 0;
  const ctrl = new FighterControls({
    ask: async (s, m, a) => {
      assert.deepEqual([s, m, a], ["fighterMgr", "GetFightersForShip", []]);
      ++reads;
      return read();
    },
    act: async (s, m, a) => { writes.push([s, m, a]); return m === "RecallFightersToTubes" ? dict([deployed, null]) : dict(); },
    bay: async () => [{ itemID: id + 100, typeID: firbolg, quantity: 9 }],
    dialog: (...args) => dialogs.push(args),
    refusal: () => "Order failed.",
    ...overrides,
  });
  return { ctrl, writes, dialogs, reads: () => reads };
}

test("tubes accept only whole IDs and complete assignments, including native long IDs", () => {
  assert.deepEqual(decodeShipFighters(read([[159, { type: "long", value: String(id) }, firbolg, 9]]))?.inTubes,
    [{ tubeFlagID: 159, itemID: id, typeID: firbolg, squadronSize: 9 }]);
  for (const bad of [null, [null, []], [[], dict()], read([[158, id, firbolg, 1]]),
    read([[159, id, firbolg]]), read([[159, id, firbolg, 0]]), read([[159, 2 ** 54, firbolg, 1]])]) {
    assert.equal(decodeShipFighters(bad), null);
  }
});

test("regular ships create no requests, mixed assignments fail closed and old hull reads are retired", async () => {
  const fixture = make();
  await fixture.ctrl.attach(ship, 0, false);
  assert.equal(fixture.reads(), 0);
  for (const cmd of fighterCommands) assert.equal(fixture.ctrl.command(cmd), true);
  assert.equal(fixture.ctrl.command("CmdDronesReturnToBay"), false);
  assert.deepEqual(fixture.writes, []);
  const clash = make({ ask: async () => read([tube], [tube]) });
  await clash.ctrl.attach(ship, 4, true);
  assert.match(clash.ctrl.state.get().error ?? "", /assignments/);
  await clash.ctrl.load(159, id + 100);
  assert.deepEqual(clash.writes, []);

  let resolve!: (value: JsonValue) => void;
  const { ctrl } = make({ ask: () => new Promise(done => { resolve = done; }) });
  const first = ctrl.attach(ship, 4, true);
  await ctrl.attach(null, 0, false);
  resolve(read());
  await first;
  assert.equal(ctrl.state.get().shipID, null);
  assert.deepEqual(ctrl.state.get().tubes, []);
});

test("loading names bay item then flag, unloading requires a ready tube and docked launches are ignored", async () => {
  const calls: unknown[] = [];
  const { ctrl } = make({ ask: async () => read([tube], []), act: async (s, m, a) => { calls.push([s, m, a]); return true; } });
  await ctrl.attach(ship, 4, false);
  await ctrl.load(160, id + 100);
  await ctrl.load(160, id + 1);
  await ctrl.unload(159);
  await ctrl.unload(162);
  await ctrl.launch();
  await ctrl.recall();
  assert.deepEqual(calls, [
    ["fighterMgr", "LoadFightersToTube", [id + 100, 160]],
    ["fighterMgr", "UnloadTubeToFighterBay", [159]],
  ]);
});

test("all and selected commands filter by task and preserve native list, tube and item semantics", async () => {
  const { ctrl, writes } = make();
  await ctrl.attach(ship, 4, true);
  ctrl.command("CmdToggleTubeSelection_0");
  ctrl.command("CmdToggleTubeSelection_4");
  assert.deepEqual([...ctrl.state.get().selected], [id]);
  await ctrl.recall(true);
  await ctrl.launch(true);
  ctrl.command("CmdSelectAllFighters");
  await ctrl.recall(true);
  assert.equal(ctrl.state.get().tubes[1]?.task, "RECALLING");
  await ctrl.recall();
  ctrl.command("CmdDeselectAllFighters");
  await ctrl.launch(true);
  await ctrl.launch(false);
  assert.deepEqual(writes, [
    ["fighterMgr", "LaunchFightersFromTubes", [list(159)]],
    ["fighterMgr", "RecallFightersToTubes", [list(deployed)]],
    ["fighterMgr", "LaunchFightersFromTubes", [list(159)]],
  ]);
});

test("gunner movement orders never include the structure, even on the ship-selection hotkey", async () => {
  const { ctrl, writes } = make();
  await ctrl.attach(ship, 4, true, true);
  let sentToShip = 0;
  const stop = () => ctrl.move(["STOP"], async () => { ++sentToShip; });
  await stop();
  ctrl.selectObject(deployed, false);
  ctrl.command("CmdToggleShipSelection");
  await stop();
  assert.deepEqual(ctrl.navigation(), { ids: [deployed], ship: false });
  assert.equal(ctrl.state.get().shipSelected, false);
  ctrl.selectObject(ship, false);
  await stop();
  assert.deepEqual(ctrl.navigation(), { ids: [], ship: false });
  assert.equal(sentToShip, 0);
  assert.deepEqual(writes, [["fighterMgr", "ExecuteMovementCommandOnFighters", [list(deployed), "STOP"]]]);
  await ctrl.attach(ship + 1, 0, true);
  await stop();
  assert.equal(sentToShip, 1);
});

test("movement follows selected deployed fighters, with ship included explicitly or by default", async () => {
  const { ctrl, writes } = make();
  await ctrl.attach(ship, 4, true);
  let sentToShip = 0;
  const send = () => ctrl.move(["FOLLOW", 60008494, 50], async () => { ++sentToShip; });
  await send();
  ctrl.toggle(159);
  await send();
  ctrl.selectObject(deployed, false);
  await send();
  assert.equal(sentToShip, 2);
  ctrl.command("CmdToggleShipSelection");
  await send();
  assert.equal(sentToShip, 3);
  await ctrl.orbitShip();
  await ctrl.move(["STOP"]);
  await ctrl.move(["GOTO_POINT", [1, -2, 3]]);
  assert.deepEqual(writes, [
    ["fighterMgr", "ExecuteMovementCommandOnFighters", [list(deployed), "FOLLOW", 60008494, 50]],
    ["fighterMgr", "ExecuteMovementCommandOnFighters", [list(deployed), "FOLLOW", 60008494, 50]],
    ["fighterMgr", "ExecuteMovementCommandOnFighters", [list(deployed), "ORBIT", ship, 1500]],
    ["fighterMgr", "ExecuteMovementCommandOnFighters", [list(deployed), "STOP"]],
    ["fighterMgr", "ExecuteMovementCommandOnFighters", [list(deployed), "GOTO_POINT", [1, -2, 3]]],
  ]);
  ctrl.selectObject(ship, false);
  assert.deepEqual(ctrl.navigation(), { ids: [], ship: true });
});

test("a launch reports each native UserError once and never treats it as a successful launch", async () => {
  const details = dict(["notify", "Load a squadron first."]);
  const error = { type: "objectex1", header: [{ type: "token", value: "eveexceptions.UserError" }, ["CustomNotify", details]] };
  const { ctrl, dialogs } = make({ act: async () => dict([159, error]) });
  await ctrl.attach(ship, 4, true);
  await ctrl.launch();
  assert.deepEqual(dialogs, [["CustomNotify", details, "Load a squadron first."]]);
  assert.equal(ctrl.state.get().tubes[0]?.task, "READY");
});

test("one tube order in flight at a time and stale results do not affect a new hull", async () => {
  let release!: (value: JsonValue) => void, attempts = 0;
  const { ctrl } = make({ act: () => { ++attempts; return new Promise(done => { release = done; }); } });
  await ctrl.attach(ship, 4, true);
  const first = ctrl.launch();
  await ctrl.launch();
  assert.equal(attempts, 1);
  await ctrl.attach(ship + 1, 2, false);
  release(false);
  await first;
  assert.equal(ctrl.state.get().warning, null);
  assert.equal(ctrl.state.get().busy, false);
});

test("landing and refuelling block further orders, replayed status causes no read loop", async () => {
  let landed = false;
  const { ctrl, writes } = make({ ask: async () => landed ? read([tube, outside], []) : read() });
  await ctrl.attach(ship, 4, true);
  ctrl.notice("OnFighterTubeTaskStatus", [160, "LANDING", 0, 2, null]);
  await ctrl.recall();
  assert.deepEqual(writes, []);
  landed = true;
  ctrl.notice("OnFighterTubeTaskStatus", [160, "REFUELLING", 3, 4, null]);
  await ctrl.refresh();
  assert.equal(ctrl.state.get().tubes[1]?.task, "REFUELLING");
  await ctrl.launch(false, 160);
  assert.equal(writes.length, 0);
  ctrl.notice("OnFighterTubeTaskStatus", [160, "READY", null, null]);
  await ctrl.launch(false, 160);
  assert.equal(writes.length, 1);
});
