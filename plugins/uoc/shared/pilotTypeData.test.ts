import assert from "node:assert/strict";
import test from "node:test";
import { readRequiredSkills, readTypePrices } from "./pilotTypeData.ts";
import { trainingTargets } from "./trainingTargets.ts";

const unavailable = { ok: true, available: false, required: {} };

test("the installed client's prices and prerequisite graph keep precedence", async () => {
  const native = { available: true, required: { 1944: { 3343: 1 } }, basePrice: { 1944: 1400000 } };
  assert.equal(await readTypePrices(async path => {
    assert.equal(path, "/api/client-data/type-prices?typeIDs=1944");
    return native;
  }, [1944]), native);
  assert.equal(await readRequiredSkills(async path => {
    assert.equal(path, "/api/client-data/required-skills?typeIDs=1944");
    return native;
  }, [1944]), native);
});

test("the SDE-backed endpoint supplies type category, publication and sale prices", async () => {
  const native = { available: false, basePrice: {}, published: {}, categoryID: {} };
  const read = async (path: string) => {
    if (path === "/api/client-data/type-prices?typeIDs=3386,23") return native;
    assert.equal(path, "/api/client-data/dogma-types?typeIDs=3386,23");
    return { available: true, types: {
      3386: { categoryID: 16, published: true, basePrice: 30000 },
      23: { categoryID: 2, published: false, basePrice: null },
    } };
  };
  assert.deepEqual(await readTypePrices(read, [3386, 23]), {
    available: true, categoryID: { 3386: 16, 23: 2 }, published: { 3386: true, 23: false },
    basePrice: { 3386: 30000, 23: null },
  });
  assert.equal(await readTypePrices(async path => path.includes("type-prices") ? native
    : { available: true, types: { 3386: null } }, [3386]), native);
});

test("SDE prerequisites expand through skills and preserve their levels", async () => {
  const steps: string[] = [];
  const types = {
    1944: { categoryID: 6, attributes: [[1285, 3343], [1286, 1]], requiredSkills: [3343] },
    3343: { categoryID: 16, attributes: [[182, 3327], [277, 3]], requiredSkills: [3327] },
    3327: { categoryID: 16, attributes: [[275, 1]], requiredSkills: [] },
  } as Record<number, unknown>;
  const graph = await readRequiredSkills(async path => {
    steps.push(path);
    if (path.includes("required-skills")) return unavailable;
    const id = Number(path.split("=")[1]);
    return { available: true, types: { [id]: types[id] } };
  }, [1944]);
  assert.equal(graph.available, true);
  assert.deepEqual(trainingTargets(1944, graph.required), [
    { typeID: 3327, toLevel: 1 }, { typeID: 3327, toLevel: 2 }, { typeID: 3327, toLevel: 3 },
    { typeID: 3343, toLevel: 1 },
  ]);
  assert.deepEqual(steps, [
    "/api/client-data/required-skills?typeIDs=1944",
    "/api/client-data/dogma-types?typeIDs=1944",
    "/api/client-data/dogma-types?typeIDs=3343",
    "/api/client-data/dogma-types?typeIDs=3327",
  ]);
});

test("unproven requirements stay unavailable", async () => {
  for (const row of [
    null,
    { categoryID: 6, attributes: [[182, 3343]], requiredSkills: [3343] },
    { categoryID: 6, attributes: [[182, 3343], [277, 1]], requiredSkills: [] },
    { categoryID: 6, attributes: [[4, 500], [38, 100]], effects: [], requiredSkills: [] },
    { source: { kind: "GAMEPORT_LOGIN_CATALOG" }, categoryID: 6, attributes: [[277, 1]], requiredSkills: [] },
  ]) {
    const found = await readRequiredSkills(async path => path.includes("required-skills") ? unavailable
      : { available: true, types: { 1944: row } }, [1944]);
    assert.equal(found, unavailable);
  }
});
