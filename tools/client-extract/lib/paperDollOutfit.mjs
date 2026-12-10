import { parse } from "yaml";

// The installed men's Aurora apparel type filenames contain a space.
const outfitTypeNames = new Map([
  ["explorationsuit_m01_aurora", "explorationsuit_m01_ aurora"],
  ["tshirtm01_aurora", "tshirtm01_ aurora"],
  ["headwear_cap_m01_aurora", "headwear_cap_m01_ aurora"],
]);
const outfitAliases = new Map(Array.from(outfitTypeNames, ([alias, name]) => [name, alias]));

export function paperDollOutfitTypeName(variant) {
  return outfitTypeNames.get(variant) ?? variant;
}

export function canonicalPaperDollOutfitPath(path) {
  return path?.toLowerCase().replace(/\/types\/([^/]+)\.type$/, (_, name) => `/types/${outfitAliases.get(name) ?? name}.type`);
}

export function isPaperDollPreviewHair(gender, style) {
  if (gender === "female") return /^(?:headwear_(?:cap|beret)_f01|hair_(?:bun_hp_02|lace_01|medium_hp_01))$/.test(style);
  return gender === "male" && /^(?:headwear_(?:(?:cap|beret)_m01|amarr|caldari)|hair_stubble_01)$/.test(style);
}

export const paperDollYaml = { customTags: [
  { tag: "tag:yaml.org,2002:python/tuple", collection: "seq" },
  { tag: "tag:yaml.org,2002:python/object:paperDoll.AvatarPartMetaData", collection: "map" },
  { tag: "tag:yaml.org,2002:python/object:paperDoll.ProjectedDecal", collection: "map" },
  { tag: "tag:yaml.org,2002:python/object:eve.client.script.paperDoll.projectedDecals.ProjectedDecal", collection: "map" },
  { tag: "tag:yaml.org,2002:python/unicode", resolve: value => value },
] };

export const readPaperDollYaml = (store, source) => parse(store.read(source).toString("utf8"), paperDollYaml);

export function paperDollMetadataPath(store, folder, variation) {
  return [`${folder}/${variation || "v0"}/metadata.yaml`, `${folder}/metadata.yaml`].find(file => store.has(file));
}

export function paperDollWaistTuck(store, paperDoll, metadata) {
  const source = "dependants/waisttucking/standard";
  const variation = `${paperDoll}/${source}/v1/metadata.yaml`;
  if (!metadata?.dependantModifiers?.some(path => /^dependants\/waisttucking\//i.test(path)) || !store.has(variation)) return null;
  return { source, occludes: readPaperDollYaml(store, variation).occludesModifiers ?? [] };
}

const bootTuckSource = "dependants/boottucking/standard";
const bootTuckVariant = paperDoll => `${paperDoll}/${bootTuckSource}/v1/metadata.yaml`;

export function paperDollHasBootTuck(store, paperDoll, metadata) {
  return Boolean(metadata?.dependantModifiers?.some(path => path.split("#", 1)[0].toLowerCase() === bootTuckSource) &&
    store.has(bootTuckVariant(paperDoll)));
}

export function paperDollBootTuck(store, paperDoll) {
  const variation = bootTuckVariant(paperDoll);
  return store.has(variation) ? { source: bootTuckSource, occludes: readPaperDollYaml(store, variation).occludesModifiers ?? [] } : null;
}
