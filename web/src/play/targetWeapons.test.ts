import assert from "node:assert/strict";
import test from "node:test";
import { buffSlotOf, jamNoticed, jamRemaining, jammersWithout, NO_BUFFS, slotJamTimer } from "../bridge/buffBar.ts";
import { targetWeapons } from "./targetWeapons.ts";

const sim = 1_700_000_000_000;
const notice = {
  sourceID: 11, moduleID: 41, targetID: 21, jammingType: "electronic",
  active: true, receivedAtMs: 1000, startSimMs: sim, durationMs: 20_000,
};
const ecm = { itemID: 41, typeID: 1957, groupID: 201, active: true, targetID: 21 };
const gun = { itemID: 42, typeID: 561, groupID: 74, active: true, targetID: 21 };
const label = (seconds: number) => `${seconds} s`;
const success = jamNoticed(NO_BUFFS, notice, 11, sim + 3000);
const slot = buffSlotOf("electronic")!;

test("an ECM attempt stays dim until paid success while unrelated weapons remain bright", () => {
  assert.deepEqual(targetWeapons([ecm, gun], [], 11, 21, 1000, sim, label), [
    { itemID: 41, typeID: 1957, ecm: { fraction: 0, hint: "" } }, { itemID: 42, typeID: 561 },
  ]);
  assert.equal(success.jamTimers.size, 0);
  assert.deepEqual(targetWeapons([ecm], success.activeJams, 11, 21, 1000, sim + 3000, label)[0]?.ecm,
    { fraction: 0.85, hint: "17 s" });
});

test("confirmation can precede activation and the cycle follows simulation time at half speed", () => {
  const pending = [{ ...ecm, active: false, targetID: null }];
  const icons = (offset: number) => targetWeapons(pending, success.activeJams, 11, 21,
    1000 + 2 * offset, sim + 3000 + offset, label);
  assert.deepEqual(icons(12_000)[0]?.ecm, { fraction: 0.25, hint: "5 s" });
  assert.equal(icons(16_999)[0]?.ecm?.hint, "0.1 s");
  assert.deepEqual(icons(17_000), []);
  assert.equal(jamRemaining(success.activeJams[0]!, 400_000, sim + 5000), 15_000);
  assert.equal(jamRemaining(success.activeJams[0]!, 6000), 15_000);
});

test("a timer belongs to one source, module, target and effect", () => {
  for (const other of [{ sourceID: 12 }, { moduleID: 42 }, { targetID: 22 }, { jammingType: "ewTargetPaint" }]) {
    const cycles = [{ ...success.activeJams[0]!, ...other }];
    assert.equal(targetWeapons([ecm], cycles, 11, 21, 1500, sim + 3200, label)[0]?.ecm?.fraction, 0);
    assert.equal(targetWeapons([gun], cycles, 11, 21, 1500, sim + 3200, label)[0]?.ecm, undefined);
  }
  assert.deepEqual(targetWeapons([ecm], success.activeJams, 11, 22, 1600, sim + 4200, label), []);
  assert.deepEqual(jammersWithout(success, id => id !== 21).activeJams, []);
  assert.equal(jamNoticed(NO_BUFFS, notice, 99, sim), NO_BUFFS);
});

test("a delayed renewal cannot displace a newer countdown and expired starts are ignored", () => {
  assert.equal(jamNoticed(NO_BUFFS, notice, 11, sim + 20_000), NO_BUFFS);
  const next = { ...notice, startSimMs: sim + 20_000, receivedAtMs: 45_000 };
  const renewed = jamNoticed(success, next, 11, sim + 22_000);
  assert.equal(renewed.activeJams.length, 1);
  assert.equal(jamNoticed(renewed, next, 11, sim + 23_000), renewed);
  assert.equal(jamNoticed(renewed, notice, 11, sim + 24_000), renewed);
  assert.equal(jamRemaining(renewed.activeJams[0]!, 70_000, sim + 35_500), 4500);
  const end = jamNoticed(renewed, { ...next, active: false, durationMs: 0 }, 11, sim + 36_000);
  assert.deepEqual(end.activeJams, []);
});

test("the victim's ring shows the latest live cycle and rolls back on an early stop", () => {
  const one = jamNoticed(NO_BUFFS, notice, 21, sim + 3000);
  const second = { ...notice, moduleID: 42, startSimMs: sim + 5000, receivedAtMs: 5000 };
  const both = jamNoticed(one, second, 21, sim + 6000);
  const top = slotJamTimer(slot, both, 31_000, sim + 15_000)!;
  assert.equal(top.endMs - 31_000, 10_000);
  assert.equal(top.endMs - top.startMs, 20_000);
  const kept = jamNoticed(both, { ...second, active: false }, 21, sim + 16_000);
  assert.equal(slotJamTimer(slot, kept, 33_000, sim + 16_000)!.endMs - 33_000, 4000);
  assert.equal(slotJamTimer(slot, kept, 34_000, sim + 20_000), null);
  const clean = jamNoticed(kept, { ...notice, active: false }, 21, sim + 19_000);
  assert.equal(clean.jamTimers.size, 0);
});
