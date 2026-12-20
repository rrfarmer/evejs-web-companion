import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./svelteSsrHook.ts", import.meta.url);

const { render } = await import("svelte/server");
const { createClientStore } = await import("../store/clientStore.ts");
const { default: PlayCharacterSelect } = await import("./PlayCharacterSelect.svelte");

const row = (over: Record<string, unknown>): unknown => ({
  characterID: 90000001, characterName: "Test Pilot", corporationID: 1000009, allianceID: null, stationID: 60000001, solarSystemID: 30000001,
  balance: 1234567.5, skillPoints: 5000000, shipTypeID: 626, unreadMailCount: 0, logoffDate: 1n, skillTypeID: null, toLevel: null,
  trainingStartTime: null, trainingEndTime: null, queueEndTime: null, trainedSP: null, finishSP: null, finishedSkills: 0, balanceChange: 0, ...over,
});

function show(characters: readonly unknown[], over: Record<string, unknown> = {}): string {
  const store = createClientStore();
  store.apply({ type: "character/list", characters: characters as never });
  store.apply({ type: "names/resolved", entries: { "station:60000001": "Test IV - Test Plant", "system:30000001": "Test", "type:626": "Vexor", "type:3300": "Gunnery" } } as never);
  store.apply({ type: "names/system-security", security: { 30000001: 0.45 } } as never);
  const flow = { ownerLogos: { subscribe: (tell: (value: null) => void) => { tell(null); return () => {}; }, get: () => null } };
  return render(PlayCharacterSelect as never, { props: {
    store, flow, creationState: { slots: 3, freeSlots: 3 - characters.length, pendingName: null, recoveredCharacterID: null, characters: [] },
    enteringID: null, createdID: null, busy: false, error: "", onEnter: () => {}, onCreate: () => {}, onSignOut: () => {}, ...over,
  } } as never).body;
}

test("each character has a slot named after it, the one last on first, and the free slots add one", () => {
  const body = show([row({}), row({ characterID: 90000002, characterName: "Second Pilot", logoffDate: 5n })]);
  assert.ok(body.indexOf('aria-label="Second Pilot"') < body.indexOf('aria-label="Test Pilot"'));
  assert.equal(body.match(/aria-label="Add Character"/g)?.length, 1);
});

test("a slot says what the character has, flies and where it is", () => {
  const body = show([row({ unreadMailCount: 4 })]);
  for (const said of [/No skill in training/, /5,000,000/, /1,234,568 ISK/, /4 unread mails/, /Vexor/, /&gt;>> Test IV - Test Plant &lt;&lt;&lt;|>>> Test IV - Test Plant &lt;&lt;&lt;/, />0\.5</]) {
    assert.match(body, said);
  }
});

test("a character in space is undocked, one training says so, and skills finished while away stand in for the points", () => {
  const far = 999_999_999_999_999_999n;
  const body = show([row({ stationID: null, skillTypeID: 3300, toLevel: 5, trainingStartTime: 1n, trainingEndTime: far, queueEndTime: far, finishedSkills: 2 })]);
  assert.match(body, /undocked/);
  assert.match(body, /Gunnery V/);
  assert.match(body, /2 skills completed/);
  assert.doesNotMatch(body, /No skill in training/);
});

test("while a character is being entered as, nothing else can be pressed; an error is an alert; with nothing to redeem there is no bar", () => {
  const body = show([row({})], { enteringID: 90000001 });
  assert.match(body, /Entering\.\.\./);
  assert.equal(body.match(/<button/g)?.length, body.match(/<button[^>]*disabled/g)?.length);
  assert.doesNotMatch(body, /Redeem Items/);
  assert.match(show([], { error: "That character is in use." }), /role="alert"[^>]*>That character is in use\./);
});
