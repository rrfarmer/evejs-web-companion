"use strict";

const { open } = require("node:fs/promises");
const path = require("node:path");

// Match the five celestial groups and the NPC stations exposed by mapObjects.db.
const tables = [
  ["mapStars.jsonl", 6],
  ["mapPlanets.jsonl", 7],
  ["mapMoons.jsonl", 8],
  ["mapAsteroidBelts.jsonl", 9],
  ["mapStargates.jsonl", 10],
  ["npcStations.jsonl", null],
];

async function loadSystems(sdeDir) {
  const systems = new Map();
  // The moon and planet files include large statistics and position records.
  // Stream the tables and keep only the fields returned by system-objects.
  for (const [filename, groupID] of tables) {
    const file = await open(path.join(sdeDir, filename), "r");
    try {
      for await (const line of file.readLines()) {
        if (!line.trim()) continue;
        const row = JSON.parse(line);
        let system = systems.get(row.solarSystemID);
        if (!system) {
          system = { celestials: [], stations: [] };
          systems.set(row.solarSystemID, system);
        }
        // Coordinates are system-local metres. The star defines the origin
        // and is the only table without a position in the local export.
        const position = row.position ?? (groupID === 6 ? { x: 0, y: 0, z: 0 } : null);
        const orbit = {
          typeID: row.typeID,
          orbitID: row.orbitID ?? null,
          orbitIndex: row.orbitIndex ?? null,
          celestialIndex: row.celestialIndex ?? null,
          x: position?.x, y: position?.y, z: position?.z,
        };
        if (groupID === null) {
          system.stations.push({ stationID: row._key, ...orbit });
        } else {
          // A celestial with a name of its own has it in uniqueName; the client's words are read in en-us.
          system.celestials.push({
            celestialID: row._key, celestialNameID: row.destination?.solarSystemID ?? null,
            groupID, ...orbit,
            ...(typeof row.uniqueName?.en === "string" ? { name: row.uniqueName.en } : {}),
          });
        }
      }
    } finally {
      await file.close();
    }
  }
  for (const { celestials, stations } of systems.values()) {
    celestials.sort((a, b) => a.celestialID - b.celestialID);
    stations.sort((a, b) => a.stationID - b.stationID);
  }
  return systems.size ? systems : null;
}

// The whole map is read on the first request and kept: about 300 MB of JSONL for build 3724492, some 2 s to read,
// and some 50 MB held for the life of the process. Where it cannot be read (missing, partial or broken), the answer
// is null, and the tables are tried again once retryMs has passed rather than on every request.
function createSdeSystemObjects(sdeDir, {
  retryMs = 60_000,
  onError = (error) => console.warn(`[sde-system-objects] the SDE map could not be read: ${error && error.message}`),
} = {}) {
  let catalogue = null;
  let loading = null;
  let retryAt = 0;
  async function load() {
    try {
      catalogue = await loadSystems(sdeDir);
    } catch (error) {
      if (error.code !== "ENOENT") onError(error);
      catalogue = null;
    }
    if (!catalogue) retryAt = Date.now() + retryMs;
    loading = null;
  }
  return async function readSystemObjects(solarSystemID) {
    if (!catalogue && !loading && Date.now() >= retryAt) loading = load();
    if (loading) await loading;
    if (!catalogue) return null;
    return catalogue.get(solarSystemID) ?? { celestials: [], stations: [] };
  };
}

module.exports = { createSdeSystemObjects };
