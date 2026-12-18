import assert from "node:assert/strict";
import test from "node:test";

import { decodeReprocessingQuotes } from "./mining.ts";
import { madeOf, reprocess } from "./reprocessWrites.ts";
import { theoreticalEfficiency, yieldBonuses } from "./reprocessingYield.ts";
import type { JsonValue } from "./wire.ts";

const ORE = 1230, ORE_SKILL = 60377, IMPLANT = 27175, MODULE = 3841;
const ATTRIBUTES = {
  [ORE]: { 790: ORE_SKILL }, [ORE_SKILL]: { 379: 2 }, 3385: { 379: 3 }, 3389: { 379: 2 }, 12196: { 379: 2 }, [IMPLANT]: { 379: 4 }, 999: {},
};

test("an ore's yield has its own skill, the two general ones and the implants; anything else has Scrapmetal Processing", () => {
  const levels = (skill: number) => ({ [ORE_SKILL]: 4, 3385: 5, 12196: 1 })[skill] ?? 0;
  assert.deepEqual(yieldBonuses(ORE, ATTRIBUTES, levels, [IMPLANT, 999]), {
    ore: { typeID: ORE_SKILL, bonus: 8 },
    skills: [{ typeID: 3385, bonus: 15 }, { typeID: 3389, bonus: 0 }],
    implants: [{ typeID: IMPLANT, bonus: 4 }],
  });
  assert.deepEqual(yieldBonuses(MODULE, ATTRIBUTES, levels, [IMPLANT]), { ore: null, skills: [{ typeID: 12196, bonus: 2 }], implants: [] });
});

test("the group's efficiency is the station's share with the average of its types' bonuses, at most 1", () => {
  const none = { ore: null, skills: [], implants: [] }, ten = { ore: null, skills: [{ typeID: 1, bonus: 10 }], implants: [] };
  assert.equal(theoreticalEfficiency([none], 0.5), 0.5);
  assert.equal(theoreticalEfficiency([none, ten], 0.5).toFixed(4), "0.5250");
  assert.equal(theoreticalEfficiency([ten], 0.95), 1);
});

test("a quote's efficiency, lost part, tax and random outputs are read where the BFF passed them on", () => {
  const [quote] = decodeReprocessingQuotes([{
    itemID: 7, typeID: ORE, quantityToProcess: 100, leftOvers: 0, iskCost: 5, numPortions: 1, efficiency: 0.55, stationEfficiency: 0.5,
    outputs: [{ typeID: 34, quantity: 200, unrecoverable: 200, iskCost: 5, reprocessable: true }], randomized: [{ typeID: 35, min: 1, max: 9 }],
  }] as unknown as JsonValue);
  assert.deepEqual([quote?.numPortions, quote?.efficiency, quote?.stationEfficiency, quote?.randomized], [1, 0.55, 0.5, [{ typeID: 35, min: 1, max: 9 }]]);
  assert.deepEqual(quote?.outputs, [{ typeID: 34, quantity: 200, unrecoverable: 200, iskCost: 5, reprocessable: true }]);
});

test("Reprocess names the output's place, owner and flag, and answers what was made by type", async () => {
  const asked: unknown[] = [];
  const answer = [{ type: "list", items: [1, 2] }, { type: "dict", entries: [[34, 500], [35, { type: "long", value: "7" }], [36, 0]] }] as unknown as JsonValue;
  const act = async (_service: string, _method: string, args: unknown) => { asked.push(args); return answer; };
  const places = new Map([[1, 60000001], [2, 9001]]);
  const outcomes = await reprocess(act as never, [1, 2], places, null, { dockedAt: 7000001, ownerID: 98000000, flagID: 116 });
  assert.deepEqual(asked, [[[1], 60000001, 98000000, 7000001, 116], [[2], 9001, 98000000, 7000001, 116]]);
  assert.deepEqual([...outcomes[0]!.made], [[34, 500], [35, 7]]);
  asked.length = 0;
  await reprocess(act as never, [1, 2], places, null, (first) => ({ dockedAt: places.get(first)!, ownerID: 90000001, flagID: first === 2 ? 5 : undefined }));
  assert.deepEqual(asked, [[[1], 60000001, 90000001, 60000001, 4], [[2], 9001, 90000001, 9001, 5]]);
  assert.deepEqual([...madeOf(null)], []);
});
