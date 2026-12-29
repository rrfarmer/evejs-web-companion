import assert from "node:assert/strict";
import test from "node:test";
import { importPreferences, importTabSession } from "./importPreferences.ts";

function memory(initial: Record<string, string>) {
  const data = new Map(Object.entries(initial));
  return {
    data, get length() { return data.size; },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, value: string) => { data.set(k, value); },
    removeItem: (k: string) => { data.delete(k); },
  };
}

test("old layout, shortcut, overview and pilot settings move before use without touching unrelated data", () => {
  const pairs = [
    ["evejs-play-window:inventory", "companion-play-window:inventory"],
    ["evejs-play-customCmds", "companion-play-customCmds"],
    ["evejs.play.neocomButtons", "companion.play.neocomButtons"],
    ["evejs.char.91.modules", "companion.char.91.modules"],
    ["evejs-web:overview-tabs:v1", "companion:overview-tabs:v1"],
    ["evejs-web-user-ui:autopilot_stop_at_each_waypoint", "companion-user-ui:autopilot_stop_at_each_waypoint"],
    ["evejs-web-hangar-prefs:v1", "companion-hangar-prefs:v1"],
    ["evejs.autopilot.settings.91", "companion.autopilot.settings.91"],
  ] as const;
  const other = { "evejs_web_poc_session": "never-move", "evejs.userExtra.10": "other",
    "evejs-web-plugin-settings:a": "other", "evejs.piHaul": "other", theme: "night" };
  const store = memory({ ...other, ...Object.fromEntries(pairs.map(([old]) => [old, "value-" + old])) });
  importPreferences(store);
  for (const [before, after] of pairs) {
    assert.equal(store.getItem(before), null);
    assert.equal(store.getItem(after), "value-" + before);
  }
  for (const [k, v] of Object.entries(other)) assert.equal(store.getItem(k), v);
});

test("a full store can retry, current settings win, and resets remain effective", () => {
  const store = memory({ "evejs-play-customCmds": "old", "companion-play-customCmds": "new", "evejs.play.gfxSettings": "low" });
  const write = store.setItem;
  store.setItem = () => { throw Error("quota"); };
  assert.throws(() => importPreferences(store), /quota/);
  assert.equal(store.getItem("evejs.play.gfxSettings"), "low");
  store.setItem = write;
  importPreferences(store);
  assert.equal(store.getItem("companion.play.gfxSettings"), "low");
  assert.equal(store.getItem("companion-play-customCmds"), "new");
  store.removeItem("companion-play-customCmds");
  importPreferences(store);
  assert.equal(store.getItem("companion-play-customCmds"), null);
});

test("tab credentials remain isolated, and an old token cannot return after logout", () => {
  const a = memory({ evejs_web_poc_session: "a", evejs_web_poc_account_tokens: "tokens" });
  const b = memory({ evejs_web_poc_session: "stale", companion_session: "b" });
  importTabSession(a);
  importTabSession(b);
  assert.deepEqual(Object.fromEntries(a.data), { companion_session: "a", companion_account_tokens: "tokens" });
  assert.deepEqual(Object.fromEntries(b.data), { companion_session: "b" });
  b.removeItem("companion_session");
  importTabSession(b);
  assert.equal(b.getItem("companion_session"), null);
});
