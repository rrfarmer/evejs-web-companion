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

test("fitting reads no roster for a hull without tubes and shares the carrier's live squadrons", async () => {
  const { ctrl, reads } = make();
  assert.deepEqual(await ctrl.fittingSquadrons(ship, { 283: 5 }), []);
  assert.deepEqual(await ctrl.fittingSquadrons(ship, { 2216: 0 }), []);
  assert.equal(reads(), 0);

  const attaching = ctrl.attach(ship, 3, true);
  const first = ctrl.fittingSquadrons(ship, { 2216: 3 });
  await attaching;
  assert.deepEqual((await first).map(s => s.itemID), [id, deployed]);
  ctrl.notice("OnInSpaceSquadronSizeChanged", [deployed, 4]);
  const rows = await ctrl.fittingSquadrons(ship, { 2216: 3 });
  assert.deepEqual(rows.map(s => [s.tubeFlagID, s.squadronSize]), [[159, 9], [160, 4]]);
  assert.equal(reads(), 1);
});

test("losses during the first roster or a refresh reach the tray and fitting without a second read", async () => {
  const { ctrl, reads } = make();
  const attaching = ctrl.attach(ship, 3, true);
  ctrl.notice("OnInSpaceSquadronSizeChanged", [deployed, 4]);
  await attaching;
  const size = () => ctrl.state.get().tubes[1]?.squadron?.squadronSize;
  assert.equal(size(), 4);
  const refresh = ctrl.refresh();
  const fitting = ctrl.fittingSquadrons(ship);
  ctrl.notice("OnInSpaceSquadronSizeChanged", [deployed, 3]);
  ctrl.notice("OnInSpaceSquadronSizeChanged", [deployed, 2]);
  assert.equal(size(), 2);
  await refresh;
  assert.equal(size(), 2);
  assert.equal((await fitting)[1]?.squadronSize, 2);
  assert.equal(reads(), 2);
});

test("a delayed casualty never changes a returned stack or a replacement on another carrier", async () => {
  const { ctrl } = make();
  await ctrl.attach(ship, 3, true);
  ctrl.notice("OnInSpaceSquadronSizeChanged", [id, 1]);
  assert.equal(ctrl.state.get().tubes[0]?.squadron?.squadronSize, 9);
  const old = ctrl.refresh();
  ctrl.notice("OnInSpaceSquadronSizeChanged", [deployed, 1]);
  await ctrl.attach(ship + 1, 2, true);
  await old;
  assert.equal(ctrl.state.get().tubes[1]?.squadron?.squadronSize, 5);
});

test("fitting discards an old carrier read after boarding a different ship", async () => {
  let complete!: (answer: JsonValue) => void;
  const { ctrl } = make({ ask: () => new Promise(resolve => { complete = resolve; }) });
  const attaching = ctrl.attach(ship, 2, true);
  const fitting = ctrl.fittingSquadrons(ship, { 2216: 2 });
  await ctrl.attach(ship + 1, 0, true);
  complete(read());
  await attaching;
  assert.deepEqual(await fitting, []);
});

test("fitting can read squadrons for a carrier before the tray attaches", async () => {
  const { ctrl, reads } = make();
  const rows = await ctrl.fittingSquadrons(ship, { 2216: 3 });
  assert.deepEqual(rows.map(s => s.itemID), [id, deployed]);
  assert.equal(ctrl.state.get().shipID, null);
  assert.equal(reads(), 1);
});

test("tray selection respects Ctrl, reverse Shift ranges, gaps and the ship", async () => {
  const { ctrl } = make({ ask: async () => read([tube, [163, id + 9, firbolg, 9]], [outside]) });
  await ctrl.attach(ship, 5, true);
  const picked = () => [...ctrl.state.get().selected].sort();
  ctrl.command("CmdToggleShipSelection");
  ctrl.selectTube(163, false);
  assert.deepEqual(picked(), [id + 9]);
  assert.equal(ctrl.state.get().shipSelected, false);
  ctrl.selectTube(159, false, 163);
  assert.deepEqual(picked(), [id, deployed, id + 9].sort());
  ctrl.selectTube(160, true);
  ctrl.selectTube(162, false);
  assert.deepEqual(picked(), [id, id + 9]);
  ctrl.command("CmdToggleShipSelection");
  ctrl.selectTube(160, true);
  assert.equal(ctrl.state.get().shipSelected, true);
  ctrl.clearNavigation();
  assert.deepEqual(picked(), []);
  assert.equal(ctrl.state.get().shipSelected, false);
});

test("a tray movement order goes to the clicked deployed fighter only", async () => {
  const { ctrl, writes } = make();
  await ctrl.attach(ship, 3, true);
  ctrl.command("CmdSelectAllFighters");
  ctrl.command("CmdToggleShipSelection");
  await ctrl.moveOne(id, "orbit");
  await ctrl.moveOne(deployed, "orbit");
  await ctrl.moveOne(deployed, "stop");
  assert.deepEqual(writes, [
    ["fighterMgr", "ExecuteMovementCommandOnFighters", [list(deployed), "ORBIT", ship, 1500]],
    ["fighterMgr", "ExecuteMovementCommandOnFighters", [list(deployed), "STOP"]],
  ]);
  assert.equal(ctrl.state.get().shipSelected, true);
});

test("abandonment requires a deployed fighter and a confirmation in the same flight", async () => {
  const writes: unknown[] = [];
  const { ctrl } = make({ act: async (s, m, a) => { writes.push([s, m, a]); return true; } });
  await ctrl.attach(ship, 3, true);
  await ctrl.abandon(id, async () => { throw Error("ready fighters stay in their tube"); });
  await ctrl.abandon(deployed, async () => false);
  await ctrl.abandon(deployed, async () => { await ctrl.attach(ship, 3, false); return true; });
  await ctrl.attach(ship, 3, true);
  assert.deepEqual(writes, []);
  await ctrl.abandon(deployed, async () => true);
  assert.deepEqual(writes, [["fighterMgr", "CmdAbandonFighter", [deployed]]]);
  assert.equal(ctrl.canRecover(deployed), true);
});

test("removing control takes effect before the next scene update and cannot resurrect the old squadron", async () => {
  let fresh = false;
  const { ctrl } = make({ ask: async () => read([tube], fresh ? [] : [outside]) });
  await ctrl.attach(ship, 3, true);
  ctrl.command("CmdSelectAllFighters");
  const current = () => ctrl.state.get().tubes[1];
  ctrl.notice("OnFighterRemovedFromController", [deployed, 159]);
  ctrl.notice("OnFighterRemovedFromController", [id, 160]);
  assert.equal(current()?.squadron?.itemID, deployed);
  ctrl.notice("OnFighterRemovedFromController", [deployed, 160]);
  ctrl.notice("OnFighterTubeTaskStatus", [160, "EMPTY", null, null, null]);
  assert.deepEqual(current(), { flag: 160, task: "EMPTY", squadron: null });
  assert.deepEqual([...ctrl.state.get().selected], [id]);
  assert.equal(ctrl.state.get().abilities.size, 0);
  await ctrl.refresh();
  assert.equal(current()?.task, "EMPTY", "old scene state must not overrule the control notification");
  assert.equal(ctrl.canRecover(deployed), true);
  fresh = true;
  await ctrl.refresh();
  fresh = false;
  await ctrl.refresh();
  assert.equal(current()?.task, "INSPACE", "a subsequent valid assignment can reuse the same fighter ID");
});

test("a removal during landing keeps the task and never hides a reloaded or reassigned fighter", async () => {
  let landed = false;
  const { ctrl } = make({ ask: async () => landed ? read([tube, outside], []) : read() });
  await ctrl.attach(ship, 3, true);
  const current = () => ctrl.state.get().tubes[1];
  ctrl.notice("OnFighterTubeTaskStatus", [160, "LANDING", null, null, null]);
  ctrl.notice("OnFighterRemovedFromController", [deployed, 160]);
  assert.equal(current()?.task, "LANDING");
  await ctrl.refresh();
  assert.deepEqual(current(), { flag: 160, task: "LANDING", squadron: null });
  landed = true;
  await ctrl.refresh();
  assert.equal(current()?.task, "READY");
  assert.equal(current()?.squadron?.itemID, deployed);
  landed = false;
  await ctrl.refresh();
  ctrl.notice("OnFighterRemovedFromController", [deployed, 160]);
  ctrl.notice("OnFighterAddedToController", [deployed, firbolg, 160, 5, []]);
  await ctrl.refresh();
  assert.equal(current()?.task, "INSPACE");
  assert.equal(ctrl.canRecover(deployed), false);
});

test("a refused abandonment leaves the squadron in space and offers no recovery", async () => {
  const { ctrl } = make({ act: async () => false });
  await ctrl.attach(ship, 3, true);
  await ctrl.abandon(deployed, async () => true);
  assert.equal(ctrl.state.get().tubes[1]?.squadron?.itemID, deployed);
  assert.equal(ctrl.canRecover(deployed), false);
  assert.ok(ctrl.state.get().warning);
});

test("fighter recovery names the exact inventory flag, skips controlled squadrons and refreshes the bay", async () => {
  const calls: unknown[] = [];
  const { ctrl, reads } = make({ act: async (s, m, a) => { calls.push([s, m, a]); return true; } });
  await ctrl.attach(ship, 3, true);
  const other = deployed + 2;
  assert.equal(ctrl.canRecover(id), false);
  assert.equal(ctrl.canRecover(deployed), false);
  assert.equal(await ctrl.recover(deployed, 5), false);
  assert.equal(await ctrl.recover(other, 999 as 5), false);
  assert.equal(await ctrl.recover(other, 158), true);
  assert.equal(reads(), 2);
  assert.equal(await ctrl.recover(other, 155), true);
  await ctrl.attach(ship, 0, true);
  assert.equal(await ctrl.recover(other, 5), true);
  await ctrl.attach(ship, 3, true, true);
  assert.equal(await ctrl.recover(other, 5), false);
  assert.deepEqual(calls, [158, 155, 5].map(flag => ["fighterMgr", "CmdScoopAbandonedFighterFromSpace", [other, flag]]));
});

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

test("EveSharper decides whether a ready tube can take a stack and its named refusal stands alone", async () => {
  for (const [typeID, reason] of [[40346, "CannotLoadFighterTubeDifferentTypeAlreadyLoaded"],
    [firbolg, "CannotLoadFighterTubeSquadronIsFull"]] as const) {
    const calls: unknown[] = [], messages: unknown[] = [];
    const { ctrl, reads } = make({
      bay: async () => [{ itemID: id + 100, typeID, quantity: 4 }],
      act: async (s, m, a) => { calls.push([s, m, a]); throw reason; },
      refusal: cause => { messages.push(cause); return null; },
    });
    await ctrl.attach(ship, 4, true);
    const before = ctrl.state.get();
    await ctrl.load(159, id + 100);
    assert.deepEqual(calls, [["fighterMgr", "LoadFightersToTube", [id + 100, 159]]]);
    assert.deepEqual(messages, [reason]);
    assert.equal(reads(), 2);
    assert.deepEqual(ctrl.state.get(), before);
  }
});

test("unexpected tube failures still warn in the tray", async () => {
  for (const thrown of [true, false]) {
    const { ctrl } = make({ act: async () => { if (thrown) throw new Error("offline"); return false; } });
    await ctrl.attach(ship, 4, true);
    await ctrl.load(161, id + 100);
    assert.match(ctrl.state.get().warning ?? "", thrown ? /Order failed/ : /Could not load/);
    assert.equal(ctrl.state.get().tubes[2]?.task, "EMPTY");
  }
});

test("a delayed tube error belongs to the previous carrier", async () => {
  const messages: unknown[] = [];
  let fail!: (error: Error) => void;
  const { ctrl } = make({
    act: () => new Promise((_, reject) => { fail = reject; }),
    refusal: cause => { messages.push(cause); return null; },
  });
  await ctrl.attach(ship, 4, true);
  const loading = ctrl.load(159, id + 100);
  assert.equal(ctrl.state.get().busy, true);
  await ctrl.attach(ship + 1, 0, true);
  fail(new Error("FighterTubeCommandThrottled"));
  await loading;
  assert.deepEqual(messages, []);
  assert.equal(ctrl.state.get().warning, null);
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

test("both drone return shortcuts order all deployed fighters without replacing navigation or consuming the drone key", async () => {
  const second = deployed + 2;
  const { ctrl, writes } = make({ ask: async () => read([tube], [outside, [161, second, firbolg, 4]]) });
  await ctrl.attach(ship, 4, true);
  ctrl.selectObject(deployed, false);
  ctrl.command("CmdToggleShipSelection");
  assert.equal(ctrl.command("CmdDronesReturnAndOrbit"), false);
  assert.deepEqual(ctrl.navigation(), { ship: true, ids: [deployed] });
  assert.equal(ctrl.command("CmdDronesReturnToBay"), false);
  assert.deepEqual(writes, [
    ["fighterMgr", "ExecuteMovementCommandOnFighters", [list(deployed, second), "ORBIT", ship, 1500]],
    ["fighterMgr", "RecallFightersToTubes", [list(deployed, second)]],
  ]);
});

test("drone keys leave a docked, empty or failed fighter assignment alone", async () => {
  const { ctrl, writes } = make();
  const orders = () => {
    assert.equal(ctrl.command("CmdDronesReturnAndOrbit"), false);
    assert.equal(ctrl.command("CmdDronesReturnToBay"), false);
  };
  await ctrl.attach(ship, 3, false);
  orders();
  await ctrl.attach(ship, 0, true);
  orders();
  assert.deepEqual(writes, []);
  const failed = make({ ask: async () => read([tube], [tube]) });
  await failed.ctrl.attach(ship, 3, true);
  assert.equal(failed.ctrl.command("CmdDronesReturnAndOrbit"), false);
  assert.equal(failed.ctrl.command("CmdDronesReturnToBay"), false);
  assert.deepEqual(failed.writes, []);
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

test("a shared point order goes to fighters first while follow and orbit still move the hull first", async () => {
  const sent: string[] = [];
  const { ctrl } = make({ act: async (_s, _m, args) => { sent.push(String(args[1])); return null; } });
  await ctrl.attach(ship, 4, true);
  ctrl.selectObject(deployed, false);
  ctrl.command("CmdToggleShipSelection");
  const hull = async () => { sent.push("ship"); };
  await ctrl.move(["GOTO_POINT", [3, 2, -1]], hull);
  await ctrl.move(["FOLLOW", 60008494, 50], hull);
  await ctrl.move(["ORBIT", 60008494, 2000], hull);
  assert.deepEqual(sent, ["GOTO_POINT", "ship", "ship", "FOLLOW", "ship", "ORBIT"]);
});

test("a refused point order or a change of hull during fighter movement never sends the carrier", async () => {
  for (const change of [false, true]) {
    let resume!: () => void, moved = 0;
    const { ctrl } = make({ act: async () => {
      if (!change) throw new Error("out of range");
      await new Promise<void>(done => { resume = done; });
      return null;
    } });
    await ctrl.attach(ship, 4, true);
    ctrl.selectObject(deployed, false);
    ctrl.command("CmdToggleShipSelection");
    const move = ctrl.move(["GOTO_POINT", [5, 0, 16]], async () => { moved++; });
    if (change) {
      await ctrl.attach(ship + 1, 0, true);
      resume();
    }
    await move;
    assert.equal(moved, 0);
    assert.equal(ctrl.state.get().warning, change ? null : "Order failed.");
  }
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

test("a partially throttled recall keeps the wait interval for only the refused squadron", async () => {
  const wait = dict(["remainingTime", { type: "long", value: "500000" }]);
  const key = "FighterMovementCommandThrottled";
  const error = { type: "objectex1", header: [{ type: "token", value: "eveexceptions.UserError" }, [key, wait]] };
  const calls: unknown[] = [];
  const { ctrl, dialogs } = make({
    ask: async () => read([], [tube, outside]),
    act: async (s, m, a) => {
      calls.push([s, m, a]);
      return dict([{ type: "long", value: String(deployed) }, error], [id, null]);
    },
  });
  await ctrl.attach(ship, 2, true);
  await ctrl.recall();
  assert.deepEqual(calls, [["fighterMgr", "RecallFightersToTubes", [list(id, deployed)]]]);
  assert.deepEqual(dialogs.map(d => d.slice(0, 2)), [[key, wait]]);
  assert.deepEqual(ctrl.state.get().tubes.map(t => t.task), ["RECALLING", "INSPACE"]);
  assert.equal(ctrl.state.get().warning, null);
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

const filetime = (ms: number) => ({ type: "long", value: String(116444736000000000n + 10000n * BigInt(ms)) });

test("timed landing and refuel survive a roster refresh with their original simulation deadlines", async () => {
  let landed = false;
  const { ctrl, writes } = make({ ask: async () => landed ? read([tube, outside], []) : read() });
  const phase = (name: string, start: number, end: number) =>
    ctrl.notice("OnFighterTubeTaskStatus", [160, name, filetime(start), filetime(end)]);
  const timing = () => ctrl.state.get().tubes[1]?.timing;
  await ctrl.attach(ship, 4, true);
  phase("LANDING", 1010, 1200);
  ctrl.notice("OnFighterRemovedFromController", [deployed, 160]);
  await ctrl.refresh();
  assert.deepEqual(timing(), [1010, 1200]);
  landed = true;
  phase("REFUELLING", 1200, 6200);
  await ctrl.refresh();
  assert.deepEqual(timing(), [1200, 6200]);
  await ctrl.launch(false, 160);
  assert.deepEqual(writes, []);
  phase("READY", 1200, 6200);
  assert.equal(timing(), undefined);
  phase("REFUELLING", 1200, 6200);
  await ctrl.attach(ship + 1, 4, true);
  assert.equal(timing(), undefined);
  await ctrl.attach(null, 0, false);
});

test("busy tube actions keep their phase and refuse writes until the server finishes", async () => {
  const { ctrl, writes } = make();
  await ctrl.attach(ship, 3, true);
  for (const task of ["LOADING", "LAUNCHING", "UNLOADING"]) {
    ctrl.notice("OnFighterTubeTaskStatus", [159, task, filetime(5000), filetime(6000)]);
    await ctrl.refresh();
    assert.equal(ctrl.state.get().tubes[0]?.task, task);
    assert.deepEqual(ctrl.state.get().tubes[0]?.timing, [5000, 6000]);
    await ctrl.load(159, id + 100);
    await ctrl.unload(159);
    await ctrl.launch(false, 159);
  }
  assert.deepEqual(writes, []);
  for (const from of [null, filetime(9999), filetime(6000), 2100]) {
    ctrl.notice("OnFighterTubeTaskStatus", [159, "LOADING", from, filetime(6000)]);
    assert.equal(ctrl.state.get().tubes[0]?.timing, undefined);
  }
  ctrl.notice("OnFighterTubeTaskStatus", [159, "unrecognized", filetime(5000), filetime(6000)]);
  assert.equal(ctrl.state.get().tubes[0]?.task, "LOADING");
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
