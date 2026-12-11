"use strict";

// The account/character lookups of src/eveStore.js, for a server with no REST gateway (EVE_BACKEND=evesharper).
//
// eveStore.js reads accounts and characters from EveJS's gateway. EveSharper has only the game port, so here:
//   - an ACCOUNT is one of the web sessions this BFF holds a password for (src/heldCredentials.js): the account id
//     is the one the game server put on the session when the player's login was checked;
//   - an account's CHARACTERS are the rows of charUnboundMgr.GetCharacterSelectionData, asked on the account's
//     connection (gateway.accountCall) exactly as the page asks it;
//   - STATUS is whether the game port accepts a connection and opens with its hello.
// Nothing here reaches src/eveGatewayClient.js, and accounts are never created: the game server owns them.

const GATEWAY_FREE_STATUS_TTL_MS = 3000;

function field(row, name) {
  const entries = row && row.type === "object" && row.args && Array.isArray(row.args.entries) ? row.args.entries : [];
  const entry = entries.find((candidate) => Array.isArray(candidate) && candidate[0] === name);
  return entry ? entry[1] : undefined;
}

const positive = (value) => {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
};

/** The rows of a selection answer ([userDetails, training, characters, wars]) as the store's character records. */
function charactersOf(selection, accountID) {
  const list = Array.isArray(selection) ? selection[2] : null;
  const rows = list && list.type === "list" && Array.isArray(list.items) ? list.items : [];
  const out = [];
  for (const row of rows) {
    const characterID = positive(field(row, "characterID"));
    if (characterID === null) continue;
    out.push({
      characterID,
      accountID,
      characterName: String(field(row, "characterName") || `Character ${characterID}`),
      corporationID: positive(field(row, "corporationID")),
      allianceID: positive(field(row, "allianceID")),
      stationID: positive(field(row, "stationID")),
      solarSystemID: positive(field(row, "solarSystemID") ?? field(row, "locationID")),
    });
  }
  return out.sort((left, right) => left.characterName.localeCompare(right.characterName));
}

/**
 * @param {object} deps
 * @param {{ userNameOf(accountID: number): string|null, get(sessionID: string): object|null }} deps.credentials
 * @param {() => object} deps.pilots      the pilot transport (reads .accountCall lazily: it is built after the store)
 * @param {() => Promise<boolean>} deps.probe  resolves when the game port answers
 * @param {{ host: string, port: number }} deps.endpoint
 */
function createEvesharperStore({ credentials, pilots, probe, endpoint, now = Date.now }) {
  let status = null;
  let statusAt = 0;
  let statusPending = null;

  async function readSelection(accountID) {
    const userName = credentials.userNameOf(accountID);
    if (!userName) return [];
    const outcome = await pilots().accountCall("charUnboundMgr", "GetCharacterSelectionData", [], null, { accountID, userName, fields: {} });
    return charactersOf(outcome ? outcome.result : null, accountID);
  }

  return {
    /** An account is known only through a held login: it has no account record to read. */
    async getAccount(username) {
      void username;
      return null;
    },
    async createAccount() {
      throw Object.assign(new Error("The game server owns accounts; this BFF creates none."), { code: "ACCOUNT_CREATE_DISABLED" });
    },
    async listCharactersForAccount(accountID) {
      const numeric = Number(accountID || 0);
      return numeric ? readSelection(numeric) : [];
    },
    async getCharacterForAccount(accountID, characterID) {
      const numericCharacterID = Number(characterID || 0);
      if (!Number(accountID) || !numericCharacterID) return null;
      return (await readSelection(Number(accountID))).find((character) => character.characterID === numericCharacterID) || null;
    },
    /** The /api/health `gateway` object: ready exactly when the game port accepts a connection and says hello. */
    async getStatus() {
      if (status && now() - statusAt < GATEWAY_FREE_STATUS_TTL_MS) return status;
      if (!statusPending) {
        statusPending = (async () => {
          let ready = false;
          let reason = null;
          try {
            await probe();
            ready = true;
          } catch (error) {
            reason = String((error && error.message) || error).slice(0, 200);
          }
          status = {
            ready,
            backend: "evesharper",
            gamePort: { host: endpoint.host, port: endpoint.port, ready },
            runtime: { ready },
            ...(reason ? { error: reason } : {}),
          };
          statusAt = now();
          return status;
        })().finally(() => { statusPending = null; });
      }
      return statusPending;
    },
  };
}

module.exports = { charactersOf, createEvesharperStore };
