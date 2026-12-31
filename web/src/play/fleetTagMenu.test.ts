import test from "node:test";
import assert from "node:assert/strict";
import { fleetTagMenu, fleetTargetLabel } from "./fleetTagMenu.ts";

test("the target card uses just the fleet tag while the bracket can also show the broadcast code", () => {
  const fleet = { availability: "ready", targetTags: new Map([[71, "A"], [72, "0"]]) } as const;
  assert.equal(fleetTargetLabel(fleet, 71), "A");
  assert.equal(fleetTargetLabel(fleet, 72), "0");
  assert.equal(fleetTargetLabel(fleet, 71, "Target 3"), "Target 3 / A");
  assert.equal(fleetTargetLabel(fleet, 73, "Target 3"), "Target 3");
  assert.equal(fleetTargetLabel(fleet, 73), "");
  fleet.targetTags.delete(71);
  assert.equal(fleetTargetLabel(fleet, 71), "");
  assert.equal(fleetTargetLabel({ ...fleet, availability: "not-in-fleet" }, 72, "Target 2"), "");
  assert.equal(fleetTargetLabel({ ...fleet, targetTags: null }, 72), "");
});

test("fleet tags preserve menu order and send only the chosen mark or null", () => {
  const sent: (string | null)[] = [];
  const [tag, clear] = fleetTagMenu((_path, text) => text, mark => sent.push(mark));
  assert.equal(tag?.label, "Tag Item");
  assert.deepEqual(tag?.sub?.map(row => row?.label), ["Number", "Letter"]);
  for (const row of tag!.sub!) for (const option of row!.sub!) {
    assert.match(option!.label, /^ [0-9A-JXYZ]$/);
    option!.run!();
  }
  assert.equal(clear?.label, "Untag Item");
  clear!.run!();
  assert.deepEqual(sent, [..."0123456789ABCDEFGHIJXYZ", null]);
});
