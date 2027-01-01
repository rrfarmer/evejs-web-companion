import test from "node:test";
import assert from "node:assert/strict";
import type { EventSourceLike } from "./api.ts";
import { createAppFlow } from "./flow.ts";
import { conversationLines, createGuidance } from "./guidedConversation.ts";
import { createClientStore } from "../store/clientStore.ts";

const dial = "unique_UI_hudCenter";
const lines = [
  { speakerID: 97, textID: 301, portrait: "res:/ui/a.png", sound: "voc_1_play", hints: [91],
    highlights: [{ element: dial, messageID: 401, effects: ["blinkShieldGauge"] }] },
  { speakerID: 97, textID: 302, highlights: [{ element: dial, messageID: 402, effects: ["blinkArmorGauge"] }] },
  { speakerID: 97, textID: 303, highlights: [] },
];

test("dialogue accepts local data, never a URL or a synthesized gauge effect", () => {
  const read = conversationLines([null, {}, { textID: 1, portrait: "https://example.invalid/image.png", sound: "alert_stop",
    hints: [0, 6, "1"], highlights: [null, { element: dial, effects: [0, false], seconds: -4 }] }]);
  assert.deepEqual(read, [{ textID: 1, speakerID: null, portrait: null, sound: null, hints: [6],
    highlights: [{ element: dial, effects: [], titleID: null, messageID: null, seconds: null }] }]);
  assert.deepEqual(conversationLines(null), []);
});

test("numbered takes stay intact and non-voice events cannot be played as dialogue", () => {
  const rows = conversationLines(["voc_test_play_01", "voc_test_stop", "msg_alarm_play", "voc_test_play_url"]
    .map(sound => ({ textID: 1, sound })));
  assert.deepEqual(rows.map(row => row.sound), ["voc_test_play_01", null, null, null]);
});

test("a dialogue owns the current highlight, voice completion cannot skip the next line or reopen a closed one", async () => {
  const words = new Set<string>();
  const { start, controls } = createGuidance(async () => lines, () => 14, keys => keys.forEach(k => words.add(k)));
  await start(700, 1);
  const first = controls.active.get()!;
  assert.equal(first.showContinue, true);
  assert.deepEqual(first.lines[first.index]!.highlights[0]?.effects, ["blinkShieldGauge"]);
  assert.deepEqual([...words].filter(w => w.startsWith("#")), ["#97", "#301", "#91", "#401", "#302", "#402", "#303"]);
  controls.move(first, -1);
  assert.equal(controls.active.get(), first);
  controls.move(first, 1);
  const second = controls.active.get()!;
  assert.deepEqual(second.lines[second.index]!.highlights[0]?.effects, ["blinkArmorGauge"]);
  controls.move(first, 1);
  assert.equal(controls.active.get(), second);
  controls.move(second, 1);
  const third = controls.active.get()!;
  assert.deepEqual(third.lines[third.index]!.highlights, []);
  controls.move(third, 1);
  assert.equal(controls.active.get(), third);
  controls.move(third, -1);
  assert.equal(controls.active.get()?.index, 1);
  controls.close();
  controls.move(first, 1);
  assert.equal(controls.active.get(), null);
});

test("duplicate opens, late data after closing, a newer dialogue or a different pilot cannot take over the HUD", async () => {
  let pilot = 14;
  const reads: ((result: unknown) => void)[] = [];
  const { start, controls } = createGuidance(() => new Promise(resolve => { reads.push(resolve); }), () => pilot, () => {});
  const first = start(4, true);
  await start(4, true);
  const second = start(5, false);
  assert.equal(reads.length, 2);
  reads[1]!(lines);
  await second;
  reads[0]!(lines);
  await first;
  assert.equal(controls.active.get()?.id, 5);
  assert.equal(controls.active.get()?.showContinue, false);
  const third = start(6, true);
  controls.close();
  reads[2]!(lines);
  await third;
  assert.equal(controls.active.get(), null);
  const fourth = start(7, false);
  pilot++;
  reads[3]!(lines);
  await fourth;
  assert.equal(controls.active.get(), null);
});

test("OnStartConversation arrives through the game-port stream and looks up installed data without a remote call", async () => {
  const source: EventSourceLike = { onmessage: null, onopen: null, onerror: null, close() {} };
  const requests: string[] = [];
  const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200 });
  const fetch: typeof globalThis.fetch = async (input) => {
    const url = String(input).split("?")[0]!;
    requests.push(url);
    if (url === "/api/bridge/select") return json({
      ok: true, character: { characterID: 140000005, characterName: "Pilot", stationID: null,
        structureID: null, solarSystemID: 30002187, corporationID: 98000001 }, station: null, notifications: [],
    });
    if (url === "/api/client-data/conversations/45") return json({ ok: true, lines });
    if (url === "/api/words") return json({ ok: true, templates: {} });
    throw new Error("unexpected read " + url);
  };
  const flow = createAppFlow(createClientStore(), { fetch, gamePortStreamOnly: true, eventSource: () => source });
  await flow.selectCharacter(140000005);
  requests.length = 0;
  const send = (sequence: number, args: unknown[]) => source.onmessage!({ data: JSON.stringify({
    source: "game-port", apiVersion: 1, type: "event", cursor: { epoch: "guidance", sequence },
    event: { kind: "notification", notification: { kind: "client", service: null, method: "OnStartConversation", args, kwargs: null } },
  }) });
  send(1, [45]);
  send(2, [-1, true]);
  send(3, [45, "true"]);
  assert.equal(flow.guidance.active.get(), null);
  send(4, [{ type: "long", value: "45" }, true]);
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(flow.guidance.active.get()?.lines.length, 3);
  assert.equal(flow.guidance.active.get()?.showContinue, true);
  flow.guidance.close();
  send(4, [45, true]);
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(flow.guidance.active.get(), null);
  assert.deepEqual(requests.filter(url => url.includes("/conversations/")), ["/api/client-data/conversations/45"]);
  assert.ok(!requests.includes("/api/bridge/call"));
});
