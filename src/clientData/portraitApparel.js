"use strict";

const fs = require("node:fs");
const { canonicalPaperDollOutfitPath, isPaperDollPreviewHair, paperDollMetadataPath, paperDollHasBootTuck,
  paperDollWaistTuck, readPaperDollYaml } = require("../../tools/client-extract/lib/paperDollOutfit.mjs");
const { readModifiers, modifierValues } = require("./portraitHair");
const { headTattooType } = require("./portraitMakeupControls");
const { portraitSleeveAsset, portraitSleeveStyle } = require("./portraitSleeveTattoos");
const { portraitAugmentationResource } = require("./portraitAugmentations");

const apparelFamilies = {
  female: { outer: ["jacketaf01", "jacketcf01", "jacketgf01", "jacketmf01", "spacesuit_top_01", "hoodie_f01", "labcoatf01",
    "explorationsuit_f01", "jacketfbr01", "jacketmilf01", "jacketmilf02", "jacketcorpbusinessf01", "jacketprtf01", "armorsuitcf01", "vanguardf01", "jacketalf_01", "jacketcf01_r", "jacketformalmilf01",
    "jacketagf01", "jacketcmf01", "jacketslf_01", "scarff01", "outfitdw_f01", "costumejf01", "augmentationsuitf01", "robef01"],
    topouter: ["shirtmilf01", "bodysuitau"],
    topmiddle: ["shirtaf01", "shirtcf01", "shirtgf01", "shirtmf01", "tanktopf01", "tshirtf01", "shirtqf01", "shirtengf01"],
    bottommiddle: ["tightsf01"],
    bottomouter: ["pantsaf01", "pantscf01", "pantsgf01", "pantsmf01", "pantsalf_01", "pantscorpbusinessf01",
      "pantsengf01", "pantsmilf01", "pantsprtf01", "pantsslf_01", "skirtmilf01", "skirtmilf02", "spacesuit_01"],
    feet: ["bootsaf01", "bootscf01", "bootsgf01", "bootsmf01", "bootsalf_01", "bootsmilf01", "bootsmilf02",
      "bootsmilf03", "bootsprtf01", "bootsslf_01", "shoesengf01", "spaceboots01f"],
    "accessories/glasses": ["glasses_pilot_01", "glasses_slick_01", "goggles_01", "glasses_citadel_f01", "glasses_exo_f01", "monocle_01", "monocle_f_t02", "eyeimp01"],
    "accessories/masks": ["mask_f", "mask_cyberpunk_f01"] },
  male: { outer: ["jacketam01", "jacketcm01", "jacketgm01", "jacketmm01", "robeam01", "hoodie_m01", "labcoatm01",
    "explorationsuit_m01", "jacketmfbr01", "jacketmilm01", "jacketmilm02", "jacketcorpbusinessm01", "jacketprtm01", "armorsuitmm01", "vanguardm01", "jacketalm01", "jacketcm01_r", "jacketformalmilm01",
    "jacketagm01", "jacketcmm01", "jacketclm01", "scarfm01", "outfitdw_m01", "costumejm01", "augmentationsuitm01"],
    topouter: ["shirtam01", "shirtmilm01"],
    topmiddle: ["shirtcm01", "shirtgm01", "shirtmm01", "tanktopm01", "tshirtm01", "shirtqm01", "shirtengm01"],
    bottommiddle: [],
    bottomouter: ["pantsam01", "pantscm01", "pantsgm01", "pantsmm01", "pantsalm01", "pantsclm01",
      "pantscorpbusinessm01", "pantsengm01", "pantsmilm01", "pantsprtm01"],
    feet: ["bootsam01", "bootscm01", "shoesgm01", "bootsmm01", "bootsalm01", "bootsclm01", "bootsmilm01",
      "bootsmilm02", "bootsmilm03", "bootsprtm01", "shoescorpbusinessm01", "shoesengm01"],
    "accessories/glasses": ["glasses_pilot_01", "glasses_slick_01", "goggles_01", "glasses_citadel_m01", "glasses_exo_m01", "monocle_01", "monocle_m_t02", "eyeimp01"],
    "accessories/masks": ["mask_m", "mask_cyberpunk_m01"] },
};
const piercingSlots = ["accessories/earslow", "accessories/earshigh", "accessories/nose", "accessories/nostril",
  "accessories/brow", "accessories/lips", "accessories/chin"];
const apparelSlots = [...Object.keys(apparelFamilies.male), ...piercingSlots];
const optionalApparelSlots = ["outer", "topouter", "accessories/glasses", "bottommiddle", "accessories/masks", ...piercingSlots];
const stockApparelFactions = { a: "Amarr", c: "Caldari", g: "Gallente", m: "Minmatar" };
const eyewearNames = { glasses_pilot_01: "Pilot", glasses_slick_01: "Slick", goggles_01: "Goggles",
  glasses_citadel_f01: "Citadel", glasses_citadel_m01: "Citadel", glasses_exo_f01: "Exo", glasses_exo_m01: "Exo",
  monocle_01: "Monocle", monocle_f_t02: "Monocle Mk II", monocle_m_t02: "Monocle Mk II", eyeimp01: "Eye implant" };
const footwearNames = {
  bootsalf_01: "Alliance boots", bootsalm01: "Alliance boots", bootsclm01: "Classic boots",
  bootsmilf01: "Military boots 1", bootsmilm01: "Military boots 1", bootsmilf02: "Military boots 2", bootsmilm02: "Military boots 2",
  bootsmilf03: "Military boots 3", bootsmilm03: "Military boots 3", bootsprtf01: "Prototype boots", bootsprtm01: "Prototype boots",
  bootsslf_01: "Slim boots", shoesengf01: "Engineering shoes", shoesengm01: "Engineering shoes",
  shoescorpbusinessm01: "Business shoes", spaceboots01f: "Space boots",
};
const trouserNames = {
  pantsalf_01: "Alliance", pantsalm01: "Alliance", pantsclm01: "Classic",
  pantscorpbusinessf01: "Business", pantscorpbusinessm01: "Business", pantsengf01: "Engineering", pantsengm01: "Engineering",
  pantsmilf01: "Military", pantsmilm01: "Military", pantsprtf01: "Prototype", pantsprtm01: "Prototype", pantsslf_01: "Slim",
};
const skirtNames = { skirtmilf01: "Military skirt 1", skirtmilf02: "Military skirt 2" };
const labCoatStyles = {
  blackred: "Black and red", concordff: "CONCORD", cyan: "Cyan", exo: "Exoplanets Data Analyst",
  green: "Green", orange: "Orange", whitered: "White and red",
};
const explorationSuitStyles = {
  air: "AIR Claim Surveyor", exo: "Exoplanets", igc: "IGC", ore: "ORE", soe: "Sisters of EVE", xv: "XV",
  caldariorange: "Caldari Orange", japan: "Zakura Zakitsu", min: "Minmatar", w: "White",
};

function portraitApparelPath(path) {
  return canonicalPaperDollOutfitPath(path);
}

function portraitApparelRemovals(resource) {
  return [resource?.clothingRemovesCategory, resource?.clothingRemovesCategory2]
    .map(Number).filter(location => Number.isSafeInteger(location) && location > 0);
}

function portraitApparelCoverage(resource) {
  if (resource?.typeID == null) return [];
  return [resource.clothingAlsoCoversCategory, resource.clothingAlsoCoversCategory2]
    .map(Number).filter(location => Number.isSafeInteger(location) && location > 0);
}

function wornModifiers(appearance) {
  return new Map((readModifiers(appearance)?.rows ?? []).flatMap(row => {
    const values = modifierValues(row);
    return values?.[2] ? [[values[1], values[2]]] : [];
  }));
}

function portraitApparelEdits(appearance, selections, resources) {
  const worn = wornModifiers(appearance);
  const edits = new Map();
  function clear(location) {
    if (worn.delete(location)) edits.set(location, 0);
  }
  for (const [location, id] of selections) {
    if (id) {
      for (const [otherLocation, otherID] of worn) {
        if (otherLocation !== location && portraitApparelRemovals(resources?.[otherID]).includes(location)) clear(otherLocation);
      }
      worn.set(location, id);
      edits.set(location, id);
      for (const removed of portraitApparelRemovals(resources?.[id])) clear(removed);
    } else {
      clear(location);
    }
  }
  return edits;
}

function portraitApparelComplete(appearance, groups, resources) {
  const covered = new Set();
  const exceptions = new Set();
  const worn = wornModifiers(appearance);
  for (const [location, id] of worn) {
    const resource = resources?.[id];
    if (resource?.typeID == null) continue;
    for (const location of portraitApparelCoverage(resource)) covered.add(location);
    if (resource.clothingRuleException) exceptions.add(location);
  }
  const has = slot => {
    const { location } = groups[slot];
    return covered.has(location) || (worn.has(location) && !exceptions.has(location));
  };
  return ["outer", "topouter", "topmiddle"].some(has) && ["bottomouter", "feet"].every(has);
}

function isPortraitApparelType(path) {
  const match = /^res:\/graphics\/character\/(female|male)\/paperdoll\/(outer|topouter|topmiddle|bottommiddle|bottomouter|feet|accessories\/[a-z]+)\/([a-z0-9_]+)\/types\/[a-z0-9_]+\.type$/.exec(portraitApparelPath(path));
  return Boolean(match && (piercingSlots.includes(match[2]) || apparelFamilies[match[1]][match[2]]?.includes(match[3])));
}

function isPortraitPreviewHairType(path) {
  const match = /^res:\/graphics\/character\/(female|male)\/paperdoll\/hair\/([a-z0-9_]+)\/types\/[a-z0-9_]+\.type$/
    .exec(portraitApparelPath(path));
  return Boolean(match && isPaperDollPreviewHair(match[1], match[2]));
}

function portraitApparelPreview(resources, typeID, fileFor) {
  const matches = Object.values(resources ?? {}).filter(row => row.typeID === typeID);
  const row = matches.find(resource => resource.resGender == null) ?? matches[0];
  if (!row) return null;
  const model = row.resGender === 1 ? "male" : "female";
  const path = portraitApparelPath(row.resPath);
  const source = `res:/graphics/character/${model}/paperdoll/${path}`;
  const tattoo = headTattooType.exec(path)?.[1];
  const side = /^tattoo\/(armleft|armright)\//.exec(path)?.[1];
  const sleeve = side && portraitSleeveStyle(path, model, side);
  const augmentation = portraitAugmentationResource(path);
  const hair = isPortraitPreviewHairType(source);
  if (!tattoo && !sleeve && !augmentation && !hair && !isPortraitApparelType(source)) return null;
  const file = fileFor(`res:/graphics/character/${model}/paperdoll/${row.resPath.toLowerCase()}`);
  if (!file || !fs.existsSync(file)) return null;
  if (tattoo) return { model, slot: "tattoo/head", asset: `/client-assets/portrait-head/${model}/tattoo/head/${tattoo}.json` };
  if (sleeve) return { model, slot: `tattoo/${side}`, asset: portraitSleeveAsset(model, side, sleeve) };
  if (hair) {
    const [, style, variant] = /^hair\/([^/]+)\/types\/([^/]+)\.type$/.exec(path);
    const slot = style.startsWith("headwear_") ? "hair/headwear" : "hair/style";
    return { model, slot, asset: `/client-assets/portrait-outfit/${model}/hair/${style}/${variant}.json` };
  }
  if (augmentation) {
    const slot = `makeup/${augmentation.category}`;
    return { model, slot, asset: `/client-assets/portrait-head/${model}/${slot}/${augmentation.variant}.json` };
  }
  const [, slot, style, variant] = /^(.*)\/([^/]+)\/types\/([^/]+)\.type$/.exec(path);
  const folder = slot === "outer" ? style : `${slot}/${style}`;
  return { model, slot, asset: `/client-assets/portrait-outfit/${model}/${folder}/${variant}.json` };
}

function isPortraitTuckMetadata(path) {
  const match = /^res:\/graphics\/character\/(female|male)\/paperdoll\/bottomouter\/([a-z0-9_]+)(?:\/[a-z0-9_]+)?\/metadata\.yaml$/.exec(path);
  return Boolean(match && apparelFamilies[match[1]].bottomouter.includes(match[2])) ||
    /^res:\/graphics\/character\/(female|male)\/paperdoll\/dependants\/(?:waist|boot)tucking\/standard\/v1\/metadata\.yaml$/.test(path);
}

function portraitApparelTucks(resource, model, fileFor) {
  if ((model !== "female" && model !== "male") || resource?.resGender !== (model === "female" ? 0 : 1)) return {};
  const paperDoll = `res:/graphics/character/${model}/paperdoll`;
  const typePath = typeof resource.resPath === "string" ? resource.resPath.toLowerCase().replace(/^res:\/.*\/paperdoll\//, "") : "";
  const path = /^(bottomouter\/[a-z0-9_]+)\/types\/[a-z0-9_]+\.type$/.exec(typePath);
  if (!path || !isPortraitApparelType(`${paperDoll}/${typePath}`)) return {};
  const store = {
    has(source) {
      const file = fileFor(source);
      return Boolean(file && fs.existsSync(file));
    },
    read: source => fs.readFileSync(fileFor(source)),
  };
  try {
    if (!store.has(`${paperDoll}/${typePath}`)) return {};
    const fields = readPaperDollYaml(store, `${paperDoll}/${typePath}`);
    if (!Array.isArray(fields) || typeof fields[0] !== "string" || fields[0].toLowerCase() !== path[1] ||
        typeof fields[1] !== "string" || !/^[a-z0-9_]*$/.test(fields[1])) return {};
    const metadata = paperDollMetadataPath(store, `${paperDoll}/${path[1]}`, fields[1]);
    if (!metadata) return {};
    const data = readPaperDollYaml(store, metadata);
    return {
      ...(paperDollWaistTuck(store, paperDoll, data) ? { canTuck: true } : {}),
      ...(paperDollHasBootTuck(store, paperDoll, data) ? { canBootTuck: true } : {}),
    };
  } catch {
    return {};
  }
}

function portraitApparelChoices(resources, model, race, slot, fileFor, ownedTypeIDs, nameForType) {
  const gender = model === "female" ? 0 : 1;
  const families = apparelFamilies[model][slot];
  const glasses = slot === "accessories/glasses";
  const masks = slot === "accessories/masks";
  const piercing = piercingSlots.includes(slot);
  return Object.entries(resources ?? {}).flatMap(([key, row]) => {
    if (row.resGender !== gender || row.empireRestrictions?.includes(race) ||
        (row.typeID != null && !ownedTypeIDs?.has(row.typeID))) return [];
    const path = /^(outer|topouter|topmiddle|bottommiddle|bottomouter|feet|accessories\/[a-z]+)\/([a-z0-9_]+)\/types\/([a-z0-9_]+)\.type$/.exec(portraitApparelPath(row.resPath));
    if (!path || path[1] !== slot || (!piercing && !families.includes(path[2]))) return [];
    const [, , family, variant] = path;
    const file = fileFor(`res:/graphics/character/${model}/paperdoll/${row.resPath.toLowerCase()}`);
    if (!file || !fs.existsSync(file)) return [];
    const footwear = slot === "feet" ? footwearNames[family] : null;
    const trousers = slot === "bottomouter" ? trouserNames[family] : null;
    const skirt = slot === "bottomouter" ? skirtNames[family] : null;
    const hoodie = /^hoodie_[fm]01$/.test(family);
    const labCoat = /^labcoat[fm]01$/.test(family);
    const explorationSuit = /^explorationsuit_[fm]01$/.test(family);
    const factionJacket = /^jacketm?fbr01$/.test(family);
    const caldariJacket = /^jacketc[fm]01_r$/.test(family);
    const spacesuit = family === "spacesuit_top_01" ? "Spacesuit top" : family === "spacesuit_01" ? "Spacesuit trousers" : null;
    const variantShade = piercing ? variant
      : explorationSuit || caldariJacket || family === "jacketslf_01" ? variant.slice(family.length + 1)
      : spacesuit ? variant.replace(/^spacesuit_01_(?:top_)?f_/, "")
      : glasses || masks || footwear || trousers || skirt
      ? variant.startsWith(family) ? variant.slice(family.length + 1)
        : variant.slice(variant.indexOf("_") + 1).replace(/^01_/, "")
      : variant.split("_").slice(1).join("_");
    const shade = variantShade
      .replaceAll("_", " ").replace(/^(left|right)t?(?=gold|gray|black|dark)/, "$1 ").replace(/(?<=[a-z])(\d+)/, " $1");
    const name = shade ? shade[0].toUpperCase() + shade.slice(1) : "Classic";
    const faction = slot === "outer" || slot === "bottommiddle" || masks ? null : stockApparelFactions[family.at(-4)];
    const label = glasses ? `${eyewearNames[family]} ${name}`
      : masks ? `${family.startsWith("mask_cyberpunk") ? "Cyberpunk" : "Mask"} ${name}`
      : footwear ? `${footwear} ${name}`
      : trousers ? `${trousers} trousers ${name}`
      : skirt ? `${skirt} ${name}`
      : spacesuit ? `${spacesuit} ${name}`
      : hoodie ? (variant.endsWith("_hq") ? "Capsuleer Elite XIX Hoodie (Hood Up)" : "Capsuleer Day XIX Hoodie (Hood Down)")
      : labCoat ? `Lab coat (${labCoatStyles[variantShade] ?? name})`
      : explorationSuit ? `Exploration suit (${explorationSuitStyles[variantShade] ?? name})`
      : factionJacket ? nameForType?.(row.typeID) || `${model === "female" ? "Gunner" : "Marshal"} jacket (${name})`
      : /^jacket(?:mil[fm]0[12]|formalmil[fm]01)$/.test(family) ? nameForType?.(row.typeID) || `Military jacket (${name})`
      : /^jacketcorpbusiness[fm]01$/.test(family) ? nameForType?.(row.typeID) || `Corporation Business jacket (${name})`
      : /^jacketprt[fm]01$/.test(family) ? nameForType?.(row.typeID) || `Pirate jacket (${name})`
      : /^armorsuit(?:cf|mm)01$/.test(family) ? nameForType?.(row.typeID) || `Armor suit (${name})`
      : /^vanguard[fm]01$/.test(family) ? nameForType?.(row.typeID) || `Vanguard suit (${name})`
      : /^jacketal(?:f_|m)01$/.test(family) ? nameForType?.(row.typeID) || `Long jacket (${name})`
      : caldariJacket ? nameForType?.(row.typeID) || `Caldari jacket (${name})`
      : /^jacket(?:ag|cm)[fm]01$/.test(family) ? nameForType?.(row.typeID) || `Faction jacket (${name})`
      : family === "jacketslf_01" ? nameForType?.(row.typeID) || `Short jacket (${name})`
      : family === "jacketclm01" ? nameForType?.(row.typeID) || `Coat (${name})`
      : /^scarf[fm]01$/.test(family) ? nameForType?.(row.typeID) || "Scarf"
      : /^outfitdw_[fm]01$/.test(family) ? nameForType?.(row.typeID) || "Full outfit"
      : /^costumej[fm]01$/.test(family) ? nameForType?.(row.typeID) || "Drifter costume"
      : /^augmentationsuit[fm]01$/.test(family) ? nameForType?.(row.typeID) || "Augmentation suit"
      : family === "robef01" ? nameForType?.(row.typeID) ||
        (variant.endsWith("_hq") ? "Women's Amarr Courtly Robe" : "Women's Amarr Devotional Robe")
      : family === "shirtmilf01" ? nameForType?.(row.typeID) || `Sterling blouse (${name})`
      : family === "shirtmilm01" ? nameForType?.(row.typeID) || `Uniform shirt (${name})`
      : /^tshirt[fm]01$/.test(family) ? nameForType?.(row.typeID) || `T-shirt (${name})`
      : /^shirtq[fm]01$/.test(family) ? nameForType?.(row.typeID) || `Shirt (${name})`
      : /^shirteng[fm]01$/.test(family) ? nameForType?.(row.typeID) || `Engineer shirt (${name})`
      : family === "robeam01" ? `Amarr robe ${name}`
      : /^tanktop[fm]01$/.test(family) ? `Tank top ${name.replace(/^Generic /, "")}`
      : faction ? `${faction} ${name}` : name;
    return [{ id: Number(key), name: label,
      ...(slot === "bottomouter" ? portraitApparelTucks(row, model, fileFor) : {}),
      asset: `/client-assets/portrait-outfit/${model}/${slot === "outer" ? "" : `${slot}/`}${family}/${variant}.json` }];
  });
}

module.exports = { apparelSlots, optionalApparelSlots, isPortraitApparelType, isPortraitPreviewHairType, isPortraitTuckMetadata,
  portraitApparelPath, portraitApparelRemovals, portraitApparelCoverage, portraitApparelEdits, portraitApparelComplete,
  portraitApparelTucks, portraitApparelChoices, portraitApparelPreview };
