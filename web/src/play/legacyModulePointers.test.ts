import assert from "node:assert/strict";
import test from "node:test";
import { helpPointerUrl, parseHelpPointerUrl } from "../bridge/helpPointerLink.ts";
import { DEFAULT_SLOT_ORDER } from "../store/hudSettings.ts";
import type { FittingSlot } from "../store/types.ts";
import { legacySlots, rackCommand } from "./legacyHudLayout.ts";
import { MODULE_SLOT_TARGETS, modulePointerName, moduleSlotPointers } from "./legacyModulePointers.ts";

const gun = { itemID: 22, typeID: 123, online: true, groupID: 74, charge: { itemID: 40, typeID: 500, quantity: 20 } };
const slots: FittingSlot[] = [
  { family: "high", index: 0, module: gun },
  { family: "high", index: 1, module: { ...gun, itemID: 23 } },
  { family: "mid", index: 0, module: { ...gun, itemID: 24, typeID: 439, online: false, charge: null } },
  { family: "low", index: 6, module: { ...gun, itemID: 25, typeID: 701, charge: null } },
  { family: "low", index: 7, module: null },
  { family: "rig", index: 0, module: { ...gun, itemID: 26 } },
  { family: "mid", index: 8, module: { ...gun, itemID: 27, typeID: 701 } },
];
const names = { "type:123": "Railgun", "type:500": "Antimatter", "type:439": "Afterburner", "type:701": "Armor Plate" };
const fit = { activeShipID: 42, slots };
const high = "unique_UI_inFlightHighSlot1", mid = "unique_UI_inFlightMediumSlot1";

test("all 24 ship slots have distinct shareable names in fitted order", () => {
  assert.equal(new Set(MODULE_SLOT_TARGETS.map(t => t.name)).size, 24);
  assert.deepEqual(MODULE_SLOT_TARGETS.map(t => t.flag), DEFAULT_SLOT_ORDER);
  assert.equal(modulePointerName(27), high);
  assert.equal(modulePointerName(19), mid);
  assert.equal(modulePointerName(18), "unique_UI_inFlightLowSlot8");
  assert.equal(modulePointerName(35), undefined);
  for (const t of MODULE_SLOT_TARGETS) assert.equal(parseHelpPointerUrl(helpPointerUrl(t.name)), t.name);
});

test("Modules lists the full fit including grouped guns, offline and passive slots, ignoring charges and rigs", () => {
  const targets = moduleSlotPointers(fit, 42, names, {});
  assert.deepEqual([...targets.values()].filter(t => t.fitted).map(t => [t.flag, t.label]), [
    [27, "Railgun"], [28, "Railgun"], [19, "Afterburner"], [17, "Armor Plate"],
  ]);
  assert.equal(targets.get("unique_UI_inFlightLowSlot8")?.label, "Low Slot 8");
});

test("a saved slot gets the current pilot's label, even as the fitting disappears or changes", () => {
  const words = { "UI/Ship/HighSlot": "<b>Upper slot</b>" };
  for (const id of [undefined, null, 43]) {
    const targets = moduleSlotPointers(fit, id, names, words);
    assert.equal([...targets.values()].some(t => t.fitted), false);
    assert.equal(targets.get(high)?.label, "Upper slot 1");
  }
  assert.equal(moduleSlotPointers(fit, 42, {}, {}).get(high)?.label, "High Slot 1");
  assert.equal(moduleSlotPointers(fit, 42, names, {}).get(high)?.label, "Railgun");
  const refit = { ...fit, slots: [{ ...slots[0]!, module: { ...gun, typeID: 701 } }] };
  assert.equal(moduleSlotPointers(refit, 42, names, {}).get(high)?.label, "Armor Plate");
  assert.equal(moduleSlotPointers(refit, 42, names, {}).get(mid)?.label, "Medium Slot 1");
});

test("a moved button keeps its fitted pointer and takes its destination shortcut", () => {
  const order = [...DEFAULT_SLOT_ORDER];
  [order[0], order[8]] = [order[8]!, order[0]!];
  const button = { ...gun, charge: { ...gun.charge, crystal: false }, family: "high" as const, index: 0, active: false, icon: "" };
  const layout = legacySlots([button], { high: 1, mid: 1, low: 0 }, order, false, true);
  assert.equal(modulePointerName(layout[0]!.flag), mid);
  assert.equal(modulePointerName(layout[8]!.flag), high);
  assert.equal(layout[8]!.module?.itemID, gun.itemID);
  assert.equal(rackCommand(8), "CmdActivateMediumPowerSlot1");
});
