import { test } from "node:test";
import assert from "node:assert/strict";
import { bridgeShipCheck, JUMP_USING_BRIDGE, travelKind, travelOffer, TRAVEL } from "./gateTravel.ts";
import { ACTION, objectMenu, radialCommand } from "./spaceRadialActions.ts";
import { jumpThroughJumpGate } from "../bridge/placeChanges.ts";
import { GROUP_WARP_GATE, TYPE_ABYSS_ENTRANCE_GATE, TYPE_VOID_SPACE_EXIT_GATE } from "../bridge/gateActivation.ts";

const bridge = { itemID: 92, kind: "structure", categoryID: 65, groupID: 1408, typeID: 35841, isSelf: false,
  jumpBridge: { targetSystemID: 30000208, activationState: 1, chargeTag: 0 } };
const ship = { flying: true, warping: false, warpingToTarget: false, structureState: 110, shipAllowed: true };
const gate = { itemID: 94, kind: "object", categoryID: 2, groupID: GROUP_WARP_GATE, typeID: 17831, isSelf: false };

test("D, Selected Item and the wheel distinguish Ansiblex, stargates, stations and other flex structures", () => {
  assert.equal(travelKind(bridge), "bridge");
  assert.equal(travelKind({ ...bridge, groupID: null }), "bridge");
  assert.equal(travelKind({ ...bridge, jumpBridge: undefined }), "bridge");
  assert.equal(TRAVEL.bridge.path, JUMP_USING_BRIDGE);
  assert.equal(TRAVEL.bridge.key, "jump");
  assert.equal(TRAVEL.bridge.radial, 39);
  assert.equal(TRAVEL.stargate.path, ACTION.jump);
  assert.equal(travelKind({ ...gate, groupID: 10 }), "stargate");
  assert.equal(travelKind({ ...gate, groupID: 15 }), "dock");
  assert.equal(travelKind({ ...bridge, groupID: 1657, typeID: 35832 }), "dock");
  for (const typeID of [35840, 37534, 81826]) {
    assert.equal(travelKind({ ...bridge, typeID, groupID: null }), null);
  }
  assert.equal(travelKind({ ...bridge, isSelf: true }), null);
  assert.equal(travelKind({ ...bridge, isMoribund: true }), null);
});

test("Ansiblex activation changes while the structure stays online and the endpoint remains linked", () => {
  const offers = [1, 0, 1].map(activationState =>
    travelOffer("bridge", { ...bridge, jumpBridge: { ...bridge.jumpBridge, activationState } }, ship));
  assert.deepEqual(offers, ["ready", "disabled", "ready"]);
  for (const structureState of [undefined, 0, 1, 2, 115, 116]) {
    assert.equal(travelOffer("bridge", bridge, { ...ship, structureState }), "hidden");
  }
  assert.equal(travelOffer("bridge", { ...bridge, jumpBridge: undefined }, ship), "hidden");
  assert.equal(travelOffer("bridge", { ...bridge, jumpBridge: { ...bridge.jumpBridge, targetSystemID: null } }, ship), "hidden");
  assert.equal(travelOffer("bridge", bridge, { ...ship, flying: false }), "hidden");
  assert.equal(travelOffer("bridge", bridge, { ...ship, shipAllowed: false }), "disabled");
  assert.equal(travelOffer("bridge", bridge, { ...ship, warping: true }), "disabled");
  assert.equal(travelOffer("bridge", bridge, { ...ship, warping: true, warpingToTarget: true }), "ready");
});

test("acceleration gates have a distinct order and cannot be activated mid-warp", () => {
  assert.equal(travelKind(gate), "gate");
  assert.equal(travelKind({ ...gate, typeID: TYPE_ABYSS_ENTRANCE_GATE, groupID: 1979 }), "gate");
  assert.equal(travelOffer("gate", gate, ship), "ready");
  assert.equal(travelOffer("gate", gate, { ...ship, warping: true, warpingToTarget: true }), "hidden");
  assert.equal(travelOffer("gate", { ...gate, typeID: TYPE_VOID_SPACE_EXIT_GATE }, ship), "disabled");
  assert.equal(travelOffer("gate", gate, { ...ship, flying: false }), "hidden");
});

test("restrictions are read once per gate type and always apply to the current hull", async () => {
  const calls: number[] = [];
  const allowed = bridgeShipCheck(async typeID => { calls.push(typeID); return [123, 456]; });
  assert.equal(allowed(35841, 621), false);
  assert.equal(allowed(35841, 123), false);
  assert.equal(allowed(35841, null), false);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(allowed(35841, 621), true);
  assert.equal(allowed(35841, 123), false);
  assert.equal(allowed(35841, 456), false);
  assert.deepEqual(calls, [35841]);
});

test("an unreadable restriction list leaves the action unavailable until a later successful local read", async () => {
  let now = 0, calls = 0;
  const allowed = bridgeShipCheck(async () => { calls++; return calls === 1 ? null : []; }, () => now);
  assert.equal(allowed(35841, 621), false);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(allowed(35841, 621), false);
  assert.equal(calls, 1);
  now = 16_000;
  assert.equal(allowed(35841, 621), false);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(allowed(35841, 621), true);
  assert.equal(calls, 2);
});

test("the bridge command rechecks the menu on release and dispatches the source structure only", async () => {
  const calls: unknown[] = [];
  const here = async () => ({ inSpace: true, shipID: 12, solarSystemID: 30000211 });
  let pending: Promise<void> | undefined;
  const run = () => {
    pending = jumpThroughJumpGate(async (service, method, args) => { calls.push([service, method, args]); return null; }, here, bridge.itemID);
  };
  const start = objectMenu([{ path: JUMP_USING_BRIDGE, label: "Bridge", run }]);
  let live = start;
  const command = radialCommand(start, () => live)(JUMP_USING_BRIDGE, "Jump", "icon");
  live = objectMenu([{ path: ACTION.dock, label: "Dock", run }]);
  command.run?.();
  assert.equal(pending, undefined);
  live = start;
  command.run?.();
  await pending;
  assert.deepEqual(calls, [["structureJumpBridgeMgr", "CmdJumpThroughStructureStargate", [bridge.itemID]]]);
});
