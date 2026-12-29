import assert from "node:assert/strict";
import { test } from "node:test";
import { hangarGraphics, hangarModelKey, upwellHangarGraphics } from "./hangarRegistry.ts";

test("a modular hangar keeps the layout for a berth change and reloads a different interior", () => {
  const small = upwellHangarGraphics(35832, 25, 0.9);
  const medium = upwellHangarGraphics(35832, 26, 0.9);
  const capital = upwellHangarGraphics(35832, 547, 0.9);
  assert.deepEqual([small.modular?.dock, medium.modular?.dock, capital.modular?.dock], ["small", "medium", "capital"]);
  assert.equal(hangarModelKey(small), hangarModelKey(medium));
  assert.notEqual(hangarModelKey(small), hangarModelKey(capital));
  assert.notEqual(hangarModelKey(small), hangarModelKey({ ...small, scene: 25661 }));
});

test("the material depends on the structure type unless the hangar overrides the faction", () => {
  const citadel = upwellHangarGraphics(35832, 25, 0.9);
  const refinery = upwellHangarGraphics(35835, 25, 0.9);
  assert.notEqual(hangarModelKey(citadel), hangarModelKey(upwellHangarGraphics(35833, 25, 0.9)));
  assert.equal(hangarModelKey(refinery), hangarModelKey(upwellHangarGraphics(35836, 25, 0.9)));
  assert.notEqual(hangarModelKey(refinery), hangarModelKey({ ...refinery, modular: { dock: "small", faction: "upwell" } }));
  assert.equal(hangarModelKey(hangarGraphics(60003760, { raceID: 1, categoryID: 3 })), "24525:24526");
  assert.equal(hangarModelKey(null), null);
});
