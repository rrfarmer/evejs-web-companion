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
        const orbit = {
          typeID: row.typeID,
          orbitID: row.orbitID ?? null,
          orbitIndex: row.orbitIndex ?? null,
          celestialIndex: row.celestialIndex ?? null,
        };
        if (groupID === null) {
          system.stations.push({ stationID: row._key, ...orbit });
        } else {
          system.celestials.push({
            celestialID: row._key, celestialNameID: row.destination?.solarSystemID ?? null,
            groupID, ...orbit,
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

function createSdeSystemObjects(sdeDir) {
  let systems;
  return async function readSystemObjects(solarSystemID) {
    systems ??= loadSystems(sdeDir).catch(error => {
      if (error.code === "ENOENT") return null;
      systems = undefined;
      throw error;
    });
    const catalogue = await systems;
    if (!catalogue) return null;
    return catalogue.get(solarSystemID) ?? { celestials: [], stations: [] };
  };
}

module.exports = { createSdeSystemObjects };
