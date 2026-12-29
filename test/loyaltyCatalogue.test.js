"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loyaltyCatalogue } = require("../src/gamePort/loyaltyCatalogue");
const { pilotCallSet } = require("../src/gamePort/callPolicy");

test("the NPC rate table uses the client's precision and hides the EverMarks issuer in LP lists", () => {
  const data = loyaltyCatalogue({
    1000419: { lpOfferTables: [1] },
    1000125: { exchangeRates: { 1000002: 0.8, 1000003: 0.9, 0: 0.2, 123: -1 } },
    1000003: { lpOfferTables: [1] },
    1000004: { lpOfferTables: [] },
  }, () => assert.fail("unexpected fallback"));
  assert.deepEqual(data, { available: true, corporationIDs: [1000003, 1000125],
    concordRates: [[1000002, Math.fround(0.8)], [1000003, Math.fround(0.9)]] });
});

test("missing installed rates use the local server export and never a remote RPC", () => {
  const exportRows = new Map([[1000125, { exchangeRates: [{ _key: 1000002, _value: 0.8 }, null, { _key: 2, _value: Infinity }] }]]);
  assert.deepEqual(loyaltyCatalogue(null, () => exportRows), {
    available: true, corporationIDs: [1000125], concordRates: [[1000002, Math.fround(0.8)]],
  });
  assert.deepEqual(loyaltyCatalogue(null), { available: false, corporationIDs: [], concordRates: [] });
  const policy = pilotCallSet();
  for (const obsolete of ["GetLPsForCharacter", "GetMyEvermarkDonationEligibility", "GetLPExchangeRates", "GetAvailableOffersFromCorp"]) {
    assert.equal(policy.has("LPSvc." + obsolete), false);
  }
  for (const native of ["LPStoreMgr.GetAvailableOffersFromCorp", "charMgr.GetPrivateInfoOnCorpChange",
    "allianceRegistry.GetDaysInAlliance", "allianceRegistry.GetAlliancePublicInfo", "LPSvc.ExchangeConcordLP"]) {
    assert.equal(policy.has(native), true, native);
  }
});
