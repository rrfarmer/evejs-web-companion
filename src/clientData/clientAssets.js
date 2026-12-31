"use strict";

const express = require("express");
const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { portraitHairStyle, portraitScalpMode } = require("./portraitHair");
const { clientBuild } = require("../../tools/client-extract/lib/resfiles.mjs");
const { isPaperDollPreviewHair } = require("../../tools/client-extract/lib/paperDollOutfit.mjs");
const { droneTurret } = require("../../tools/client-extract/lib/droneTurrets.mjs");
const { SOF_BUILD, GRAPHIC_SOF_DEFAULTS, sofVariant } = require("../../tools/client-extract/lib/sof.mjs");
const { TURRET_BUILD } = require("../../tools/client-extract/lib/turret.mjs");
const { fxBuildFor } = require("../../tools/client-extract/lib/children.mjs");
const { CELESTIAL_BUILD } = require("../../tools/client-extract/lib/typeGraphics.mjs");
const { brotliVariant, compressibleAsset, sourceTag } = require("../../tools/client-extract/lib/assetCompression.cjs");
const { encoderPath, hullColor, ktx2Variant, needsHullColor, suffix: KTX2_SUFFIX } = require("../../tools/client-extract/lib/hullColorCompression.cjs");

const REPO_ROOT = path.resolve(__dirname, "../..");
const EXTRACTOR = path.join(REPO_ROOT, "tools", "client-extract", "extract.mjs");
const COLOR_ENCODER = path.join(REPO_ROOT, "tools", "client-extract", "compress-hull-colors.cjs");
const runFile = promisify(execFile);
const DNA_ASSET_PATH = /^\/dna\/([A-Za-z0-9_]+(?:;[A-Za-z0-9_]+;[A-Za-z0-9_]+;[A-Za-z0-9_]+)?(?::[A-Za-z0-9_-]*){0,2})$/;
// What the routes below look types and systems up in. All of it is made by one run of the extractor.
const INDEX_FILES = ["typeGraphics.json", "systemScenes.json", "typeNames.json", "brackets.json", "effects.json"];
const INDEX_ARGS = ["--type-graphics", "--gfx-turrets", "--fx", "effects.Laser"];
const MIME = new Map([
  [".json", "application/json"], [".glb", "model/gltf-binary"], [".dds", "application/octet-stream"], [".png", "image/png"],
  [".jpg", "image/jpeg"], [".jpeg", "image/jpeg"], [".ktx2", "image/ktx2"],
  [".ogg", "audio/ogg"], [".wav", "audio/wav"], [".vta", "application/octet-stream"],
]);
const GENERATED = new Map([
  ...["defaultalliance.dds", "defaultcorporation.dds", "hologram_interlace_p.dds", "hologram_noise.dds", "hologram_pulse.dds", "effect.json"]
    .map(name => [`/shipBannerLayouts/${name}`, ["--ship-banner-textures"]]),
  ["/shipEmblemLicenses.json", ["--ship-emblems", '"shipEmblemBuild":2']],
  ["/dscanCones.json", ["--dscan-cones", '"lineTexture"']],
  ["/dscanHologram.json", ["--dscan-hologram"]],
  ["/wormholeTransit.json", ["--wormhole-transit"]],
  ["/warpTunnel.json", ["--warp-tunnel", '"overrides":']],
  ["/shipInfoScene.json", ["--ship-info"]],
  ["/fittingScene.json", ["--fitting-scene", '"simulationGrid":']],
  ["/portraitPreviewLights.json", ["--portrait-preview-lighting"]],
  ["/drifterCollectionExplosion.json", ["--drifter-collection-explosion", '"explosionBuild":2']],
  ["/observatoryEnvironment.json", ["--observatory-environment", '"environmentBuild":3']],
  ["/observatoryVortex.json", ["--observatory-vortex", '"vortexBuild":2']],
  ["/overviewPresets.json", ["--overview"]],
  ["/sofMaterials.json", ["--sof-materials"]],
  ["/ammoColors.json", ["--ammo-colors"]],
  ["/asteroidRules.json", ["--asteroid-rules"]],
  ["/starmap.json", ["--star-map", '"starMapBuild":5']],
]);
const UPWELL_HANGAR_MODELS = new Set(["25235", "25568", "25605"]);
// Modular hangar ship size class 3. Refresh only these cached hulls for the display_offset locator.
const CAPITAL_HANGAR_GROUPS = new Set([30, 485, 513, 547, 659, 883, 902, 1538, 4594, 5120]);

function fileExists(file) {
  return fs.statSync(file, { throwIfNoEntry: false })?.isFile() === true;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function containsVersion(file, version) {
  return fileExists(file) && (!version || fs.readFileSync(file, "utf8").includes(version));
}

function newestBuild(root) {
  try {
    return fs.readdirSync(root, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && /^\d+$/.test(entry.name))
      .map(entry => entry.name)
      .sort((a, b) => Number(b) - Number(a))[0];
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return undefined;
  }
}

function configuredClientBuild(clientRoot) {
  if (!clientRoot) return undefined;
  try {
    return clientBuild(clientRoot);
  } catch {
    return undefined;
  }
}

function isWithin(root, file) {
  const rel = path.relative(root, file);
  return rel !== "" && rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel);
}

function resStem(resPath, suffix) {
  const lower = resPath.toLowerCase();
  return lower.slice("res:/".length).replace(suffix, "");
}

function modelPaths(g) {
  const stem = resStem(g.gr2, /\.gr2$/);
  const variant = sofVariant(g.faction, g.skinMaterialSetID ?? g.sofMaterialSetID, g.skinMaterialSetID ? g.typeID : null);
  return {
    stem,
    sof: `${stem}.${variant}.sof.json`,
  };
}

async function stockModelInfo(dir, info, ensure, canExtract) {
  if (!info.graphicID) return info;
  const manifest = path.join(dir, GRAPHIC_SOF_DEFAULTS);
  const config = path.join(dir, "config.json");
  if (!fileExists(manifest) && canExtract() && fileExists(config) && readJson(config).sde) {
    await ensure(GRAPHIC_SOF_DEFAULTS, ["--sof-defaults"]);
  }
  const material = fileExists(manifest) ? readJson(manifest)[info.graphicID] : null;
  if (!material) return info;
  const selected = { ...info, faction: material.sofFactionName || info.faction, sofMaterialSetID: material._key };
  if (!fileExists(path.join(dir, modelPaths(selected).sof)) && !canExtract() && fileExists(path.join(dir, modelPaths(info).sof))) return info;
  return selected;
}

function modelAlbedoVariants(dir, stem, textures, sofFile, queueColors) {
  if (!stem.startsWith("dx9/model/ship/")) return [];
  const folder = path.posix.dirname(stem);
  const entries = new Set(Object.values(textures?.albedo ?? {}).map(file => `/client-assets/${folder}/${file}`));
  for (const area of sofFile ? readJson(sofFile).areas ?? [] : []) {
    if (area.textures?.AlbedoMap) entries.add(area.textures.AlbedoMap);
  }
  const variants = [];
  for (const url of entries) {
    if (!url.startsWith("/client-assets/") || !hullColor(url)) continue;
    const file = path.resolve(dir, url.slice("/client-assets/".length));
    if (!isWithin(dir, file) || !fileExists(file)) continue;
    const source = fs.realpathSync(file);
    if (!isWithin(dir, source)) continue;
    if (ktx2Variant(source, fs.statSync(source, { bigint: true }))) variants.push(url);
    else queueColors(source);
  }
  return variants;
}

async function modelResponse(dir, info, args, ensure, canExtract, queueColors, requireSof = false) {
  const { stem, sof } = modelPaths(info);
  const sofFile = path.join(dir, sof);
  await ensure(stem + ".glb", args, null, () => fileExists(path.join(dir, stem + ".json")) &&
    (fileExists(sofFile) ? !canExtract() || (containsVersion(sofFile, `"sofBuild":${SOF_BUILD}`) &&
      (!CAPITAL_HANGAR_GROUPS.has(info.groupID) || containsVersion(sofFile, '"display_offset"'))) : !requireSof));
  const mesh = readJson(path.join(dir, stem + ".json"));
  const hasSof = fileExists(sofFile);
  const albedoVariants = modelAlbedoVariants(dir, stem, mesh.textures, hasSof ? sofFile : null, queueColors);
  return {
    model: `/client-assets/${stem}.glb`,
    sof: hasSof ? `/client-assets/${sof}` : null,
    textures: mesh.textures,
    ...(albedoVariants.length ? { albedoVariants } : {}),
    lods: mesh.lods.length,
    // (an animated hull's skeleton beside its model: extract.mjs extractHullSkeleton)
    ...(fileExists(path.join(dir, stem + ".skeleton.json")) ? { skeleton: `/client-assets/${stem}.skeleton.json` } : {}),
  };
}

async function sceneMaps(dir, resource, ensure) {
  const stem = resStem(resource, /\.(red|black)$/);
  await ensure(stem + ".dds", ["--scene", resource]);
  return Object.fromEntries([["nebula", ""], ["reflection", "_refl"], ["blur", "_blur"]]
    .filter(([, suffix]) => fileExists(path.join(dir, stem + suffix + ".dds")))
    .map(([role, suffix]) => [role, `/client-assets/${stem}${suffix}.dds`]));
}

/** Supply the extracted resources and look up model and scene data on demand. */
async function resolveAsset(rel, dir, ensure, canExtract, queueColors) {
  if (rel === "/turretPreviewScene.json") {
    return { file: await ensure("turretPreviewScene.json", ["--scene", "res:/dx9/scene/fitting/previewturrets.red"],
      canExtract() ? '"locator_turret_1b"' : undefined) };
  }
  const bannerLayout = /^\/shipBannerLayouts\/([a-z0-9_]+)\.([a-z0-9_]+)\.json$/.exec(rel);
  if (bannerLayout) return { file: await ensure(rel.slice(1), ["--ship-banner-layout", bannerLayout[1], bannerLayout[2]]) };
  const portraitHead = /^\/portrait-head\/(female|male)\.(glb|materials\.json)$/.exec(rel);
  if (portraitHead) return { file: await ensure(rel.slice(1), ["--portrait-head", portraitHead[1]],
    portraitHead[2] === "materials.json" ? '"materialBuild":3' : undefined) };
  const baseBodySkin = /^\/portrait-head\/(female|male)\/base-body-[lz]\.png$/.exec(rel);
  if (baseBodySkin) return { file: await ensure(rel.slice(1), ["--portrait-head", baseBodySkin[1]]) };
  const complexion = /^\/portrait-head\/(female|male)\/complexion\/(aa|ak|an|ca|cc|cd|gg|gi|gjm|mb|ms|mv)\.json$/.exec(rel);
  if (complexion) return { file: await ensure(rel.slice(1), ["--portrait-head", complexion[1], "--portrait-complexion", complexion[2]]) };
  const portraitPose = /^\/portrait-head\/(female|male)\.pose\.json$/.exec(rel);
  if (portraitPose) return { file: await ensure(rel.slice(1), ["--portrait-head", portraitPose[1], "--portrait-pose"],
    canExtract() ? '"sequence":' : undefined) };
  const portraitPoseNode = /^\/portrait-head\/(female|male)\.pose\/([a-z0-9_]+)\.json$/.exec(rel);
  if (portraitPoseNode) return { file: await ensure(rel.slice(1), ["--portrait-head", portraitPoseNode[1], "--portrait-pose-node", portraitPoseNode[2]],
    portraitPoseNode[2] === "expression" && canExtract() ? '"eyelids":' : undefined) };
  const portraitMorphCatalog = /^\/portrait-head\/(female|male)\.morphs\.json$/.exec(rel);
  if (portraitMorphCatalog) return { file: await ensure(rel.slice(1),
    ["--portrait-head", portraitMorphCatalog[1], "--portrait-morph-catalog"]) };
  const archetype = /^\/portrait-head\/(female|male)-(1[1-4]|[1-8])\.archetype\.json$/.exec(rel);
  if (archetype) return { file: await ensure(rel.slice(1), ["--portrait-head", archetype[1], "--portrait-bloodline", archetype[2]]) };
  const brows = /^\/portrait-head\/(female|male)-(1[1-4]|[1-8])\.brows(?:\.glb|\/morphs\/([a-z0-9_]+shape)\.json)$/.exec(rel);
  if (brows) return { file: await ensure(rel.slice(1), ["--portrait-head", brows[1], "--portrait-bloodline", brows[2], "--portrait-brows",
    ...(brows[3] ? ["--portrait-morph", brows[3]] : [])]) };
  const morph = /^\/portrait-head\/(female|male)\/morphs\/([a-z0-9_]+shape)\.json$/.exec(rel);
  if (morph) return { file: await ensure(rel.slice(1), ["--portrait-head", morph[1], "--portrait-morph", morph[2]]) };
  const eyes = /^\/portrait-head\/(female|male)\/eyes\/(eyes_[a-z0-9_]+\/[a-z0-9_]+)\.json$/.exec(rel);
  if (eyes) return { file: await ensure(rel.slice(1), ["--portrait-head", eyes[1], "--portrait-eyes", eyes[2]]) };
  const headTattoo = /^\/portrait-head\/(female|male)\/tattoo\/head\/((?:tattooface|tattooelab)[a-z0-9_]+)\.json$/.exec(rel);
  if (headTattoo) return { file: await ensure(rel.slice(1), ["--portrait-head", headTattoo[1], "--portrait-head-tattoo", headTattoo[2]]) };
  const headScar = /^\/portrait-head\/(female|male)\/scars\/head\/((heroscar(?:0[1-9]|1[0-8]))\/\3_v[01])\.json$/.exec(rel);
  if (headScar) return { file: await ensure(rel.slice(1), ["--portrait-head", headScar[1], "--portrait-head-scar", headScar[2]]) };
  const armTattoo = /^\/portrait-head\/(female|male)\/tattoo\/(arm(?:left|right)\/sleeve(?:0[1-9]|1[0-5]))\.json$/.exec(rel);
  if (armTattoo) return { file: await ensure(rel.slice(1), ["--portrait-head", armTattoo[1], "--portrait-arm-tattoo", armTattoo[2]]) };
  const armTattooPose = /^\/portrait-head\/(female|male)\/tattoo\/arm-pose\.json$/.exec(rel);
  if (armTattooPose) return { file: await ensure(rel.slice(1), ["--portrait-head", armTattooPose[1], "--portrait-arm-tattoo-pose"]) };
  const makeup = /^\/portrait-head\/(female|male)\/makeup\/((blush|eyebrows|eyeshadow|eyeliner|lipstick|freckles|aging|scarring|eyelashes)\/\3_[a-z0-9_]+\/[a-z0-9_]+(?:~[a-z0-9_]+)?)\.json$/.exec(rel);
  if (makeup) return { file: await ensure(rel.slice(1), ["--portrait-head", makeup[1], "--portrait-makeup", makeup[2]]) };
  const implant = /^\/portrait-head\/(female|male)\/makeup\/(implants\/(?:drskull|plugs_0[12])\/default)\.json$/.exec(rel);
  if (implant) return { file: await ensure(rel.slice(1), ["--portrait-head", implant[1], "--portrait-makeup", implant[2]]) };
  const augmentation = /^\/portrait-head\/(female|male)\/makeup\/((?:augmentations\/face_(?:01|paint_[fm]01)|bodyaugmentations\/bodyaugmentation_[fm]01|armleft\/cyborgarm[fm]01_l|armright\/cyborgarm[fm]01_r)\/[a-z0-9_ ]+)\.json$/.exec(rel);
  if (augmentation) return { file: await ensure(rel.slice(1), ["--portrait-head", augmentation[1], "--portrait-makeup", augmentation[2]]) };
  const beard = /^\/portrait-head\/male\/makeup\/(beard\/(?:beard_(?:0[1-9]|10)\/(?:default|hair_(?:default|\d{2}_a)(?:~\d{2}_bc)?)|(?:stubble|fiveoc)\/default))\.json$/.exec(rel);
  if (beard) return { file: await ensure(rel.slice(1), ["--portrait-head", "male", "--portrait-makeup", beard[1]]) };
  const hairFit = /^\/portrait-hair\/(female|male)\/(hair_[a-z0-9_]+)\/morphs\/(pushhair(?:glasses|up)shape)\.json$/.exec(rel);
  if (hairFit && portraitHairStyle(hairFit[1], hairFit[2]) && !portraitScalpMode(hairFit[2])) {
    return { file: await ensure(rel.slice(1), ["--portrait-head", hairFit[1], "--portrait-hair", hairFit[2],
      "--portrait-morph", hairFit[3]]) };
  }
  const hair = /^\/portrait-hair\/(female|male)\/(hair_[a-z0-9_]+)\.(glb|json)$/.exec(rel);
  if (hair && portraitHairStyle(hair[1], hair[2])) {
    const scalpMode = portraitScalpMode(hair[2]);
    if (hair[3] === "glb" && scalpMode) return { file: path.join(dir, rel.slice(1)) };
    const marker = hair[3] === "json" && canExtract()
      ? (scalpMode === "implant" ? '"implant":true' : scalpMode === "only" ? '"finish":' : '"hairMeshBuild":3') : undefined;
    return { file: await ensure(rel.slice(1), ["--portrait-head", hair[1], "--portrait-hair", hair[2]], marker) };
  }
  const outfit = /^\/portrait-outfit\/((?:female|male)\/(?:(?:topinner|topouter|topmiddle|topunderwear|bottommiddle|bottomouter|bottomunderwear|feet|accessories\/(?:glasses|masks|nose|nostril|lips|brow|earslow|earshigh|chin))\/)?[a-z0-9_]+\/[a-z0-9_]+)\.json$/.exec(rel);
  if (outfit) {
    const kind = outfit[1];
    const build = /\/jacketclm01\//.test(kind) ? 55 : /\/robef01\//.test(kind) ? 54
      : /\/augmentationsuit[fm]01\//.test(kind) ? 52 : /\/costumej[fm]01\//.test(kind) ? 51
      : /\/outfitdw_[fm]01\//.test(kind) ? 50
      : /\/scarf[fm]01\//.test(kind) ? 49
      : /\/shirtmilm01\//.test(kind) ? 47
      : /\/jacketslf_01\//.test(kind) ? 46 : /\/jacket(?:ag|cm)[fm]01\//.test(kind) ? 45
      : /\/jacketformalmil[fm]01\//.test(kind) ? 44
      : /\/jacketc[fm]01_r\//.test(kind) ? 42 : /\/jacketal(?:f_|m)01\//.test(kind) ? 40
      : /\/vanguard[fm]01\//.test(kind) || /\/masks\/mask_big_[fm]\/default$/.test(kind) ? 39
      : /\/armorsuit(?:cf|mm)01\//.test(kind) ? 38
      : /\/jacketprt[fm]01\//.test(kind) ? 37 : /\/shirteng[fm]01\//.test(kind) ? 36
      : /\/jacketcorpbusiness[fm]01\//.test(kind) ? 34
      : /\/jacketmil[fm]01\//.test(kind) ? 32 : /\/jacketmil[fm]02\//.test(kind) ? 30
      : /\/jacketm?fbr01\//.test(kind) ? 28 : /\/explorationsuit_[fm]01\//.test(kind) ? 27
      : /\/hoodie_[fm]01\//.test(kind) ? 26 : kind.includes("/feet/") ? 25 : kind.includes("/bottomouter/") ? 24 : kind.includes("/topmiddle/") ? 22
      : kind.includes("/spacesuit_top_01/") ? 20 : /\/(?:topinner|topunderwear|bottomunderwear)\//.test(kind) ? 4 : !kind.includes("/accessories/") ? 19
      : /\/accessories\/glasses\/(?:monocle_|eyeimp01\/)/.test(kind) ? 12 : kind.includes("/accessories/masks/") ? 13
      : kind.includes("/accessories/glasses/") ? 8 : 4;
    const marker = build > 4 && !canExtract() ? undefined : `"outfitBuild":${build}`;
    return { file: await ensure(rel.slice(1), ["--portrait-outfit", outfit[1]], marker) };
  }
  const previewHair = /^\/portrait-outfit\/((female|male)\/hair\/([a-z0-9_]+)\/[a-z0-9_]+)\.json$/.exec(rel);
  if (previewHair && isPaperDollPreviewHair(previewHair[2], previewHair[3])) {
    return { file: await ensure(rel.slice(1), ["--portrait-outfit", previewHair[1]]) };
  }
  const baseMesh = /^\/portrait-outfit\/(female|male)\/(hands|feet)\.glb$/.exec(rel);
  if (baseMesh) return { file: await ensure(rel.slice(1), ["--portrait-" + baseMesh[2], baseMesh[1]]) };
  const bodyMorph = /^\/portrait-outfit\/((?:female|male)(?:\/[a-z0-9_-]+){1,5})(?:\.morphs|\/morphs\/([a-z0-9_]+shape))\.json$/.exec(rel);
  if (bodyMorph) {
    const base = path.join(dir, "portrait-outfit", bodyMorph[1] + ".glb");
    if (fileExists(base) && isWithin(dir, fs.realpathSync(base))) {
      return { file: await ensure(rel.slice(1), ["--portrait-body", bodyMorph[1],
        ...(bodyMorph[2] ? ["--portrait-morph", bodyMorph[2]] : ["--portrait-morph-catalog"])]) };
    }
  }
  const generated = GENERATED.get(rel);
  if (generated) {
    const oldManifest = rel === "/observatoryEnvironment.json" ? '"environmentBuild":'
      : rel === "/observatoryVortex.json" ? '"vortexBuild":' : undefined;
    const marker = (rel === "/warpTunnel.json" || rel === "/shipEmblemLicenses.json" || rel === "/fittingScene.json") && !canExtract() ? undefined
      : oldManifest && !canExtract() ? oldManifest : generated[1];
    return { file: await ensure(rel.slice(1), [generated[0]], marker) };
  }

  const scene = /^\/scene\/(\d+)$/.exec(rel);
  if (scene) {
    const sys = readJson(path.join(dir, "systemScenes.json"))[scene[1]];
    const maps = sys?.nebula ? await sceneMaps(dir, sys.nebula, ensure) : null;
    return { json: { solarSystemID: Number(scene[1]), ...sys, maps } };
  }
  const universe = /^\/universe-scene\/([a-z0-9_]+)$/i.exec(rel);
  if (universe) {
    const resource = `res:/dx9/scene/universe/${universe[1].toLowerCase()}.red`;
    return { json: { scene: resource, maps: await sceneMaps(dir, resource, ensure) } };
  }
  const wormholeNebula = /^\/wormhole-nebula\/(\d+)\.json$/.exec(rel);
  if (wormholeNebula) {
    const id = wormholeNebula[1];
    return { file: await ensure(`wormholeNebula/${id}.json`, ["--wormhole-nebula", id]) };
  }
  const celestials = /^\/celestials\/(\d+)\.json$/.exec(rel);
  if (celestials) {
    const id = celestials[1];
    const marker = canExtract() ? `"celestialBuild":${CELESTIAL_BUILD}` : null;
    return { file: await ensure(`celestials/${id}.json`, ["--system-celestials", id], marker) };
  }
  const missile = /^\/missile\/(\d+)$/.exec(rel);
  if (missile) return { file: await ensure(`missiles/${missile[1]}.json`, ["--missile", missile[1]], '"missileBuild":2') };
  const effect = /^\/effect\/(\d+)\.json$/.exec(rel);
  if (effect) {
    const id = effect[1];
    const file = `effects/${id}.json`;
    if (id === "26201") return { file: await ensure(file, ["--effect", id], '"effectBuild":8') };
    const portal = id === "20956" || id === "28102";
    if (portal && !canExtract()) return { file: path.join(dir, file) };
    const wormhole = id === "3715" || id === "21050";
    return { file: await ensure(file, ["--effect", id], wormhole ? '"effectBuild":7' : portal ? '"effectBuild":6' : '"effectBuild":4') };
  }
  const fx = /^\/fx\/(effects\.[A-Za-z0-9_]+)\.json$/.exec(rel);
  if (fx) {
    const build = fxBuildFor(fx[1]);
    return { file: await ensure(`fx/${fx[1]}.json`, ["--fx", fx[1]], canExtract() ? `"fxBuild":${build}` : '"fxBuild":') };
  }

  const graphicsForType = (id) => readJson(path.join(dir, "typeGraphics.json"))[id];
  const typeGraphic = /^\/type-graphic\/([1-9]\d{0,9})$/.exec(rel);
  if (typeGraphic) {
    const graphic = graphicsForType(typeGraphic[1]);
    return { json: { graphicID: graphic?.graphicID ?? null, graphicFile: graphic?.graphicFile ?? null } };
  }
  const turretPreviewMaterial = /^\/turret-preview-material\/([1-9]\d{0,9})$/.exec(rel);
  if (turretPreviewMaterial) {
    const faction = graphicsForType(turretPreviewMaterial[1])?.faction?.toLowerCase() ?? null;
    if (!faction) return { json: { faction, parameters: null } };
    const file = canExtract()
      ? await ensure("turretPreviewMaterials.json", ["--scene", "res:/dx9/scene/fitting/previewturrets.red"])
      : path.join(dir, "turretPreviewMaterials.json");
    return { json: { faction, parameters: fileExists(file) ? readJson(file)[faction] ?? null : null } };
  }
  const celestial = /^\/celestial\/(\d+)$/.exec(rel);
  if (celestial) {
    const resource = graphicsForType(celestial[1])?.graphicFile;
    return resource
      ? { file: await ensure(resStem(resource, /\.(red|black)$/) + ".celestial.json", ["--celestial", resource]) }
      : { json: { typeID: Number(celestial[1]), celestial: null } };
  }
  const turret = /^\/turret\/(\d+)$/.exec(rel);
  if (turret) {
    const id = turret[1];
    const graphics = readJson(path.join(dir, "typeGraphics.json"));
    const type = graphics[id];
    let resource = type?.graphicFile;
    if (!/\/turret\//i.test(resource ?? "")) {
      resource = type && droneTurret(Number(id), type.groupID, type.race)?.graphicFile;
      if (!resource) {
        const fitted = readJson(await ensure("gfxTurrets.json", ["--gfx-turrets"]))[id];
        resource = graphics[fitted]?.graphicFile;
      }
    }
    return /\/turret\//i.test(resource ?? "")
      ? { file: await ensure(resStem(resource, /\.(red|black)$/) + ".turret.json", ["--turret", resource], `"turretBuild": ${TURRET_BUILD}`) }
      : { json: { typeID: Number(id), turret: null } };
  }

  const graphic = /^\/graphic\/(\d+)$/.exec(rel);
  if (graphic) {
    const id = graphic[1];
    const args = ["--graphic", id];
    const layoutMarker = UPWELL_HANGAR_MODELS.has(id) && canExtract() ? '"hangarLayout"' : undefined;
    const file = await ensure(`graphics/${id}.json`, args, layoutMarker);
    let g = readJson(file);
    if (g.scene && !("postprocess" in g.scene)) {
      await ensure(`graphics/${id}.json`, args, '"postprocess"');
      g = readJson(file);
    }
    if (g.scene) return { json: g };
    g = await stockModelInfo(dir, g, ensure, canExtract);
    const { graphicID, hull, faction, race, hangarLayout, skeleton = null } = g;
    return { json: { graphicID, ...await modelResponse(dir, g, args, ensure, canExtract, queueColors, Boolean(g.sofMaterialSetID)), hull, faction, race, hangarLayout, skeleton } };
  }
  const dna = DNA_ASSET_PATH.exec(rel);
  if (dna) {
    const name = dna[1];
    const args = ["--dna", name];
    const g = readJson(await ensure(`dna/${name.toLowerCase().replace(/:/g, ".")}.json`, args));
    const { hull, faction, race, skeleton = null } = g;
    // (skeleton: a skinned hull's bones, per-vertex bones and animations - an Upwell dock's)
    return { json: { dna: name, ...await modelResponse(dir, g, args, ensure, canExtract, queueColors, name.includes(";")), hull, faction, race, skeleton } };
  }
  const skin = /^\/type\/([1-9]\d{0,9})\/skin\/([1-9]\d{0,9})(?:\/([1-3]{4}))?$/.exec(rel);
  const skinCatalog = /^\/firstPartySkins\/(all|licenses|[1-9]\d{0,9})\.json$/.exec(rel);
  if (skinCatalog) {
    const target = skinCatalog[1];
    const args = ["--first-party-skins", target];
    if (target === "licenses") {
      return { file: await ensure(rel.slice(1), args, canExtract() ? '"marketOrder":' : null) };
    }
    const current = `firstPartySkins/${target}.v2.json`;
    return { file: await ensure(canExtract() || fileExists(path.join(dir, current)) ? current : rel.slice(1), args) };
  }
  if (skin) {
    const [, type, material, combination] = skin;
    const typeID = Number(type);
    if (!graphicsForType(type)?.hull) return { json: { typeID, model: null } };
    const args = combination ? ["--type-skin", type, material, combination] : ["--type-skin", type, material];
    const marker = canExtract() ? `"sofBuild":${SOF_BUILD}` : null;
    const suffix = combination ? `.${combination}` : "";
    const info = readJson(await ensure(`typeSkins/${type}.${material}${suffix}.json`, args, marker));
    return { json: { typeID, ...info, ...(info.gr2 ? await modelResponse(dir, info, args, ensure, canExtract, queueColors, true) : { model: null }) } };
  }
  const type = /^\/type\/(\d+)$/.exec(rel);
  if (type) {
    const typeID = Number(type[1]);
    let g = graphicsForType(type[1]);
    const args = ["--type", type[1]];
    // An older index recorded no mesh when the indexed file stem differed from
    // the hull's SOF name. Re-read the authored path once and cache the answer.
    if (g?.hull && !g.gr2) {
      const descriptor = `typeGeometry/${typeID}.json`;
      const file = path.join(dir, descriptor);
      if (fileExists(file) || canExtract()) {
        await ensure(descriptor, args);
        g = { ...g, ...readJson(file) };
      }
    }
    if (!g?.gr2) return { json: { typeID, model: null, ...g } };
    g = await stockModelInfo(dir, g, ensure, canExtract);
    return { json: { typeID, ...await modelResponse(dir, g, args, ensure, canExtract, queueColors, true), ...g } };
  }
  return { file: path.join(dir, rel.slice(1)) };
}

/** The SDE folder of a client build: the one given, or the one of that build beside it. Null when there is none. */
function sdeOfBuild(sdeDir, build) {
  if (!sdeDir || !build) return null;
  const folder = path.join(path.dirname(sdeDir), `eve-online-static-data-${build}-jsonl`);
  return fileExists(path.join(folder, "types.jsonl")) ? folder : null;
}

/**
 * The BFF and Vite's standalone viewers use the same routes and cache layout.
 * The cache is extracted locally and contains both servable files and operator configuration.
 */
function createClientAssets({
  root = path.join(REPO_ROOT, "_local", "client-assets"),
  build = process.env.EVE_CLIENT_BUILD,
  clientRoot = process.env.EVE_LOCAL_FLIGHT === "1" ? process.env.EVE_LOCAL_RESOURCES : process.env.EVEJS_CLIENT_ROOT,
  fallbackBuild,
  sdeDir = null,
  extract = null,
  errorLogger = console.error,
  log = console.log,
} = {}) {
  const matchingSde = sdeOfBuild(sdeDir, configuredClientBuild(clientRoot));
  extract ??= (args) => runFile(process.execPath, [EXTRACTOR, ...args], {
    maxBuffer: 16 << 20,
    env: process.env.EVE_LOCAL_FLIGHT === "1"
      ? { ...process.env, EVE_LOCAL_DEFER_HULL_COLOR_ENCODING: "1", EVE_LOCAL_SDE_DIR: matchingSde || sdeDir || process.env.EVE_LOCAL_SDE_DIR }
      : { ...process.env, EVEJS_DEFER_HULL_COLOR_ENCODING: "1", ...(matchingSde ? { EVEJS_SDE_DIR: matchingSde } : {}) },
  });
  const assets = express();
  assets.disable("x-powered-by");
  const installedBuild = configuredClientBuild(clientRoot);
  const chosenBuild = build || installedBuild || fallbackBuild;
  const extracting = new Map();
  const buildQueues = new Map();
  const queuedColors = new Set();
  let colorQueue = Promise.resolve();

  function queueColors(file) {
    if (queuedColors.has(file) || !encoderPath(root) || !needsHullColor(file)) return;
    queuedColors.add(file);
    // Keep the initial hull response on the DDS path while this CPU work runs.
    colorQueue = colorQueue.then(async () => {
      try {
        await runFile(process.execPath, [COLOR_ENCODER, path.resolve(root), file]);
      } catch (error) {
        errorLogger(error);
      } finally {
        queuedColors.delete(file);
      }
    });
  }

  function installFor(dir, version) {
    if (installedBuild === version) return clientRoot;
    const configFile = path.join(dir, "config.json");
    const client = fileExists(configFile) ? readJson(configFile).client : null;
    return typeof client === "string" && client && configuredClientBuild(client) === version ? client : null;
  }

  // One extraction at a time for each build, because they write the same index files.
  async function runQueue(dir) {
    const queue = buildQueues.get(dir);
    while (queue.length) {
      const job = queue.shift();
      let failure = null;
      try {
        await job.run();
      } catch (error) {
        failure = error;
      }
      extracting.delete(job.key);
      if (failure) job.reject(failure);
      else job.resolve();
    }
    buildQueues.delete(dir);
  }

  /** `first` puts the work before everything that still waits: a pilot's own ship before the grid around it. */
  function extractOnce(dir, version, args, first = false) {
    const key = JSON.stringify([dir, ...args]);
    const queue = buildQueues.get(dir);
    const active = extracting.get(key);
    if (active) {
      const at = first ? queue.findIndex((job) => job.key === key) : -1;
      if (at > 0) queue.unshift(...queue.splice(at, 1));
      return active;
    }
    const job = { key, async run() {
      const client = installFor(dir, version);
      if (!client) {
        throw new Error(`No matching client install is configured for extracted build ${version}.`);
      }
      await extract(["--client", client, "--out", dir, ...args]);
    } };
    const work = new Promise((resolve, reject) => Object.assign(job, { resolve, reject }));
    extracting.set(key, work);
    if (!queue) {
      buildQueues.set(dir, [job]);
      void runQueue(dir);
    } else if (first) queue.unshift(job);
    else queue.push(job);
    return work;
  }

  /** Makes the index of the installed client's build when it is not there. Never throws: /fly misses models without it. */
  assets.prepareIndex = async () => {
    if (!installedBuild || chosenBuild !== installedBuild) return;
    const dir = path.join(path.resolve(root), installedBuild);
    if (INDEX_FILES.every((name) => fileExists(path.join(dir, name)))) return;
    if (!matchingSde) {
      errorLogger(new Error(`The 3D asset index needs the SDE of client build ${installedBuild}, and there is none beside ${sdeDir}.`));
      return;
    }
    log(`3D assets: making the index of client build ${installedBuild} (the first start only)...`);
    try {
      await extractOnce(dir, installedBuild, [...INDEX_ARGS, "--sde", matchingSde]);
      log(`3D assets: the index of client build ${installedBuild} is ready.`);
    } catch (error) {
      errorLogger(error);
    }
  };

  assets.use(async (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return res.set("Allow", "GET, HEAD").status(405).end();
    let rel;
    try {
      rel = decodeURIComponent(req.url.split("?", 1)[0]);
    } catch {
      return res.status(400).end();
    }
    const segments = rel.slice(1).split("/");
    if (!rel.startsWith("/") || rel.includes("\\") ||
        segments.some(part => !part || part.startsWith(".") || /[\u0000-\u001f%]/.test(part)) ||
        /^(?:.*\/)?config\.json$/i.test(rel) ||
        (rel.includes(":") && !DNA_ASSET_PATH.test(rel))) {
      return res.status(404).end();
    }
    try {
      const version = chosenBuild || newestBuild(root);
      if (!version || !/^\d+$/.test(version)) return res.status(404).end();
      const candidate = path.resolve(root, version);
      if (!fs.statSync(candidate, { throwIfNoEntry: false })?.isDirectory()) return res.status(404).end();
      const dir = fs.realpathSync(candidate);
      const first = req.query.first === "1";
      const ensure = async (name, args, marker, alsoReady = () => true) => {
        const file = path.resolve(dir, name);
        if (!isWithin(dir, file)) throw new Error("Invalid extracted resource path.");
        const inflight = extracting.has(JSON.stringify([dir, ...args]));
        if (inflight || !containsVersion(file, marker) || !alsoReady()) await extractOnce(dir, version, args, first);
        return file;
      };
      if (rel.endsWith(KTX2_SUFFIX)) {
        const raw = path.resolve(dir, rel.slice(1, -KTX2_SUFFIX.length));
        if (!hullColor(raw) || !isWithin(dir, raw) || !fileExists(raw)) return res.status(404).end();
        const original = fs.realpathSync(raw);
        if (!isWithin(dir, original)) return res.status(404).end();
        const variant = ktx2Variant(original, fs.statSync(original, { bigint: true }));
        if (!variant) return res.status(404).end();
        const stat = fs.statSync(variant, { bigint: true });
        res.set("Cache-Control", "public, max-age=86400");
        res.set("ETag", `W/"${version}-${sourceTag(stat)}-ktx2"`);
        return res.type(MIME.get(KTX2_SUFFIX)).sendFile(variant, error => { if (error) next(error); });
      }
      const result = await resolveAsset(rel, dir, ensure, () => installFor(dir, version) !== null, queueColors);
      if ("json" in result) {
        if (result.json.model) res.set("Cache-Control", "no-cache");
        return res.json(result.json);
      }
      const type = MIME.get(path.extname(result.file).toLowerCase());
      if (!type || !isWithin(dir, result.file) || !fileExists(result.file)) return res.status(404).end();
      const file = fs.realpathSync(result.file);
      if (!isWithin(dir, file) || path.basename(file).toLowerCase() === "config.json") return res.status(404).end();
      const extension = path.extname(file).toLowerCase();
      let served = file;
      if (compressibleAsset(file)) {
        const stat = fs.statSync(file, { bigint: true });
        const sidecar = req.get("Range") ? null : brotliVariant(file, stat);
        res.vary("Accept-Encoding");
        const encoding = req.acceptsEncodings(sidecar ? ["br", "identity"] : ["identity"]);
        if (!encoding) return res.status(406).end();
        if (encoding === "br") {
          served = sidecar;
          res.set("Content-Encoding", "br");
        }
        res.set("ETag", `W/"${version}-${sourceTag(stat)}-${encoding}"`);
        res.set("Last-Modified", new Date(Number(stat.mtimeMs)).toUTCString());
        // These URLs are shared across builds. Fresh asset bytes can be reused
        // for a day, while manifests revalidate so they discover new layouts.
        res.set("Cache-Control", extension === ".json" ? "public, no-cache" : "public, max-age=86400");
      }
      return res.type(type).sendFile(served, error => {
        if (error) next(error);
      });
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") return res.status(404).end();
      errorLogger(error);
      return res.status(500).json({ error: "Client asset extraction failed." });
    }
  });
  assets.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    res.status(error.status ?? 500).end();
  });
  return assets;
}

module.exports = { createClientAssets };
