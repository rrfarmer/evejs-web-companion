"use strict";

// characterdata and EveSharper's SdeExtractors use the same export. Only a
// school in schoolMap is a legal birthplace. NPC schools are present too.
const PLAYABLE_RACES = new Set([1, 2, 4, 8]);
const NO_ANCESTRY = 64;

function characterOrigins(data) {
  const entries = (file) => [...data.buildJsonlIndex(file + ".jsonl").values()];
  const name = value => typeof value === "string" ? value : value?.en ?? "";
  const races = entries("races").filter(r => PLAYABLE_RACES.has(r._key)).map(r => ({
    raceID: r._key, raceName: name(r.name), shipTypeID: r.shipTypeID, shipName: data.getTypeName(r.shipTypeID),
  }));
  const playable = new Set(races.map(r => r.raceID));
  const bloodlines = entries("bloodlines").filter(b => playable.has(b.raceID)).map(b => ({
    bloodlineID: b._key, bloodlineName: name(b.name), raceID: b.raceID, corporationID: b.corporationID,
  }));
  const systems = new Map(entries("schoolMap").map(row => [row.schoolID, row.solarSystemID]));
  const schools = entries("schools").filter(s => playable.has(s.raceID) && systems.has(s._key)).map(s => ({
    schoolID: s._key, name: name(s.name), raceID: s.raceID, solarSystemID: systems.get(s._key), corporationID: s.corporationID,
  })).sort((a, b) => a.schoolID - b.schoolID);
  return { races, bloodlines, schools };
}

// ccSvc.CreateCharacterWithDoll. Both appearance fields are optional on
// EveSharper. No QA starting system override is sent.
function characterArguments({ name, raceID, bloodlineID, genderID, ancestryID, schoolID, doll = null, portrait = null }) {
  return [name, raceID, bloodlineID, genderID, ancestryID || NO_ANCESTRY, doll, portrait, schoolID, null, null];
}

module.exports = { characterOrigins, characterArguments };
