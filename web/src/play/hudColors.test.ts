import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ORIGINAL_COLORS, HUD_TINTS, applyHudTints, hudColor, hudHueMask, hudPalette, hudTint, rgbHex,
  tintDamageCells, toggleHudHue, validHudColors, type HudRgb,
} from "./hudColors.ts";
import { fighterDashes } from "./legacyFighters.ts";
import { gfx, resetGfx, setGfx } from "./gfxSettings.ts";

const preset = (colorBlindMode: number) => ({ colorBlindMode, colorBlindHueMask: 5 });
const yellowBlue = hudHueMask(preset(1));
const redAqua = hudHueMask(preset(2));

test("HUD color presets leave the custom set alone until a hue is clicked", () => {
  assert.equal(hudHueMask(ORIGINAL_COLORS), 0);
  assert.equal(yellowBlue, 18);
  assert.equal(redAqua, 9);
  assert.equal(hudHueMask(preset(3)), 5);
  assert.deepEqual(toggleHudHue(preset(1), 0), { colorBlindMode: 3, colorBlindHueMask: 19 });
  const blueOnly = toggleHudHue(preset(1), 1);
  assert.deepEqual(blueOnly, { colorBlindMode: 3, colorBlindHueMask: 16 });
  assert.deepEqual(toggleHudHue(blueOnly, 4), blueOnly);
  for (const i of [-1, 6, .5]) assert.equal(toggleHudHue(blueOnly, i), blueOnly);
  assert.equal(toggleHudHue(ORIGINAL_COLORS, 5), ORIGINAL_COLORS);
});

test("invalid preferences fall back to the original colors and a full custom set", () => {
  for (const n of [-1, .2, NaN, 64, Infinity]) {
    assert.deepEqual(validHudColors({ colorBlindMode: n, colorBlindHueMask: n }), ORIGINAL_COLORS);
  }
  assert.equal(hudHueMask({ colorBlindMode: 3, colorBlindHueMask: 0 }), 63);
  assert.equal(hudHueMask(preset(4)), 0);
});

test("the hue ramp wraps at 15 degrees and skips neutral or dim colors", () => {
  for (const rgb of [[.77,.77,.77], [.3,.15,.12], [0,0,0], [1,1,1]] as const) {
    assert.equal(hudColor(rgb, redAqua), rgb);
  }
  const red: HudRgb = [1, 0, 0];
  assert.equal(hudColor(red, 0), red);
  assert.equal(rgbHex(hudColor(red, yellowBlue)), "#ffff86");
  assert.equal(rgbHex(hudColor([0, 1, 0], yellowBlue)), "#3030a0");
  assert.equal(rgbHex(hudColor([0, 1, 1], redAqua)), "#438080");
  assert.equal(rgbHex(hudColor([1, .25, 0], redAqua)), "#ffb3b3");
  const capacitorOrange: HudRgb = [0.9375, 0.3515625, 0.1953125];
  assert.equal(rgbHex(hudColor(capacitorOrange, yellowBlue)), "#ffffab");
  assert.equal(rgbHex(hudColor(capacitorOrange, redAqua)), "#ffabab");
  assert.equal(rgbHex(hudColor([1, .26, 0], redAqua)), "#b1ffff");
});

test("preview shows 32 samples of the same mapping even with one custom hue", () => {
  const base = hudPalette(0);
  assert.equal(base.length, 32);
  assert.deepEqual(base.filter((_, i) => !(i % 8)), ["#ff0000", "#80ff00", "#00ffff", "#8000ff"]);
  for (let mask = 1; mask <= 63; mask++) {
    const palette = hudPalette(mask);
    assert.equal(palette.length, 32);
    assert.equal(palette[0], rgbHex(hudColor([1,0,0], mask)));
    assert.equal(palette[16], rgbHex(hudColor([0,1,1], mask)));
    for (const hex of palette) assert.match(hex, /^#[0-9a-f]{6}$/);
  }
});

test("health mask preserves undamaged and transparent texels and softens only the damaged edge", () => {
  const pixels = new Uint8ClampedArray([255, 0, 0, 127, 255, 255, 255, 220, 55, 55, 55, 1, 255, 0, 0, 0, 190, 90, 90, 255]);
  const copy = pixels.slice();
  tintDamageCells(pixels, 0);
  assert.deepEqual(pixels, copy);
  tintDamageCells(pixels, yellowBlue);
  assert.deepEqual([...pixels.slice(0, 4)], [255, 255, 134, 127]);
  assert.deepEqual(pixels.slice(4, 16), copy.slice(4, 16));
  assert.deepEqual([...pixels.slice(16)], [190, 190, 142, 255]);
});

test("safety and fighter damage colors follow the same live CSS palette", () => {
  const values = new Map<string, string>();
  const style = { setProperty(name: string, value: string | null) { values.set(name, value ?? ""); } };
  const dashes = fighterDashes(2, 3, true, 0);
  assert.deepEqual(dashes.map(d => d.tint), [hudTint("inSpace"), hudTint("critical"), hudTint("missing")]);
  applyHudTints(style, yellowBlue);
  assert.equal(values.get("--hud-unsafe"), "#ffff86");
  assert.equal(values.get("--hud-critical"), "#ffff86");
  assert.equal(values.get("--hud-missing"), "#000000");
  applyHudTints(style, 0);
  for (const [key, value] of Object.entries(HUD_TINTS)) assert.equal(values.get("--hud-" + key), value);
});

test("graphics reset and preset changes preserve the custom UI hues", () => {
  const original = gfx();
  try {
    setGfx(preset(3));
    setGfx({ colorBlindMode: 2 });
    resetGfx();
    assert.equal(hudHueMask(gfx()), redAqua);
    setGfx({ colorBlindMode: 3 });
    assert.equal(hudHueMask(gfx()), 5);
    setGfx({ colorBlindMode: 23, colorBlindHueMask: 0 });
    assert.equal(hudHueMask(gfx()), 0);
    assert.equal(gfx().colorBlindHueMask, 63);
  } finally { setGfx(original); }
});
