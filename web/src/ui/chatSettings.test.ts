// The chat's settings (chatSettings.ts): what each is until it is set, whose it is, and the words that hide a message.

import test from "node:test";
import assert from "node:assert/strict";
import { chatChannelView, hiddenMessagePattern, hiddenWordsOf, hidesMessages, hidesPerChannel, setChatChannelView, setHiddenWords } from "./chatSettings.ts";

const kept = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
  getItem: (key: string) => kept.get(key) ?? null,
  setItem: (key: string, value: string) => void kept.set(key, value),
  removeItem: (key: string) => void kept.delete(key),
} });
test.beforeEach(() => kept.clear());

test("a channel starts as the client's: small portraits, 13 px, the member list shown", () => {
  const view = chatChannelView(1, "local");
  assert.deepEqual([view.mode, view.fontSize, view.memberList, view.compactMembers, view.timestamps, view.autoCollapse, view.collapseLines],
    [1, 13, true, false, false, false, 5]);
});

test("portraits and font size are the channel's, the timestamp every channel's, and all of them the account's", () => {
  setChatChannelView(1, "local", { mode: 2, fontSize: 15, timestamps: true });
  assert.equal(chatChannelView(1, "local").mode, 2);
  assert.equal(chatChannelView(1, "corp").mode, 1);
  assert.equal(chatChannelView(1, "corp").fontSize, 13);
  assert.equal(chatChannelView(1, "corp").timestamps, true);
  assert.equal(chatChannelView(2, "local").timestamps, false);
});

test("one font size for every channel: the one it was switched on with, then any chosen, and off again each its own", () => {
  setChatChannelView(1, "local", { fontSize: 15 });
  setChatChannelView(1, "local", { fontSizeForAll: true });
  assert.equal(chatChannelView(1, "corp").fontSize, 15);
  setChatChannelView(1, "corp", { fontSize: 20 });
  assert.equal(chatChannelView(1, "local").fontSize, 20);
  setChatChannelView(1, "corp", { fontSizeForAll: false });
  assert.deepEqual([chatChannelView(1, "local").fontSize, chatChannelView(1, "corp").fontSize], [15, 13]);
});

test("a hidden word hides by its channel's kind, or by the channel's own list where it has one", () => {
  assert.equal(hiddenMessagePattern(1, "local", "local_30000142"), null);
  setHiddenWords(1, "local", hiddenWordsOf("ISK, <b>double</b> ,, a.b"));
  const pattern = hiddenMessagePattern(1, "local", "local_30000142");
  assert.equal(pattern?.test("free isk here"), true);
  assert.equal(pattern?.test("aXb"), false, "a word is no expression");
  setHiddenWords(1, "local_30000142", []);
  assert.equal(hiddenMessagePattern(1, "local", "local_30000142"), null, "an empty list of its own hides nothing");
  assert.notEqual(hiddenMessagePattern(1, "local", "local_30000144"), null);
  setHiddenWords(1, "local_30000142", null);
  assert.notEqual(hiddenMessagePattern(1, "local", "local_30000142"), null);
});

test("no filter for private and fleet channels, a list of its own only for local, system and player ones", () => {
  assert.deepEqual(["private", "fleet", "corp", "local"].map(hidesMessages), [false, false, true, true]);
  assert.deepEqual(["corp", "local", "player"].map((kind) => hidesPerChannel(kind, `${kind}_1`)), [false, true, true]);
});
