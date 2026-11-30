"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { reconnectCandidate, sceneEntities, hasPendingRecovery, recoveryReadyProof, handoffFlightReady,
  DRONE_RECOVERY_LEAVE_BEHIND_MS, leaveBehindDue, recoveryShipGone, dronesLeftBehind } = require("./droneRecoveryGate");

test("only locally owned disconnected drones are reconnect candidates", () => {
  assert.equal(reconnectCandidate({ ownerID: 42, controllerID: null }, 42), true);
  assert.equal(reconnectCandidate({ ownerID: 42, controllerID: 0 }, 42), true);
  assert.equal(reconnectCandidate({ ownerID: 42, controllerID: 50 }, 42), false);
  assert.equal(reconnectCandidate({ ownerID: 43, controllerID: null }, 42), false);
  assert.equal(reconnectCandidate({ ownerID: null, controllerID: null }, 42), null);
  assert.equal(reconnectCandidate({ ownerID: 42 }, 42), null);
});

test("a lost drone the park has no state for is a reconnect candidate, not an unreadable row", () => {
  // The server states only drones a ship controls, so a game-port pilot back from a lost session sees its drones
  // with their slim item's owner and no controller (gamePort/spaceProjection.js: controllerID null without a state).
  const stateless = { kind: "drone", itemID: 7, ownerID: 42, controllerID: null, controllerOwnerID: null, droneActivity: null };
  assert.equal(reconnectCandidate(stateless, 42), true);
  // Somebody else's stateless drone is not ours to take.
  assert.equal(reconnectCandidate({ ...stateless, ownerID: 43 }, 42), false);
  // And it keeps the gate shut until it is home.
  assert.equal(recoveryReadyProof([{ itemID: 7, reconnectCandidate: reconnectCandidate(stateless, 42) }], new Set()), false);
});

test("a park with no state yet is a read that could not look, never an empty flight", () => {
  const drone = { kind: "drone", itemID: 7, ownerID: 42, controllerID: null };
  assert.equal(sceneEntities({ inSpace: true, entities: [], ship: null, stateValid: false }), null);
  assert.equal(sceneEntities({ inSpace: true, entities: [drone], stateValid: false }), null);
  assert.deepEqual(sceneEntities({ inSpace: true, entities: [drone] }), [drone]);
  assert.deepEqual(sceneEntities({ inSpace: false, entities: [] }), []);
  assert.equal(sceneEntities(null), null);
  assert.equal(sceneEntities({ entities: "no" }), null);
  // Fed to the gates, blind holds them shut where empty would have opened them.
  assert.equal(recoveryReadyProof(null, new Set()), false);
  assert.equal(handoffFlightReady(null), false);
  assert.equal(handoffFlightReady([]), true);
});

test("server handoff blocks its held pilot until browser recovery is ready", () => {
  const held = { characterID: 42, droneRecoveryReady: false };
  assert.equal(hasPendingRecovery(held, 42), true);
  assert.equal(hasPendingRecovery(held, 1), false);
  assert.equal(hasPendingRecovery(null, 42), false);
  held.droneRecoveryReady = true;
  assert.equal(hasPendingRecovery(held, 42), false);
});

test("a ready ACK needs fresh readable absence of lost and previously seen drones", () => {
  assert.equal(recoveryReadyProof(null, new Set()), false);
  assert.equal(recoveryReadyProof([{ itemID: 7, reconnectCandidate: null }], new Set()), false);
  assert.equal(recoveryReadyProof([{ itemID: 7, reconnectCandidate: true }], new Set()), false);
  assert.equal(recoveryReadyProof([{ itemID: 7, reconnectCandidate: false }], new Set([7])), false);
  assert.equal(recoveryReadyProof([], new Set([7])), true);
  assert.equal(recoveryReadyProof([{ itemID: 8, reconnectCandidate: false }], new Set([7])), true,
    "an unrelated connected flight is not a lost-drone recovery target");
});

test("browser-to-hosted handoff retains a controlled flight until authoritative return", () => {
  assert.equal(handoffFlightReady(null), false);
  assert.equal(handoffFlightReady([{ itemID: 7, controlled: true, activity: "returning" }]), false);
  assert.equal(handoffFlightReady([{ itemID: 7, controlled: null }]), false);
  assert.equal(handoffFlightReady([{ itemID: 7, controlled: false }]), true);
  assert.equal(handoffFlightReady([]), true);
});

test("a recovery may leave its drones only once it has been pending its time limit on the BFF's own clock", () => {
  assert.equal(DRONE_RECOVERY_LEAVE_BEHIND_MS, 60_000);
  const held = { droneRecoveryStartedAtMs: 1_000_000 };
  assert.equal(leaveBehindDue(held, 1_000_000), false);
  assert.equal(leaveBehindDue(held, 1_059_999), false);
  assert.equal(leaveBehindDue(held, 1_060_000), true);
  assert.equal(leaveBehindDue(held, 1_000_010, 10), true, "the limit can be given");
  // A held pilot with no start time recorded never qualifies, and nor does a clock that cannot be read.
  assert.equal(leaveBehindDue({}, 9e12), false);
  assert.equal(leaveBehindDue(null, 9e12), false);
  assert.equal(leaveBehindDue(held, NaN), false);
});

test("the drones left behind are the lost ones still out and the ones seen lost before, never an unrelated flight", () => {
  const rows = [
    { itemID: 7, reconnectCandidate: true },
    { itemID: 8, reconnectCandidate: false },
    { itemID: 9, reconnectCandidate: false },
    { itemID: 10, reconnectCandidate: null },
  ];
  assert.deepEqual(dronesLeftBehind(rows, new Set([9])), [7, 9, 10]);
  assert.deepEqual(dronesLeftBehind([], new Set([9])), []);
  assert.equal(dronesLeftBehind(null, new Set()), null, "a scene that could not be read is no count at all");
});

test("a capsule, or a ship other than the one the drones came from, can never bring them home", () => {
  const held = { droneRecoveryShipID: 50 };
  assert.equal(recoveryShipGone({ shipID: 50, shipIsCapsule: false }, held), false);
  assert.equal(recoveryShipGone({ shipID: 50 }, held), false);
  assert.equal(recoveryShipGone({ shipID: 51, shipIsCapsule: true }, held), true, "the ship died: a pod");
  assert.equal(recoveryShipGone({ shipID: 52, shipIsCapsule: false }, held), true, "another hull");
  // Not known is not gone: no ship read, or none recorded at sign-in.
  assert.equal(recoveryShipGone({ shipID: null }, held), false);
  assert.equal(recoveryShipGone({ shipID: 52 }, { droneRecoveryShipID: null }), false);
  assert.equal(recoveryShipGone(null, held), false);
});
