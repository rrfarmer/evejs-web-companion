import assert from "node:assert/strict";
import test from "node:test";
import { droneRowHover, droneWindowShouldClose } from "./droneWindow.ts";

const empty = { loaded: true, error: null, bay: [], inSpace: [] };

test("the drone window closes after five consecutive empty samples", () => {
  const close = droneWindowShouldClose();
  assert.deepEqual(Array.from({ length: 5 }, () => close(empty)), [false, false, false, false, true]);
});

test("unknown, failed and populated reads interrupt the empty window countdown", () => {
  const close = droneWindowShouldClose();
  for (const update of [{ loaded: false }, { bay: null }, { inSpace: null }, { error: "unavailable" },
    { bay: [Object.create(null)] }, { inSpace: [Object.create(null)] }]) {
    for (let i = 0; i < 4; i++) assert.equal(close(empty), false);
    assert.equal(close({ ...empty, ...update }), false);
  }
  assert.equal(close(empty), false);
});

function hoverTest() {
  const events: string[] = [];
  const row = (label: string) => ({ label, isConnected: true, hovered: true, matches(s: string) { return this.hovered && s === ":hover"; } });
  const hover = droneRowHover<ReturnType<typeof row>>({
    highlight: id => events.push("on " + id),
    unhighlight: id => events.push("off " + id),
    delay: () => 250,
    show: (node, typeID, id) => events.push([node.label, typeID, id ?? "bay"].join(" ")),
    hide: () => events.push("hide"),
  });
  return { hover, row, events };
}

test("a recall or a collapsed group releases the row, tooltip and grid highlight without mouseleave", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { hover, row, events } = hoverTest();
  const drone = row("Hobgoblin");
  hover.enter(drone, 2454, 81);
  t.mock.timers.tick(250);
  hover.leave(drone);
  hover.leave(drone);
  assert.deepEqual(events, ["on 81", "Hobgoblin 2454 81", "hide", "off 81"]);
});

test("removing an old entry cannot cancel the next hover, even if it represents the same drone", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { hover, row, events } = hoverTest();
  const old = row("loose"), next = row("grouped");
  hover.enter(old, 2454, 82);
  t.mock.timers.tick(200);
  hover.enter(next, 2454, 82);
  hover.leave(old);
  t.mock.timers.tick(250);
  hover.leave(old);
  assert.deepEqual(events, ["on 82", "hide", "off 82", "on 82", "grouped 2454 82"]);
});

test("pending drone tooltips cannot open after launch, scrolling away or opening a radial menu", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { hover, row, events } = hoverTest();
  const source = row("stock");
  hover.enter(source, 2454, null);
  source.isConnected = false;
  t.mock.timers.tick(250);
  const moving = row("moving");
  hover.enter(moving, 2454, 83);
  moving.hovered = false;
  t.mock.timers.tick(250);
  const wheel = row("radial");
  hover.enter(wheel, 2454, 84);
  hover.dismiss();
  t.mock.timers.tick(500);
  assert.deepEqual(events, ["hide", "on 83", "hide", "off 83", "on 84", "hide"]);
  hover.leave(wheel);
  assert.equal(events.at(-1), "off 84");
});
