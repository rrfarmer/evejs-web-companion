import assert from "node:assert/strict";
import { test } from "node:test";
import { dockedPlaceText, emptySlots, gameTime, pictureBounds, slotsInOrder, slotTraining } from "./characterSlot.ts";
import type { CharacterSummary } from "../store/types.ts";

const HOUR = 36_000_000_000n;
const NOW = gameTime(Date.UTC(2026, 0, 1));
const row = (over: Partial<CharacterSummary> = {}): CharacterSummary => ({
  characterID: 90000001, logoffDate: null, skillTypeID: 3300, toLevel: 2,
  trainingStartTime: NOW - HOUR, trainingEndTime: NOW + HOUR, queueEndTime: NOW + HOUR, trainedSP: 250, finishSP: 1415, ...over,
} as CharacterSummary);

test("the game's clock counts 100 ns ticks from 1601", () => {
  assert.equal(gameTime(0), 116444736000000000n);
  assert.equal(gameTime(1), 116444736000010000n);
});

test("the character last on stands first, and one never on last", () => {
  const order = slotsInOrder([row({ characterID: 1, logoffDate: 5n }), row({ characterID: 2 }), row({ characterID: 3, logoffDate: 9n })]);
  assert.deepEqual(order.map((each) => each.characterID), [3, 1, 2]);
});

test("a skill half way through its time is half of the level's points on, over the points the level ends at", () => {
  // Rank 1, level 1 to 2: 250 points to 1415.
  const training = slotTraining(row(), 1, NOW);
  assert.ok(training);
  assert.equal(training.progress, (0.5 * (1415 - 250)) / 1415);
  assert.equal(training.timeLeft, HOUR);
  assert.equal(training.queueTimeLeft, null, "the queue ends with this skill");
});

test("more in the queue than this skill is told by what is left of the queue", () => {
  assert.equal(slotTraining(row({ queueEndTime: NOW + 5n * HOUR }), 1, NOW)?.queueTimeLeft, 5n * HOUR);
});

test("a skill past its end is full to the client's sum, with no time left; with no rank known it shows no progress", () => {
  const done = slotTraining(row({ trainingStartTime: NOW - 3n * HOUR, trainingEndTime: NOW - HOUR }), 1, NOW);
  assert.equal(done?.progress, (1415 - 250) / 1415);
  assert.equal(done?.timeLeft, 0n);
  assert.equal(slotTraining(row(), null, NOW)?.progress, 0);
  assert.equal(slotTraining(row({ toLevel: 9 }), null, NOW)?.level, 5);
});

test("with no skill in training there is nothing to show", () => {
  assert.equal(slotTraining(row({ skillTypeID: null }), 1, NOW), null);
  assert.equal(slotTraining(row({ trainingEndTime: null }), 1, NOW), null);
});

test("a station is written by its planet and moon, and its name without them", () => {
  const place = { celestialIndex: 6, orbitIndex: 2 };
  assert.equal(dockedPlaceText("Yulai VI - Moon 2 - DED Testing Facilities", "Yulai", place), "[VI - 2] DED Testing Facilities");
  assert.equal(dockedPlaceText("Amamake IV - Republic Fleet Assembly Plant", "Amamake", { celestialIndex: 4, orbitIndex: null }), "[IV] Republic Fleet Assembly Plant");
  assert.equal(dockedPlaceText("Some Structure", "Yulai", null), "Some Structure");
  assert.equal(dockedPlaceText("Not Named So", "Yulai", place), "[VI - 2] Not Named So");
});

test("the empty slots are the account's free ones, and one for an account with nobody while that is not known", () => {
  assert.equal(emptySlots(1, 2), 2);
  assert.equal(emptySlots(3, 0), 0);
  assert.equal(emptySlots(2, null), 0);
  assert.equal(emptySlots(0, null), 1);
});

test("a silhouette's bounds leave out what is plain black or clear", () => {
  const pixels: number[] = new Array(4 * 4 * 4).fill(0).map((_, index) => (index % 4 === 3 ? 255 : 0));
  const paint = (x: number, y: number, alpha: 0 | 255 = 255): void => { pixels.splice((y * 4 + x) * 4, 4, 9, 9, 9, alpha); };
  assert.deepEqual(pictureBounds(pixels, 4, 4), { left: 0, top: 0, width: 4, height: 4 });
  paint(1, 1);
  paint(2, 3);
  paint(3, 0, 0);
  assert.deepEqual(pictureBounds(pixels, 4, 4), { left: 1, top: 1, width: 2, height: 3 });
});
