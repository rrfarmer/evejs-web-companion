import test from "node:test";
import assert from "node:assert/strict";
import { watchSpaceCanvas } from "./spaceGraphics.ts";
import { captureScene, renderFlightFrame } from "./frameStats.ts";

function fixture() {
  const classes = new Set<string>();
  const canvas = Object.assign(new EventTarget(), {
    classList: { add: (name: string) => classes.add(name), remove: (name: string) => classes.delete(name) },
    style: { visibility: "hidden" },
  });
  let drops = 0;
  let interrupted = false;
  const display = watchSpaceCanvas(canvas as unknown as HTMLCanvasElement, () => { drops++; }, () => interrupted);
  return {
    display, canvas, drops: () => drops,
    interrupt: (value: boolean) => { interrupted = value; },
    waiting: () => classes.has("awaiting-space-frame"),
    lose: () => canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true })),
    restore: () => canvas.dispatchEvent(new Event("webglcontextrestored")),
  };
}

test("a lost context stops new passes before the event and retires in-progress lighting on the event", () => {
  const { display, interrupt, waiting, lose, restore, drops } = fixture();
  interrupt(true);
  assert.equal(display.lost, true);
  assert.equal(waiting(), true);
  assert.equal(display.painted(), false);
  assert.equal(drops(), 0);
  assert.equal(lose(), false);
  assert.equal(drops(), 1);
  interrupt(false);
  assert.equal(display.lost, true);
  restore();
  assert.equal(display.lost, false);
  assert.equal(waiting(), true);
  assert.equal(display.painted(), true);
  assert.equal(waiting(), false);
});

test("a loss during the final pass keeps the cover through another recovery", () => {
  const { display, interrupt, waiting, lose, restore, drops } = fixture();
  lose();
  restore();
  interrupt(true);
  assert.equal(display.painted(), false);
  assert.equal(waiting(), true);
  lose();
  assert.equal(drops(), 2);
  display.dispose();
  assert.equal(display.painted(), false);
  assert.equal(waiting(), false);
});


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

test("a hangar screenshot waits through a lost frame for the replacement lighting", async () => {
  const { canvas, display, waiting, interrupt, lose, restore } = fixture();
  let captures = 0;
  const frame = new Blob(["restored"]);
  const domElement = Object.assign(canvas, {
    toBlob(save: BlobCallback) { captures++; save(frame); },
  }) as unknown as HTMLCanvasElement;
  const renderer = { domElement, info: {} as Parameters<typeof renderFlightFrame>[1]["info"] };
  const cancel = new AbortController();
  try {
    const image = captureScene("Hangar", cancel.signal);
    renderFlightFrame("Hangar", renderer, () => interrupt(true), display.painted);
    assert.equal(captures, 0);
    assert.ok(waiting());
    lose();
    interrupt(false);
    restore();
    assert.ok(waiting());
    renderFlightFrame("Hangar", renderer, () => { assert.ok(waiting()); }, display.painted);
    assert.equal(waiting(), false);
    assert.equal(captures, 1);
    assert.equal(await image, frame);
  } finally {
    cancel.abort();
    display.dispose();
  }
});
