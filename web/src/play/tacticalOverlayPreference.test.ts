import test from "node:test";
import assert from "node:assert/strict";
import { hudSettingNow, setHudSetting } from "../store/hudSettings.ts";
import { TacticalOverlayPreference } from "./tacticalOverlayPreference.ts";

test.afterEach(() => {
  setHudSetting("viewTactical", false);
  setHudSetting("viewTactical_camTactical", true);
});

test("a fresh pilot has rings in tactical view and none in orbit", () => {
  const overlay = new TacticalOverlayPreference();
  assert.equal(overlay.active, false);
  overlay.camera = "tactical";
  assert.equal(overlay.active, true);
});

test("a camera switch and a new HUD retain each camera's own overlay preference", () => {
  const overlay = new TacticalOverlayPreference();
  overlay.toggle();
  assert.ok(overlay.active);
  overlay.camera = "tactical";
  overlay.toggle();
  assert.equal(overlay.active, false);
  assert.equal(hudSettingNow("viewTactical"), true);
  assert.equal(hudSettingNow("viewTactical_camTactical"), false);

  const next = new TacticalOverlayPreference();
  assert.ok(next.active);
  next.camera = "tactical";
  assert.equal(next.active, false);
  next.camera = "orbit";
  assert.ok(next.active);
});

test("POV and jump cameras suppress rings and do not change either choice on Ctrl+D", () => {
  const overlay = new TacticalOverlayPreference();
  overlay.toggle();
  for (const mode of ["pov", "jump"] as const) {
    overlay.camera = mode;
    assert.equal(overlay.setting, null);
    assert.equal(overlay.active, false);
    overlay.toggle();
    assert.equal(overlay.visible(false), false);
    assert.equal(hudSettingNow("viewTactical"), true);
    assert.equal(hudSettingNow("viewTactical_camTactical"), true);
  }
  overlay.camera = "orbit";
  assert.equal(overlay.visible(false), true);
});

test("hiding the interface suppresses the overlay without losing its state", () => {
  const overlay = new TacticalOverlayPreference();
  overlay.camera = "tactical";
  assert.ok(overlay.visible(false));
  assert.equal(overlay.visible(true), false);
  assert.ok(overlay.active);
  assert.ok(overlay.visible(false));
  overlay.toggle();
  assert.equal(overlay.visible(true), false);
  assert.equal(overlay.visible(false), false);
});
