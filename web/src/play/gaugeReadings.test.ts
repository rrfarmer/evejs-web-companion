import assert from "node:assert/strict";
import test from "node:test";
import { GAUGE_LABELS, gaugeReadings, healthReadout } from "./gaugeReadings.ts";
import type { ShipHudState } from "./shipHud.ts";

const state: ShipHudState = {
  shieldRatio: .75, armorRatio: .5, hullRatio: .125, capacitorRatio: .25, capacitorMax: 3200,
  shieldMax: 5600, armorMax: 2878, hullMax: 1720, speed: 0, maxSpeed: 100,
  heatLow: .01, heatMed: .25, heatHi: .8,
};

test("the legacy readout distinguishes empty health from an unknown measurement", () => {
  const ship = { shieldRatio: .375, shieldMax: 2000, armorRatio: 0, armorMax: 800, hullRatio: null,
    speed: 0, maxSpeed: null, capacitorRatio: null, capacitorMax: null };
  assert.deepEqual(healthReadout(ship, false), ["750 / 2,000", "0 / 800", "—"]);
  assert.deepEqual(healthReadout(ship, true), ["38%", "0%", "—"]);
});

test("the readout sends precise HP and whole percentages to the installed labels", () => {
  const ship = { ...state, shieldMax: 2001.5, shieldRatio: .375, armorRatio: 0, hullRatio: null };
  const label = (path: string, args: Readonly<Record<string, number>>) => {
    assert.ok(GAUGE_LABELS.includes(path));
    if (path === "UI/Inflight/GaugeAbsolute") return args.left + " of " + args.total;
    assert.equal(path, "UI/Common/Formatting/Percentage");
    return args.percentage + " pct";
  };
  assert.deepEqual(healthReadout(ship, false, label), ["750.5625 of 2001.5", "0 of 2878", "—"]);
  assert.deepEqual(healthReadout(ship, true, label), ["38 pct", "0 pct", "—"]);
});

test("unavailable labels, bad capacities and out-of-range damage still keep the pools separate", () => {
  const ship = { ...state, shieldRatio: 1.01, armorRatio: -.25, hullRatio: NaN };
  assert.deepEqual(healthReadout(ship, false, () => null), ["5,600 / 5,600", "0 / 2,878", "—"]);
  for (const shieldMax of [null, Infinity, NaN, 0, -1]) {
    assert.deepEqual(healthReadout({ ...state, shieldMax }, false), ["75%", "1,439 / 2,878", "215 / 1,720"]);
  }
});

test("health labels receive whole percentages while the HP amount keeps the original precision", () => {
  const reading = gaugeReadings("health", { ...state, shieldMax: 10000, shieldRatio: .7362 },
    (key, args) => key.endsWith("/Percentage") ? String(args.percentage) + "%" : null);
  assert.equal(reading.pools[0]?.percent, "74%");
  assert.equal(reading.pools[0]?.amount, "7,362 / 10,000");
});

test("health uses live values in shield, armor, structure order", () => {
  assert.deepEqual(gaugeReadings("health", state).pools, [
    { name: "Shield", icon: "1_64_13", amount: "4,200 / 5,600", percent: "75%" },
    { name: "Armor", icon: "1_64_9", amount: "1,439 / 2,878", percent: "50%" },
    { name: "Structure", icon: "2_64_12", amount: "215 / 1,720", percent: "13%" },
  ]);
  const other = gaugeReadings("health", { ...state, hullMax: null, shieldRatio: null }, undefined, () => ({ hp: 11, max: 800 }));
  assert.equal(other.pools[0]?.percent, "—");
  assert.equal(other.pools[2]?.amount, "100 / 800");
});

test("capacitor distinguishes an empty bank from an unknown capacity", () => {
  const cap = (ratio: number | null, max = 3200) =>
    gaugeReadings("capacitor", { ...state, capacitorMax: max, capacitorRatio: ratio }).pools[0]!;
  assert.equal(cap(0).amount, "0 / 3,200");
  assert.equal(cap(.25).amount, "800 / 3,200");
  assert.equal(cap(1.02).percent, "100%");
  assert.equal(cap(.5, 0).amount, "—");
  assert.equal(cap(NaN).percent, "—");
  assert.equal(cap(null).amount, "—");
});

test("heat reports each rack independently and passes percentages to the local labels", () => {
  assert.deepEqual(gaugeReadings("heat", state).heat, ["Low 1%", "Medium 25%", "High 80%"]);
  const read = gaugeReadings("heat", { ...state, heatHi: 1.04, heatLow: -.2, heatMed: NaN },
    (key, args) => key.endsWith("High") ? "High " + args.percentage : null);
  assert.deepEqual(read.heat, ["Low 0%", "Medium —", "High 100"]);
});
