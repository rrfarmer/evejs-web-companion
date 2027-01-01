import assert from "node:assert/strict";
import test from "node:test";
import { probeSignalBar, probeSignalStyle } from "./probeSignal.ts";

test("a stronger hit highlights only the gain, a weaker one shades the tail inside its current width", () => {
  assert.deepEqual(probeSignalBar(0.75, 0.5), { base: 0.5, end: 0.75, gaining: true });
  assert.deepEqual(probeSignalBar(0.5, 0.75), { base: 0.25, end: 0.5, gaining: false });
  assert.deepEqual(probeSignalBar(0.027, 0.428), { base: 0, end: 0.027, gaining: false });
  assert.deepEqual(probeSignalBar(0.75, 1.25), { base: 0.25, end: 0.75, gaining: false });
  assert.deepEqual(probeSignalBar(0, 0.75), { base: 0, end: 0, gaining: false });
  assert.deepEqual(probeSignalBar(0.75, 0.75), { base: 0.75, end: 0.75, gaining: false });
});

test("the graph clips at the edges and keeps the icon's color separate from segment brightness", () => {
  for (const before of [0, 0.25, 0.5, 0.75, 1, 1.4]) {
    for (let i = 0; i <= 120; i++) {
      const { base, end } = probeSignalBar(i / 100, before);
      assert.ok(base >= 0 && base <= end && end === Math.min(1, i / 100));
    }
  }
  assert.match(probeSignalStyle(0.5, 0.75), /--cert:#e68000;--bar-hue:rgb\(255 142 0\);--base:25%;--signal:50%;--tail-light:20%/);
  assert.match(probeSignalStyle(1, 0), /--cert:#00cc00;--bar-hue:rgb\(0 255 0\);--base:0%;--signal:100%;--tail-light:50%/);
});
