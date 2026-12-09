"use strict";

const fs = require("node:fs");

const portraitSleeveSlots = { leftArmTattoo: "armleft", rightArmTattoo: "armright" };

function portraitSleeveStyle(path, model, side) {
  const match = /^tattoo\/(arm(left|right))\/(sleeve(?:0[1-9]|1[0-5]))\/(?:type|types)\/\3_([fm])_\2\.type$/.exec(path);
  return match?.[1] === side && match?.[4] === model[0] ? match[3] : null;
}

function portraitSleeveAsset(model, side, style) {
  return `/client-assets/portrait-head/${model}/tattoo/${side}/${style}.json`;
}

function isPortraitSleeveType(path) {
  const match = /^res:\/graphics\/character\/(female|male)\/paperdoll\/(tattoo\/(armleft|armright)\/.+)$/.exec(path);
  return Boolean(match && portraitSleeveStyle(match[2], match[1], match[3]));
}

function portraitSleeveChoices(side, resources, model, race, ownedTypeIDs, fileFor, nameForType) {
  if (!model || !ownedTypeIDs?.size) return [];
  const gender = model === "female" ? 0 : 1;
  return Object.entries(resources ?? {}).flatMap(([id, row]) => {
    if (row.resGender !== gender || !ownedTypeIDs.has(row.typeID) || row.empireRestrictions?.includes(race)) return [];
    const path = row.resPath?.toLowerCase();
    const style = portraitSleeveStyle(path, model, side);
    if (!style) return [];
    const file = fileFor(`res:/graphics/character/${model}/paperdoll/${path}`);
    if (!file || !fs.existsSync(file)) return [];
    return [{ id: Number(id), name: nameForType(row.typeID) ?? `Sleeve ${style.slice(-2)}`,
      asset: portraitSleeveAsset(model, side, style) }];
  }).sort((a, b) => a.asset.localeCompare(b.asset, "en"));
}

module.exports = { portraitSleeveSlots, portraitSleeveAsset, portraitSleeveStyle, portraitSleeveChoices, isPortraitSleeveType };
