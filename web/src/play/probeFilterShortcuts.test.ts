import { strict as assert } from "node:assert";
import { test } from "node:test";
import { probeFilterShortcut } from "./probeFilterShortcuts.ts";

const key = (code: string) => ({ code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, defaultPrevented: false });
const filter = { showingAnomalies: true, active: [-2, -5, 10] };

test("the six probe shortcuts invert exactly one visible standard choice", () => {
  const toggle = (digit: number) => probeFilterShortcut(key("Digit" + digit), false, filter);
  assert.deepEqual(toggle(1), { id: null, enabled: false });
  assert.deepEqual(toggle(2), { id: -1, enabled: true });
  assert.deepEqual(toggle(3), { id: -2, enabled: false });
  assert.deepEqual(toggle(4), { id: -3, enabled: true });
  assert.deepEqual(toggle(5), { id: -4, enabled: true });
  assert.deepEqual(toggle(6), { id: -5, enabled: false });
  assert.equal(toggle(7), null);
  assert.equal(toggle(8), null);
  assert.deepEqual(probeFilterShortcut(key("Digit1"), false, { ...filter, showingAnomalies: false }), { id: null, enabled: true });
});

test("editing, modified digits, keypad and consumed events leave the filter alone", () => {
  const digit = key("Digit1");
  assert.equal(probeFilterShortcut(digit, true, filter), null);
  for (const event of [key("Numpad3"), { ...digit, shiftKey: true }, { ...digit, defaultPrevented: true }])
    assert.equal(probeFilterShortcut(event, false, filter), null);
});
