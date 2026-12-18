// Writes tools/Setup/client-constants.json: the sets of src/clientData/clientConstants.js, for Prepare-ClientData.ps1,
// which runs without Node. Run it after a change to CONSTANTS (test/preparedClientData.test.js says when it is due).
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { CONSTANTS } = require("../../src/clientData/clientConstants");

const FILE = path.join(__dirname, "client-constants.json");

function constantsList() {
  const sets = Object.entries(CONSTANTS).map(([set, { module, given = [], stubs = [], empty = [], names }]) => ({
    set, module, given: given.map(([name, from]) => ({ name, module: from })), stubs: [...stubs], empty: [...empty], names: [...names],
  }));
  return JSON.stringify(sets, null, 1) + "\n";
}

if (require.main === module) fs.writeFileSync(FILE, constantsList());
module.exports = { FILE, constantsList };
