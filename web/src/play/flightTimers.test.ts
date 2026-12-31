import assert from "node:assert/strict";
import test from "node:test";
import { flightTimers } from "./flightTimers.ts";
import { protectionNoticed } from "./protectionTimers.ts";

const start = 1_798_734_510_916;
const deadline = start + 60000;
const expiry = String(116444736000000000n + BigInt(deadline) * 10000n);
const shipID = 1990002583;
const sources = {
  shipID,
  reading: { clockOffsetMs: 1200, states: {
    timers: [102, 202, 402, 304, 502].map(state => ({ state, expiry })),
    engagements: [{ characterID: 124, expiry }], safetyLevel: 2,
    criminals: { members: [] }, suspects: { members: [] },
  } },
  protection: protectionNoticed({}, { method: "OnJumpCloakUpdated", args: [shipID, expiry, 600000000] }),
  jumps: { activationMs: deadline, fatigueMs: deadline, updatedMs: start },
  boosters: [{ typeID: 9912, slot: 2, durationMs: 60000, expiryMs: deadline, sideEffectIDs: [] }],
};

test("combat and gate protection follow the grid while engagement, booster and jump fatigue follow server wall time", () => {
  const { views, engagement, booster } = flightTimers(sources, start + 30000, start + 3000);
  assert.deepEqual(views.map(v => [v.kind, v.remainingMs]), [
    ["weapons", 57000], ["pvp", 57000], ["npc", 57000], ["criminal", 57000], ["disapproval", 57000],
    ["engagement", 28800], ["booster", 28800], ["jumpFatigue", 28800], ["jumpActivation", 28800], ["jumpcloak", 57000],
  ]);
  assert.equal(views.find(v => v.kind === "criminal")?.word, "Suspect");
  assert.equal(engagement?.rows[0]?.remainingMs, 28800);
  assert.equal(booster?.rows[0]?.remainingMs, 28800);
  assert.ok(views.every(v => v.endMs === deadline));
});

test("a paused grid holds its own dials without renewing them after the wall timers expire", () => {
  const { views, engagement, booster } = flightTimers(sources, start + 72000, start + 3000);
  assert.deepEqual(views.map(v => v.kind), ["weapons", "pvp", "npc", "criminal", "disapproval", "jumpcloak"]);
  assert.ok(views.every(v => v.remainingMs === 57000 && v.endMs === deadline));
  assert.equal(engagement, null);
  assert.equal(booster, null);
  assert.deepEqual(flightTimers(sources, start + 80000, deadline).views, []);
});

test("before the first grid sample all dials use the server offset and an active weapons timer has no expiry", () => {
  const { views } = flightTimers(sources, start);
  assert.equal(views.length, 10);
  assert.ok(views.every(v => v.remainingMs === 58800));
  const reading = { ...sources.reading, states: { ...sources.reading.states, timers: [{ state: 101, expiry: null }] } };
  const [weapons] = flightTimers({ ...sources, reading }, deadline).views;
  assert.equal(weapons?.kind, "weapons");
  assert.equal(weapons?.remainingMs, null);
  assert.equal(weapons?.endMs, null);
});
