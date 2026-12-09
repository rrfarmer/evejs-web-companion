"use strict";

const fs = require("node:fs");
const portraitAugmentationCategories = {
  faceAugmentation: "augmentations",
  bodyAugmentation: "bodyaugmentations",
  leftProsthetic: "armleft",
  rightProsthetic: "armright",
};

function portraitAugmentationResource(resourcePath) {
  const match = /^makeup\/(augmentations\/face_(?:01|paint_[fm]01)|bodyaugmentations\/bodyaugmentation_[fm]01|armleft\/cyborgarm[fm]01_l|armright\/cyborgarm[fm]01_r)\/types\/([a-z0-9_ ]+)\.type$/.exec(resourcePath);
  if (!match) return null;
  const [category, style] = match[1].split("/");
  return { category, variant: `${style}/${encodeURIComponent(match[2])}` };
}

function isPortraitAugmentationType(path) {
  const match = /^res:\/graphics\/character\/(?:female|male)\/paperdoll\/(.+)$/.exec(path);
  return Boolean(match && portraitAugmentationResource(match[1]));
}

function portraitAugmentationChoices(category, resources, model, race, ownedTypeIDs, fileFor, nameForType) {
  if (!model || !ownedTypeIDs?.size) return [];
  const gender = model === "female" ? 0 : 1;
  return Object.entries(resources ?? {}).flatMap(([id, row]) => {
    if (row.resGender !== gender || !ownedTypeIDs.has(row.typeID) || row.empireRestrictions?.includes(race)) return [];
    const path = row.resPath?.toLowerCase();
    const augmentation = portraitAugmentationResource(path);
    if (augmentation?.category !== category) return [];
    const file = fileFor(`res:/graphics/character/${model}/paperdoll/${path}`);
    if (!file || !fs.existsSync(file)) return [];
    return [{ id: Number(id), name: nameForType(row.typeID) ?? `Augmentation ${id}`,
      asset: `/client-assets/portrait-head/${model}/makeup/${category}/${augmentation.variant}.json` }];
  }).sort((a, b) => a.asset.localeCompare(b.asset, "en"));
}

module.exports = { portraitAugmentationCategories, portraitAugmentationResource, isPortraitAugmentationType, portraitAugmentationChoices };
