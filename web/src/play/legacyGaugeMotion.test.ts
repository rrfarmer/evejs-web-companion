import test from "node:test";
import assert from "node:assert/strict";
import { GaugeMotion } from "./legacyGaugeMotion.ts";

test("the readout samples with the gauges even when only the absolute amount changed", () => {
  const hp = new GaugeMotion("health");
  hp.step(.7358, 25, 17);
  assert.equal(hp.sampled, true);
  hp.step(.7361, 524, 17);
  assert.equal(hp.sampled, false);
  assert.equal(hp.step(.7361, 525, 17), false);
  assert.equal(hp.sampled, true);
  hp.step(.7361, 526, 17);
  assert.equal(hp.sampled, false);
  hp.step(.7361, 527, 18);
  assert.equal(hp.sampled, true);
});

test("health masks follow whole percentages while a needle keeps fractional heat", () => {
  const hp = new GaugeMotion("health"), heat = new GaugeMotion("heat");
  hp.step(.7362, 0, 17);
  heat.step(.7362, 0, 17);
  assert.equal(hp.shown, .74);
  assert.equal(heat.to, .7362);
  assert.equal(hp.step(.7377, 500, 17), false);
  assert.equal(hp.to, .74);
});

test("first health reading is immediate, then a 500 ms sample drives a smooth mask", () => {
  const hp = new GaugeMotion("health");
  assert.equal(hp.ready, false);
  assert.equal(hp.step(1, 20, 7), true);
  assert.equal(hp.ready, true);
  assert.equal(hp.shown, 1);
  assert.equal(hp.step(.6, 519, 7), false);
  assert.equal(hp.to, 1);
  assert.equal(hp.step(0, 520, 7), false);
  assert.equal(hp.to, 0);
  for (const [ms, shown] of [[125, .84375], [250, .5], [375, .15625], [500, 0]] as const) {
    assert.equal(hp.step(0, 520 + ms, 7), true);
    assert.equal(hp.shown, shown);
  }
  assert.equal(hp.step(0, 1130, 7), false);
});

test("the heat underlay changes on a reading while its needle moves from cold", () => {
  const heat = new GaugeMotion("heat");
  assert.equal(heat.step(.8, 100, 20), false);
  assert.equal(heat.to, .8);
  assert.equal(heat.shown, 0);
  assert.equal(heat.step(.2, 350, 20), true);
  assert.equal(heat.to, .8);
  assert.equal(heat.shown, .4);
  heat.step(.2, 600, 20);
  assert.equal(heat.to, .2);
  assert.equal(heat.shown, .8);
});

test("successive readings never freeze when every frame spans a whole animation", () => {
  for (const kind of ["heat", "health"] as const) {
    const gauge = new GaugeMotion(kind);
    let now = 100, previous = .74;
    gauge.step(previous, now, 10);
    for (const [gap, reading] of [[621, .81], [604, .65], [619, .59], [615, .42], [626, .38], [612, .57], [500, .74]] as const) {
      now += gap;
      gauge.step(reading, now, 10);
      assert.equal(gauge.shown, previous);
      assert.equal(gauge.to, reading);
      previous = reading;
    }
    gauge.step(.74, now + 70000, 10);
    assert.equal(gauge.shown, .74);
  }
});

test("a ship change during a sweep replaces both the health and heat readings at once", () => {
  const hp = new GaugeMotion("health"), heat = new GaugeMotion("heat");
  for (const g of [hp, heat]) {
    g.step(.8, 0, 10);
    g.step(.4, 500, 10);
    g.step(.4, 750, 10);
    assert.ok(g.shown > .4 && g.shown < .8);
  }
  hp.step(.3, 800, 11);
  heat.step(0, 800, 11);
  assert.equal(hp.shown, .3);
  assert.equal(heat.shown, 0);
  assert.equal(heat.to, 0);
});

test("absent readings and overshoot stay in the gauge's domain", () => {
  const hp = new GaugeMotion("health"), heat = new GaugeMotion("heat");
  hp.step(null, 0, null);
  heat.step(undefined, 0, null);
  assert.equal(hp.shown, 1);
  assert.equal(heat.to, 0);
  hp.step(-1, 500, null);
  heat.step(1.3, 500, null);
  assert.equal(hp.to, 0);
  assert.equal(heat.to, 1);
  hp.step(NaN, 1000, 7);
  assert.equal(hp.shown, 0);
});
