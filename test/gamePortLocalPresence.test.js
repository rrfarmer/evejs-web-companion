"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { createXmppChatSession } = require("../src/evejsXmppChat");

const AMARR = 30002187;
const RUCHY = 30002249;

function connected(t) {
  const updates = [], requests = [];
  const chat = createXmppChatSession({
    characterID: 7,
    login: { channels: async () => { requests.push("resync"); return []; } },
    onLocalChange: value => updates.push(value),
  });
  t.after(() => { chat.socket = null; chat.close(); });
  const move = (from, to) => chat.onSessionChanged({ solarsystemid2: [from, to] });
  const presence = (system, id, left = false) =>
    chat.onPresence(`<presence from='local_${system}@conference.localhost/${id}'${left ? " type='unavailable'" : ""}/>`);
  move(null, AMARR);
  chat.ready = true;
  chat.socket = { destroyed: false };
  chat.write = () => {};
  presence(AMARR, 7);
  presence(AMARR, 8);
  chat.keepLine(`local_${AMARR}`, { characterID: 8, message: "previous room" });
  return { chat, move, presence, requests, updates };
}

test("a HUD Local read during travel clears the old room until the destination arrives", async t => {
  const { chat, move, presence, requests, updates } = connected(t);
  move(AMARR, RUCHY);
  presence(AMARR, 8);
  const reading = await chat.read("local", { solarSystemID: RUCHY });
  assert.equal(reading.solarSystemID, RUCHY);
  assert.equal(reading.loaded, false);
  assert.equal(reading.roomName, null);
  assert.deepEqual(reading.roster, []);
  assert.deepEqual(reading.messages, []);
  assert.deepEqual(requests, []);
  await assert.rejects(chat.prepare("local", "line"), { code: "CHAT_NO_CHANNEL" });
  await assert.rejects(chat.read("corp"), { code: "CHAT_NO_CHANNEL" });
  await assert.rejects(chat.read("local", { assertCurrent() { throw Error("old pilot"); } }), /old pilot/);
  presence(RUCHY, 7);
  await Promise.resolve();
  assert.deepEqual(updates.at(-1).roster.map(r => r.characterID), [7]);
  assert.equal((await chat.read("local")).roomName, `local_${RUCHY}`);
  assert.deepEqual(requests, []);
});

test("a repeat visit takes the server's early roster and self presence together only after the game session moves", async t => {
  const { chat, move, presence, updates, requests } = connected(t);
  move(AMARR, RUCHY);
  presence(RUCHY, 7);
  presence(AMARR, 9);
  presence(AMARR, 10);
  presence(AMARR, 10, true);
  presence(AMARR, 7);
  await Promise.resolve();
  assert.equal(updates.at(-1).solarSystemID, RUCHY);
  assert.deepEqual(updates.at(-1).roster.map(r => r.characterID), [7]);
  move(RUCHY, AMARR);
  await Promise.resolve();
  const back = updates.at(-1);
  assert.equal(back.roomName, `local_${AMARR}`);
  assert.deepEqual(back.roster.map(r => r.characterID).sort(), [7, 9]);
  assert.deepEqual(back.messages, []);
  assert.deepEqual(requests, []);
});

test("the game session can move between the other pilots' presence and the pilot's own", async t => {
  const { chat, move, presence } = connected(t);
  presence(RUCHY, 12);
  move(AMARR, RUCHY);
  presence(RUCHY, 7);
  const local = await chat.read("local");
  assert.deepEqual(local.roster.map(r => r.characterID).sort((a, b) => a - b), [7, 12]);
});

test("Local still reports an absent room outside a move and a lost transport during one", async t => {
  const { chat, move, requests } = connected(t);
  chat.leaveRoom(chat.rooms.get("local"), false);
  await assert.rejects(chat.read("local"), { code: "CHAT_NO_CHANNEL" });
  assert.deepEqual(requests, ["resync"]);
  move(AMARR, RUCHY);
  chat.socket.destroyed = true;
  await assert.rejects(chat.read("local"), { code: "CHAT_TRANSPORT_UNAVAILABLE" });
});

test("after five seconds Local asks the server once and reports a missing room", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
  const { chat, move, requests } = connected(t);
  move(AMARR, RUCHY);
  t.mock.timers.tick(4999);
  assert.equal((await chat.read("local")).loaded, false);
  assert.deepEqual(requests, []);
  t.mock.timers.tick(1);
  await assert.rejects(chat.read("local"), { code: "CHAT_NO_CHANNEL" });
  assert.deepEqual(requests, ["resync"]);
});

test("only fresh Local presence on this connection can populate a return trip", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
  const { chat, move, presence } = connected(t);
  presence(RUCHY, 9);
  presence(RUCHY, 7);
  t.mock.timers.tick(5001);
  move(AMARR, RUCHY);
  assert.equal((await chat.read("local")).loaded, false);
  presence(RUCHY, 7);
  assert.deepEqual((await chat.read("local")).roster.map(r => r.characterID), [7]);
  presence(AMARR, 8);
  presence(AMARR, 7);
  chat.socket = null;
  chat.teardownSocket();
  chat.ready = true;
  chat.socket = { destroyed: false };
  move(RUCHY, AMARR);
  assert.equal((await chat.read("local")).loaded, false);
});
