"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");

test("cfg.evelocations primes map names and NPC stations without claiming player items or unknown IDs", t => {
  const root = mkdtempSync(path.join(tmpdir(), "flight-locations-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const sde = path.join(root, "_local", "sde", "eve-online-static-data-3720952-jsonl");
  mkdirSync(sde, { recursive: true });
  const row = (name, _key, data) => writeFileSync(path.join(sde, name + ".jsonl"), JSON.stringify({ _key, ...data }) + "\n");
  row("mapRegions", 10000001, { name: { en: "Region A", de: "Region Eins" } });
  row("mapConstellations", 20000001, { name: { en: "Constellation B" } });
  row("mapSolarSystems", 30000001, { name: { en: "System C" }, constellationID: 20000001, regionID: 10000001 });
  row("npcCorporations", 1000001, { name: { en: "Owner D" } });
  row("npcStations", 60000001, { solarSystemID: 30000001, ownerID: 1000001, celestialIndex: 3 });

  // Each test file runs in its own process. The flight profile uses these tables alone.
  process.env.EVE_LOCAL_FLIGHT = "1";
  process.env.EVESHARPER_ROOT = root;
  const { resolveNames } = require("../src/staticData");
  const ids = [10000001, 20000001, 30000001, 60000001, 10000002, 20000002, 30000002, 60000002, 1990000100, 1000000000123];
  const result = resolveNames({ items: ids.map(id => ({ kind: "evelocation", id })) });
  assert.deepEqual(ids.map(id => result.names["evelocation:" + id]), [
    "Region A", "Constellation B", "System C", "System C III - Owner D",
    null, null, null, null, null, null,
  ]);
});
