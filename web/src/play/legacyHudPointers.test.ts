import assert from "node:assert/strict";
import test from "node:test";
import { helpPointerLinksFromDrop, helpPointerUrl, parseHelpPointerUrl } from "../bridge/helpPointerLink.ts";
import { FITTING_POINTERS } from "./uiPointer.ts";
import { HUD_POINTERS as hud, HUD_TARGETS, SCANNER_TARGETS } from "./legacyHudPointers.ts";

test("each legacy control has one searchable entry and a distinct, case-sensitive help link", () => {
  const names = HUD_TARGETS.map(t => t.name);
  assert.equal(new Set(names).size, 22);
  assert.equal(new Set(HUD_TARGETS.map(t => t.label)).size, names.length);
  assert.deepEqual(names.sort(), Object.values(hud).sort());
  const links = helpPointerLinksFromDrop(HUD_TARGETS.map(t => ({ url: helpPointerUrl(t.name), text: t.label })));
  assert.deepEqual(links.map(l => parseHelpPointerUrl(l.url)), HUD_TARGETS.map(t => t.name));
  assert.equal(helpPointerUrl(hud.capacitor), "helpPointer:unique_UI_CapacitorContainer");
  assert.equal(hud.fullSpeed, "unique_UI_setFullspeed");
  assert.equal(hud.stop, "unique_UI_StopButton");
  assert.equal(hud.safety, "unique_UI_SafetyButton");
  assert.equal(hud.tactical, "unique_UI_cameraButtonTactical");
  assert.equal(hud.tacticalOverlay, "unique_UI_inFlightTacticalBtn");
});

test("a hidden compass leads through its checkbox to HUD options, and unavailable seats have no substitute", () => {
  const byName = new Map(HUD_TARGETS.map(t => [t.name, t]));
  assert.equal(byName.get(hud.sensorOverlay)?.parent, hud.sensorSetting);
  assert.equal(byName.get(hud.sensorSetting)?.parent, hud.settings);
  assert.equal(byName.get(hud.group)?.parent, FITTING_POINTERS.equipment);
  for (const name of [hud.settings, hud.fighters, hud.release, hud.slots, hud.orbit]) {
    assert.equal(byName.get(name)?.parent, undefined);
  }
});

test("all three scanner pointers use the flight button while the palettes are closed", () => {
  assert.deepEqual(SCANNER_TARGETS.map(t => t.name), [
    "unique_UI_DscanWnd", "unique_UI_probeScanner", "unique_UI_probeScannerRefresh",
  ]);
  assert.ok(SCANNER_TARGETS.every(t => t.parent === "unique_UI_inFlightScannerBtn"));
});
