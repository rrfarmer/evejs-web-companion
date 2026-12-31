import assert from "node:assert/strict";
import test from "node:test";
import { ownJumpIndication, TRAVEL_LABELS, travelCaption } from "./travelIndication.ts";

const missing = () => null;

test("only the pilot's departure starts a jump caption and a stargate needs a complete first route", () => {
  const route = { jumpSystemID: 30002249, destinationGateID: 50003291 };
  for (const guid of ["JumpOut", "JumpOutWormhole", "JumpDriveOut", "JumpDriveOutBO"]) {
    assert.equal(ownJumpIndication(["effects." + guid], 7, 8, true, 1, route), null);
    assert.equal(ownJumpIndication(["effects." + guid], 8, 8, false, 1, route), null);
  }
  assert.equal(ownJumpIndication(["effects.JumpOut"], 8, 8, true, 0, { jumpSystemID: 30002249 }), null);
  assert.equal(ownJumpIndication(["effects.JumpIn"], 8, 8, true, 0, route), null);
  const jump = ownJumpIndication(["effects.Other", "effects.JumpOut"], 8, 8, true, 0, route);
  assert.deepEqual(jump, { kind: "gate", gate: 50003291, system: 30002249 });
  const names = new Map([[30002249, "Ruchy"]]);
  const lookup = (id: number) => names.get(id) ?? null;
  assert.deepEqual(travelCaption(jump!, lookup, {}), { header: "Jumping", sub: "Ruchy" });
  names.set(50003291, "Stargate (Neziel)");
  const caption = travelCaption(jump!, lookup, {
    "UI/Inflight/Messages/Jumping": " <b>Transit</b> ",
    "UI/Inflight/Messages/DestinationInSystem": "{[location]system.name} via {[location]gate.name}",
    "UI/Inflight/Messages/LoggerJumpingToGateInSystem": "{[location]gate.name} → {[location]system.name}",
  });
  assert.deepEqual(caption, { header: "Transit", sub: "Ruchy via Stargate (Neziel)", log: "Stargate (Neziel) → Ruchy" });
});

test("wormholes use the exit class without naming the far system", () => {
  for (const [expected, ids] of [
    ["space", [0, 11, 42, NaN]], ["unknown space", [1, 2, 3, 4, 13]], ["deep unknown space", [5, 6, 12]],
    ["high security space", [7]], ["low security space", [8]], ["null security space", [9]], ["Triglavian space", [25]],
  ] as const) for (const id of ids) {
    const jump = ownJumpIndication(["effects.JumpOutWormhole"], 9, 9, true, id);
    assert.ok(jump);
    assert.equal(travelCaption(jump, () => assert.fail(), {}).sub, "Entering " + expected);
  }
  assert.equal(travelCaption({ kind: "wormhole", classID: 13 }, missing, {
    "UI/Wormholes/Classes/UnknownSpace": "unmapped space",
    "UI/Inflight/Messages/NotifyJumpingThroughWormhole": "Into {wormholeClass}",
  }).sub, "Into unmapped space");
});

test("regular and covert drives share the beacon caption", () => {
  for (const guid of ["effects.JumpDriveOut", "effects.JumpDriveOutBO"]) {
    const jump = ownJumpIndication([guid], 6, 6, true, 0);
    assert.ok(jump);
    assert.deepEqual(travelCaption(jump, missing, {}), { header: "Jumping", sub: "Jumping to beacon" });
  }
  assert.equal(TRAVEL_LABELS.length, new Set(TRAVEL_LABELS).size);
});

test("dock captions reserve the station template for stations and tolerate late names", () => {
  const words = { "UI/Inflight/Messages/DestinationStation": "Port {[location]station.name}" };
  const dock = (itemID: number) => ({ kind: "dock", itemID } as const);
  assert.deepEqual(travelCaption(dock(60008494), missing, words), { header: "Docking", sub: "" });
  assert.equal(travelCaption(dock(60008494), () => "Academy", words).sub, "Port Academy");
  assert.equal(travelCaption(dock(1990000010), () => "Keepstar", words).sub, "Keepstar");
});
