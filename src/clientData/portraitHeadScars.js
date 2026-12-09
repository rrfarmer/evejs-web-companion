"use strict";

const fs = require("node:fs");
const headScarKey = /^(heroscar(?:0[1-9]|1[0-8]))\/(\1_v[01])$/;
// Region pairs follow the native SCARGROUPS table in style and variation order.
const regions = [
  ["Right eye", "Left eye"], ["Mouth", "Mouth"], ["Right cheek", "Left cheek"], ["Left cheek", "Right cheek"],
  ["Forehead", "Forehead"], ["Left cheek", "Right cheek"], ["Left cheek", "Right cheek"], ["Chin", "Chin"],
  ["Right eye", "Left eye"], ["Nose", "Nose"], ["Forehead", "Forehead"], ["Nose", "Nose"],
  ["Right cheek", "Left cheek"], ["Right cheek", "Left cheek"], ["Left cheek", "Right cheek"], ["Right cheek", "Left cheek"],
  ["Right cheek", "Left cheek"], ["Forehead", "Forehead"],
];

function portraitHeadScarKey(resourcePath) {
  const match = /^scars\/head\/([^/]+)\/types\/([^/]+)\.type$/.exec(resourcePath);
  const key = match && `${match[1]}/${match[2]}`;
  return key && headScarKey.test(key) ? key : null;
}

function portraitHeadScarAsset(model, key) {
  return `/client-assets/portrait-head/${model}/scars/head/${key}.json`;
}

function isPortraitHeadScarType(path) {
  const match = /^res:\/graphics\/character\/(?:female|male)\/paperdoll\/(scars\/head\/.+)$/.exec(path);
  return Boolean(match && portraitHeadScarKey(match[1]));
}

function portraitHeadScarCatalog(model, race, resources, locations, fileFor) {
  const location = Number(Object.entries(locations ?? {}).find(([, row]) => row.modifierKey === "scars/head")?.[0]);
  if (!model || !Number.isSafeInteger(location)) return { location, styles: [], colorSlots: [] };
  const gender = model === "female" ? 0 : 1;
  const styles = Object.entries(resources ?? {}).flatMap(([id, resource]) => {
    if (resource.resGender !== gender || resource.typeID != null || resource.empireRestrictions?.includes(race)) return [];
    const path = resource.resPath?.toLowerCase();
    const key = portraitHeadScarKey(path);
    if (!key) return [];
    const file = fileFor(`res:/graphics/character/${model}/paperdoll/${path}`);
    if (!file || !fs.existsSync(file)) return [];
    const style = key.slice(8, 10), variant = Number(key.at(-1));
    const pair = regions[Number(style) - 1];
    const name = `${pair[variant]} scar ${style}${pair[0] === pair[1] ? (variant ? "B" : "A") : ""}`;
    return [{ id: Number(id), name, key, asset: portraitHeadScarAsset(model, key) }];
  }).sort((a, b) => a.key.localeCompare(b.key, "en")).map(({ id, name, asset }) => ({ id, name, asset }));
  return { location, styles, colorSlots: [] };
}

module.exports = { headScarKey, portraitHeadScarKey, portraitHeadScarAsset, isPortraitHeadScarType, portraitHeadScarCatalog };
