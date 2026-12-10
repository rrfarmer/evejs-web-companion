"use strict";

const fs = require("node:fs");

// character.py GetCharacterColorVariations filters the installed skin tones by bloodline.
const bloodlinePrefixes = new Map([
  [1, "deteis"], [2, "civire"], [3, "sebiestor"], [4, "brutor"], [5, "amarr"], [6, "nikunni"],
  [7, "gallente"], [8, "intaki"], [11, "achura"], [12, "jinmei"], [13, "khanid"], [14, "vherokior"],
]);
const shades = [
  ["light", "Light"], ["midlight", "Medium light"], ["default", "Standard"],
  ["middark", "Medium dark"], ["dark", "Dark"],
];
const complexionGroups = { 1: "cd", 2: "cc", 3: "ms", 4: "mb", 5: "aa", 6: "an", 7: "gg", 8: "gi",
  11: "ca", 12: "gjm", 13: "ak", 14: "mv" };
const complexionSwatches = [
  [173, 148, 141], [184, 142, 120], [161, 134, 106], [143, 117, 104], [148, 113, 91], [130, 102, 86],
  [129, 95, 83], [119, 92, 73], [104, 79, 63], [89, 65, 58], [71, 51, 46],
  [58, 41, 36], [46, 35, 31], [40, 30, 29],
];
const colorRowType = "eve.common.script.paperDoll.paperDollDefinitions.ColorSelectionRow";

function readColors(payload) {
  const entries = payload?.type === "object" && payload.args?.type === "dict" ? payload.args.entries : null;
  const colors = entries?.find(([name]) => name === "colors")?.[1];
  return colors?.type === "list" && Array.isArray(colors.items) ? { entries, rows: colors.items } : null;
}

function colorRowValues(row) {
  const fields = row?.header?.[0];
  return row?.type === "objectex2" && fields?.[0]?.value === colorRowType ? fields : null;
}

function portraitColorID(payload, locations) {
  for (const row of readColors(payload)?.rows ?? []) {
    const values = colorRowValues(row);
    if (values && locations.includes(values[1])) return values[2];
  }
  return 0;
}

function appearanceWithColorSelection(payload, locations, colorID, weight = 0, gloss = 0, secondaryID = 0) {
  const existing = readColors(payload);
  if (!existing && payload !== null) return null;
  const colors = (existing?.rows ?? []).filter(row => !locations.includes(colorRowValues(row)?.[1]));
  const realIfNeeded = value => Number.isInteger(value) ? value : { type: "real", value };
  if (colorID) colors.push({ type: "objectex2",
    header: [[{ type: "token", value: colorRowType }, locations[0], colorID, secondaryID, realIfNeeded(weight), realIfNeeded(gloss)]],
    list: [], dict: [] });
  const entries = existing ? existing.entries.filter(([key]) => key !== "colors") : [
    ["appearance", { type: "objectex2", header: [[{ type: "token", value: "eve.common.script.paperDoll.paperDollDefinitions.AppearanceRow" }, 0]], list: [], dict: [] }],
    ["modifiers", { type: "list", items: [] }],
    ["sculpts", { type: "list", items: [] }],
  ];
  return { type: "object", name: payload?.name ?? "util.KeyVal", args: {
    type: "dict", entries: [...entries, ["colors", { type: "list", items: colors }]],
  } };
}

function readSkinColors(file) {
  if (!file) return null;
  let contents;
  try { contents = fs.readFileSync(file, "utf8"); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
  const rows = Array.from(contents.split(/^pattern:/m, 1)[0].matchAll(/^- !!python\/tuple \[([^\]]+)\]/gm), match =>
    match[1].split(",").slice(0, 3).map(Number));
  return rows.length === 3 && rows.every(row => row.length === 3 && row.every(value => value >= 0 && value <= 1)) ? rows : null;
}

function complexionCatalog(bloodline, model, race, resources, locations, fileFor) {
  const location = Number(Object.entries(locations ?? {}).find(([, row]) => row.modifierKey === "skintype")?.[0]);
  const group = complexionGroups[bloodline], prefix = bloodlinePrefixes.get(bloodline);
  if (!group || !prefix || !model || !Number.isSafeInteger(location)) return { location, styles: [] };
  const gender = model === "female" ? 0 : 1;
  const root = `res:/graphics/character/${model}/paperdoll/skintype/${group}`;
  const stem = `skintype/${group}/types/skintype_${model[0]}_${prefix}_`;
  const styles = Object.entries(resources ?? {}).flatMap(([id, row]) => {
    const source = row.resPath?.toLowerCase();
    if (row.resGender !== gender || row.typeID != null || row.empireRestrictions?.includes(race) || !source?.startsWith(stem)) return [];
    const suffix = /^(0[1-9]|1[0-4])\.type$/.exec(source.slice(stem.length))?.[1];
    if (!suffix) return [];
    const index = Number(suffix);
    const type = fileFor(`${root}/types/${source.split("/").at(-1)}`);
    if (!type || !fs.existsSync(type)) return [];
    const colors = readSkinColors(fileFor(`${root}/c${index}.color`));
    return colors ? [{ id: Number(id), name: `Tone ${index}`, index, colors,
      swatch: complexionSwatches[index - 1].map(value => value / 255),
      asset: `/client-assets/portrait-head/${model}/complexion/${group}.json` }] : [];
  }).sort((a, b) => a.index - b.index);
  return { location, styles };
}

function skinToneLocations(locations) {
  return Object.entries(locations ?? {}).filter(([, row]) =>
    row.colorKey === "skintone" || row.colorKey === "paperdoll/skintone").map(([id]) => Number(id));
}

function skinToneCatalog(bloodline, gender, colorNames, fileFor) {
  const prefix = bloodlinePrefixes.get(bloodline);
  if (!prefix) return [];
  const ids = new Map(Object.entries(colorNames ?? {}).map(([id, row]) => [row.colorName, Number(id)]));
  return shades.flatMap(([shade, name]) => {
    const key = `${prefix}_${shade}`;
    const id = ids.get(key);
    const file = id && fileFor(`res:/graphics/character/${gender}/paperdoll/skintone/basic/${key}.color`);
    const colors = readSkinColors(file);
    return colors ? [{ id, name, colors }] : [];
  });
}

module.exports = { appearanceWithSkinTone: appearanceWithColorSelection, skinToneCatalog, skinToneLocations, complexionCatalog, skinToneID: portraitColorID,
  portraitColorID, appearanceWithColorSelection, readColors, colorRowValues };
