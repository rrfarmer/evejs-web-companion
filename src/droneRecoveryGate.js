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

// ⚠ THE SHIP OUTRANKS ITS LOST DRONES. Seen 2026-11-29: after a game-server
// restart two pilots signed back in on a hostile grid with drones still listed
// out, the browser's recovery and this proof never agreed, and nothing could
// fly either ship until the NPCs killed both. A recovery that has not proved
// the flight home this long after the pilot was taken on may be closed with the
// drones left where they are: the ship can then be flown (tanked, warped out,
// docked), and the drones are reported rather than waited for.
const DRONE_RECOVERY_LEAVE_BEHIND_MS = 60_000;

/** Whether a held pilot's recovery has been pending long enough to be closed with its drones left behind. */
function leaveBehindDue(held, nowMs, limitMs = DRONE_RECOVERY_LEAVE_BEHIND_MS) {
  return !!held && Number.isFinite(held.droneRecoveryStartedAtMs) && Number.isFinite(nowMs) &&
    nowMs - held.droneRecoveryStartedAtMs >= limitMs;
}

/**
 * Whether the pilot now flies something that can never bring the lost flight home: a capsule, or a ship other than
 * the one it signed in with (whose drones they were). Such a recovery is closed at once, the drones left in space.
 */
function recoveryShipGone(flight, held) {
  if (!flight || !held) return false;
  if (flight.shipIsCapsule === true) return true;
  const now = Number(flight.shipID), then = Number(held.droneRecoveryShipID);
  return Number.isSafeInteger(now) && now > 0 && Number.isSafeInteger(then) && then > 0 && now !== then;
}

/**
 * The drones a closed-early recovery leaves in space: every row still a
 * reconnect candidate, or seen lost before and still present. null where the
 * scene could not be read, so nobody knows how many.
 */
function dronesLeftBehind(rows, seenIDs) {
  if (!Array.isArray(rows)) return null;
  return rows.filter((row) => row && (row.reconnectCandidate !== false ||
    (seenIDs instanceof Set && seenIDs.has(row.itemID)))).map((row) => row.itemID);
}

// Releasing a browser session disconnects its controlled flight. Even a pilot
// with no LOST drones must first return an ordinary active flight before the
// hosted bot may take over. Unknown authority is not an empty flight.
function handoffFlightReady(rows) {
  return Array.isArray(rows) && rows.every((row) => row && row.controlled === false);
}

module.exports = { reconnectCandidate, sceneEntities, hasPendingRecovery, recoveryReadyProof, handoffFlightReady,
  DRONE_RECOVERY_LEAVE_BEHIND_MS, leaveBehindDue, recoveryShipGone, dronesLeftBehind };
