import test from "node:test";
import assert from "node:assert/strict";
import { GAUGE_GUIDANCE_PERIOD, dialCaption, gaugeSweeps, guidedGauges } from "./legacyGaugeHighlight.ts";

test("a center or health pointer alone never blinks all three rings", () => {
  assert.deepEqual(guidedGauges(["unique_UI_hudCenter", "unique_UI_shipHealth", "unknown"]), []);
  assert.deepEqual(guidedGauges(["blinkShieldGauge"]), [0]);
  assert.deepEqual(guidedGauges(["blinkArmorGauge", "blinkArmorGauge"]), [1]);
  assert.deepEqual(guidedGauges(["blinkStructureGauge"]), [2]);
  assert.deepEqual(guidedGauges(["blinkStructureGauge", "blinkShieldGauge"]), [0, 2]);
});

test("the three one-second sweeps hold off the dial until 6500 ms", () => {
  const frames = gaugeSweeps();
  assert.equal(GAUGE_GUIDANCE_PERIOD, 6500);
  assert.deepEqual(frames.map(x => Math.round(Number(x.offset) * GAUGE_GUIDANCE_PERIOD)), [0, 1000, 1000, 2000, 2000, 3000, 6500]);

test("a lesson clears the dial, safety switch and high rack at either edge and after a drag", () => {
  const bottom = { left: 640, width: 160, top: 720, bottom: 880 };
  assert.deepEqual(dialCaption(bottom, 126, 32, 1440, 900), { left: 657, top: 670, above: true, arrow: 63 });
  const top = { ...bottom, top: 20, bottom: 180 };
  assert.deepEqual(dialCaption(top, 126, 32, 1440, 900), { left: 657, top: 198, above: false, arrow: 63 });
  for (const left of [0, 80, 320, 640, 800]) {
    const pos = dialCaption({ ...bottom, left }, 242, 60, 960, 900);
    assert.ok(pos.left >= 2 && pos.left + 242 <= 958);
    assert.equal(pos.left + pos.arrow, left + 80);
    assert.ok(pos.top + 60 < bottom.top);
  }
});
  assert.deepEqual(frames.map(frame => frame.transform), [100, -200, 100, -200, 100, -200, -200].map(x => `rotate(-135deg) translateX(${x}%)`));
});
