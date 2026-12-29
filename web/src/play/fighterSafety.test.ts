import assert from "node:assert/strict";
import test from "node:test";
import { fighterSafety, type FighterSafetyInput } from "./fighterSafety.ts";
import type { OverviewRelationships } from "./overviewFilters.ts";

const pilotID = 140000001, ownerID = 140000002;
const corp = 98000111, other = 98000222;
const relations: OverviewRelationships = {
  corporationID: corp, allianceID: null, warFactionID: null, contacts: null, fleetMembers: new Set(), wars: [], now: 50n,
};
const target = { ownerID, characterID: ownerID, corporationID: other, groupID: 26, categoryID: 6 };
const check = (changes: Partial<FighterSafetyInput> = {}) => fighterSafety({
  pilotID, systemID: 30002187, security: .91, safety: 2, offensive: true, target, relations, ...changes,
});

test("starter protection uses a pilot owner even when the target has no pilot field", () => {
  const systemID = 30100032, drone = { ownerID, categoryID: 18, groupID: 100 };
  assert.equal(check({ systemID, safety: 0, offensive: false }), "starter");
  assert.equal(check({ systemID: 30100084, target: drone, safety: 0 }), "starter");
  assert.equal(check({ systemID: 30100085, target: drone, safety: 0 }), null);
  assert.equal(check({ systemID, target: { ownerID, categoryID: 87 }, relations: { ...relations, ownerGroup: () => "Character" } }), "starter");
  assert.equal(check({ systemID, target: { ownerID, categoryID: 87 }, relations: { ...relations, ownerGroup: () => "Corporation" } }), "criminal");
  assert.equal(check({ systemID, target: { ownerID: 1000032, groupID: 100 } }), null);
});

test("only offensive targeted actions are restricted, with different suspect and criminal consequences", () => {
  assert.equal(check(), "criminal");
  assert.equal(check({ safety: 1 }), "criminal");
  assert.equal(check({ safety: 0 }), null);
  assert.equal(check({ offensive: false }), null);
  assert.equal(check({ security: 0 }), null);
  assert.equal(check({ security: .44 }), "suspect");
  assert.equal(check({ security: .44, safety: 1 }), null);
  assert.equal(check({ security: .44, safety: 1, target: { ...target, groupID: 29 } }), "criminal");
  assert.equal(check({ security: .45, target: { ...target, groupID: 1246 } }), "suspect");
  assert.equal(check({ target: { ownerID: 1000124, groupID: 15 }, security: .4 }), "suspect");
  assert.equal(check({ security: .45, safety: 1, target: { ...target, groupID: 1246 } }), null);
  assert.equal(check({ target: { ...target, groupID: 1247 } }), null);
  assert.equal(check({ target: { ownerID: 1000125 } }), "criminal");
  assert.equal(check({ target: { ownerID: 1, groupID: 10 } }), "criminal");
  assert.equal(check({ target: { ownerID: 1000124, groupID: 15 }, security: .4, safety: 1 }), null);
});

test("a duel, flags, outlaw status, faction enemies and ownership are distinct from fleet membership", () => {
  for (const key of ["engagedWith", "criminals", "suspects"]) {
    assert.equal(check({ relations: { ...relations, [key]: new Set([ownerID]) } }), null);
  }
  assert.equal(check({ relations: { ...relations, fleetMembers: new Set([ownerID]) } }), "criminal");
  assert.equal(check({ target: { ...target, securityStatus: -4.96 } }), null);
  assert.equal(check({ target: { ...target, securityStatus: -4.94 } }), "criminal");
  assert.equal(check({ target: { ...target, warFactionID: 500004 }, relations: { ...relations, warFactionID: 500001 } }), null);
  assert.equal(check({ target: { ownerID: pilotID, categoryID: 18 } }), null);
});

test("corporate friendly fire is checked for the same player corporation and excluded in safe space", () => {
  const same = { target: { ...target, corporationID: corp } };
  const friendlyFire = { corporationID: corp, allowed: true };
  assert.deepEqual(check(same), { checkCorporation: corp });
  assert.equal(check({ ...same, friendlyFire }), null);
  assert.equal(check({ ...same, friendlyFire: { ...friendlyFire, allowed: false } }), "criminal");
  assert.equal(check({ ...same, friendlyFire, security: .95 }), "criminal");
  assert.equal(check({ target: { ...target, corporationID: 1000124 }, relations: { ...relations, corporationID: 1000124 } }), "criminal");
});

test("a war is legal only in its combat interval and an incomplete war read leaves the decision to the server", () => {
  const wars = [{
    warID: 1, declaredByID: corp, againstID: other, timeDeclared: 1n, timeStarted: 40n, timeFinished: 60n,
    retracted: null, mutual: false, openForAllies: false, allyIDs: [], allies: [], noOfAllies: null,
  }];
  assert.equal(check({ relations: { ...relations, wars } }), null);
  assert.equal(check({ relations: { ...relations, wars, now: 60n } }), "criminal");
  assert.equal(check({ relations: { ...relations, wars, now: 40n } }), "criminal");
  assert.equal(check({ relations: { ...relations, warsReady: false } }), null);
  assert.equal(check({ relations: undefined }), null);
});
