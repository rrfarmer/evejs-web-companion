import assert from "node:assert/strict";
import test from "node:test";
import type { FleetCenterState, FlightStatus } from "../store/types.ts";
import { fleetPortalOrder, inPortalRange, samePortalOrder } from "./fleetPortal.ts";

const portal = { solarSystemID: 30002249, beaconID: 86 };
const fleet = {
  availability: "ready", bridges: { 55: portal },
  fleet: { initState: { value: { members: [{ charID: 44 }, { charID: 11 }] } } },
} as unknown as FleetCenterState;
const flight = { inSpace: true, solarSystemID: 30002246, shipID: 22, structureID: null } as FlightStatus;

test("the portal belongs to the provider's ship, not the field or the travelling ship", () => {
  assert.deepEqual(fleetPortalOrder(fleet, flight, 55, 44),
    { portal, shipID: 55, characterID: 44, passengerShipID: 22, originID: 30002246 });
  assert.equal(fleetPortalOrder(fleet, flight, 55, 99), null);
  assert.equal(fleetPortalOrder(fleet, flight, 86, 44), null);
  assert.equal(fleetPortalOrder({ ...fleet, availability: "unavailable" }, flight, 55, 44), null);
  for (const invalid of [{ shipID: 55 }, { structureID: 6 }, { inSpace: false }, { solarSystemID: 30002249 }]) {
    assert.equal(fleetPortalOrder(fleet, { ...flight, ...invalid }, 55, 44), null);
  }
});

test("a fleet bridge is in reach only under 2500 m and out of warp", () => {
  assert.equal(inPortalRange(false, 2499.99), true);
  assert.equal(inPortalRange(false, 0), true);
  assert.equal(inPortalRange(false, 2500), false);
  assert.equal(inPortalRange(false, NaN), false);
  assert.equal(inPortalRange(true, 1), false);
});

test("old menu actions expire with the field, bridge, fleet or passenger", () => {
  const order = fleetPortalOrder(fleet, flight, 55, 44)!;
  assert.equal(samePortalOrder(order, fleetPortalOrder({ ...fleet }, flight, 55, 44)), true);
  const expired: FleetCenterState[] = [{ ...fleet, bridges: {} }, { ...fleet, bridges: { 55: { ...portal } } }, { ...fleet, fleet: null }];
  for (const next of expired) assert.equal(samePortalOrder(order, fleetPortalOrder(next, flight, 55, 44)), false);
  for (const change of [{ shipID: 23 }, { solarSystemID: 30002245 }]) {
    assert.equal(samePortalOrder(order, fleetPortalOrder(fleet, { ...flight, ...change }, 55, 44)), false);
  }
});
