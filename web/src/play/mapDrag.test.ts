import test from "node:test";
import assert from "node:assert/strict";
import { trackMapDrag } from "./mapDrag.ts";

function gesture(button = 0) {
  const target = new EventTarget();
  const start = { pointerId: 17, button, clientX: 140, clientY: 40 };
  const end: boolean[] = [];
  const moves: number[] = [];
  let active = true;
  const cancel = trackMapDrag(target as Window, start, {
    active: () => active,
    move: e => moves.push(e.clientX),
    finish: commit => end.push(commit),
  });
  const send = (type: string, args: Partial<PointerEvent> & { key?: string } = {}) => {
    const event = Object.assign(new Event(type, { cancelable: true }), start, args);
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  return { cancel, send, end, moves, hide: () => { active = false; } };
}

test("a probe drag follows only its pointer and can move back to its starting point", () => {
  const m = gesture();
  m.send("pointermove");
  m.send("pointermove", { pointerId: 18, clientX: 234 });
  m.send("pointermove", { clientX: 172 });
  m.send("pointercancel", { pointerId: 18 });
  m.send("pointerup", { pointerId: 18 });
  assert.deepEqual(m.end, []);
  m.send("pointermove");
  m.send("pointerup");
  m.send("pointermove", { clientX: 195 });
  m.send("pointerup");
  m.cancel();
  assert.deepEqual(m.moves, [172, 140]);
  assert.deepEqual(m.end, [true]);
});

test("right release with left held cancels before a browser sends the final pointerup", () => {
  const m = gesture();
  m.send("pointermove", { clientX: 192 });
  assert.equal(m.send("contextmenu"), true);
  m.send("mouseup", { button: 2, buttons: 1 });
  assert.deepEqual(m.end, [false]);
  m.send("pointerup");
  assert.equal(m.send("contextmenu"), false);
  assert.deepEqual(m.end, [false]);
});

test("a canceled, hidden or interrupted map cannot commit an old drag on release", () => {
  for (const reason of ["close", "blur", "hidden", "pointercancel", "escape", "other button"]) {
    const m = gesture();
    m.send("pointermove", { clientX: 192 });
    if (reason === "close") m.cancel();
    else if (reason === "hidden") m.hide();
    else if (reason === "escape") assert.equal(m.send("keydown", { key: "Escape" }), true);
    else if (reason === "other button") m.send("pointerup", { button: 2 });
    else m.send(reason);
    m.send("pointerup");
    m.send("pointermove", { clientX: 45 });
    assert.deepEqual(m.end, [false], reason);
    assert.deepEqual(m.moves, [192], reason);
  }
});

test("a camera drag still ends on its own button", () => {
  const m = gesture(2);
  m.send("pointermove", { clientX: 193 });
  m.send("pointerup");
  assert.deepEqual(m.end, [true]);
  assert.deepEqual(m.moves, [193]);
});
