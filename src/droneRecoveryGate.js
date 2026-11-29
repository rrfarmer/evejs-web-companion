"use strict";

// The gateway's current-scene drone projection carries ownerID and
// controllerID. Null controller means disconnected; any positive controller
// is a connected flight (possibly another hull) and must not be recovered.
function reconnectCandidate(row, characterID) {
  if (!Number.isSafeInteger(row.ownerID) ||
      !(row.controllerID === null || Number.isSafeInteger(row.controllerID))) return null;
  return characterID > 0 && row.ownerID === characterID &&
    (row.controllerID === null || row.controllerID === 0);
}

// The entities of a scene read the drones may be judged from, or null where the
// read could not look. A game-port pilot whose park has no state yet answers an
// empty scene marked stateValid: false (gamePort/pilots.js readSpaceSnapshot),
// and that is blind, not empty: a pilot signing in with lost drones out reads so
// until the park's first state comes, and a recovery that took it for "no
// drones nearby" would open the gate with every one of them still in space.
function sceneEntities(space) {
  if (!space || !Array.isArray(space.entities) || space.stateValid === false) return null;
  return space.entities;
}

function hasPendingRecovery(held, characterID) {
  return !!held && Number(held.characterID) === characterID && !held.droneRecoveryReady;
}

// A client ACK is never evidence of return. The final fresh scene must be
// readable, contain no recoverable candidate, and contain none of the IDs
// previously seen disconnected on this held session.
function recoveryReadyProof(rows, seenIDs) {
  return Array.isArray(rows) && seenIDs instanceof Set && rows.every((row) =>
    row && row.reconnectCandidate === false && !seenIDs.has(row.itemID));
}

// Releasing a browser session disconnects its controlled flight. Even a pilot
// with no LOST drones must first return an ordinary active flight before the
// hosted bot may take over. Unknown authority is not an empty flight.
function handoffFlightReady(rows) {
  return Array.isArray(rows) && rows.every((row) => row && row.controlled === false);
}

module.exports = { reconnectCandidate, sceneEntities, hasPendingRecovery, recoveryReadyProof, handoffFlightReady };
