import test from "node:test";
import assert from "node:assert/strict";
import { mountedEvent, MountedEffects } from "./mountedEffects.ts";

const now = 1_798_692_857_003;
const stamp = BigInt(now) * 10_000n + 116444736000000000n;
const bytes = (word: string) => ({ type: "Buffer", data: [...new TextEncoder().encode(word)] });
const sweep = { type: "object", name: bytes("util.KeyVal"), args: { type: "dict", entries: [
  ["duration", 10000], [bytes("startTargetOffset"), [150000, 0, 0]], [bytes("endTargetOffset"), [0, 120000, 90000]],
] } };
const event = (guid: unknown, info: unknown = sweep, start = 1, at: unknown = stamp) =>
  [123, 234, 40632, null, null, guid, 1, start, 1, 300000, 0, at, 10_000_000n, info];

test("the warning and strike have separate times, byte keys and ship-relative endpoints", () => {
  const warning = mountedEvent(event(bytes("effects.IndicatorBeamMoving")), now + 1400);
  assert.deepEqual(warning, { guid: "effects.IndicatorBeamMoving", shipID: 123, moduleID: 234, active: true,
    warning: true, started: now, duration: 10000, first: [150000, 0, 0], last: [0, 120000, 90000] });
  const fire = "effects.SWSlashBeamAmarr";
  assert.deepEqual(mountedEvent(event(new TextEncoder().encode(fire), sweep, 1, { type: "long", value: String(stamp) }), now),
    { ...warning, guid: fire, warning: false });
  assert.deepEqual(mountedEvent(event(fire, null, 0), now + 15000),
    { guid: fire, shipID: 123, moduleID: 234, started: now, active: false });
  assert.equal(mountedEvent(event(fire), now + 10000), null);
});

test("stationary warnings, lances and cones have one offset and can resume using elapsed ticks", () => {
  for (const kind of ["IndicatorBeamStationary", "SWDamageBeamAmarr", "SWDamageBeamCaldari",
    "SWDamageBeamMinmatar", "SWDamageBeamGallente", "SuperWeaponCone"]) {
    const guid = "effects." + kind;
    const info = { duration: 7000, targetOffset: [-1000, 0, 2500] };
    assert.deepEqual(mountedEvent(event(guid, info, 1, null), now), {
      guid, shipID: 123, moduleID: 234, started: now - 1000, duration: 7000, active: true,
      warning: kind === "IndicatorBeamStationary", first: [-1000, 0, 2500], last: null,
    });
  }
});

test("unrelated, malformed and non-finite events never create beams", () => {
  for (const guid of ["effects.Laser", "effects.SWSlashBeamRed", "effects.SWSlashBeamAmarrFake", null])
    assert.equal(mountedEvent(event(guid), now), null);
  for (const info of [sweep, null, { duration: -1, targetOffset: [1,0,0] }, { duration: Infinity, targetOffset: [1,0,0] },
    ...[[0,0,0], [0,Infinity,0], ["1",0,0], [1,2], [0,0,1e14]].map(targetOffset => ({ targetOffset, duration: 10000 }))])
    assert.equal(mountedEvent(event("effects.IndicatorBeamStationary", info), now), null);
  const two = "effects.SWSlashBeamGallente";
  assert.equal(mountedEvent(event(two, { duration: 5000, startTargetOffset: [1,0,0] }), now), null);
  assert.equal(mountedEvent(event(two, {
    duration: 5000, startTargetOffset: [1, 0, 0], endTargetOffset: [-30, 0, 0],
  }), now), null);
  for (const [index, invalid] of [[0, -1], [1, NaN], [7, 3]] as const) {
    const broken = event(two); broken[index] = invalid;
    assert.equal(mountedEvent(broken, now), null);
  }
});

test("late snapshots, duplicate starts and stale warning stops cannot rewind a strike", () => {
  const grid = new MountedEffects();
  const indicator = "effects.IndicatorBeamMoving", fire = "effects.SWSlashBeamAmarr";
  grid.hear(event(indicator), now);
  const warning = grid.active.get(234);
  grid.hear(event(indicator), now + 900);
  assert.equal(grid.active.get(234), warning);
  const opened = stamp + 50_000_000n;
  grid.hear(event(fire, sweep, 1, opened), now + 5000);
  grid.hear(event(indicator), now + 5200);
  grid.hear(event(indicator, null, 0), now + 5300);
  grid.hear(event(fire, null, 0), now + 5500);
  assert.equal(grid.active.get(234)?.guid, fire);
  grid.hear(event(fire, null, 0, opened), now + 5600);
  grid.hear(event(fire, sweep, 1, opened), now + 5700);
  assert.equal(grid.active.size, 0);
  grid.hear(event(fire, sweep, 1, opened + 50_000_000n), now + 10500);
  assert.equal(grid.active.size, 1);
  grid.reset();
  assert.equal(grid.active.size, 0);
});

test("the grid advances simultaneous modules on simulation time and drops lost sources", () => {
  const grid = new MountedEffects();
  const beam = event("effects.SWSlashBeamMinmatar");
  grid.hear(beam, now);
  grid.hear([456, 789, ...beam.slice(2)], now);
  grid.adjustTimes(-12000);
  const balls = new Map<number | bigint, boolean>([[123, true], [456n, true]]);
  grid.step(now - 3000, balls);
  assert.equal(grid.active.size, 2);
  balls.delete(123);
  grid.step(now - 3000, balls);
  assert.equal(grid.active.get(789)?.started, now - 12000);
  assert.equal(grid.active.size, 1);
  grid.step(now - 2000, balls);
  assert.equal(grid.active.size, 0);
});
