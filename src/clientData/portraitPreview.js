"use strict";

const { readModifiers, modifierValues, portraitHairStyle, portraitBeardStyle } = require("./portraitHair");
const { readColors, colorRowValues } = require("./portraitSkinTones");
const { portraitHairDarkness } = require("./portraitHairColors");
const { portraitApparelPath } = require("./portraitApparel");
const { portraitAugmentationCategories, portraitAugmentationResource } = require("./portraitAugmentations");
const { portraitSleeveSlots, portraitSleeveAsset, portraitSleeveStyle } = require("./portraitSleeveTattoos");
const { portraitHeadScarAsset, portraitHeadScarKey } = require("./portraitHeadScars");
const sculptingRowType = "eve.common.script.paperDoll.paperDollDefinitions.SculptingRow";
const sculptAxes = [["down", "up"], ["right", "left"], ["back", "forward"]];
// The installed sculpting-limit files use these maxima for the three body sliders' morphs.
const bodySliderShapes = { thin: [0, 0.75], fat: [1, 1], muscular: [2, 0.75] };
const bodyRegions = new Set(["abs", "chest", "legs", "shoulders", "pelvis", "feet", "neck"]);
const bodyRegionLimits = { abs_downshape: 0.3, abs_forwardshape: 0.6 };
const faceLayerOrder = ["eyeshadow", "eyebrows", "aging", "scarring", "freckles", "blush", "eyeliner", "lipstick", "eyelashes", "implants"];

function previewSculptRows(appearance) {
  const fields = appearance?.type === "object" && appearance.args?.type === "dict" ? appearance.args.entries : null;
  const sculpts = Array.isArray(fields) ? fields.find(([key]) => (key?.value ?? key) === "sculpts")?.[1] : null;
  return sculpts?.type === "list" && Array.isArray(sculpts.items) ? sculpts.items : [];
}

function sculptFields(row) {
  const fields = row?.type === "objectex2" ? row.header?.[0] : null;
  return fields?.[0]?.value === sculptingRowType && Number.isSafeInteger(fields[1]) ? fields : null;
}

function sculptWeight(field) {
  const weight = field?.type === "real" ? field.value : field;
  return Number.isFinite(weight) ? Math.max(-1, Math.min(1, weight)) : 0;
}

function faceSculptControls(appearance, locations) {
  return regionalSculpts(appearance, locations, (location, prefix) =>
    location.weightKeyCategory === "faceModifiers" && /^[a-z0-9_]+$/.test(prefix ?? ""));
}

function bodySculptControls(appearance, locations) {
  return regionalSculpts(appearance, locations, (location, prefix) =>
    location.weightKeyCategory === "bodyShapes" && bodyRegions.has(prefix)).map(region => ({
    ...region,
    axes: region.axes.map(axis => ({ ...axis, min: -(bodyRegionLimits[axis.negative] ?? 1), max: bodyRegionLimits[axis.positive] ?? 1 })),
  }));
}

function regionalSculpts(appearance, locations, included) {
  const rows = new Map(previewSculptRows(appearance).map(sculptFields).filter(Boolean).map(fields => [fields[1], fields]));
  return Object.entries(locations ?? {}).flatMap(([key, location]) => {
    const prefix = location?.weightKeyPrefix?.toLowerCase();
    if (!location || !included(location, prefix)) return [];
    const id = Number(key);
    return [{ id, prefix, axes: sculptAxes.map(([negative, positive], axis) => ({
      negative: `${prefix}_${negative}shape`, positive: `${prefix}_${positive}shape`,
      value: sculptWeight(rows.get(id)?.[axis + 2]),
    })) }];
  });
}

function appearanceWithFaceSculpts(appearance, edits, locations) {
  const controls = new Set(faceSculptControls(appearance, locations).map(control => control.id));
  return edits.every(edit => controls.has(edit.locationID)) ? appearanceWithSculptEdits(appearance, edits) : null;
}

function appearanceWithBodySculpts(appearance, edits, locations) {
  const controls = new Map(bodySculptControls(appearance, locations).map(control => [control.id, control.axes]));
  const valid = edits.every(edit => {
    const axis = controls.get(edit.locationID)?.[edit.axis];
    return axis && edit.value >= axis.min && edit.value <= axis.max;
  });
  return valid ? appearanceWithSculptEdits(appearance, edits) : null;
}

function appearanceWithSculptEdits(appearance, edits) {
  const entries = appearance?.type === "object" && appearance.args?.type === "dict" ? appearance.args.entries : null;
  const sculptEntry = Array.isArray(entries) ? entries.find(([key]) => (key?.value ?? key) === "sculpts") : null;
  if (!Array.isArray(sculptEntry?.[1]?.items) || sculptEntry[1].type !== "list") return null;
  const originals = new Map(sculptEntry[1].items.map(sculptFields).filter(Boolean).map(fields => [fields[1], fields]));
  const byLocation = new Map();
  for (const { locationID, axis, value } of edits) {
    const fields = byLocation.get(locationID) ?? [...(originals.get(locationID)
      ?? [{ type: "token", value: sculptingRowType }, locationID, null, null, null])];
    fields[axis + 2] = value === 0 ? null : { type: "real", value };
    byLocation.set(locationID, fields);
  }
  const rows = sculptEntry[1].items.filter(row => !byLocation.has(sculptFields(row)?.[1]));
  for (const fields of byLocation.values()) {
    if (fields.slice(2, 5).some(field => sculptWeight(field) !== 0)) {
      rows.push({ type: "objectex2", header: [fields], list: [], dict: [] });
    }
  }
  return { ...appearance, args: { ...appearance.args, entries: entries.map(entry =>
    entry === sculptEntry ? [entry[0], { ...entry[1], items: rows }] : entry) } };
}

function bodySliderLocations(locations) {
  return new Map(Object.entries(locations ?? {}).flatMap(([id, row]) =>
    row?.weightKeyCategory === "bodyShapes" && Object.hasOwn(bodySliderShapes, row.weightKeyPrefix)
      ? [[row.weightKeyPrefix, Number(id)]] : []));
}

function specialBodyWeight(fields, shape) {
  const [axis] = bodySliderShapes[shape];
  // Older companion payloads can have populated another column for these one-axis shapes.
  return Math.max(0, sculptWeight(fields?.[axis + 2]) || fields?.slice(2, 5).map(sculptWeight).find(value => value > 0) || 0);
}

function portraitBodySliders(appearance, locations) {
  const ids = bodySliderLocations(locations);
  if (ids.size !== 3) return null;
  const rows = new Map(previewSculptRows(appearance).map(sculptFields).filter(Boolean).map(fields => [fields[1], fields]));
  const fraction = shape => Math.min(1, specialBodyWeight(rows.get(ids.get(shape)), shape) / bodySliderShapes[shape][1]);
  const fat = fraction("fat");
  return { weight: fat > 0 ? 0.5 + fat / 2 : (1 - fraction("thin")) / 2, muscularity: fraction("muscular"),
    limits: Object.fromEntries(Object.entries(bodySliderShapes).map(([shape, [, limit]]) => [shape, limit])) };
}

function appearanceWithBodySliders(appearance, sliders, locations) {
  const ids = bodySliderLocations(locations);
  if (ids.size !== 3) return null;
  const strengths = {};
  if (sliders.weight !== undefined) {
    strengths.thin = Math.max(0, 1 - 2 * sliders.weight);
    strengths.fat = Math.max(0, 2 * sliders.weight - 1);
  }
  if (sliders.muscularity !== undefined) strengths.muscular = sliders.muscularity;
  const edits = Object.entries(strengths).flatMap(([shape, strength]) => {
    const [bodyAxis, limit] = bodySliderShapes[shape];
    return [0, 1, 2].map(axis => ({ locationID: ids.get(shape), axis, value: axis === bodyAxis ? strength * limit : 0 }));
  });
  return appearanceWithSculptEdits(appearance, edits);
}

function portraitPreviewMorphs(rows, locations) {
  const morphs = new Map();
  for (const row of rows) {
    const fields = sculptFields(row);
    if (!fields) continue;
    const location = locations?.[fields[1]];
    const prefix = location?.weightKeyPrefix?.toLowerCase();
    if (!prefix || !/^[a-z0-9_]+$/.test(prefix)) continue;
    if (location.weightKeyCategory === "bodyShapes" && Object.hasOwn(bodySliderShapes, prefix)) {
      const weight = specialBodyWeight(fields, prefix);
      const name = `${prefix}shape`;
      if (weight) morphs.set(name, { name, weight, body: true });
      continue;
    }
    sculptAxes.forEach(([negative, positive], index) => {
      const weight = sculptWeight(fields[index + 2]);
      if (!weight) return;
      const name = `${prefix}_${weight < 0 ? negative : positive}shape`;
      morphs.set(name, { name, weight: Math.min(Math.abs(weight), 1),
        ...(location.weightKeyCategory === "bodyShapes" ? { body: true } : {}) });
    });
  }
  return Array.from(morphs.values());
}

function portraitPreviewModifiers(appearance, gender, locations, resources) {
  const nativeGender = gender === "female" ? 0 : 1;
  let outfit = null;
  let robeHood = null;
  let waistTuck = 0;
  let bootTuck = 0;
  let hairstyle = null;
  const faceStyles = {};
  const apparel = {};
  const piercings = {};
  for (const row of readModifiers(appearance)?.rows ?? []) {
    const fields = modifierValues(row);
    if (!fields) continue;
    const location = locations?.[fields[1]];
    const resource = resources?.[fields[2]];
    if (!location || typeof resource?.resPath !== "string") continue;
    const resourcePath = resource.resPath.toLowerCase()
      .replace(/^res:\/.*\/(?:modular\/(?:female|male)|(?:female|male)\/paperdoll)\//, "");
    const cosmeticImplant = /^makeup\/implants\/(drskull|plugs_0[12])\/types\/\1\.type$/.exec(resourcePath)?.[1];
    if (location.modifierKey === "makeup/implants" && cosmeticImplant) {
      if (resource.resGender == null || resource.resGender === nativeGender) faceStyles.implants = cosmeticImplant;
      continue;
    }
    if (resource.resGender !== nativeGender) continue;
    if (location.modifierKey === "scars/head") {
      const scar = portraitHeadScarKey(resourcePath);
      if (scar) faceStyles.headScar = scar;
      continue;
    }
    const tattoo = /^tattoo\/head\/((?:tattooface|tattooelab)[a-z0-9_]+)\/types\/\1\.type$/.exec(resourcePath);
    if (location.modifierKey === "tattoo/head" && tattoo) {
      faceStyles.headTattoo = tattoo[1];
      continue;
    }
    const sleeveSlot = location.modifierKey === "tattoo/armleft" ? "leftArmTattoo"
      : location.modifierKey === "tattoo/armright" ? "rightArmTattoo" : null;
    const sleeve = sleeveSlot && portraitSleeveStyle(resourcePath, gender, portraitSleeveSlots[sleeveSlot]);
    if (sleeve) {
      faceStyles[sleeveSlot] = sleeve;
      continue;
    }
    const augmentation = portraitAugmentationResource(resourcePath);
    if (augmentation) {
      const { category, variant } = augmentation;
      if (location.modifierKey === `makeup/${category}`) {
        faceStyles[category] = variant;
      }
      continue;
    }
    const piercing = /^(accessories\/(?:nose|nostril|lips|brow|earslow|earshigh|chin))\/([a-z0-9_]+)\/types\/([a-z0-9_]+)\.type$/.exec(resourcePath);
    if (piercing && piercing[1] === location.modifierKey) {
      const [, slot, style, variant] = piercing;
      const asset = `/client-assets/portrait-outfit/${gender}/${slot}/${style}/${variant}.json`;
      piercings[slot] = asset;
      apparel[slot] = asset;
    }
    const garment = /^(outer|topouter|topmiddle|bottommiddle|bottomouter|feet|accessories\/(?:glasses|masks))\/([a-z0-9_]+)\/types\/([a-z0-9_]+)\.type$/.exec(portraitApparelPath(resourcePath));
    if (garment && garment[1] === location.modifierKey) {
      const [, slot, style, variant] = garment;
      if (slot === "bottomouter" && location.variationKey === "dependants/waisttucking" && fields[3] === 1) waistTuck = 1;
      if (slot === "feet" && location.variationKey === "dependants/boottucking" && fields[3] === 1) bootTuck = 1;
      const root = `/client-assets/portrait-outfit/${gender}`;
      if (slot === "outer") {
        outfit = `${root}/${style}/${variant}.json`;
        if (style === (gender === "male" ? "robeam01" : "robef01")) {
          robeHood = fields[3] === 1 || (gender === "male" && fields[3] === 2) ? fields[3] : 0;
        }
      } else apparel[slot] = `${root}/${slot}/${style}/${variant}.json`;
    } else if (location.modifierKey === "hair") {
      const style = /^hair\/(hair_[a-z0-9_]+)\/types\/\1\.type$/.exec(resourcePath)?.[1];
      if (style) faceStyles.hair = style;
      if (style && portraitHairStyle(gender, style)) hairstyle = style;
    } else if (location.modifierKey === "beard") {
      const style = portraitBeardStyle(resource);
      if (style && (!faceStyles.beard || style !== "stubble")) faceStyles.beard = style;
    } else {
      const face = /^makeup\/([a-z]+)\/(\1_[a-z0-9_]+)\/types\/\2\.type$/.exec(resourcePath);
      if (face && (face[1] === "eyes" || faceLayerOrder.includes(face[1])) && `makeup/${face[1]}` === location.modifierKey) {
        faceStyles[face[1]] = face[2];
      }
    }
  }
  return { outfit, robeHood, waistTuck, bootTuck, apparel, hairstyle, piercings: Object.values(piercings), faceStyles };
}

function unitValue(field, fallback) {
  const value = field?.type === "real" ? field.value : field;
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback;
}

function portraitPreviewMakeup(appearance, gender, styles, locations, names) {
  const selections = new Map();
  const saved = readColors(appearance);
  let useHairPalette = true;
  for (const row of saved?.rows ?? []) {
    const fields = colorRowValues(row);
    if (!fields) continue;
    const location = locations?.[fields[1]];
    const category = /^(?:paperdoll\/)?tattoo\/head$/.test(location?.colorKey ?? "") ? "headTattoo"
      : location?.colorKey === "hair" && (styles.eyebrows || styles.beard) ? "hair"
      : /^(?:paperdoll\/)?makeup\/([a-z]+)$/.exec(location?.colorKey ?? "")?.[1];
    if (!category || category === "implants" || !styles[category]) continue;
    const color = names?.[fields[2]]?.colorName;
    const palette = typeof color === "string" && /^[a-z0-9_]+$/i.test(color) ? color.toLowerCase() : "default";
    const secondary = location.hasSecondary && fields[3] ? names?.[fields[3]]?.colorName : null;
    if (category === "hair" || category === "eyebrows") useHairPalette = category === "hair";
    selections.set(category, { palette: secondary && /^[a-z0-9_]+$/i.test(secondary) ? `${palette}~${secondary.toLowerCase()}` : palette,
      weight: location.hasWeight ? unitValue(fields[4], 1) : 1,
      gloss: location.hasGloss ? unitValue(fields[5], null) : null });
  }
  const hair = selections.get("hair");
  if (useHairPalette && styles.eyebrows && styles.hair) {
    const darkness = portraitHairDarkness(appearance) ?? 0;
    // The client takes brow B/C from hair unchanged and interpolates only A from 20% to 100%.
    selections.set("eyebrows", { palette: `hair_${hair?.palette ?? "default"}`, weight: 1, gloss: null,
      primaryScale: 0.2 + 0.8 * darkness });
  }
  const stem = `/client-assets/portrait-head/${gender}`;
  const iris = styles.eyes ? `${stem}/eyes/${styles.eyes}/${selections.get("eyes")?.palette ?? "default"}.json` : null;
  const makeup = faceLayerOrder.flatMap(category => {
    const style = styles[category];
    const { palette, ...layer } = selections.get(category) ?? { palette: "default", weight: 1, gloss: null };
    return style && layer.weight > 0 ? [{ asset: `${stem}/makeup/${category}/${style}/${palette}.json`, ...layer }] : [];
  });
  if (styles.headTattoo) {
    const { palette, weight, gloss } = selections.get("headTattoo") ?? { palette: "default_a", weight: 1, gloss: null };
    if (weight > 0) makeup.unshift({
      asset: `${stem}/tattoo/head/${styles.headTattoo}.json`,
      tattooPalette: /^(?:default|blue|green|red|white)_a$/.test(palette) ? palette : "default_a",
      weight, gloss,
    });
  }
  for (const category of Object.values(portraitAugmentationCategories)) {
    if (styles[category]) makeup.push({ asset: `${stem}/makeup/${category}/${styles[category]}.json`, weight: 1, gloss: null });
  }
  for (const [slot, side] of Object.entries(portraitSleeveSlots)) {
    if (styles[slot]) makeup.push({ asset: portraitSleeveAsset(gender, side, styles[slot]), weight: 1, gloss: null });
  }
  if (styles.headScar) makeup.push({ asset: portraitHeadScarAsset(gender, styles.headScar), weight: 1, gloss: null });
  if (styles.beard) {
    const painted = styles.beard.startsWith("beard_");
    const base = painted ? "stubble" : styles.beard;
    makeup.push({ asset: `${stem}/makeup/beard/${base}/default.json`, weight: 1, gloss: null });
    if (painted) {
      const palette = hair ? `hair_${hair.palette}` : "default";
      makeup.push({ asset: `${stem}/makeup/beard/${styles.beard}/${palette}.json`, weight: 1, gloss: null,
        ...(hair ? { primaryScale: 0.2 + 0.8 * (portraitHairDarkness(appearance) ?? 0) } : {}) });
    }
  }
  return { iris, makeup };
}

module.exports = { portraitPreviewModifiers, portraitPreviewMorphs, previewSculptRows, portraitPreviewMakeup,
  faceSculptControls, appearanceWithFaceSculpts, portraitBodySliders, appearanceWithBodySliders,
  bodySculptControls, appearanceWithBodySculpts };
