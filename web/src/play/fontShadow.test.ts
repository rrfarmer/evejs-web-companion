import test from "node:test";
import assert from "node:assert/strict";
import { fontShadowPreferences } from "./fontShadow.ts";

test("text shadows start on and follow the selected pilot across reloads", () => {
  const saved = new Map<string, string>();
  const storage = () => ({
    getItem: (name: string) => saved.get(name) ?? null,
    setItem: (name: string, value: string) => { saved.set(name, value); },
  });
  const first = fontShadowPreferences(storage);
  assert.equal(first.read(1), true);
  first.set(null, false);
  assert.equal(saved.size, 0);
  first.set(1, false);
  assert.equal(saved.get("companion.char.1.global_font_shadow_enabled"), "0");
  const next = fontShadowPreferences(storage);
  assert.equal(next.read(1), false);
  assert.equal(next.read(2), true);
  next.set(1, true);
  assert.equal(first.read(1), true);
});

test("blocked storage keeps a temporary preference for that character only", () => {
  const prefs = fontShadowPreferences(() => { throw Error("blocked"); });
  assert.equal(prefs.read(42), true);
  prefs.set(42, false);
  assert.equal(prefs.read(42), false);
  assert.equal(prefs.read(43), true);
  assert.equal(prefs.read(null), true);
});
