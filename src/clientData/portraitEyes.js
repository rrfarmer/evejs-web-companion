"use strict";

const fs = require("node:fs");

const paletteLabels = {
  blue_abc: "Blue", brown_abc: "Brown", darkblue_abc: "Dark blue", darkbrown_abc: "Dark brown",
  darkgray_abc: "Dark gray", darkgreen_abc: "Dark green", grayblue_abc: "Gray blue", gray_abc: "Gray",
  greenblue_abc: "Green blue", green_abc: "Green", hazel_abc: "Hazel", iceblue_abc: "Ice blue",
  redbrown_abc: "Red brown",
};

function isPortraitEyeResource(path) {
  return /^res:\/graphics\/character\/(female|male)\/paperdoll\/makeup\/eyes\/(?:eyes_[a-z0-9_]+\/(?:types\/eyes_[a-z0-9_]+\.type|[a-z0-9_]+\.color)|colors\/[a-z0-9_]+\.color)$/.test(path);
}

function portraitEyeCatalog(model, race, resources, locations, colorLocations, colorNames, fileFor) {
  const location = Number(Object.entries(locations ?? {}).find(([, row]) => row.modifierKey === "makeup/eyes")?.[0]);
  const colorSlots = Object.entries(colorLocations ?? {})
    .filter(([, row]) => row.colorKey === "makeup/eyes" || row.colorKey === "paperdoll/makeup/eyes")
    .map(([id]) => Number(id)).sort((a, b) => a - b);
  if (!model || !Number.isSafeInteger(location) || !colorSlots.length) return { location, colorSlots, styles: [] };

  const gender = model === "female" ? 0 : 1;
  const root = `res:/graphics/character/${model}/paperdoll/makeup/eyes`;
  const exists = path => {
    const file = fileFor(path);
    return Boolean(file && fs.existsSync(file));
  };
  const palettes = Object.entries(colorNames ?? {}).flatMap(([id, row]) => {
    const key = row.colorName?.toLowerCase();
    return Object.hasOwn(paletteLabels, key) ? [{ id: Number(id), key, name: paletteLabels[key] }] : [];
  });
  const stock = palettes.filter(palette => exists(`${root}/colors/${palette.key}.color`));
  const styles = Object.entries(resources ?? {}).flatMap(([id, row]) => {
    if (row.resGender !== gender || row.typeID != null || row.empireRestrictions?.includes(race)) return [];
    const path = row.resPath?.toLowerCase();
    const style = /^makeup\/eyes\/(eyes_(?:0[1-9]|10))\/types\/\1\.type$/.exec(path)?.[1];
    if (!style || !exists(`${root}/${style}/types/${style}.type`)) return [];
    return stock.length ? [{ id: Number(id), name: `Style ${Number(style.slice(5))}`, style,
      palettes: stock.map(({ id, key, name }) => ({ id, name, asset: `/client-assets/portrait-head/${model}/eyes/${style}/${key}.json` })) }] : [];
  }).sort((a, b) => a.style.localeCompare(b.style));
  return { location, colorSlots, styles };
}

module.exports = { isPortraitEyeResource, portraitEyeCatalog };
