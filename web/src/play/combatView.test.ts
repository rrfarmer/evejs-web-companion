import test from "node:test";
import assert from "node:assert/strict";
import { hideCombatViewWindows } from "./combatView.ts";

function panel(inert = false) {
  const attributes = new Set<string>();
  const element = {
    inert, setAttribute: (name: string) => attributes.add(name),
    removeAttribute: (name: string) => attributes.delete(name),
  } as unknown as HTMLElement;
  return { element, hidden: () => attributes.has("data-combat-view-hidden") };
}

test("Combat View only hides existing windows and returns their individual input states", () => {
  const cargo = panel(), minimized = panel(true), scanner = panel();
  const windows = [cargo.element, minimized.element, cargo.element];
  const restore = hideCombatViewWindows(windows);
  windows.push(scanner.element);
  assert.ok(cargo.hidden() && minimized.hidden());
  assert.ok(cargo.element.inert && minimized.element.inert);
  assert.equal(scanner.hidden(), false);
  assert.equal(scanner.element.inert, false);
  restore();
  assert.equal(cargo.hidden() || minimized.hidden(), false);
  assert.equal(cargo.element.inert, false);
  assert.equal(minimized.element.inert, true);
  cargo.element.inert = true;
  restore();
  assert.equal(cargo.element.inert, true);
});
