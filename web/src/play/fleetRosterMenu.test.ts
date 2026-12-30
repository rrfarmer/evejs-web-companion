import assert from "node:assert/strict";
import test from "node:test";
import type { ContextEntry } from "./contextMenu.ts";
import type { FlightStatus, SpaceSnapshot } from "../store/types.ts";
import { fleetRosterMenu, rosterShip } from "./fleetRosterMenu.ts";

const info = { label: "Show Info", info: true };
const beacon = { path: "UI/Inflight/JumpToFleetMember", label: "Jump to member" };
const fleet = { path: "UI/Fleet/Fleet", label: "Fleet", sub: [info, null, beacon] };
const pilot = { label: "Pilot", sub: [info, null, { label: "Mail" }, fleet] };

test("a fleet roster member in another system keeps the fleet actions and the pilot submenu", () => {
  const entries = fleetRosterMenu(pilot, null);
  assert.deepEqual(entries.map(e => e?.label ?? null), ["Jump to member", null, "Pilot"]);
  assert.deepEqual(entries.at(-1)?.sub?.map(e => e?.label), ["Show Info", undefined, "Mail"]);
  assert.deepEqual(fleetRosterMenu({ label: "Left", sub: [info] }, null), []);
  assert.equal(pilot.sub.length, 4);
});

test("only actions allowed by the fleet roster are copied from the visible ship", () => {
  const approach = { path: "UI/Inflight/ApproachObject", label: "Approach" };
  const orbit = { path: "UI/Inflight/OrbitObject", label: "Orbit" };
  const jump = { path: "UI/Fleet/JumpThroughToSystem", label: "Jump through" };
  const ship: ContextEntry[] = [info, approach, { label: "Lock Target" }, orbit, jump, { label: "Look", path: "UI/Inflight/LookAtObject" }];
  const entries = fleetRosterMenu(pilot, ship);
  assert.deepEqual(entries.slice(0, 5), [approach, orbit, jump, null, beacon]);
});

test("a stale park or the local pilot does not contribute ship orders to the roster", () => {
  const current = { shipID: 33, solarSystemID: 72, inSpace: true } as FlightStatus;
  const scene = { shipID: 33, solarSystemID: 72, entities: [
    { itemID: 33, characterID: 1, isSelf: true }, { itemID: 44, characterID: 2 },
  ] } as unknown as SpaceSnapshot;
  assert.equal(rosterShip(2, current, scene), 44);
  assert.equal(rosterShip(1, current, scene), null);
  assert.equal(rosterShip(2, { ...current, inSpace: false }, scene), null);
  assert.equal(rosterShip(2, current, { ...scene, shipID: 34 }), null);
  assert.equal(rosterShip(2, current, { ...scene, solarSystemID: 77 }), null);
  assert.equal(rosterShip(2, current, { ...scene, stateValid: false }), null);
});
