import test from "node:test";
import assert from "node:assert/strict";
import { locatedItemName } from "./slimItemName.ts";

test("a player wreck keeps the ballpark name when the location cache has no useful name", () => {
  const wreck = { kind: "wreck", groupID: 186, name: "Caldari Frigate Wreck" };
  for (const name of ["Unnamed item", "Unknown location", "@location", null]) {
    assert.equal(locatedItemName(wreck, name, null, null), wreck.name);
    assert.equal(locatedItemName({ ...wreck, name: null }, name, wreck.name, null), wreck.name);
  }
  assert.equal(locatedItemName(wreck, "Renamed", wreck.name, null), "Renamed");
  assert.equal(locatedItemName(wreck, "Unnamed item", wreck.name, "Merlin"), "Merlin Wreck");
});

test("gate destinations and type labels for probes, drones and fighters stay distinct", () => {
  const gate = { kind: "gate", groupID: 10, name: "Stargate" };
  assert.equal(locatedItemName(gate, "Stargate (Amarr)", null, null), "Amarr");
  for (const item of [{ kind: "drone", groupID: 100 }, { kind: "fighter", groupID: 1 }, { kind: "probe", groupID: 479 },
    { kind: "probe", groupID: 492 }, { kind: "probe", groupID: 548 }, { kind: "probe", groupID: 4088 }]) {
    assert.equal(locatedItemName({ ...item, name: "A" }, "Unnamed item", "B", null), "B");
  }
  const caster = { kind: "celestial", groupID: null, name: null };
  assert.equal(locatedItemName(caster, "Unknown location", "Shipcaster", null), "Shipcaster");
  assert.equal(locatedItemName(caster, "My station", "Shipcaster", null), "My station");
});
