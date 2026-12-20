"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { characterSelectionDetails, askedIDs } = require("../src/characterSelectionDetails");

const ROWS = {
  types: { 626: { graphicID: 41 }, 670: { graphicID: 42 }, 671: {} },
  graphicIDs: { 41: { iconInfo: { folder: "res:/dx9/model/ship/gallente/gc2/icons" }, sofHullName: "gc2_t1" }, 42: { sofHullName: "capsule" } },
  typeDogma: { 3300: { dogmaAttributes: [{ attributeID: 180, value: 168 }, { attributeID: 275, value: 3 }] }, 3301: { dogmaAttributes: [] } },
};
const clientBuiltData = { rows: async (table, ids) => Object.fromEntries(ids.filter((id) => ROWS[table][id]).map((id) => [id, ROWS[table][id]])) };
const staticData = {
  getSystemStations: (systemID) => (systemID === 30000142 ? [{ stationID: 60003760, celestialIndex: 4, orbitIndex: 4 }] : []),
};
const details = (asked, data = clientBuiltData) => characterSelectionDetails({ clientBuiltData: data, staticData }, asked);

test("a ship's silhouette, a skill's rank and a station's place are the client's own data", async () => {
  assert.deepEqual(await details({
    shipTypeIDs: [626, 670, 671, 999], skillTypeIDs: [3300, 3301],
    stations: [{ stationID: 60003760, solarSystemID: 30000142 }, { stationID: 1030000000001, solarSystemID: 30000142 }],
  }), {
    shipIcons: { 626: "res:/dx9/model/ship/gallente/gc2/icons/gc2_t1_isis.png", 670: null, 671: null, 999: null },
    skillRanks: { 3300: 3, 3301: null },
    stationPlaces: { 60003760: { celestialIndex: 4, orbitIndex: 4 }, 1030000000001: null },
  });
});

test("with no client data, or nothing asked, the screen gets nulls and no error", async () => {
  const none = { rows: async () => null };
  assert.deepEqual(await details({ shipTypeIDs: [626], skillTypeIDs: [3300] }, none), { shipIcons: { 626: null }, skillRanks: { 3300: null }, stationPlaces: {} });
  assert.deepEqual(await details({}, none), { shipIcons: {}, skillRanks: {}, stationPlaces: {} });
});

test("what is asked is positive whole numbers, each once, and bounded", () => {
  assert.deepEqual(askedIDs([5, "5", 5, -1, 0, 1.5, null, 7]), [5, 7]);
  assert.deepEqual(askedIDs("5"), []);
  assert.equal(askedIDs(Array.from({ length: 500 }, (_, index) => index + 1)).length, 50);
});
