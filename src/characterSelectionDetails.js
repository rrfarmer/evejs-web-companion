"use strict";

// What the character selection screen shows of an account's characters that GetCharacterSelectionData does not say:
// the client takes it from its own data (characterSlots.py, SmallCharacterSlot.LoadSlot and CharacterDetailsLocation).
//
//   shipIcons     a ship's silhouette (inventorycommon.typeHelpers.GetHoloIconPath), by its type
//   skillRanks    a skill's rank (the training time multiplier), by its type: the points its levels take
//   stationPlaces where in its system a station is ("VI - 2": the planet, and the moon where there is one)

const ATTRIBUTE_SKILL_TIME_CONSTANT = 275;
const IDS_ASKED_AT_MOST = 50;

/** The positive whole numbers of what was asked, each once, and no more than a screen of characters needs. */
function askedIDs(value) {
  return [...new Set((Array.isArray(value) ? value : []).filter((id) => Number.isSafeInteger(id) && id > 0))].slice(0, IDS_ASKED_AT_MOST);
}

/** GetHoloIconPath: <icon folder>/<hull>_isis.png of the type's graphic; null where the client has none. */
async function shipIcons(clientBuiltData, shipTypeIDs) {
  const icons = Object.fromEntries(shipTypeIDs.map((typeID) => [typeID, null]));
  if (shipTypeIDs.length === 0) return icons;
  const types = (await clientBuiltData.rows("types", shipTypeIDs)) || {};
  const graphicIDs = [...new Set(Object.values(types).map((type) => Number(type?.graphicID)).filter((id) => Number.isSafeInteger(id) && id > 0))];
  const graphics = graphicIDs.length > 0 ? (await clientBuiltData.rows("graphicIDs", graphicIDs)) || {} : {};
  for (const typeID of shipTypeIDs) {
    const graphic = graphics[types[typeID]?.graphicID];
    const folder = graphic?.iconInfo?.folder;
    if (folder && graphic.sofHullName) icons[typeID] = `${String(folder).replace(/\/+$/, "")}/${graphic.sofHullName}_isis.png`;
  }
  return icons;
}

async function skillRanks(clientBuiltData, skillTypeIDs) {
  const ranks = Object.fromEntries(skillTypeIDs.map((typeID) => [typeID, null]));
  if (skillTypeIDs.length === 0) return ranks;
  const dogma = (await clientBuiltData.rows("typeDogma", skillTypeIDs)) || {};
  for (const typeID of skillTypeIDs) {
    const rank = Number(dogma[typeID]?.dogmaAttributes?.find((attribute) => attribute.attributeID === ATTRIBUTE_SKILL_TIME_CONSTANT)?.value);
    if (Number.isFinite(rank) && rank > 0) ranks[typeID] = rank;
  }
  return ranks;
}

/** A station's planet and moon, by number, as the client's map data has them; null for what is no NPC station. */
function stationPlaces(staticData, stations) {
  const places = {};
  for (const { stationID, solarSystemID } of stations) {
    const row = staticData.getSystemStations(solarSystemID).find((station) => Number(station.stationID) === stationID);
    places[stationID] = row ? { celestialIndex: row.celestialIndex, orbitIndex: row.orbitIndex } : null;
  }
  return places;
}

async function characterSelectionDetails({ clientBuiltData, staticData }, asked = {}) {
  const stations = (Array.isArray(asked.stations) ? asked.stations : [])
    .map((station) => ({ stationID: Number(station?.stationID), solarSystemID: Number(station?.solarSystemID) }))
    .filter((station) => [station.stationID, station.solarSystemID].every((id) => Number.isSafeInteger(id) && id > 0))
    .slice(0, IDS_ASKED_AT_MOST);
  const [ships, skills] = await Promise.all([
    shipIcons(clientBuiltData, askedIDs(asked.shipTypeIDs)),
    skillRanks(clientBuiltData, askedIDs(asked.skillTypeIDs)),
  ]);
  return { shipIcons: ships, skillRanks: skills, stationPlaces: stationPlaces(staticData, stations) };
}

module.exports = { characterSelectionDetails, askedIDs };
