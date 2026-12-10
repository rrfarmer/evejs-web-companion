"use strict";

const fs = require("node:fs");
const { appearanceWithModifier, portraitModifierID } = require("./portraitHair");
const { appearanceWithColorSelection, readColors, colorRowValues } = require("./portraitSkinTones");

const lipstick = {
  female: {
    black_matte: "Black", silver_dark_matte: "Dark silver", darkred_matte: "Dark red", darkred_02_matte: "Dark red 02",
    red_matte: "Red", green_matte: "Green", blue_matte: "Blue", silver_light_matte: "Light silver",
    rosie_matte: "Rose", gold_matte: "Gold", pink_matte: "Pink", white_matte: "White",
  },
  male: { dark: "Dark", redish: "Reddish", purplish: "Purplish", blue: "Blue" },
};
const blush = {
  female: { brown: "Brown", red: "Red", purple: "Purple", orange: "Orange", default: "Default", rosie: "Rose" },
  male: { red: "Red", blue: "Blue" },
};
const eyeliner = {
  female: { default: "Black", brown: "Brown", grey: "Grey", white: "White" },
  male: { default: "Default" },
};
const names = {
  aqua: "Aqua", black: "Black", bloodred: "Blood red", blue: "Blue", brown: "Brown", coldgray: "Cold gray",
  gold: "Gold", goldgreen: "Gold green", green: "Green", lightblue: "Light blue", lightgreen: "Light green",
  mossgreen: "Moss green", navyblue: "Navy blue", olivegreen: "Olive green", orange: "Orange", pink: "Pink",
  purple: "Purple", red: "Red", rosered: "Rose red", rustred: "Rust red", silver: "Silver", turkish: "Turkish",
  warmgray: "Warm gray", white: "White", yellow: "Yellow",
};
const shadowPalettes = (keys, suffix) => Object.fromEntries(keys.map(key => [key + suffix, names[key]]));
const eyeshadowOrder = [
  "black", "bloodred", "brown", "rustred", "navyblue", "red", "mossgreen", "pink", "green", "blue", "olivegreen",
  "silver", "warmgray", "coldgray", "rosered", "gold", "purple", "turkish", "lightgreen", "goldgreen", "orange",
  "yellow", "aqua", "lightblue", "white",
];
const eyeshadow = {
  female: shadowPalettes(eyeshadowOrder, "_a"),
  male: { black: "Black", default: "Default", red: "Red", brown: "Brown" },
};
const eyeshadowSecondary = shadowPalettes(["black", "pink", ...eyeshadowOrder.slice(1).filter(key => key !== "pink")], "_bc");
const palettesByCategory = { lipstick, blush, eyeliner, eyeshadow };
const portraitMakeupKinds = Object.keys(palettesByCategory);
const portraitMakeupPresetKinds = ["aging", "freckles", "scarring", "eyebrows"];
const headTattooColors = { white_a: "White", green_a: "Green", red_a: "Red", default_a: "Black", blue_a: "Blue" };
const headTattooType = /^tattoo\/head\/((?:tattooface|tattooelab)[a-z0-9_]+)\/types\/\1\.type$/;

function isPortraitMakeupResource(path) {
  const tattoo = /^res:\/graphics\/character\/(?:female|male)\/paperdoll\/(tattoo\/head\/.+)$/.exec(path);
  if (tattoo) return headTattooType.test(tattoo[1]) || /^tattoo\/head\/colors\/(?:white|green|red|default|blue)_a\.color$/.test(tattoo[1]);
  return /^res:\/graphics\/character\/(female|male)\/paperdoll\/makeup\/(lipstick|blush|eyeliner|eyeshadow)\/(\2_(?:0[1-9]|10))\/(?:types\/\3\.type|[a-z0-9_]+\.color)$/.test(path) ||
    /^res:\/graphics\/character\/(female|male)\/paperdoll\/makeup\/(aging|freckles|scarring|eyebrows)\/(\2_0[1-5])\/types\/\3\.type$/.test(path) ||
    /^res:\/graphics\/character\/female\/paperdoll\/makeup\/eyeshadow\/(?:colors\/[a-z0-9_]+\.color|eyeshadow_(?:0[1-9]|10)\/metadata\.yaml)$/.test(path);
}

function portraitHeadTattooCatalog(model, race, resources, locations, colorLocations, colorNames, fileFor, ownedTypeIDs, nameForType) {
  const category = "tattoo/head";
  const location = Number(Object.entries(locations ?? {}).find(([, row]) => row.modifierKey === category)?.[0]);
  const colorSlots = makeupColorSlots(colorLocations, category);
  const ids = new Map(Object.entries(colorNames ?? {}).map(([id, row]) => [row.colorName?.toLowerCase(), Number(id)]));
  const defaultColorID = ids.get("default_a") ?? 0;
  const root = `res:/graphics/character/${model}/paperdoll/${category}`;
  const indexed = resource => {
    const file = fileFor(resource);
    return Boolean(file && fs.existsSync(file));
  };
  const palettes = model ? Object.entries(headTattooColors).filter(([key]) => ids.has(key) && indexed(`${root}/colors/${key}.color`)) : [];
  const hasGloss = Boolean(colorLocations?.[colorSlots[0]]?.hasGloss);
  const styles = [];
  if (!palettes.length || !colorSlots.length || !Number.isSafeInteger(location)) {
    return { location, colorSlots, hasGloss, defaultColorID, defaultGloss: 0, styles };
  }
  const gender = model === "female" ? 0 : 1;
  const factions = { a: "Amarr", c: "Caldari", g: "Gallente", m: "Minmatar" };
  const choices = Object.entries(resources ?? {}).flatMap(([id, row]) => {
    if (row.resGender !== gender || row.empireRestrictions?.includes(race) ||
        (row.typeID != null && !ownedTypeIDs?.has(row.typeID))) return [];
    const path = row.resPath?.toLowerCase();
    const name = headTattooType.exec(path)?.[1];
    if (!name || !indexed(`${root}/${name}/types/${name}.type`)) return [];
    const stock = /^tattoo(face|elab)([acgm])(\d+)(r)?$/.exec(name);
    const label = stock ? `${factions[stock[2]]}${stock[1] === "elab" ? " elaborate" : ""} ${Number(stock[3])}${stock[4] ? " (mirrored)" : ""}` : `Tattoo ${id}`;
    return [{ id: Number(id), style: name, name: nameForType(row.typeID) ?? label, owned: row.typeID != null,
      palettes: palettes.map(([key, title]) => ({ id: ids.get(key), name: title, tattooPalette: key,
        asset: `/client-assets/portrait-head/${model}/tattoo/head/${name}.json` })) }];
  });
  choices.sort((a, b) => Number(b.owned) - Number(a.owned) || a.style.localeCompare(b.style, "en"));
  return { location, colorSlots, hasGloss, defaultColorID, defaultGloss: 0, styles: choices };
}

function portraitMakeupStyles(kind, model, race, resources, fileFor) {
  if (!model) return [];
  const gender = model === "female" ? 0 : 1;
  const root = `res:/graphics/character/${model}/paperdoll/makeup/${kind}`;
  return Object.entries(resources ?? {}).flatMap(([id, row]) => {
    if (row.resGender !== gender || row.typeID != null || row.empireRestrictions?.includes(race)) return [];
    const match = /^makeup\/(lipstick|blush|eyeliner|eyeshadow|aging|freckles|scarring|eyebrows)\/(\1_(?:0[1-9]|10))\/types\/\2\.type$/.exec(row.resPath?.toLowerCase());
    if (match?.[1] !== kind) return [];
    const style = match[2];
    const file = fileFor(`${root}/${style}/types/${style}.type`);
    return file && fs.existsSync(file) ? [{ id: Number(id), style }] : [];
  }).sort((a, b) => a.style.localeCompare(b.style));
}

function portraitMakeupPresetCatalog(kind, model, race, resources, locations, colorLocations, fileFor) {
  const category = `makeup/${kind}`;
  const location = Number(Object.entries(locations ?? {}).find(([, row]) => row.modifierKey === category)?.[0]);
  const colorSlots = makeupColorSlots(colorLocations, category);
  const styles = Number.isSafeInteger(location) ? portraitMakeupStyles(kind, model, race, resources, fileFor)
    .map(({ id, style }) => ({ id, asset: `/client-assets/portrait-head/${model}/makeup/${kind}/${style}/default.json` })) : [];
  return { location, styles, colorSlots };
}

function makeupColorSlots(colorLocations, category) {
  return Object.entries(colorLocations ?? {}).filter(([, row]) =>
    row.colorKey === category || row.colorKey === `paperdoll/${category}`)
    .sort(([, a], [, b]) => Number(b.colorKey === category) - Number(a.colorKey === category))
    .map(([id]) => Number(id));
}

function portraitMakeupCatalog(kind, model, race, resources, locations, colorLocations, colorNames, fileFor) {
  const category = `makeup/${kind}`;
  const location = Number(Object.entries(locations ?? {}).find(([, row]) => row.modifierKey === category)?.[0]);
  const colorSlots = makeupColorSlots(colorLocations, category);
  const hasGloss = Boolean(colorLocations?.[colorSlots[0]]?.hasGloss);
  if (!model || !Number.isSafeInteger(location) || !colorSlots.length) return { location, colorSlots, hasGloss, styles: [] };

  const root = `res:/graphics/character/${model}/paperdoll/${category}`;
  const exists = path => {
    const file = fileFor(path);
    return Boolean(file && fs.existsSync(file));
  };
  const ids = new Map(Object.entries(colorNames ?? {}).map(([id, row]) => [row.colorName?.toLowerCase(), Number(id)]));
  // The native palette keeps the default swatch when the authored black triplet is identical.
  const blackAlias = kind === "eyeliner" && model === "female" && ids.has("default")
    ? { from: ids.get("black"), to: ids.get("default") } : null;
  const stock = portraitMakeupStyles(kind, model, race, resources, fileFor);
  const femaleEyeShadow = kind === "eyeshadow" && model === "female";
  const swatches = Object.entries(palettesByCategory[kind][model]).filter(([key]) => ids.has(key) && (femaleEyeShadow
    ? exists(`${root}/colors/${key}.color`) : stock.some(({ style }) => exists(`${root}/${style}/${key}.color`))));
  const secondary = femaleEyeShadow ? Object.entries(eyeshadowSecondary).flatMap(([key, name]) =>
    ids.has(key) && exists(`${root}/colors/${key}.color`) ? [{ id: ids.get(key), name, key }] : []) : [];
  const supportsSecondary = style => {
    if (!secondary.length) return false;
    const metadata = fileFor(`${root}/${style}/metadata.yaml`);
    return !metadata || !fs.existsSync(metadata) ||
      Number(/^numColorAreas:\s*(\d+)/m.exec(fs.readFileSync(metadata, "utf8"))?.[1] ?? 3) > 1;
  };
  const styles = swatches.length ? stock.map(({ id, style }) => ({
    id, style, name: `Style ${Number(style.slice(-2))}`,
    palettes: swatches.map(([key, name]) => ({
      id: ids.get(key), name, asset: `/client-assets/portrait-head/${model}/makeup/${kind}/${style}/${key}.json`,
    })),
    ...(supportsSecondary(style) ? { secondaryPalettes: secondary } : {}),
  })) : [];
  return { location, colorSlots, hasGloss, styles, blackAlias };
}

function makeupSelection(appearance, { location, colorSlots, hasGloss, blackAlias, defaultColorID = 0, defaultGloss = 0.5 }) {
  const styleID = portraitModifierID(appearance, location);
  const fields = readColors(appearance)?.rows.map(colorRowValues).find(row => colorSlots.includes(row?.[1]));
  const unit = (field, fallback) => {
    const value = field?.type === "real" ? field.value : field;
    return Number.isFinite(value) && value >= 0 && value <= 1 ? value : fallback;
  };
  const canonical = fields && fields[1] === colorSlots[0];
  const colorID = fields?.[2] || (styleID ? defaultColorID : 0);
  return { styleID, colorID: blackAlias?.from === colorID ? blackAlias.to : colorID,
    secondaryID: fields?.[3] ?? 0,
    weight: canonical ? unit(fields[4], 1) : styleID ? 1 : 0,
    gloss: hasGloss && styleID ? (canonical ? unit(fields[5], defaultGloss) : defaultGloss) : 0 };
}

function validMakeupSelection(selection, { location, colorSlots, hasGloss, styles }) {
  const style = styles.find(style => style.id === selection.styleID);
  const secondaryID = selection.secondaryID ?? 0;
  return Number.isSafeInteger(location) && colorSlots.length > 0 && (hasGloss || selection.gloss === 0) &&
    (secondaryID === 0 || style?.secondaryPalettes?.some(palette => palette.id === secondaryID)) && (selection.styleID === 0
    ? selection.colorID === 0 && selection.weight === 0 && selection.gloss === 0
    : style?.palettes.some(palette => palette.id === selection.colorID));
}

function appearanceWithMakeup(appearance, { location, colorSlots }, { styleID, colorID, weight, gloss, secondaryID = 0 }) {
  const modified = appearanceWithModifier(appearance, location, styleID, 0);
  return modified && appearanceWithColorSelection(modified, colorSlots, colorID, weight, gloss, secondaryID);
}

function makeupSaved(appearance, catalog, selection) {
  const saved = makeupSelection(appearance, catalog);
  return saved.styleID === selection.styleID && saved.colorID === selection.colorID && saved.secondaryID === (selection.secondaryID ?? 0) &&
    saved.weight === selection.weight && saved.gloss === selection.gloss;
}

module.exports = { portraitMakeupKinds, portraitMakeupPresetKinds, isPortraitMakeupResource, portraitMakeupCatalog, portraitHeadTattooCatalog, headTattooType,
  portraitMakeupPresetCatalog, makeupSelection, validMakeupSelection,
  appearanceWithMakeup, makeupSaved };
