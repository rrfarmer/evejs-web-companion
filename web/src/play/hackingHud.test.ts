import assert from "node:assert/strict";
import test from "node:test";
import { hackUtilityInfo, hackVirusGauges } from "./hackingHud.ts";

test("virus meters keep their opening scales through repair, suppression and destruction", () => {
  const initialVirus = { coherence: 120, strength: 40 };
  assert.deepEqual(hackVirusGauges({ initialVirus, ...initialVirus }), { coherence: 0.75, strength: 0.5, warning: false });
  assert.deepEqual(hackVirusGauges({ initialVirus, coherence: 144, strength: 20 }),
    { coherence: 0.9, strength: 0.25, warning: false });
  assert.deepEqual(hackVirusGauges({ initialVirus, coherence: 200, strength: 99 }),
    { coherence: 1, strength: 1, warning: false });
  assert.deepEqual(hackVirusGauges({ initialVirus, coherence: 0, strength: 0 }),
    { coherence: 0, strength: 0, warning: true });
  assert.equal(hackVirusGauges({ initialVirus, coherence: 50, strength: 40 }).warning, false);
  assert.deepEqual(hackVirusGauges({ initialVirus: null, coherence: 0, strength: 0 }),
    { coherence: 0, strength: 0, warning: false });
});

test("utility descriptions accept the different field sets on the game port", () => {
  const empty = { inUse: false, subtype: -1, remaining: null, totalDuration: null, amount: null };
  assert.equal(hackUtilityInfo(empty).key, "EmptyUtilitySlot");
  assert.deepEqual(hackUtilityInfo({ ...empty, subtype: 1 }),
    { key: "UtilityKernalRot", fallback: "Kernel Rot", args: {} });
  assert.deepEqual(hackUtilityInfo({ ...empty, subtype: 3, remaining: 1, totalDuration: 2, inUse: true }),
    { key: "UtilityPolymorphicShield", fallback: "Polymorphic Shield", args: { turns: 2 } });
  assert.equal(hackUtilityInfo({ ...empty, subtype: 2, totalDuration: 3 }).key, null);
  for (const subtype of [0, 2]) {
    const entry = hackUtilityInfo({ ...empty, subtype, amount: 15, totalDuration: 3, remaining: 1, inUse: true });
    assert.equal(entry.key, subtype ? "UtilitySecondaryVector" : "UtilitySelfRepair");
    assert.deepEqual(entry.args, { amount: 15, turns: 3 });
  }
});
