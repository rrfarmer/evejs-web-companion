import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SLOT_ORDER, HUD_SETTING_DEFAULTS } from "../store/hudSettings.ts";
import { utilityPosition, gaugeSpeedFraction, healthReadout, hudOptionsPosition, groupDragRole, legacyHudInsets, legacySlots, rackCommand, rackCounts } from "./legacyHudLayout.ts";

test("camera, action and zoom buttons keep their right anchors as the HUD tray expands", () => {
  const buttons = ["tactical", "orbit", "pov", "cargo", "overlay", "scanner", "autopilot", "zoomIn", "zoomOut"] as const;
  const places = buttons.map(button => utilityPosition(button));
  assert.deepEqual(places.map(p => p.right), ["0px", "0px", "0px", "28px", "28px", "28px", "28px", "56px", "56px"]);
  assert.deepEqual(places.map(p => p.top), ["16px", "48px", "80px", "0px", "32px", "64px", "96px", "16px", "48px"]);
  for (const width of [64, 92]) {
    const visible = places.slice(0, width === 64 ? 7 : 9);
    const nearDial = (right: string) => 1200 - 680 - width + (width - 36 - parseInt(right));
    assert.equal(nearDial(visible[0]!.right), 484);
    assert.equal(nearDial(visible[3]!.right), 456);
    assert.ok(visible.every(p => parseInt(p.right) + 36 <= width && parseInt(p.top) + 36 <= 132));
  }
});

test("group drags dim the source and mark other guns of its fitted type, regardless of their charge or online state", () => {
  const gun = { itemID: 10, typeID: 561, groupID: 74, online: true, charge: { typeID: 222 } };
  const other = { ...gun, itemID: 11, online: false, charge: null };
  assert.equal(groupDragRole(gun, gun), "source");
  assert.equal(groupDragRole(gun, other), "target");
  assert.equal(groupDragRole(gun, { ...other, typeID: 562 }), null);
  assert.equal(groupDragRole(gun, { ...other, groupID: null }), null);
});

test("a matching pair of non-weapons has no grouping cue, while launchers can group", () => {
  const drive = { itemID: 10, typeID: 439, groupID: 46 };
  assert.equal(groupDragRole(drive, drive), null);
  assert.equal(groupDragRole(drive, { ...drive, itemID: 11 }), null);
  const launcher = { itemID: 12, typeID: 10629, groupID: 507 };
  assert.equal(groupDragRole(launcher, { ...launcher, itemID: 13 }), "target");
});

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

test("an occupied gun behind a group button, hidden passive and removed socket are not fitting vacancies", () => {
  const gun = { family: "high" as const, index: 0, itemID: 10, typeID: 561, groupID: 74, online: true, charge: null, active: false, icon: "" };
  const hidden = { ...gun, family: "mid" as const, itemID: 12, passive: true };
  const counts = rackCounts([
    { family: "high", index: 0, module: gun }, { family: "high", index: 1, module: null },
    { family: "high", index: 2, module: { ...gun, itemID: 11 } },
    { family: "mid", index: 0, module: hidden }, { family: "low", index: 0, module: null, present: false },
    { family: "rig", index: 0, module: null },
  ]);
  assert.deepEqual(counts, { high: 3, mid: 1, low: 0, vacant: [28] });
  const places = legacySlots([{ ...gun, groupSize: 2 }, hidden], counts, DEFAULT_SLOT_ORDER, false, true);
  assert.equal(places.length, 24);
  assert.equal(places.filter(p => !p.module).length, 23);
  assert.deepEqual(places.filter(p => p.visible).map(p => p.flag), [27, 28]);
});

test("a shortcut can move beyond the hull's fitting positions without moving hardware", () => {
  const order = [...DEFAULT_SLOT_ORDER];
  [order[23], order[8]] = [19, 18];
  const drive = { family: "mid" as const, itemID: 10, index: 0, typeID: 439, active: false, online: true, icon: "" };
  const places = legacySlots([drive], { high: 0, mid: 1, low: 0 }, order, true, true);
  assert.equal(places[8]?.visible, false);
  assert.equal(places[23]?.module, drive);
  assert.equal(places[23]?.flag, 19);
  assert.equal(rackCommand(23), "CmdActivateLowPowerSlot8");
  assert.equal(rackCommand(8), "CmdActivateMediumPowerSlot1");
  assert.equal(rackCommand(0), "CmdActivateHighPowerSlot1");
  assert.equal(rackCommand(-1), "");
});

test("the HUD options sit above a bottom button and clear it at the top edge", () => {
  const panel = { width: 300, height: 364 };
  const button = { left: 780, top: 846, width: 16, height: 16 };
  const at = (left: number, top: number) => hudOptionsPosition({ ...button, left, top }, panel, 1440, 900);
  assert.deepEqual(at(780, 846), { left: 788, top: 474 });
  assert.deepEqual(at(780, 164), { left: 804, top: 0 });
  assert.deepEqual(at(1240, 164), { left: 940, top: 0 });
  assert.deepEqual(at(1410, 846), { left: 1110, top: 474 });
});

test("narrow screens use the space below the HUD or clamp a scrolling options panel", () => {
  const button = { left: 115, top: 112, width: 16, height: 16 };
  const panel = { width: 300, height: 364 };
  assert.deepEqual(hudOptionsPosition(button, panel, 360, 650), { left: 0, top: 136 });
  assert.deepEqual(hudOptionsPosition(button, panel, 300, 364), { left: 0, top: 0 });
});
