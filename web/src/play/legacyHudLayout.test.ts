import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SLOT_ORDER, HUD_SETTING_DEFAULTS } from "../store/hudSettings.ts";
import { gaugeSpeedFraction, healthReadout, legacyHudInsets, legacySlots } from "./legacyHudLayout.ts";

test("fresh flight settings start with the legacy HUD and its utility buttons", () => {
  assert.equal(HUD_SETTING_DEFAULTS.shipHudNew_preview, false);
  assert.equal(HUD_SETTING_DEFAULTS.hudButtonsExpanded, true);
  assert.equal(HUD_SETTING_DEFAULTS.showZoomBtns, false);
  assert.equal(HUD_SETTING_DEFAULTS.shipHudAboveFullscreen, false);
});

test("fullscreen views leave room for the active legacy controls only on their aligned edge", () => {
  assert.deepEqual(legacyHudInsets(false, false, true), { top: 0, bottom: 0 });
  assert.deepEqual(legacyHudInsets(true, false, false), { top: 0, bottom: 244 });
  assert.deepEqual(legacyHudInsets(true, true, false), { top: 244, bottom: 0 });
  assert.deepEqual(legacyHudInsets(true, false, true), { top: 0, bottom: 276 });
  assert.deepEqual(legacyHudInsets(true, true, true), { top: 276, bottom: 0 });
});

test("legacy speed clicks use the needle angle, including stop and full-speed snap zones", () => {
  assert.equal(gaugeSpeedFraction(-95, 100), 0);
  assert.equal(gaugeSpeedFraction(95, 100), 1);
  assert.equal(gaugeSpeedFraction(0, 100), .5);
  assert.ok(Math.abs(gaugeSpeedFraction(Math.tan(Math.PI / 8), 1) - .75) < 1e-12);
  assert.equal(gaugeSpeedFraction(0, 0), .5);
});

test("the legacy readout distinguishes empty health from an unknown measurement", () => {
  const ship = { shieldRatio: .375, shieldMax: 2000, armorRatio: 0, armorMax: 800, hullRatio: null,
    speed: 0, maxSpeed: null, capacitorRatio: null, capacitorMax: null };
  assert.deepEqual(healthReadout(ship, false), ["750 / 2,000", "0 / 800", "—"]);
  assert.deepEqual(healthReadout(ship, true), ["38%", "0%", "—"]);
});

test("reordered racks preserve physical flags and hide unavailable slots, passives and empties independently", () => {
  const order = [...DEFAULT_SLOT_ORDER];
  [order[0], order[16]] = [11, 27];
  const counts = { high: 2, mid: 0, low: 1 };
  const weapon = { family: "high" as const, itemID: 10, index: 0, typeID: 1, online: true, active: false, icon: "" };
  const modules = [weapon, { ...weapon, family: "low" as const, itemID: 11, passive: true }];
  const shown = (passive: boolean, empty: boolean) => legacySlots(modules, counts, order, passive, empty)
    .flatMap(({ visible, flag, module }, i) => visible ? [[i, flag, module?.itemID]] : []);
  assert.deepEqual(shown(false, false), [[16, 27, 10]]);
  assert.deepEqual(shown(false, true), [[1, 28, undefined], [16, 27, 10]]);
  assert.deepEqual(shown(true, false), [[0, 11, 11], [16, 27, 10]]);
});
