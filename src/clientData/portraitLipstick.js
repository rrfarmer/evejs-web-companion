"use strict";

const fs = require("node:fs");
const { appearanceWithModifier, portraitModifierID } = require("./portraitHair");
const { appearanceWithColorSelection, readColors, colorRowValues } = require("./portraitSkinTones");

const category = "makeup/lipstick";
const labels = {
  female: {
    black_matte: "Black", silver_dark_matte: "Dark silver", darkred_matte: "Dark red", darkred_02_matte: "Dark red 02",
    red_matte: "Red", green_matte: "Green", blue_matte: "Blue", silver_light_matte: "Light silver",
    rosie_matte: "Rose", gold_matte: "Gold", pink_matte: "Pink", white_matte: "White",
  },
  male: { dark: "Dark", redish: "Reddish", purplish: "Purplish", blue: "Blue" },
};

function isPortraitLipstickResource(path) {
  return /^res:\/graphics\/character\/(female|male)\/paperdoll\/makeup\/lipstick\/(lipstick_0[1-5])\/(?:types\/\2\.type|[a-z0-9_]+\.color)$/.test(path);
}

function portraitLipstickCatalog(model, race, resources, locations, colorLocations, colorNames, fileFor) {
  const location = Number(Object.entries(locations ?? {}).find(([, row]) => row.modifierKey === category)?.[0]);
  const colorSlots = Object.entries(colorLocations ?? {}).filter(([, row]) =>
    row.colorKey === category || row.colorKey === `paperdoll/${category}`)
    .sort(([, a], [, b]) => Number(b.colorKey === category) - Number(a.colorKey === category))
    .map(([id]) => Number(id));
  if (!model || !Number.isSafeInteger(location) || !colorSlots.length) return { location, colorSlots, styles: [] };

  const root = `res:/graphics/character/${model}/paperdoll/${category}`;
  const exists = path => {
    const file = fileFor(path);
    return Boolean(file && fs.existsSync(file));
  };
  const ids = new Map(Object.entries(colorNames ?? {}).map(([id, row]) => [row.colorName?.toLowerCase(), Number(id)]));
  const gender = model === "female" ? 0 : 1;
  const styles = Object.entries(resources ?? {}).flatMap(([id, row]) => {
    if (row.resGender !== gender || row.typeID != null || row.empireRestrictions?.includes(race)) return [];
    const style = /^makeup\/lipstick\/(lipstick_0[1-5])\/types\/\1\.type$/.exec(row.resPath?.toLowerCase())?.[1];
    if (!style || !exists(`${root}/${style}/types/${style}.type`)) return [];
    const palettes = Object.entries(labels[model]).flatMap(([key, name]) => ids.has(key) && exists(`${root}/${style}/${key}.color`)
      ? [{ id: ids.get(key), name, asset: `/client-assets/portrait-head/${model}/makeup/lipstick/${style}/${key}.json` }] : []);
    return palettes.length ? [{ id: Number(id), name: `Style ${Number(style.slice(-2))}`, style, palettes }] : [];
  }).sort((a, b) => a.style.localeCompare(b.style));
  return { location, colorSlots, styles };
}

function lipstickSelection(appearance, { location, colorSlots }) {
  const styleID = portraitModifierID(appearance, location);
  const fields = readColors(appearance)?.rows.map(colorRowValues).find(row => colorSlots.includes(row?.[1]));
  const unit = (field, fallback) => {
    const value = field?.type === "real" ? field.value : field;
    return Number.isFinite(value) && value >= 0 && value <= 1 ? value : fallback;
  };
  const canonical = fields && fields[1] === colorSlots[0];
  return { styleID, colorID: fields?.[2] ?? 0, weight: canonical ? unit(fields[4], 1) : styleID ? 1 : 0,
    gloss: canonical ? unit(fields[5], 0.5) : styleID ? 0.5 : 0 };
}

function validLipstickSelection(selection, { location, colorSlots, styles }) {
  return Number.isSafeInteger(location) && colorSlots.length > 0 && (selection.styleID === 0
    ? selection.colorID === 0 && selection.weight === 0 && selection.gloss === 0
    : styles.find(style => style.id === selection.styleID)?.palettes.some(palette => palette.id === selection.colorID));
}

function appearanceWithLipstick(appearance, { location, colorSlots }, { styleID, colorID, weight, gloss }) {
  const modified = appearanceWithModifier(appearance, location, styleID, 0);
  return modified && appearanceWithColorSelection(modified, colorSlots, colorID, weight, gloss);
}

function lipstickSaved(appearance, catalog, selection) {
  const saved = lipstickSelection(appearance, catalog);
  return saved.styleID === selection.styleID && saved.colorID === selection.colorID &&
    saved.weight === selection.weight && saved.gloss === selection.gloss;
}

module.exports = { isPortraitLipstickResource, portraitLipstickCatalog, lipstickSelection, validLipstickSelection,
  appearanceWithLipstick, lipstickSaved };
