// R109 slice 6: the invention terms the server's formula reads, and a decryptor's words.

import test from "node:test";
import assert from "node:assert/strict";

import { decodeInventionTerms, decryptorEffectWords } from "./industryInvention.ts";
import type { JsonValue } from "./wire.ts";

const ENCRYPTION = 21790;

test("the terms decode; a decryptor with no id is dropped; no answer is unreadable", () => {
  const terms = decodeInventionTerms({
    lowerRateSkillTypeIDs: [ENCRYPTION],
    decryptors: [
      { typeID: 34201, name: "Parity Decryptor", probabilityMultiplier: 1.5, materialEfficiency: 1, timeEfficiency: -2, maxRuns: 3 },
      { typeID: 34202, name: "Augmentation Decryptor", probabilityMultiplier: 0.6, materialEfficiency: -2, timeEfficiency: 2, maxRuns: 9 },
      { typeID: 0, name: "broken", probabilityMultiplier: 1 },
    ],
  } as unknown as JsonValue);
  assert.equal(terms.readable, true);
  assert.deepEqual([...terms.lowerRateSkills], [ENCRYPTION]);
  assert.deepEqual([...terms.decryptors.keys()], [34201, 34202]);
  assert.equal(decodeInventionTerms({ ok: false } as unknown as JsonValue).readable, false);
});

test("a decryptor's effect in plain words, signs included", () => {
  assert.equal(
    decryptorEffectWords({ typeID: 34204, name: "Parity Decryptor", probabilityMultiplier: 1.5, materialEfficiency: 1, timeEfficiency: -2, maxRuns: 3 }),
    "Parity Decryptor (chance x1.5, runs +3, material +1%, time -2%)",
  );
  assert.equal(
    decryptorEffectWords({ typeID: 1, name: null, probabilityMultiplier: 0.6, materialEfficiency: -2, timeEfficiency: 2, maxRuns: 9 }),
    "A decryptor (chance x0.6, runs +9, material -2%, time +2%)",
  );
});
