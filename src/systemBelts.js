"use strict";

// A solar system's asteroid belts from the SDE, for mining bots that start
// docked (goal: mine from the station, issue: "There is no asteroid belt here").
//
// WHY THIS EXISTS. The script steps find belts in the pilot's ballpark. A ship
// sitting on a station's grid is not sent the system's belts, so a "nearest
// belt" step found none and stopped; it only ever worked when the bot was
// started in a belt. The belts' numbers, places and sizes are static map data,
// and a warp to one goes to the server by its number, which knows it whether
// or not the ship can see it. So the steps add these to the scene they see.
//
// NAMES. A belt's name is made the way the client makes it from the map,
// "<system> <planet in roman numerals> - Asteroid Belt <n>" (celestialIndex,
// orbitIndex), so it is the same name the server's slim item gives the belt on
// grid and the key the shared belt memory uses (src/beltMemory.js).
//
// LOADED ONCE. About 27 MB of JSONL for build 3724492, streamed on the first
// request and kept as a few hundred kilobytes; a missing or broken SDE answers
// null and is tried again after retryMs, like src/clientData/sdeSystemObjects.js.

const { open } = require("node:fs/promises");
const path = require("node:path");

const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV",
  "XVI", "XVII", "XVIII", "XIX", "XX", "XXI", "XXII", "XXIII", "XXIV", "XXV"];

function roman(value) {
  const index = Math.trunc(Number(value));
  return index > 0 && index < ROMAN.length ? ROMAN[index] : String(index);
}

function beltName(systemName, celestialIndex, orbitIndex) {
  return `${systemName} ${roman(celestialIndex)} - Asteroid Belt ${Math.trunc(Number(orbitIndex)) || 1}`;
}

async function* jsonlRows(filePath) {
  const file = await open(filePath, "r");
  try {
    for await (const line of file.readLines()) {
      if (line.trim()) yield JSON.parse(line);
    }
  } finally {
    await file.close();
  }
}

async function loadBelts(sdeDir) {
  const systemNames = new Map();
  for await (const row of jsonlRows(path.join(sdeDir, "mapSolarSystems.jsonl"))) {
    const name = row.name && typeof row.name === "object" ? row.name.en : row.name;
    if (typeof name === "string" && name) systemNames.set(Number(row._key), name);
  }
  const systems = new Map();
  for await (const row of jsonlRows(path.join(sdeDir, "mapAsteroidBelts.jsonl"))) {
    const systemID = Number(row.solarSystemID);
    const systemName = systemNames.get(systemID);
    const position = row.position;
    if (!systemName || !position) continue;
    if (!systems.has(systemID)) systems.set(systemID, []);
    systems.get(systemID).push(Object.freeze({
      itemID: Number(row._key),
      name: beltName(systemName, row.celestialIndex, row.orbitIndex),
      position: Object.freeze({ x: Number(position.x), y: Number(position.y), z: Number(position.z) }),
      radius: Number(row.radius) || 0,
    }));
  }
  for (const belts of systems.values()) belts.sort((a, b) => a.itemID - b.itemID);
  return systems.size ? systems : null;
}

function createSystemBelts(sdeDir, {
  retryMs = 60_000,
  onError = (error) => console.warn(`[system-belts] the SDE belts could not be read: ${error && error.message}`),
} = {}) {
  let catalogue = null;
  let loading = null;
  let retryAt = 0;
  async function load() {
    try {
      catalogue = await loadBelts(sdeDir);
    } catch (error) {
      if (error.code !== "ENOENT") onError(error);
      catalogue = null;
    }
    if (!catalogue) retryAt = Date.now() + retryMs;
    loading = null;
  }
  /** The system's belts, [] for a system without any, or null when the SDE cannot be read. */
  return async function readSystemBelts(solarSystemID) {
    if (!catalogue && !loading && Date.now() >= retryAt) loading = load();
    if (loading) await loading;
    if (!catalogue) return null;
    return catalogue.get(Number(solarSystemID)) || [];
  };
}

module.exports = { createSystemBelts, beltName };
