import test from "node:test";
import assert from "node:assert/strict";
import { watchSpaceCanvas } from "./spaceGraphics.ts";

function fixture() {
  const classes = new Set<string>();
  const canvas = Object.assign(new EventTarget(), {
    classList: { add: (name: string) => classes.add(name), remove: (name: string) => classes.delete(name) },
    style: { visibility: "hidden" },
  });
  let drops = 0;
  const display = watchSpaceCanvas(canvas as unknown as HTMLCanvasElement, () => { drops++; });
  return {
    display, canvas, drops: () => drops,
    waiting: () => classes.has("awaiting-space-frame"),
    lose: () => canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true })),
    restore: () => canvas.dispatchEvent(new Event("webglcontextrestored")),
  };
}

test("show the space scene only after a complete frame on the restored context", () => {
  const { display, waiting, lose, restore, drops, canvas } = fixture();
  display.painted();
  assert.equal(waiting(), false);
  assert.equal(lose(), false, "allow the browser to restore this context");
  lose();
  assert.equal(drops(), 1);
  assert.equal(display.lost, true);
  display.painted();
  assert.equal(waiting(), true);
  restore();
  assert.equal(display.lost, false);
  assert.equal(waiting(), true, "a restored context does not yet contain an image");
  display.painted();
  assert.equal(waiting(), false);
  assert.equal(canvas.style.visibility, "hidden", "leave the pilot's exterior view toggle alone");
  display.dispose();
});

test("a second interruption during recovery keeps the cover and a retired view ignores events", () => {
  const { display, waiting, lose, restore, drops } = fixture();
  lose();
  restore();
  lose();
  display.painted();
  assert.equal(waiting(), true);
  assert.equal(drops(), 2);
  display.dispose();
  assert.equal(waiting(), false);
  restore();
  assert.equal(lose(), true);
  assert.equal(drops(), 2);
  assert.equal(waiting(), false);
});
