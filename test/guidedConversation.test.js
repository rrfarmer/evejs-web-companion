"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { readGuidedConversation, conversationVoices } = require("../src/clientData/guidedConversation");

test("installed dialogue keeps ordered lines, joins each speaker and reads only referenced highlights", async () => {
  const tables = {
    conversations: { 91: { lines: [
      { text: 12, agentID: 5, sound: 401, lineHints: [{ text: 43 }, {}], uiHighlights: [101, 101, 999] },
      { text: 13, agentID: 5, uiHighlights: [102] },
      { text: 14, agentID: 7, sound: 403, uiHighlights: [] },
    ] } },
    conversationAgents: { 5: { name: 99, imagePath: "res:/ui/avatar.png" }, 7: { name: 98, imagePath: "https://example.invalid/x" } },
    uiHighlights: {
      101: { title: 21, message: 22, uiElementName: "unique_UI_hudCenter", additionalEffects: ["blinkShieldGauge"] },
      102: { message: 23, uiElementName: "unique_UI_hudCenter", additionalEffects: ["blinkArmorGauge"], secondsTilFadeout: 3 },
    },
    soundIDs: { 401: { wwiseEvent: "voc_line_1_play" }, 403: { wwiseEvent: "other_stop" } },
  };
  const reads = {};
  const data = { async rows(name, keys) { reads[name] = keys; return tables[name]; } };
  const lines = await readGuidedConversation(data, 91);
  assert.deepEqual(reads, { conversations: [91], conversationAgents: [5, 7], soundIDs: [401, 403], uiHighlights: [101, 999, 102] });
  assert.deepEqual(lines[0], {
    speakerID: 99, portrait: "res:/ui/avatar.png", textID: 12, sound: "voc_line_1_play", hints: [43],
    highlights: [{ element: "unique_UI_hudCenter", messageID: 22, titleID: 21, seconds: null, effects: ["blinkShieldGauge"] }],
  });
  assert.equal(lines[1].highlights[0].seconds, 3);
  assert.deepEqual(lines[1].highlights[0].effects, ["blinkArmorGauge"]);
  assert.deepEqual(lines[2], { speakerID: 98, portrait: null, textID: 14, sound: null, hints: [], highlights: [] });
});

test("only referenced dialogue Play events reach the local voice index, including numbered takes", async () => {
  const conversations = { 7: { lines: [1, 2, 3, 3, 4, 5, 9].map(sound => ({ sound, text: 12 })) }, 8: {} };
  const soundIDs = {
    1: { wwiseEvent: "voc_normal_play" }, 2: { wwiseEvent: "voc_normal_stop" },
    3: { wwiseEvent: "voc_variant_play_01" }, 4: { wwiseEvent: "msg_alarm_play" },
    5: { wwiseEvent: "voc_invalid_play_stop" }, 6: { wwiseEvent: "voc_unreferenced_play" },
  };
  assert.deepEqual([...conversationVoices(conversations, soundIDs)], ["voc_normal_play", "voc_variant_play_01"]);
  const tables = { conversations, soundIDs };
  const lines = await readGuidedConversation({ async rows(key) { return tables[key]; } }, 7);
  assert.equal(lines[2].sound, "voc_variant_play_01");
  assert.equal(lines[3].sound, "voc_variant_play_01");
  assert.equal(lines[4].sound, null);
  assert.equal(conversationVoices(null, soundIDs).size, 0);
  assert.equal(conversationVoices(conversations, null).size, 0);
});

test("absent media or unknown conversation records neither invent a highlight nor discard a text line", async () => {
  const data = { async rows(table) {
    if (table === "conversations") return { 1: { lines: [{ text: 12, agentID: 5, uiHighlights: [20], sound: 201 }] } };
    throw new Error("missing local data");
  } };
  assert.equal(await readGuidedConversation(data, 0), null);
  assert.equal(await readGuidedConversation(data, 2), null);
  assert.deepEqual(await readGuidedConversation(data, 1), [
    { speakerID: null, portrait: null, textID: 12, sound: null, hints: [], highlights: [] },
  ]);
});
