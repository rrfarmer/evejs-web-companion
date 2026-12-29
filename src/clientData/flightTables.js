"use strict";

// The offline flight profile reads the public JSONL export directly. Only
// project the indexes needed by the bridge, and keep the originals shared
// with the map and dogma readers. No emulator database access.
function createFlightTables({ buildJsonlIndex, getLocalizedReferenceName, NPC_STATION_NAME_LABELS: labels }) {
  const tables = new Map();
  const stationTemplates = {
    [labels.planet]: "{solarSystemID} {romanCelestialIndex}",
    [labels.moon]: "{solarSystemID} {romanCelestialIndex} - Moon {orbitIndex}",
    [labels.station]: "{orbitName} - {npcOrganizationName} {operationName}",
    [labels.stationWithoutOperation]: "{orbitName} - {npcOrganizationName}",
  };

  function project(name) {
    switch (name) {
      case "clientTypeLists": {
        // JSONL omits empty dimensions. A named empty list is valid, while a
        // missing or malformed list must not authorize a trade or an unfit.
        const fields = ["includedCategoryIDs", "excludedCategoryIDs", "includedGroupIDs",
          "excludedGroupIDs", "includedTypeIDs", "excludedTypeIDs"];
        const typeLists = [];
        for (const [listID, row] of buildJsonlIndex("typeLists.jsonl")) {
          if (!fields.every(key => row[key] === undefined ||
            (Array.isArray(row[key]) && row[key].every(id => Number.isSafeInteger(id) && id > 0)))) continue;
          const list = { listID, name: row.name };
          for (const key of fields) list[key] = row[key] ?? [];
          typeLists.push(list);
        }
        return { typeLists };
      }
      case "itemTypes": {
        const groups = buildJsonlIndex("groups.jsonl");
        const types = Array.from(buildJsonlIndex("types.jsonl"), ([typeID, row]) => {
          const group = groups.get(row.groupID);
          return {
            ...row, typeID, name: row.name?.en, description: row.description?.en,
            groupName: group?.name?.en, categoryID: group?.categoryID,
          };
        });
        return { types };
      }
      case "industryBlueprints": {
        const types = buildJsonlIndex("types.jsonl");
        const blueprintDefinitions = [];
        for (const [blueprintTypeID, data] of buildJsonlIndex("blueprints.jsonl")) {
          const activities = data.activities;
          if (!activities || typeof activities !== "object" || Array.isArray(activities)) continue;
          // Invention creates copies. Only manufacturing and reactions produce the item itself.
          const products = (activities.manufacturing ?? activities.reaction)?.products;
          const productTypeID = products?.length === 1 ? products[0]?.typeID ?? null : null;
          blueprintDefinitions.push({
            blueprintTypeID,
            published: types.get(blueprintTypeID)?.published === true,
            blueprintName: types.get(blueprintTypeID)?.name?.en ?? null,
            productTypeID,
            productName: types.get(productTypeID)?.name?.en ?? null,
            maxProductionLimit: data.maxProductionLimit ?? null,
            activities,
          });
        }
        return { blueprintDefinitions };
      }
      case "skillTypes":
        return { skills: read("itemTypes").types.filter(row => row.categoryID === 16) };
      case "characters": {
        const characters = {};
        for (const [characterID, row] of buildJsonlIndex("npcCharacters.jsonl")) {
          if (row.name?.en) characters[characterID] = { ...row, characterID, characterName: row.name.en };
        }
        return { characters };
      }
      case "agentAuthority": {
        const agentsByID = {};
        const stations = buildJsonlIndex("npcStations.jsonl");
        const corporations = buildJsonlIndex("npcCorporations.jsonl");
        for (const row of Object.values(read("characters").characters)) {
          if (!row.agent) continue;
          const station = stations.get(row.locationID);
          agentsByID[row.characterID] = {
            ...row.agent, agentID: row.characterID, ownerName: row.characterName,
            corporationID: row.corporationID, factionID: corporations.get(row.corporationID)?.factionID,
            stationID: station ? row.locationID : null, solarSystemID: station?.solarSystemID,
          };
        }
        return { agentsByID };
      }
      case "factions":
        return { records: Array.from(buildJsonlIndex("factions.jsonl"), ([factionID, row]) => ({ ...row, factionID })) };
      case "packagedVolumes": {
        // The export already resolves group overrides to a volume per type.
        // Inventory uses the quantity of a plastic wrap (3468) for its volume.
        const byType = new Map();
        for (const [typeID, row] of buildJsonlIndex("types.jsonl")) {
          if (Number.isFinite(row.packagedVolume)) byType.set(typeID, row.packagedVolume);
        }
        return { byType, byGroup: new Map(), plasticWrapTypeID: 3468 };
      }
      case "typeDogma": {
        const typesByTypeID = {};
        const effectTypesByID = {};
        for (const [typeID, row] of buildJsonlIndex("typeDogma.jsonl")) {
          typesByTypeID[typeID] = {
            typeID,
            effects: (row.dogmaEffects ?? []).map(effect => effect.effectID),
            attributes: Object.fromEntries((row.dogmaAttributes ?? []).map(attr => [attr.attributeID, attr.value])),
          };
        }
        for (const [effectID, row] of buildJsonlIndex("dogmaEffects.jsonl")) {
          effectTypesByID[effectID] = { ...row, effectID };
        }
        return { typesByTypeID, effectTypesByID };
      }
      case "solarSystems":
        return { solarSystems: Array.from(buildJsonlIndex("mapSolarSystems.jsonl"), ([solarSystemID, row]) => ({
          ...row, solarSystemID, solarSystemName: row.name?.en, security: row.securityStatus,
        })) };
      case "stations": {
        const systems = buildJsonlIndex("mapSolarSystems.jsonl");
        const regions = buildJsonlIndex("mapRegions.jsonl");
        return { stations: Array.from(buildJsonlIndex("npcStations.jsonl"), ([stationID, row]) => {
          const system = systems.get(row.solarSystemID);
          return {
            ...row, stationID, stationTypeID: row.typeID, corporationID: row.ownerID,
            solarSystemName: system?.name?.en, security: system?.securityStatus,
            regionID: system?.regionID, regionName: regions.get(system?.regionID)?.name?.en,
            constellationID: system?.constellationID,
            stationName: getLocalizedReferenceName("localizedStation", stationID, "en", stationTemplates),
          };
        }) };
      }
      case "stargates":
        return { stargates: Array.from(buildJsonlIndex("mapStargates.jsonl"), ([itemID, row]) => ({
          ...row, itemID, destinationID: row.destination?.stargateID, destinationSolarSystemID: row.destination?.solarSystemID,
        })) };
      default:
        return {};
    }
  }

  function read(name) {
    if (!tables.has(name)) tables.set(name, project(name));
    return tables.get(name);
  }
  return read;
}

module.exports = { createFlightTables };
