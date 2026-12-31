import assert from "node:assert/strict";
import test from "node:test";
import { newBuffBarLayout, NO_BUFFS, relaidBuffBar, shownBuffSlots, type BuffBarState } from "./buffBar.ts";
import { decodeDeathZone, type DeathZone } from "./deathzone.ts";

const system = 30002187, ship = 12345;
const start = 1_798_688_000_000;
function update(overrides = {}, name = "deathzone.targetTrackingState.TargetTrackingState") {
  const fields = {
    _trackedSinceTimestamp: { type: "long", value: String(BigInt(start) * 10000n + 116444736000000000n) },
    _damageTickPeriod: 1, _safetyDuration: 12.5, _peakHullDamageFractionPerTick: 0.07,
    _hullDamageFractionIncreasePerTick: 0.004, ...overrides,
  };
  return [system, { type: "long", value: String(ship) }, {
    type: "objectex2", header: [[{ type: "token", value: name }], { type: "dict", entries: Object.entries(fields) }],
  }];
}

test("a safe zone requires explicit null for the session ship and system", () => {
  assert.equal(decodeDeathZone([system, ship, null], system, ship), "protected");
  assert.equal(decodeDeathZone([system, ship], system, ship), null);
  assert.equal(decodeDeathZone([system, ship, null], null, null), null);
  assert.equal(decodeDeathZone(update(), system, ship + 1), null);
  assert.equal(decodeDeathZone(update(), system + 1, ship), null);
  assert.equal(decodeDeathZone(update({}, "other.TrackingState"), system, ship), null);
  for (const changes of [{ _trackedSinceTimestamp: 0 }, { _safetyDuration: Infinity }, { _damageTickPeriod: 0 },
    { _peakHullDamageFractionPerTick: -1 }, { _hullDamageFractionIncreasePerTick: null }]) {
    assert.equal(decodeDeathZone(update(changes), system, ship), null);
  }
});

test("the active warning follows grid time across pauses, the exact boundary and re-entry", () => {
  const zone = decodeDeathZone(update(), system, ship);
  assert.deepEqual(zone, { graceEndsMs: start + 12500 });
  let layout = newBuffBarLayout();
  const slots = (deathZone: DeathZone | null, wall: number, sim?: number) => {
    const state: BuffBarState = { ...NO_BUFFS, deathZone, clockOffsetMs: -2000 };
    layout = relaidBuffBar(layout, state, wall, undefined, sim);
    return shownBuffSlots(layout);
  };
  assert.deepEqual(slots(null, start), []);
  assert.deepEqual(slots("protected", start), ["deathZoneProtected"]);
  assert.deepEqual(slots(zone, start + 14500), ["deathZoneGracePeriod"]);
  assert.deepEqual(slots(zone, start + 99000, start + 12500), ["deathZoneGracePeriod"]);
  assert.deepEqual(slots(zone, start + 99001, start + 12501), ["deathZoneDamage"]);
  assert.deepEqual(slots(zone, start + 99010), ["deathZoneDamage"]);
  assert.deepEqual(slots("protected", start + 99011), ["deathZoneProtected"]);
  assert.deepEqual(slots({ graceEndsMs: start + 112000 }, start + 99012), ["deathZoneGracePeriod"]);
  assert.deepEqual(slots(null, start + 99013), []);
});
