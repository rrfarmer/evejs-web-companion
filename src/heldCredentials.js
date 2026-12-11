"use strict";

// The passwords this BFF holds for its web sessions, in process memory and nowhere else.
//
// EveSharper checks the real password and the game port logs in with it every time a connection is opened (an
// account's idle line closes after a few seconds, and a pilot chosen later logs in again), so the BFF must still
// have the password the player typed. It keeps it here, keyed by the web session id (the signed token's
// sessionID), and:
//   - never writes it to disk, the token, the bridge-session journal, a log or an error message: a Record's
//     password is a private field, so JSON.stringify, console.log and util.inspect all show an empty object;
//   - drops it when the web session signs out (drop) or the session's token expires (the sweep, and every read);
//   - loses it when the BFF process stops, which is why a signed token that outlived a restart is answered
//     SESSION_PASSWORD_LOST and the page shows its login form.
//
// `passwordFor(username)` is what createGamePortPilots logs in with: the password of the LATEST live web session
// of that username (a restore copies the password to its new session, and the newest login wins when two differ).

const crypto = require("crypto");

class Record {
  #password;
  constructor({ sessionID, username, accountID, password, expiresAt, seq }) {
    this.sessionID = sessionID;
    this.username = username;
    this.accountID = accountID;
    this.expiresAt = expiresAt;
    this.seq = seq;
    this.#password = password;
  }
  password() { return this.#password; }
  toJSON() { return { sessionID: this.sessionID, username: this.username, accountID: this.accountID }; }
}

const digest = (text) => crypto.createHash("sha256").update(String(text)).digest();

function createHeldCredentials({ now = Date.now } = {}) {
  const records = new Map();
  let seq = 0;

  const live = (record) => {
    if (!record) return null;
    if (Number(record.expiresAt) <= now()) {
      records.delete(record.sessionID);
      return null;
    }
    return record;
  };
  const sweep = () => { for (const record of [...records.values()]) live(record); };

  return {
    /** Hold `password` for a web session. A session holds one: a second hold replaces it. */
    hold({ sessionID, username, accountID, password, expiresAt }) {
      records.set(sessionID, new Record({
        sessionID, username: String(username), accountID: Number(accountID), password: String(password), expiresAt: Number(expiresAt), seq: ++seq,
      }));
    },
    /** { username, accountID, expiresAt } of a session that still holds a password, or null. Never the password. */
    get(sessionID) {
      const record = live(records.get(sessionID));
      return record ? { username: record.username, accountID: record.accountID, expiresAt: record.expiresAt } : null;
    },
    /** Give `toSessionID` the password `fromSessionID` holds (a restore), for a token expiring at `expiresAt`. */
    copy(fromSessionID, toSessionID, expiresAt) {
      const from = live(records.get(fromSessionID));
      if (!from) return false;
      records.set(toSessionID, new Record({
        sessionID: toSessionID, username: from.username, accountID: from.accountID, password: from.password(), expiresAt: Number(expiresAt), seq: ++seq,
      }));
      return true;
    },
    /**
     * The password to log `username` in with: the latest live session's, or "" when none is held. The name is
     * compared EXACTLY (EveSharper matches account names by case, so "farmer" is not "Farmer"); when `accountID` is
     * given the record must also be that account's.
     */
    passwordFor(username, accountID) {
      sweep();
      const wanted = String(username || "").trim();
      const wantedID = accountID === undefined || accountID === null ? null : Number(accountID);
      let latest = null;
      for (const record of records.values()) {
        if (record.username !== wanted) continue;
        if (wantedID !== null && record.accountID !== wantedID) continue;
        if (!latest || record.seq > latest.seq) latest = record;
      }
      return latest ? latest.password() : "";
    },
    /** The login name of an account some live session holds, or null (what a call on its behalf logs in as). */
    userNameOf(accountID) {
      sweep();
      let latest = null;
      for (const record of records.values()) {
        if (record.accountID === Number(accountID) && (!latest || record.seq > latest.seq)) latest = record;
      }
      return latest ? latest.username : null;
    },
    /** The account id of a live session of `username` that holds exactly this password (already proven), or null. */
    verifiedAccount(username, password) {
      sweep();
      const wanted = digest(password);
      for (const record of records.values()) {
        if (record.username === String(username || "").trim() && crypto.timingSafeEqual(digest(record.password()), wanted)) return record.accountID;
      }
      return null;
    },
    /** Whether any live session holds a password for this account. */
    holdsAccount(accountID) {
      sweep();
      return [...records.values()].some((record) => record.accountID === Number(accountID));
    },
    drop(sessionID) { return records.delete(sessionID); },
    /** Drop every record of an account (a player's own sign-out). Returns how many went. */
    dropAccount(accountID) {
      let gone = 0;
      for (const record of [...records.values()]) {
        if (record.accountID === Number(accountID) && records.delete(record.sessionID)) gone++;
      }
      return gone;
    },
    clear() { records.clear(); },
    get size() { sweep(); return records.size; },
  };
}

module.exports = { createHeldCredentials };
