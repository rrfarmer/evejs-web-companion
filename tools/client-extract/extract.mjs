#!/usr/bin/env node
// Extract models and textures from YOUR installed EVE client for the three.js play page.
//
//   node tools/client-extract/extract.mjs [--client "<EVE folder>"] [--out <dir>]
//        [--sde <SDE jsonl folder>] [--type-graphics] [--hull <res path or stem> ...] [--type <typeID> ...]
//        [--scene <res path of an EveSpaceScene> ...] [--celestial <res path of a planet/sun object> ...]
//        [--system-celestials <solarSystemID> ...] [--overview] [--graphic <graphicID> ...]
//        [--turret <res path of a turret module's graphic> ...] [--gfx-turrets] [--ammo-colors] [--sof-materials] [--missile <missile typeID> ...]
//        [--ship-info] (the Ship Info scene, faction backgrounds and light rig, needs --sde)
//        [--portrait-head <female|male>] (the skinned character-creation base head)
//        [--portrait-pose [--portrait-pose-node <name>]] (full-body preview clips and additive layers)
//        [--portrait-morph <name>] (one sparse morph from that head)
//        [--portrait-eyes <style/palette>] (a saved iris layer for that head)
//        [--portrait-makeup <category/style/palette[~secondary]>] (a saved face layer for that head)
//        [--portrait-bloodline <id> --portrait-brows] (the bloodline's skinned brow overlay)
//        [--portrait-body <model stem>] (extract a sparse morph for an extracted outfit model)
//        [--portrait-outfit <gender/[slot/]style/variant>] (an installed paper-doll garment)
//        [--portrait-preview-lighting] (the mannequin Preview's interior light rig)
//        [--portrait-hands <female|male>] [--portrait-feet <female|male>] (skinned base meshes)
//        [--observatory-environment] (the anchor template and its postprocessing textures)
//        [--observatory-vortex] (the vault volume and its authored lighting inputs)
//
// Nothing here ships client data: the script reads the client on this machine and writes to
// _local/client-assets/<build>/ (git-ignored). Output mirrors res: paths, lower case:
//   <hull>.glb          every LOD of the model, mirrored into glTF's right-handed space
//   <hull>_<x>.dds      the hull's textures, copied unchanged (block-compressed, uploaded as is)
//   <hull>.json         what was extracted from where: LODs, areas, textures, vertex components
//   <hull>.<faction>.sof.json  (--type) the hull as the SOF builds it for the type's faction: areas, shaders,
//                       textures (copied), faction materials, colour set, boosters
//   typeGraphics.json   (--type-graphics, needs --sde) typeID -> hull, faction, race, model
//   systemScenes.json   (--type-graphics too) solarSystemID -> region nebula, star
//   typeNames.json      (--type-graphics too) typeID -> [name, groupID, raceID]; groupID -> [name, categoryID]
//   graphics/<id>.json  (--graphic) a graphic that is no type's: a SOF hull (a station hangar's model, extracted as
//                       --type extracts one, its .sof.json with its anchor point and point lights) or a hangar's
//                       EveSpaceScene (its environment cube maps copied, its sun and ambient)
//   brackets.json       (--type-graphics too) the client's bracket tables, from its own .static files
//   config.json         the client and SDE folders used, so the dev server can extract on demand
// and manifest.json at the build root.

import fs from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { isPaperDollPreviewHair, paperDollOutfitTypeName, paperDollYaml, paperDollBootTuck, paperDollMetadataPath,
  paperDollWaistTuck, readPaperDollYaml } from "./lib/paperDollOutfit.mjs";
import portraitHair from "../../src/clientData/portraitHair.js";
import portraitHeadScars from "../../src/clientData/portraitHeadScars.js";
import { openResFiles, clientBuild, findClient } from "./lib/resfiles.mjs";
import { childEffectRoots, fxBuildFor, hasCloakOverlay, hullOverlays, linkEffectRoot, readEffectFile, readHullChildren, readHullControllers, readSpriteInstances, readTrafficInstances, readTurretStretch3, usedLocatorSets } from "./lib/children.mjs";
import { readGranny } from "./lib/granny.mjs";
import { readAnimations } from "./lib/grannyAnim.mjs";
import { meshArrays, meshSkinArrays } from "./lib/mesh.mjs";
import { writeGlb, readGlbDocument, glbBuildOf, GLB_BUILD } from "./lib/glb.mjs";
import { buildTypeGraphics, buildSystemScenes, buildTypeNames, findSystemCelestials, buildGfxTurrets, indexedHullGeometry, CELESTIAL_BUILD } from "./lib/typeGraphics.mjs";
import { readFsdStatic } from "./lib/fsdStatic.mjs";
import { buildFirstPartySkins, buildFirstPartySkinLicenseTypes, buildGraphicSofDefaults, buildShipEmblemLicenses, loadGraphicMaterialSets, loadSkinMarketIndex, graphicsFile, mapSdeDir, solarSystemContentFile } from "./lib/assetSde.mjs";
import { SOF_BUILD, GRAPHIC_SOF_DEFAULTS, sofVariant, loadSof, buildHull, allMaterials, shipBannerLayout, turretFactionParameters } from "./lib/sof.mjs";
import { hangarLayout } from "./lib/hangarLayout.mjs";
import { readCelestial } from "./lib/celestial.mjs";
import { readTurret, ammoColors, TURRET_BUILD } from "./lib/turret.mjs";
import { armTattooName, headTattooName, readPortraitArmTattoo, readPortraitArmTattooPose, readPortraitHeadTattoo } from "./lib/portraitTattoo.mjs";
import { spawnSync } from "node:child_process";
import { readMissileModel, groupGraphics, graphicIdsOfType, sdeGraphic } from "./lib/missile.mjs";
import { readBlack } from "./lib/black.mjs";
import { clientTable } from "./lib/clientTable.mjs";
import { readDefaultOverviews, DEFAULT_TAB_NAMES } from "./lib/defaultOverviews.mjs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import compression from "./lib/assetCompression.cjs";
import hullColorCompression from "./lib/hullColorCompression.cjs";

const ENTRY = fileURLToPath(import.meta.url);
const HERE = path.dirname(ENTRY);
export const REPO = path.resolve(HERE, "..", "..");
const writtenAssets = new Set();

function writeExtracted(file, data) {
  fs.writeFileSync(file, data);
  if (compression.compressibleAsset(file)) writtenAssets.add(file);
}

// Texture suffixes of a ship hull's own texture set (beside its .gr2)
const TEXTURE_ROLES = { a: "albedo", ar: "albedoRoughness", d: "dirt", g: "glow", m: "materialMask", n: "normal", o: "occlusion", p3: "paintMask", pmdg: "paintMaskDirtGlow", r: "roughness" };

export function resolveClient(given) {
  let client = given ?? process.env.EVE_CLIENT_DIR;
  if (!client) {
    const found = findClient();
    if (found.length !== 1) throw new Error(found.length ? `several EVE installs found, pick one with --client: ${found.join(" | ")}` : "no EVE install found, give --client");
    client = found[0];
  }
  return client;
}

export function hullPath(rf, spec) {
  if (spec.startsWith("res:/")) return spec.toLowerCase();
  const hits = rf.list("res:/dx9/model/", new RegExp(`/${spec.toLowerCase()}\\.gr2$`));
  if (hits.length !== 1) throw new Error(`--hull ${spec}: ${hits.length} matches (${hits.slice(0, 5).join(", ")})`);
  return hits[0].toLowerCase();
}

/**
 * Copy the scene's authored cube maps under the stable names used by the asset route.
 * Wormhole scene files reference a separate *_cube resource stem.
 */
export async function extractScene(rf, scenePath, outRoot) {
  const stem = scenePath.toLowerCase().replace(/\.(red|black)$/, "");
  const black = stem + ".black";
  let scene = null;
  if (rf.has(black)) {
    try { scene = readBlack(rf.read(black), black); }
    catch { /* Existing scene assets also follow the filename convention. */ }
  }
  const maps = {
    nebula: scene?.backgroundEffect?.resources?.find(({ name }) => name === "NebulaMap")?.resourcePath,
    reflection: scene?.envMap1ResPath,
    blur: scene?.envMap2ResPath,
  };
  const out = {};
  for (const [role, suffix] of [["nebula", ""], ["reflection", "_refl"], ["blur", "_blur"]]) {
    const res = `${stem}${suffix}.dds`;
    const authored = maps[role]?.toLowerCase();
    const source = authored && rf.has(authored) ? authored : res;
    if (!rf.has(source)) continue;
    const file = path.join(outRoot, ...res.slice("res:/".length).split("/"));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (!fs.existsSync(file)) writeExtracted(file, rf.read(source));
    writtenAssets.add(file);
    out[role] = "/client-assets/" + res.slice("res:/".length);
  }
  if (stem === "res:/dx9/scene/fitting/previewturrets" && scene) {
    const carrier = "res:/dx9/model/ship/iconpreview/previewturretship.black";
    const mount = readBlack(rf.read(carrier), carrier);
    const turretLocators = mount.locators.map(({ name, transform }) =>
      ({ name, transform: transform ?? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }));
    const carrierEffect = readEffectFile(rf, carrier, root => ({ type: "EveTransform", children: root.children }));
    if (!carrierEffect?.root) throw new Error(`${carrier}: missing turret Preview carrier effect`);
    await copyChildGraphAssets(rf, [carrierEffect.root], outRoot);
    writeExtracted(path.join(outRoot, "turretPreviewScene.json"), JSON.stringify({ ...out, turretLocators,
      carrier: carrierEffect.root, sunDirection: scene.sunDirection, ambientColor: scene.ambientColor }));
    writeExtracted(path.join(outRoot, "turretPreviewMaterials.json"), JSON.stringify(turretFactionParameters(loadSof(rf))));
  }
  return out;
}

/**
 * The client's bracket tables (bracketMgr.CreateBracketIndexes): bracket by type, else by group, else by category
 * (GetBracketDataByTypeID), and each bracket's icon. Read from the client's own res:/staticdata/*.static.
 */
export function extractBrackets(rf, outRoot) {
  const read = (name) => readFsdStatic(rf.read(`res:/staticdata/${name}.static`), `res:/staticdata/${name}.static`);
  const brackets = read("brackets");
  const out = {
    byType: read("bracketsbytype"),
    byGroup: read("bracketsbygroup"),
    byCategory: read("bracketsbycategory"),
    brackets: Object.fromEntries(Object.entries(brackets).map(([id, b]) => [id, { name: b.name ?? null, texturePath: b.texturePath ?? null, texturePathEmpty: b.texturePathEmpty ?? null }])),
  };
  writeExtracted(path.join(outRoot, "brackets.json"), JSON.stringify(out));
  return out;
}

/** Where a res: file is copied to, and the URL the dev server serves it at. */
function copyRes(rf, res, outRoot) {
  const rel = res.toLowerCase().slice("res:/".length);
  if (/^video\//.test(rel) || /\.(?:webm|mp4|m4v|ogv|mov|bik|avi|wmv|mkv|mpeg|mpg)$/.test(rel)) return null;
  const file = path.join(outRoot, ...rel.split("/"));
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeExtracted(file, rf.read(res));
  }
  if (compression.compressibleAsset(file)) writtenAssets.add(file);
  return `/client-assets/${rel}`;
}

/**
 * A child graph's assets (children.mjs nodes, rewritten in place to URLs): a traffic mesh's instances read, its textures
 * copied; a mesh's or particle system's geometry extracted (as a hull's, once), its areas' textures copied; a line set's
 * textures copied; a behaviour system's group meshes as a mesh's. Whether any node has GPU emitters (the scene's GPU particle system's atlas is then wanted).
 */
async function copyChildGraphAssets(rf, roots, outRoot) {
  const trafficNodes = [], meshNodes = [];
  let gpu = false;
  const walkChildren = (n) => {
    if (!n) return;
    for (const light of n.lights ?? []) {
      if (light.profile) light.profile = rf.has(light.profile) ? copyRes(rf, light.profile, outRoot) : null;
    }
    if (n.k === "gpuParticles") gpu = true;
    if (n.k === "traffic") trafficNodes.push(n);
    if (n.k === "mesh" || n.k === "particles") meshNodes.push(n);
    if (n.k === "smartLights") meshNodes.push(...n.meshes);
    if (n.k === "lines") for (const [name, res] of Object.entries(n.textures)) n.textures[name] = rf.has(res) ? copyRes(rf, res, outRoot) : null;
    for (const o of n.objects ?? []) walkChildren(o);
    if (n.k === "propagator") walkChildren(n.source);
    // a behaviour system's groups: each drawn as its mesh
    if (n.k === "agents") for (const g of n.groups ?? []) {
      walkChildren(g.mesh);
      // a PlayFX's stretch (its children's assets)
      for (const b of g.behaviors ?? []) if (b.stretch?.root) walkChildren(b.stretch.root);
      if (g.booster) for (const [name, res] of Object.entries(g.booster.textures)) g.booster.textures[name] = rf.has(res) ? copyRes(rf, res, outRoot) : null;
    }
  };
  for (const r of roots) walkChildren(r);
  for (const n of trafficNodes) {
    n.instances = rf.has(n.instances) ? await readTrafficInstances(rf, n.instances) : null;
    for (const [name, res] of Object.entries(n.textures)) n.textures[name] = rf.has(res) ? copyRes(rf, res, outRoot) : null;
  }
  for (const n of meshNodes) {
    if (n.instanceSource) {
      const decal = n.areas.some((area) => area.effect === "1layerdecalv2");
      n.staticInstances = rf.has(n.instanceSource)
        ? await readSpriteInstances(rf, n.instanceSource, n.instanceMeshIndex, decal).catch((e) => {
          console.warn(`child sprite instances ${n.instanceSource}: ${e.message}`);
          return [];
        })
        : [];
      if (decal) n.staticInstanceStride = 14;
      if (n.instanceLimit !== undefined) {
        n.staticInstances = n.staticInstances.slice(0, n.instanceLimit * (n.staticInstanceStride ?? 9));
        delete n.instanceLimit;
      }
      delete n.instanceSource;
      delete n.instanceMeshIndex;
    }
    const res = n.geometry;
    const glb = path.join(outRoot, ...`${res.slice("res:/".length, -".gr2".length)}.glb`.split("/"));
    if (!rf.has(res)) n.geometry = null;
    else {
      if (!fs.existsSync(glb)) await extractHull(rf, res, outRoot).catch((e) => console.warn(`child mesh ${res}: ${e.message}`));
      n.geometry = fs.existsSync(glb) ? `/client-assets/${res.slice("res:/".length, -".gr2".length)}.glb` : null;
    }
    for (const a of n.areas) for (const [name, t] of Object.entries(a.textures)) a.textures[name] = rf.has(t) ? copyRes(rf, t, outRoot) : null;
  }
  return gpu;
}

/**
 * A hull as the Space Object Factory builds it for a faction (lib/sof.mjs), written beside the model as
 * <hull stem>.<faction>.sof.json, every texture it names copied (a station's come from shared texture sets).
 */
export async function extractSof(rf, gr2, hullName, factionName, outRoot, raceName = null, recipe = null) {
  const { materialSet, typeID, modularParts } = recipe ?? {};
  const built = buildHull(loadSof(rf), hullName, factionName, raceName, materialSet);
  if (!built) return null;
  // the hull's children as EveSOF builds them for the faction (lib/children.mjs): their drawn graph
  const sof = loadSof(rf);
  built.children = readHullChildren(rf, sof.hulls.get(String(hullName).toLowerCase()), factionName ? sof.factions.get(String(factionName).toLowerCase()) ?? null : null);
  // the object files its controllers load as child effects (each read once, by path)
  built.childEffects = childEffectRoots();
  // the hull's own controllers (their owner the whole model)
  // its sound emitters (EveSOFDataHull.soundEmitters: the space object's observers - EveSpaceObject2::FindSoundEmitter
  // looks in them, then in its effect children)
  built.soundEmitters = (sof.hulls.get(String(hullName).toLowerCase())?.soundEmitters ?? []).map((e) => e?.name).filter((n) => typeof n === "string" && n);
  built.hullControllers = readHullControllers(rf, sof.hulls.get(String(hullName).toLowerCase()), factionName ? sof.factions.get(String(factionName).toLowerCase()) ?? null : null);
  // the overlays those controllers add (Tr2ActionOverlay: construction, teardown, cloaks), their textures copied
  built.overlays = hullOverlays(rf);
  for (const ov of Object.values(built.overlays)) copyOverlayTextures(rf, ov, outRoot);
  // the hull's locator sets its children's effect propagators name: each locator [x, y, z, qx, qy, qz, qw]
  const locatorHull = sof.hulls.get(String(hullName).toLowerCase());
  // (and its hangar_drones: the hangar VFX's drone propagators, added to the ship, take them - entry 212)
  const beamLocator = locatorHull?.locatorSets?.some((set) => set.name === "beam_source") ? ["beam_source"] : [];
  built.locatorSets = Object.fromEntries([...new Set([...usedLocatorSets(), "hangar_drones", "camera_look_at", "display_offset", ...beamLocator])].map((name) => [name, ((locatorHull?.locatorSets ?? []).find((s) => String(s.name ?? "").trim() === name)?.locators ?? [])
    .map((l) => [...(l.position ?? [0, 0, 0]), ...(l.rotation ?? [0, 0, 0, 1])])]));
  // the hull's impact effects as EveSOF::SetupImpactEffects (EveSOF.cpp:2652-2785) sets them up where its
  // impactEffectType is not nought (1 an ellipsoid shield, 2 none drawn): its "damage" locators [x, y, z, qx, qy, qz, qw],
  // its shape ellipsoid, and the generic armor debris and hull smoke GPU emitters (generic.damage, generic.hullDamage;
  // the emitters' other fields nought, as the SOF's memset; absent fields the SOF data's class defaults)
  const impactType = Number(locatorHull?.impactEffectType ?? 0);
  if (impactType) {
    const dmg = sof.data.generic?.damage ?? null, hd = sof.data.generic?.hullDamage ?? null;
    const pair = (v) => (Array.isArray(v) ? [Number(v[0] ?? 0), Number(v[1] ?? 0)] : [0, 0]);
    const vec4 = (v) => (Array.isArray(v) ? [0, 1, 2, 3].map((i) => Number(v[i] ?? 0)) : [0, 0, 0, 0]);
    const emitter = (src, p, defaults) => {
      if (!src) return null;
      const get = (k) => src[`${p}${k}`] ?? defaults[k];
      const speed = pair(get("MinMaxSpeed")), life = pair(get("MinMaxLifeTime")), sizes = vec4(get("Sizes"));
      return {
        type: "Tr2GpuUniqueEmitter", continuousEmitter: false, rate: get("Rate"), angle: get("Angle"), innerAngle: get("InnerAngle"),
        radius: 0, minSpeed: speed[0], maxSpeed: speed[1], minLifeTime: life[0], maxLifeTime: life[1],
        sizes: sizes.slice(0, 3), sizeVariance: sizes[3], color0: vec4(get("Color0")), color1: vec4(get("Color1")),
        color2: vec4(get("Color2")), color3: vec4(get("Color3")), textureIndex: get("TextureIndex"),
        velocityStretchRotation: get("VelocityStretchRotation"), drag: get("Drag"), turbulenceAmplitude: get("TurbulenceAmplitude"),
        turbulenceFrequency: get("TurbulenceFrequency"), colorMidpoint: get("ColorMidpoint"), gravity: 0, attractorStrength: 0,
      };
    };
    const zero = { Rate: 0, Angle: 0, InnerAngle: 0, TextureIndex: 0, VelocityStretchRotation: 0, Drag: 0, TurbulenceAmplitude: 0, TurbulenceFrequency: 1, ColorMidpoint: 0.5 };
    built.impact = {
      type: impactType,
      ellipsoid: { center: locatorHull?.shapeEllipsoidCenter ?? null, radius: locatorHull?.shapeEllipsoidRadius ?? null },
      damageLocators: ((locatorHull?.locatorSets ?? []).find((s) => String(s.name ?? "").trim() === "damage")?.locators ?? [])
        .map((l) => [...(l.position ?? [0, 0, 0]), ...(l.rotation ?? [0, 0, 0, 1])]),
      // (the armor colour midpoint is armorParticleColorMidPoint, absent from the data: its default)
      armorEmitter: emitter(dmg ? { ...dmg, armorParticleColorMidpoint: dmg.armorParticleColorMidPoint } : null, "armorParticle", zero),
      hullEmitter: emitter(hd, "hullParticle", zero),
      flicker: dmg ? { speed: dmg.flickerPerlinSpeed ?? 1, alpha: dmg.flickerPerlinAlpha ?? 1.1, beta: dmg.flickerPerlinBeta ?? 2, n: dmg.flickerPerlinN ?? 3 } : null,
      // the shield's effect (fxshieldimpactv5 on the ellipsoid; type 1 only): the hull's race's shieldImpactParameters and
      // shieldImpactTextures (EveSOF.cpp:2673-2716), the textures copied
      shield: null,
    };
    const raceDamage = raceName ? sof.races.get(String(raceName).toLowerCase())?.damage ?? null : null;
    // the holes' effect (fxarmorimpactv5, a re-draw of the hull: EveSOF::CreateArmorDamageEffect, :2601-2625): the race's
    // armorImpactParameters and armorImpactTextures, the textures copied
    if (raceDamage) {
      built.impact.armor = {
        params: Object.fromEntries((raceDamage.armorImpactParameters ?? []).filter((p) => p?.name).map((p) => [p.name, p.value ?? null])),
        textures: Object.fromEntries((raceDamage.armorImpactTextures ?? []).filter((t) => t?.name && t.resFilePath)
          .map((t) => [t.name, rf.has(String(t.resFilePath).toLowerCase()) ? copyRes(rf, String(t.resFilePath).toLowerCase(), outRoot) : null])),
      };
    }
    if (impactType === 1 && raceDamage) {
      built.impact.shield = {
        params: Object.fromEntries((raceDamage.shieldImpactParameters ?? []).filter((p) => p?.name).map((p) => [p.name, p.value ?? null])),
        textures: Object.fromEntries((raceDamage.shieldImpactTextures ?? []).filter((t) => t?.name && t.resFilePath)
          .map((t) => [t.name, rf.has(String(t.resFilePath).toLowerCase()) ? copyRes(rf, String(t.resFilePath).toLowerCase(), outRoot) : null])),
      };
    }
  }
  const gpu = await copyChildGraphAssets(rf, [...built.children.map((c) => c.root), ...Object.values(built.childEffects)], outRoot);
  // the scene GPU particle system's atlas and turbulence volume (res:/fisfx/gpuparticles/system.black's), where a child
  // has GPU emitters or the hull has impact debris
  if (gpu || built.impact) built.gpuParticles = Object.fromEntries([["atlas", "res:/fisfx/gpuparticles/systematlas.dds"], ["noise", "res:/texture/global/noise32cube_volume.dds"]]
    .map(([k, res]) => [k, rf.has(res) ? copyRes(rf, res, outRoot) : null]));
  for (const area of built.areas) {
    for (const [name, res] of Object.entries(area.textures)) {
      area.textures[name] = rf.has(res) ? copyRes(rf, res, outRoot) : null;
    }
  }
  for (const layer of built.pattern?.layers ?? []) layer.texture = rf.has(layer.texture) ? copyRes(rf, layer.texture, outRoot) : null;
  // the flame's textures (boostervolumetric.fx: the shape atlas, the two gradients, the noise volume)
  const vol = built.booster?.volumetric;
  if (vol) for (const key of ["shapeMap", "gradient0", "gradient1", "noise", "glowMap", "glowNoise"]) vol[key] = vol[key] && rf.has(vol[key]) ? copyRes(rf, vol[key], outRoot) : null;
  for (const set of built.spotlightSets ?? []) {
    for (const key of ["cone", "glow"]) {
      const res = set[key] ? String(set[key]).toLowerCase() : null;
      set[key] = res && rf.has(res) ? copyRes(rf, res, outRoot) : null;
    }
  }
  for (const set of built.decalSets ?? []) {
    for (const item of set.items) {
      for (const [name, res] of Object.entries(item.textures)) item.textures[name] = rf.has(res) ? copyRes(rf, res, outRoot) : null;
    }
  }
  for (const set of built.planeSets ?? []) {
    for (const key of ["layer1", "layer2", "mask"]) {
      const res = set[key] ? String(set[key]).toLowerCase() : null;
      set[key] = res && rf.has(res) ? copyRes(rf, res, outRoot) : null;
    }
  }
  if (modularParts) {
    const areas = [];
    let areaOffset = 0;
    for (const partName of modularParts) {
      const resource = sof.hulls.get(partName).geometryResFilePath;
      const geometry = await readGranny(rf.read(resource), resource);
      const mesh = meshArrays(geometry.root.Meshes[0]);
      const part = buildHull(sof, partName, factionName, raceName, materialSet);
      for (const area of part.areas) {
        const textures = Object.fromEntries(Object.entries(area.textures).map(([name, res]) =>
          [name, rf.has(res) ? copyRes(rf, res, outRoot) : null]));
        areas.push({ ...area, index: area.index + areaOffset, textures });
      }
      areaOffset += mesh.groups.length;
    }
    built.areas = areas;
    // The stock model's sphere and ellipsoid describe the bare hull.
    built.boundingSphere = null;
    built.shapeEllipsoid = null;
    built.locatorSets = {};
    built.decalSets = [];
  }
  const stem = gr2.toLowerCase().slice("res:/".length, -".gr2".length);
  const variant = sofVariant(factionName, materialSet?._key, typeID);
  const file = path.join(outRoot, ...`${stem}.${variant}.sof.json`.split("/"));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeExtracted(file, JSON.stringify(built));
  return file;
}

/**
 * A missile type's graphics (lib/missile.mjs): its model from the type's group graphic (groupGraphics), its impact from
 * the type's own graphicFile; the warhead's textures copied, and the scene GPU particle system's atlas and turbulence
 * volume (the trail's emitters draw into it). Written as missiles/<typeID>.json.
 */
export async function extractMissile(rf, clientDir, sdeDir, typeID, outRoot) {
  const names = JSON.parse(fs.readFileSync(path.join(outRoot, "typeNames.json"), "utf8"));
  const tg = JSON.parse(fs.readFileSync(path.join(outRoot, "typeGraphics.json"), "utf8"))[String(typeID)] ?? null;
  const groupID = names.types?.[String(typeID)]?.[1] ?? tg?.groupID ?? null;
  const ids = groupID === null ? null : graphicIdsOfType(groupGraphics(rf, clientDir, outRoot), typeID, groupID);
  const missileFile = ids?.length ? sdeGraphic(sdeDir, ids[0])?.graphicFile ?? null : null;
  const model = missileFile ? readMissileModel(rf, missileFile) : null;
  const copy = (res) => (res && rf.has(res) ? copyRes(rf, res, outRoot) : null);
  for (const w of model?.warheads ?? []) {
    for (const k of Object.keys(w.spriteTextures)) w.spriteTextures[k] = copy(w.spriteTextures[k]);
    if (w.mesh) for (const k of Object.keys(w.mesh.textures)) w.mesh.textures[k] = copy(w.mesh.textures[k]);
  }
  // the impact (ExplosionManager's explosion: an EveEffectRoot2 read as a hull child's graph, its assets copied)
  const impact = tg?.graphicFile ? readEffectFile(rf, tg.graphicFile) : null;
  if (impact) await copyChildGraphAssets(rf, [impact.root, ...Object.values(impact.childEffects)], outRoot);
  const out = {
    missileBuild: 2, typeID, groupID, graphicID: ids?.[0] ?? null, missileFile, impactFile: tg?.graphicFile ?? null, model, impact,
    gpuParticles: { atlas: copy("res:/fisfx/gpuparticles/systematlas.dds"), noise: copy("res:/texture/global/noise32cube_volume.dds") },
  };
  const file = path.join(outRoot, "missiles", `${typeID}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeExtracted(file, JSON.stringify(out));
  return file;
}

/**
 * A planet, moon or sun's object file read for its textures and shader parameters (lib/celestial.mjs), the
 * textures copied, written as <graphic file>.celestial.json.
 */
export function extractCelestial(rf, graphicFile, outRoot) {
  const c = readCelestial(rf, graphicFile);
  for (const [name, res] of Object.entries(c.textures)) c.textures[name] = rf.has(res) ? copyRes(rf, res, outRoot) : null;
  for (const ring of c.rings ?? []) for (const [name, res] of Object.entries(ring.textures)) ring.textures[name] = rf.has(res.toLowerCase()) ? copyRes(rf, res.toLowerCase(), outRoot) : null;
  const rel = graphicFile.toLowerCase().slice("res:/".length).replace(/.(red|black)$/, "") + ".celestial.json";
  const file = path.join(outRoot, ...rel.split("/"));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeExtracted(file, JSON.stringify(c, null, 1));
  return file;
}

/** The client's effects table, cached by effect GUID. */
function effectsTable(rf, clientDir, outRoot) {
  const file = path.join(outRoot, "effects.json");
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  const json = clientTable(rf, clientDir, "effects");
  writeExtracted(file, json);
  return JSON.parse(json);
}

/**
 * A graphic that is an effect file (an EveMultiEffect - the hangar's VFX, graphic 28022 - or an EveEffectRoot2), read
 * whole (children.mjs readEffectFile: its root's controllers and curve sets, the child effects they load), its assets
 * copied, written as effects/<graphicID>.json.
 */
async function extractEffectGraphic(rf, sde, graphicID, outRoot) {
  const graphic = sdeGraphic(sde, Number(graphicID));
  const graphicFile = String(graphic?.graphicFile ?? "").replace(/\\/g, "/").toLowerCase() || null;
  const bindExternalTextures = [3715, 21050].includes(Number(graphicID));
  const allShaderQualities = bindExternalTextures || [20956, 26201, 28102].includes(Number(graphicID));
  const read = graphicFile ? readEffectFile(rf, graphicFile, undefined, { allShaderQualities, bindExternalTextures }) : null;
  if (read?.root) await copyChildGraphAssets(rf, [read.root, ...Object.values(read.childEffects ?? {})], outRoot);
  // the overlays its actions add (Tr2ActionOverlay, onto itself or another owner), their textures copied
  const overlays = read?.root ? hullOverlays(rf) : {};
  for (const ov of Object.values(overlays)) copyOverlayTextures(rf, ov, outRoot);
  const out = {
    effectBuild: Number(graphicID) === 26201 ? 8 : bindExternalTextures ? 7 : allShaderQualities ? 6 : 4,
    graphicID: Number(graphicID), graphicFile,
    root: read?.root ?? null, external: read?.external ?? [], ownerBindings: read?.ownerBindings ?? [], childEffects: read?.childEffects ?? {}, skipped: read?.skipped ?? {},
    ...(Object.keys(overlays).length ? { overlays } : {}),
    ...(allShaderQualities ? { controllerVariableOverrides: graphic?.controllerVariableOverrides ?? {} } : {}),
  };
  const file = path.join(outRoot, "effects", `${graphicID}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeExtracted(file, JSON.stringify(out));
  return file;
}

/** A wormhole's remote side reads the destination scene's three authored nebula textures. */
function extractWormholeNebula(rf, sde, graphicID, outRoot) {
  const resource = sdeGraphic(sde, graphicID)?.graphicFile?.toLowerCase().replace(/\.red$/, ".black");
  const scene = resource && rf.has(resource) ? readBlack(rf.read(resource), resource) : null;
  if (scene?.type !== "EveSpaceScene") throw new Error(`--wormhole-nebula ${graphicID}: no destination scene`);
  const slots = {
    destinationReflectionCube: scene.envMap1ResPath,
    LQ_NebulaClass: scene.lowQualityNebulaResPath,
    LQ_NebulaMix1: scene.lowQualityNebulaMixResPath,
    LQ_NebulaMix2: scene.lowQualityNebulaMixResPath,
  };
  const textures = Object.fromEntries(Object.entries(slots)
    .filter(([, res]) => res && rf.has(res))
    .map(([name, res]) => [name, copyRes(rf, res, outRoot)]));
  const file = path.join(outRoot, "wormholeNebula", `${graphicID}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeExtracted(file, JSON.stringify(textures));
  return file;
}

async function extractWormholeTransit(rf, outRoot) {
  const resource = "res:/fisfx/jump/wormholes/transition.black";
  const effect = readEffectFile(rf, resource);
  if (!effect?.root) throw new Error(`Cannot read ${resource}`);
  await copyChildGraphAssets(rf, [effect.root], outRoot);
  writeExtracted(path.join(outRoot, "wormholeTransit.json"), JSON.stringify({ root: effect.root, skipped: effect.skipped }));
}

async function extractWarpTunnel(rf, outRoot, sde) {
  const resource = "res:/model/effect3/warptunnel.black";
  const tunnel = readBlack(rf.read(resource), resource);
  const geometry = tunnel.mesh.geometryResPath.toLowerCase();
  const { glb } = await extractHull(rf, geometry, outRoot);
  const curve = tunnel.curveSets.find((set) => set.name === "SpeedModifier").curves[0];
  const pass = (area) => ({
    parameters: Object.fromEntries(area.effect.parameters.map(({ name, value }) => [name, value])),
    textures: Object.fromEntries(area.effect.resources.map(({ name, resourcePath }) => [name, copyRes(rf, resourcePath, outRoot)])),
  });
  const overrides = {};
  const content = sde && solarSystemContentFile(sde);
  if (content) {
    for (const line of fs.readFileSync(content, "utf8").split(/\r?\n/)) {
      if (!line.includes("warpTunnelOverwrite")) continue;
      const system = JSON.parse(line);
      if (system.warpTunnelOverwrite > 0) overrides[system._key] = system.warpTunnelOverwrite;
    }
  }
  writeExtracted(path.join(outRoot, "warpTunnel.json"), JSON.stringify({
    overrides,
    model: "/client-assets/" + path.relative(outRoot, glb).split(path.sep).join("/"),
    scale: tunnel.scaling,
    rotation: tunnel.rotation,
    intensity: { ...curve, keys: curve.keys.items },
    transparent: pass(tunnel.mesh.transparentAreas[0]),
    additive: pass(tunnel.mesh.additiveAreas[0]),
    distortion: pass(tunnel.mesh.distortionAreas[0]),
  }));
}

function copyOverlayTextures(rf, overlay, outRoot) {
  if (!overlay) return;
  for (const fx of [...overlay.opaque, ...overlay.transparent, ...overlay.additive, ...overlay.decal, ...overlay.distortion]) {
    for (const [name, res] of Object.entries(fx.textures)) fx.textures[name] = rf.has(res) ? copyRes(rf, res, outRoot) : null;
  }
}

/**
 * An effect guid's own graphic (the effects table's graphicID, the SDE's graphicFile for it), written as fx/<guid>.json:
 * the effect's class, duration and damage timings, and - where the graphic is EveStretch3s (the Vorton projectors'
 * chain) - the stretches read as a turret's are (children.mjs readTurretStretch3), their assets copied.
 */
async function extractFxGraphic(rf, clientDir, sde, guid, outRoot) {
  const fx = effectsTable(rf, clientDir, outRoot)[guid] ?? null;
  const graphicFile = fx?.graphicID ? sdeGraphic(sde, fx.graphicID)?.graphicFile ?? null : null;
  const targeted = fx?.type === "ShipRenderTargetedEffect";
  const cloakFile = hasCloakOverlay(guid) && graphicFile ? graphicFile.toLowerCase().replace(/\.red$/, ".black") : null;
  const cloakOverlay = cloakFile ? hullOverlays(rf, [cloakFile])[cloakFile] : null;
  copyOverlayTextures(rf, cloakOverlay, outRoot);
  const read = graphicFile && !targeted && !cloakFile ? readTurretStretch3(rf, graphicFile) : null;
  const stretches = (read?.stretches ?? []).filter(Boolean);
  if (stretches.length) await copyChildGraphAssets(rf, [...stretches.map((s) => s.root), ...Object.values(read.childEffects ?? {})], outRoot);
  // a ShipEffect's graphic (GenericEffect.py ShipEffect: an EveTransform, an EveChildContainer or an effect root) read
  // whole, with the table's transformFlags (effectConsts FX_TF_*) and timeScale
  const ship = fx?.type === "ShipEffect" && graphicFile ? readEffectFile(rf, graphicFile) : null;
  if (ship?.root) await copyChildGraphAssets(rf, [ship.root, ...Object.values(ship.childEffects ?? {})], outRoot);
  const link = targeted && graphicFile ? readEffectFile(rf, graphicFile, linkEffectRoot) : null;
  if (link?.root) await copyChildGraphAssets(rf, [link.root], outRoot);
  const out = {
    fxBuild: fxBuildFor(guid), guid, type: fx?.type ?? null, graphicID: fx?.graphicID ?? null, graphicFile, duration: fx?.duration ?? null,
    sourceDamage: fx?.sourceDamage ?? null, targetDamage: fx?.targetDamage ?? null,
    stretches: stretches.map((s) => ({ type: "EveStretch3", ...s })),
    shipEffect: ship?.root ? { root: ship.root, childEffects: ship.childEffects ?? {}, skipped: ship.skipped ?? {}, transformFlags: fx.transformFlags ?? [], timeScale: !!fx.timeScale, firstSet: ship.firstSet ?? null } : null,
    ...(cloakFile ? { cloakOverlay } : {}),
    ...(targeted ? { linkEffect: link?.root ? { root: link.root, skipped: link.skipped } : null } : {}),
  };
  const file = path.join(outRoot, "fx", `${guid}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeExtracted(file, JSON.stringify(out));
  return file;
}

/**
 * A turret module's graphic read for its shots' impacts (lib/turret.mjs), written as <graphic stem>.turret.json (a
 * graphic that is no turret set: {turret: null}).
 */
export async function extractTurret(rf, graphicFile, outRoot) {
  const t = readTurret(rf, graphicFile) ?? { turretBuild: TURRET_BUILD, graphicFile, turret: null };
  // its model extracted as a hull's (once) and its textures copied
  if (t.geometry) {
    const stem = t.geometry.slice("res:/".length, -".gr2".length);
    const glb = path.join(outRoot, ...`${stem}.glb`.split("/"));
    if (rf.has(t.geometry) && !fs.existsSync(glb)) await extractHull(rf, t.geometry, outRoot).catch((e) => console.warn(`turret model ${t.geometry}: ${e.message}`));
    t.model = fs.existsSync(glb) ? `/client-assets/${stem}.glb` : null;
    // its skeleton (the aiming's system bones, the firing bones): each bone's name, parent, local transform and
    // inverse bind (EVE's space, row-major), and the first LOD's vertices' bones (a turret's vertices are bound rigidly:
    // BoneIndices with no weights, the first index into the mesh's bone bindings)
    if (rf.has(t.geometry)) {
      const g = await readGranny(rf.read(t.geometry), t.geometry);
      const bones = g.root.Skeletons?.[0]?.Bones ?? [];
      const byName = new Map(bones.map((b, i) => [b.Name, i]));
      const mesh = g.root.Meshes?.[0];
      const col = mesh?.PrimaryVertexData?.Vertices?.columns?.BoneIndices ?? null;
      const binding = (mesh?.BoneBindings ?? []).map((b) => byName.get(b.BoneName) ?? 0);
      t.skeleton = {
        bones: bones.map((b) => ({
          name: b.Name, parent: b.ParentIndex, position: b.Transform?.position ?? [0, 0, 0], orientation: b.Transform?.orientation ?? [0, 0, 0, 1],
          scaleShear: b.Transform?.scaleShear ?? [1, 0, 0, 0, 1, 0, 0, 0, 1], inverseWorld: b.InverseWorldTransform ?? null,
        })),
        vertexBones: col ? Array.from({ length: mesh.PrimaryVertexData.Vertices.count }, (_, i) => binding[col.data[i * col.width]] ?? 0) : null,
        // its animations (Deploy, Active, Fire, Pack, Inactive, Reload...): per bone, position / orientation / scale-shear
        // controls and knots (lib/grannyAnim.mjs)
        animations: readAnimations(g.root).animations,
      };
    }
  }
  for (const [k, res] of Object.entries(t.textures ?? {})) t.textures[k] = rf.has(res) ? copyRes(rf, res, outRoot) : null;
  // its firing effect's EveStretch3s' assets (their parts are hull-child graphs)
  const s3 = (t.firing?.stretches ?? []).filter((s) => (s.type === "EveStretch3" || s.type === "EveStretch") && s.root);
  if (s3.length) await copyChildGraphAssets(rf, [...s3.map((s) => s.root), ...s3.flatMap((s) => Object.values(s.childEffects ?? {}))], outRoot);
  // its firing effect's stretches' textures
  for (const s of t.firing?.stretches ?? []) for (const [k, res] of Object.entries(s.textures ?? {})) s.textures[k] = rf.has(res) ? copyRes(rf, res, outRoot) : null;
  const rel = graphicFile.toLowerCase().slice("res:/".length).replace(/.(red|black)$/, "") + ".turret.json";
  const file = path.join(outRoot, ...rel.split("/"));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeExtracted(file, JSON.stringify(t, null, 1));
  return file;
}

/**
 * A skinned hull's skeleton and animations (an Upwell dock's mgenh_mh01: its arm, hatches, doors - played by its
 * controllers' Tr2ActionPlayMeshAnimation on a track mask's bones), written beside its model as <stem>.skeleton.json:
 * each bone's name, parent, local transform and inverse world (EVE's space, row-major) and its track mask weights (the
 * bone's ExtendedData - GrannyExtractTrackMask reads a mask by that name), each mesh's (LOD's) per-vertex bone (rigid:
 * BoneIndices with no weights, the first index into the mesh's bone bindings, in the gr2's vertex order) and its
 * animations (lib/grannyAnim.mjs). The URL, or null for a hull of one bone or no animations.
 */
async function extractHullSkeleton(rf, gr2, outRoot) {
  if (!gr2 || !rf.has(gr2)) return null;
  const g = await readGranny(rf.read(gr2), gr2);
  const bones = g.root.Skeletons?.[0]?.Bones ?? [];
  const { animations } = readAnimations(g.root);
  if (bones.length < 2 || !animations?.length) return null;
  const byName = new Map(bones.map((b, i) => [b.Name, i]));
  const meshes = (g.root.Meshes ?? []).map((mesh) => {
    const vertices = mesh?.PrimaryVertexData?.Vertices;
    const col = vertices?.columns?.BoneIndices ?? null;
    const binding = (mesh?.BoneBindings ?? []).map((b) => byName.get(b.BoneName) ?? 0);
    return {
      name: mesh?.Name ?? null, count: vertices?.count ?? 0,
      vertexBones: col ? Array.from({ length: vertices.count }, (_, i) => binding[col.data[i * col.width]] ?? 0) : null,
    };
  });
  const skeleton = {
    bones: bones.map((b) => ({
      name: b.Name, parent: b.ParentIndex, position: b.Transform?.position ?? [0, 0, 0], orientation: b.Transform?.orientation ?? [0, 0, 0, 1],
      scaleShear: b.Transform?.scaleShear ?? [1, 0, 0, 0, 1, 0, 0, 0, 1], inverseWorld: b.InverseWorldTransform ?? null,
      masks: b.ExtendedData && typeof b.ExtendedData === "object" ? Object.fromEntries(Object.entries(b.ExtendedData).filter(([k, v]) => /mask/i.test(k) && typeof v === "number")) : {},
    })),
    meshes,
    animations,
  };
  const stem = gr2.slice("res:/".length, -".gr2".length);
  const file = path.join(outRoot, ...`${stem}.skeleton.json`.split("/"));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeExtracted(file, JSON.stringify(skeleton));
  return `/client-assets/${stem}.skeleton.json`;
}

/**
 * A system's planets and moons, each as the client builds it (lib/typeGraphics.mjs findSystemCelestials): its preset's
 * object file extracted (extractCelestial) and its height maps copied, written as celestials/<solarSystemID>.json:
 * { solarSystemID, items: { itemID: { typeID, kind, population, celestial, NormalHeight1, NormalHeight2, geometry } } }.
 * The asset paths are URLs or null. The preset's sphere mesh is extracted as a .glb once.
 */
export async function extractSystemCelestials(rf, sdeDir, solarSystemID, outRoot) {
  const items = {};
  const done = new Map();
  const meshes = new Map();
  const meshOf = async (res) => {
    if (!res || !rf.has(res)) return null;
    if (!meshes.has(res)) {
      const glb = path.join(outRoot, ...`${res.slice("res:/".length, -".gr2".length)}.glb`.split("/"));
      if (!fs.existsSync(glb)) await extractHull(rf, res, outRoot);
      meshes.set(res, `/client-assets/${res.slice("res:/".length, -".gr2".length)}.glb`);
    }
    return meshes.get(res);
  };
  for (const c of await findSystemCelestials(sdeDir, solarSystemID)) {
    let celestial = null;
    if (c.preset && rf.has(c.preset.replace(/\.red$/i, ".black").toLowerCase())) {
      if (!done.has(c.preset)) done.set(c.preset, extractCelestial(rf, c.preset, outRoot));
      celestial = `/client-assets/${path.relative(outRoot, done.get(c.preset)).split(path.sep).join("/")}`;
    }
    const tex = (res) => (res && rf.has(res.toLowerCase()) ? copyRes(rf, res, outRoot) : null);
    const geometry = celestial ? await meshOf(JSON.parse(fs.readFileSync(done.get(c.preset), "utf8")).geometry ?? null) : null;
    items[c.itemID] = { typeID: c.typeID, kind: c.kind, population: c.population, celestial, NormalHeight1: tex(c.heightMap1), NormalHeight2: tex(c.heightMap2), geometry };
  }
  const file = path.join(outRoot, "celestials", `${solarSystemID}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeExtracted(file, JSON.stringify({ solarSystemID, celestialBuild: CELESTIAL_BUILD, items }));
  return file;
}

/**
 * The overview's default presets and its first tabs, each name in the client's English (its message through the
 * client's localization file, read by src/clientData/clientWords.js), written as overviewPresets.json:
 * { source, tabs: [{ name, preset }], presets: { shortName: { name, groups, ... } } }.
 *
 * The client's default profile is 'jotunn_default' (overview/default/const.py DEFAULT), a YAML overview in its code
 * (data/jotunn_default.py), read by overviewdefaults.py from the decompiled tree for the installed build
 * (EVEJS_CLIENT_CODE or the output directory's config.json): 36 presets named by "DefaultPreset_<message>",
 * each with a category (categories.py
 * CATEGORY_NAME_LABELS; CATEGORY_ORDER 0 - 5), its groups and states; five tabs named by YAML_OVERVIEWS' tab_name_ids.
 * Where that tree is not had: the FSD defaultoverviews.fsdbinary ('old_default', lib/defaultOverviews.mjs).
 */
const clientCodePath = () => process.env.EVE_LOCAL_FLIGHT === "1" ? process.env.EVE_LOCAL_CODE : process.env.EVEJS_CLIENT_CODE;
export function extractOverviewPresets(rf, clientDir, outRoot, clientCode = clientCodePath()) {
  const { createClientWords } = createRequire(import.meta.url)("../../src/clientData/clientWords.js");
  const words = createClientWords({ clientRoot: clientDir });
  const file = path.join(outRoot, "overviewPresets.json");
  const build = clientBuild(clientDir);
  if (clientCode) {
    const manifest = path.join(clientCode, "MANIFEST.json");
    if (fs.existsSync(manifest)) {
      const codeBuild = String(JSON.parse(fs.readFileSync(manifest, "utf8")).build);
      if (codeBuild !== build) throw new Error(`Overview presets need build ${build} client code, got ${codeBuild} in ${manifest}`);
    }
  }
  // The historical default in overviewdefaults.py is a 3396210 tree.
  const py = clientCode || build === "3396210"
    ? spawnSync(process.env.PYTHON ?? "python", ["-I", path.join(REPO, "tools", "client-extract", "overviewdefaults.py"),
      ...(clientCode ? [clientCode] : [])], { encoding: "utf8", maxBuffer: 16 << 20, input: "" })
    : null;
  if (clientCode && (py?.status !== 0 || !py.stdout?.trim())) {
    throw new Error(`Could not read build ${build} Jotunn overview presets from ${clientCode}: ${py?.stderr?.trim() || py?.error?.message || "no data"}`);
  }
  if (py?.status === 0 && py.stdout.trim()) {
    const jotunn = JSON.parse(py.stdout);
    const CATEGORY_NAME_LABELS = { 1: "Overview/Default/CategoryNames/General", 2: "Overview/Default/CategoryNames/WarpTo",
      3: "Overview/Default/CategoryNames/TargetCapsuleer", 4: "Overview/Default/CategoryNames/Friendly", 5: "Overview/Default/CategoryNames/Mining" };
    const presets = {};
    for (const [shortName, p] of Object.entries(jotunn.presets)) {
      presets[shortName] = { name: (p.nameID && words.message(p.nameID)) || shortName, nameID: p.nameID, categoryID: p.categoryID,
        categoryName: CATEGORY_NAME_LABELS[p.categoryID] ? words.template(CATEGORY_NAME_LABELS[p.categoryID]) : null,
        descriptionID: p.descriptionID, groups: p.groups, alwaysShownStates: p.alwaysShownStates, filteredStates: p.filteredStates };
    }
    const tabs = jotunn.tabs.filter((t) => t.overview && presets[t.overview])
      .map((t) => ({ name: (t.nameID && words.message(t.nameID)) || t.yamlName, preset: t.overview, bracket: t.bracket }));
    writeExtracted(file, JSON.stringify({ source: "jotunn_default", defaultPreset: jotunn.defaultPreset, categoryOrder: [0, 1, 2, 3, 4, 5], tabs, presets }));
    return file;
  }
  const presets = readDefaultOverviews(rf.read("res:/staticdata/defaultoverviews.fsdbinary"));
  const byShort = {};
  for (const p of presets) byShort[p.shortName] = { name: words.message(p.nameID) ?? p.shortName, nameID: p.nameID, groups: p.groups };
  const tabs = DEFAULT_TAB_NAMES.filter((n) => byShort[n]).map((n) => ({ name: byShort[n].name, preset: n }));
  writeExtracted(file, JSON.stringify({ source: "old_default", tabs, presets: byShort }));
  return file;
}

function isModularHullGeometry(res) {
  return /\/[acgm]sc1_t3_all\/[acgm]sc1_t3_[1-3]{4}\.gr2$/.test(res);
}

function modularHullParts(dnaHull, sof) {
  const parts = dnaHull.split(";").sort();
  if (parts.length !== 4) return null;
  const base = /^([acgm]sc1_t3)_s1v[1-3]$/.exec(parts[0])?.[1];
  if (!base || !sof.hulls.has(base)) return null;
  const matches = parts.map((name, index) => new RegExp(`^${base}_s${index + 1}v([1-3])$`).exec(name));
  if (matches.some((match, index) => !match || !sof.hulls.get(parts[index])?.geometryResFilePath)) return null;
  const key = matches.map(match => match[1]).join("");
  const baseGeometry = sof.hulls.get(base).geometryResFilePath;
  if (!baseGeometry?.endsWith(`/${base}.gr2`)) return null;
  return { base, parts, geometry: baseGeometry.replace(/\.gr2$/, `_all/${base}_${key}.gr2`) };
}

/** One model: every LOD to .glb, its own texture set copied beside it, and what was done in .json. */
export async function extractHull(rf, res, outRoot) {
  const g = await readGranny(rf.read(res), res);
  const lods = g.root.Meshes.map(meshArrays);
  if (isModularHullGeometry(res)) {
    // Multi-hull topologies can restart the local material index for each part.
    // The combined model addresses its triangle groups in their serialized order.
    for (const lod of lods) lod.groups.forEach((group, index) => { group.material = index; });
  }
  const stem = res.slice(0, -".gr2".length);
  const base = path.join(outRoot, ...stem.slice("res:/".length).split("/"));
  fs.mkdirSync(path.dirname(base), { recursive: true });

  const textures = {};
  for (const [suffix, role] of Object.entries(TEXTURE_ROLES)) {
    for (const variant of ["", "_lowdetail", "_mediumdetail"]) {
      const tres = `${stem}_${suffix}${variant}.dds`;
      if (!rf.has(tres)) continue;
      writeExtracted(`${base}_${suffix}${variant}.dds`, rf.read(tres));
      (textures[role] ??= {})[variant.slice(1) || "full"] = `${path.basename(stem)}_${suffix}${variant}.dds`;
    }
  }

  const name = path.basename(stem);
  writeExtracted(`${base}.glb`, writeGlb({ name, lods, extras: { source: res, textures } }));
  const info = {
    source: res,
    lods: lods.map((m) => ({ name: m.name, vertices: m.vertexCount, triangles: m.indices.length / 3, maxScreenSize: m.extended?.maxScreenSize ?? null, areas: m.groups.map((x) => ({ name: m.materials[x.material] ?? null, triangles: x.count })), components: m.components })),
    textures,
    artTool: g.root.ArtToolInfo?.FromArtToolName ?? null,
    exportedFrom: g.root.FromFileName ?? null,
  };
  writeExtracted(`${base}.json`, JSON.stringify(info, null, 2));
  return { res, glb: `${base}.glb`, lods: lods.length, textures: Object.keys(textures).length };
}

function addToManifest(outRoot, build, client, done) {
  const manifestFile = path.join(outRoot, "manifest.json");
  const manifest = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, "utf8")) : { build, client: path.basename(client), hulls: [] };
  manifest.hulls = [...new Set([...manifest.hulls, ...done])].sort();
  manifest.updated = new Date().toISOString();
  writeExtracted(manifestFile, JSON.stringify(manifest, null, 2));
}

// Build 3698585: type 85231 uses graphic 28011 and bucket 36. Hull jhs1 has
// no explosion or damage locators, so only the global graph is placed.
async function extractDrifterCollectionExplosion(rf, outRoot) {
  const resource = "res:/fisfx/explosion/ecx_drifter_explosive_01a.red";
  let explosion;
  const effect = readEffectFile(rf, resource, (root) => {
    explosion = root.effectChildren?.find((child) => child.type === "EveChildExplosion");
    return explosion?.globalExplosion;
  }, { allShaderQualities: true });
  if (!effect?.root) throw new Error(`Drifter Collection global effect missing from ${resource}`);
  const { root, childEffects, skipped } = effect;
  const hasGpu = await copyChildGraphAssets(rf, [root, ...Object.values(childEffects)], outRoot);
  const gpuParticles = hasGpu ? Object.fromEntries([
    ["atlas", "res:/fisfx/gpuparticles/systematlas.dds"],
    ["noise", "res:/texture/global/noise32cube_volume.dds"],
  ].map(([name, res]) => [name, rf.has(res) ? copyRes(rf, res, outRoot) : null])) : undefined;
  writeExtracted(path.join(outRoot, "drifterCollectionExplosion.json"), JSON.stringify({
    explosionBuild: 2,
    root,
    childEffects,
    skipped,
    gpuParticles,
    delayMs: explosion.globalExplosionDelay * 1000,
    durationMs: explosion.globalDuration * 1000,
    modelSwitchDelayMs: 504,
    scale: 0.75,
  }));
}

function extractObservatoryEnvironment(rf, clientDir, outRoot) {
  // ENV_Ancient_Jove_01a's ball, not a room template (dungeon 12260 has no row in dungeonEnvironmentTemplates).
  const anchor = 49106;
  const mapping = JSON.parse(clientTable(rf, clientDir, "environmentTemplateAnchorTypeIDs", { keys: [anchor] }))[anchor];
  const templateID = mapping?.baseEnvironment;
  if (!templateID) throw new Error(`No environment for Observatory anchor ${anchor}`);
  const template = JSON.parse(clientTable(rf, clientDir, "environmentTemplates", { keys: [templateID] }))[templateID];
  const resource = template.postProcess.path.toLowerCase().replace(/\.red$/, ".black");
  const post = readBlack(rf.read(resource), resource);
  const bloom = post.bloom && {
    ...post.bloom,
    grimePath: copyRes(rf, post.bloom.grimePath, outRoot),
  };
  const lut = post.lut && { ...post.lut, path: copyRes(rf, post.lut.path, outRoot) };
  if (!bloom || !lut || !post.godRays) throw new Error(`Observatory environment is missing postprocessing in ${resource}`);
  const godRays = {
    ...post.godRays,
    noise: copyRes(rf, post.godRays.noiseTexturePath ?? "res:/texture/global/noise.dds", outRoot),
  };
  // Sun.Reload and PostProcess use cfg.mapSystemCache's flare graphic, whose
  // albedo has its own color separate from the system star's graphic.
  const systemsPath = "res:/staticdata/systems.static";
  const systems = readFsdStatic(rf.read(systemsPath), systemsPath, { schema: rf.read("res:/staticdata/systems.schema") });
  const sunFlareBySystem = Object.fromEntries(Object.entries(systems)
    .filter(([, row]) => row.sunFlareGraphicID > 0).map(([id, row]) => [id, row.sunFlareGraphicID]));
  const flareIDs = [...new Set(Object.values(sunFlareBySystem))];
  const graphics = JSON.parse(clientTable(rf, clientDir, "graphicIDs", { keys: flareIDs }));
  const sunFlares = Object.fromEntries(flareIDs.flatMap((id) => {
    const graphic = graphics[id];
    const file = graphic?.graphicFile?.toLowerCase().replace(/\.red$/, ".black");
    if (!file || !rf.has(file)) return [];
    const flare = readBlack(rf.read(file), file);
    // OccluderManagement has two foreground and two planet query slots.
    const masks = [flare.occluders, flare.backgroundOccluders].flatMap((groups, layer) => (groups ?? []).flatMap((group) => {
      const sprite = group.sprites?.[0];
      const mask = sprite?.mesh?.opaqueAreas?.[0]?.effect?.resources?.find((r) => r.name === "TexMap")?.resourcePath;
      const depth = -sprite?.translation?.[2];
      if (group.display === false || sprite?.display === false || group.sprites?.length !== 1 || !(depth > 0) || !mask
        || sprite.translation[0] !== 0 || sprite.translation[1] !== 0
        || sprite.mesh.geometryResPath.toLowerCase() !== "res:/model/global/zsprite.gr2") return [];
      return [{ background: layer === 1, mask: copyRes(rf, mask, outRoot),
        halfSize: sprite.scaling.slice(0, 2).map((size) => size * 0.5 / depth) }];
    }));
    return masks.length ? [[id, { color: graphic.albedoColor, masks }]] : [];
  }));
  writeExtracted(path.join(outRoot, "observatoryEnvironment.json"), JSON.stringify({
    environmentBuild: 3,
    anchor,
    templateID,
    ...template,
    postProcess: { ...template.postProcess, ...post, bloom, godRays, lut },
    sunFlareBySystem,
    sunFlares,
  }));
}

function extractObservatoryVortex(rf, outRoot) {
  const resource = "res:/fisfx/vdb/vortex_06i.black";
  const root = readBlack(rf.read(resource), resource);
  const cloud = root.effectChildren?.flatMap((child) => child.objects ?? []).find((child) => child.type === "EveChildCloud2");
  if (!cloud || !/\/basiccloud\.fx$/i.test(cloud.effect?.effectFilePath)) throw new Error(`No basiccloud child in ${resource}`);
  const textures = Object.fromEntries(cloud.effect.resources.map(({ name, resourcePath }) => [name, resourcePath]));
  const density = textures.DensityMap;
  const low = density.replace(/\.vta$/i, "_lowdetail.vta");
  if (textures.TemperatureMap !== density) throw new Error(`Unexpected separate temperature map in ${resource}`);
  const constants = Object.fromEntries(cloud.effect.constParameters.items);
  const variables = Object.fromEntries(root.controllers.flatMap((controller) => controller.variables).map(({ name, defaultValue }) => [name, defaultValue]));
  const start = root.curveSets.find((set) => set.name === "play_start");
  const curve = (name) => start.curves.find((entry) => entry.name === name);
  const binding = (name) => start.bindings.find((entry) => entry.name === name);
  const color = curve("CloudColor").color1;
  const reflectionNoise = cloud.reflectionEffect?.resources.find(({ name }) => name === "NoiseMap")?.resourcePath;
  if (cloud.reflectionMode !== 0 || !reflectionNoise || !/\/basiccloudreflectionproxy\.fx$/i.test(cloud.reflectionEffect.effectFilePath)) {
    throw new Error(`No High reflection proxy in ${resource}`);
  }
  // CTRL_VDB starts with density and brightness at High. The density binding feeds the normalized color alpha.
  const reflectionDensity = variables._densityMax * binding("sendOverDensity").scale / curve("DensityNormalized").input2
    * 0.42 * Math.min(1, Math.max(0.175, variables._brightnessMax));
  const reflectionColors = [1, 2].map((i) => {
    const name = `reflectionColor${i}`;
    const rgb = curve(name).color1.slice(0, 3).map((value, channel) =>
      value * (binding(`${name}.${"xyz"[channel]}_UpdateDest`).scale ?? 1));
    return [...rgb, reflectionDensity * (binding(`reflectionDensity${i}.w_UpdateDest`).scale ?? 1)];
  });
  writeExtracted(path.join(outRoot, "observatoryVortex.json"), JSON.stringify({
    vortexBuild: 2,
    scaling: cloud.scaling,
    density: variables._densityMax,
    albedo: color.slice(0, 3).map((value) => value * variables._brightnessMax),
    steps: constants.IntegrationSteps[0],
    noiseFactor: constants.NoiseFactor[0],
    temperatureControl: constants.TemperatureControl,
    absorptionPhase: constants.AbsorptionPhase[0],
    lights: cloud.lights.map(({ position, radius, innerRadius, color, brightness }) => ({ position, radius, innerRadius, color, brightness })),
    volume: copyRes(rf, density, outRoot),
    volumeLow: copyRes(rf, low, outRoot),
    noise: copyRes(rf, textures.NoiseMap, outRoot),
    gradient: copyRes(rf, textures.TemperatureGradientMap, outRoot),
    reflection: { colors: reflectionColors, noise: copyRes(rf, reflectionNoise, outRoot) },
  }));
}

async function extractPortraitHead(rf, gender, outRoot) {
  const folder = `res:/graphics/character/${gender}/paperdoll/head/head_generic`;
  const source = `${folder}/head_generic.gr2`;
  const { root } = await readGranny(rf.read(source), source);
  const model = root.Models.find(entry => entry.Skeleton?.Bones?.length && entry.MeshBindings?.length);
  if (!model) throw new Error(`${source}: no skinned head model`);
  const bones = model.Skeleton.Bones;
  const lods = model.MeshBindings.map(({ Mesh }) => ({ ...meshArrays(Mesh), skin: meshSkinArrays(Mesh, bones) }));
  const dir = path.join(outRoot, "portrait-head");
  fs.mkdirSync(dir, { recursive: true });
  writeExtracted(path.join(dir, `${gender}.glb`), writeGlb({ name: `${gender} base head`, lods, bones, extras: { source } }));
  const bodySkinDir = path.join(dir, gender);
  fs.mkdirSync(bodySkinDir, { recursive: true });
  for (const channel of ["l", "z"]) {
    const resource = "res:/graphics/character/" + gender + "/paperdoll/skintone/basic/colorize_body_" + channel + "_512.png";
    writeExtracted(path.join(bodySkinDir, "base-body-" + channel + ".png"), rf.read(resource));
  }
  const meshDefinition = `${folder}/head_generic.black`;
  const head = readBlack(rf.read(meshDefinition), meshDefinition);
  const stem = gender === "female" ? "genericfemhead" : "genericmale_head";
  const transparent = (head.meshes ?? []).filter(mesh => mesh.transparentAreas?.length &&
    !mesh.opaqueAreas?.length && !mesh.decalAreas?.length);
  writeExtracted(path.join(dir, `${gender}.materials.json`), JSON.stringify({
    materialBuild: 3,
    diffuse: copyRes(rf, `${folder}/${stem}_d_512.png`, outRoot),
    normal: copyRes(rf, `${folder}/${stem}_n_512.png`, outRoot),
    skinDetail: copyRes(rf, `res:/graphics/character/${gender}/paperdoll/skintone/basic/colorize_head_l_512.png`, outRoot),
    skinZone: copyRes(rf, `res:/graphics/character/${gender}/paperdoll/skintone/basic/colorize_head_z_512.png`, outRoot),
    transparent: transparent.map(mesh => mesh.name),
    eyelashMask: copyRes(rf,
      `res:/graphics/character/${gender}/paperdoll/makeup/eyelashes/eyelashes_01/colorize_head_l_256.dds`, outRoot),
    eyelashMeshes: transparent.filter(mesh => mesh.transparentAreas.some(area =>
      area.effect?.name?.toLowerCase() === "c_skinshiny_eyelashes")).map(mesh => mesh.name),
  }));
  console.log(`portrait-head/${gender}.glb: ${lods.length} meshes, ${bones.length} bones`);
}

async function extractPortraitMorph(rf, source, name, file) {
  const { root } = await readGranny(rf.read(source), source);
  const model = root.Models.find(entry => entry.Skeleton?.Bones?.length && entry.MeshBindings?.length);
  const meshes = [];
  for (const { Mesh } of model?.MeshBindings ?? []) {
    const vertexData = Mesh.PrimaryVertexData;
    const annotation = vertexData.VertexAnnotationSets?.find(set => set.Name?.toLowerCase().replace(/\d+$/, "") === name);
    if (!annotation || annotation.IndicesMapFromVertexToAnnotation) continue;
    const indices = annotation.VertexAnnotationIndices?.columns?.Int32?.data;
    const offsets = annotation.VertexAnnotations?.columns?.Position;
    const normals = annotation.VertexAnnotations?.columns?.Normal;
    if (!indices?.length || offsets?.width !== 3 || indices.length !== annotation.VertexAnnotations.count) continue;
    const deltas = [];
    for (let at = 0; at < indices.length; at++) {
      const index = indices[at], i = at * 3;
      if (!Number.isSafeInteger(index) || index < 0 || index >= vertexData.Vertices.count) continue;
      // GLB export reflects Z for both positions and normals.
      const [x, y, z] = offsets.data.subarray(i, i + 3);
      const [nx, ny, nz] = normals?.width === 3 ? normals.data.subarray(i, i + 3) : [0, 0, 0];
      if ([x, y, z, nx, ny, nz].every(Number.isFinite)) deltas.push(index, x, y, -z, nx, ny, -nz);
    }
    if (deltas.length) meshes.push({ name: Mesh.Name, vertices: vertexData.Vertices.count, deltas });
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeExtracted(file, JSON.stringify({ name, source, meshes }));
}

async function extractPortraitMorphCatalog(rf, source, file) {
  const { root } = await readGranny(rf.read(source), source);
  const model = root.Models.find(entry => entry.Skeleton?.Bones?.length && entry.MeshBindings?.length);
  const names = new Set();
  for (const { Mesh } of model?.MeshBindings ?? []) {
    for (const set of Mesh.PrimaryVertexData.VertexAnnotationSets ?? []) {
      const name = set.Name?.toLowerCase().replace(/\d+$/, "");
      if (/^[a-z0-9_]+shape$/.test(name ?? "") && !set.IndicesMapFromVertexToAnnotation &&
          set.VertexAnnotationIndices?.columns?.Int32?.data?.length && set.VertexAnnotations?.columns?.Position?.width === 3) {
        names.add(name);
      }
    }
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeExtracted(file, JSON.stringify({ names: [...names].sort() }));
}

// paperDollBloodLineAssets.bloodlineAssets in 3698585. The head metadata names its archetype dependency.
const portraitBloodlineHead = new Map([
  [1, "caldari_deteis"], [2, "caldari_civire"], [3, "minmatar_sebiestor"], [4, "minmatar_brutor"],
  [5, "amarr_amarr"], [6, "amarr_nikunni"], [7, "gallente_gallente"], [8, "gallente_intaki"],
  [11, "caldari_achura"], [12, "gallente_jinmei"], [13, "amarr_khanid"], [14, "minmatar_vherokior"],
]);

// A docked preview uses the graph's default controls rather than the character-creation sculpting controls.
function portraitTransitionEnabled(transition) {
  const inversions = transition.InvertConditionals?.columns?.UInt8?.data;
  const conditions = transition.Conditionals.map(({ Variant }, index) => {
    const comparison = Variant.scalar_compareToken;
    if (!comparison) throw new Error("Unsupported full-body preview transition condition");
    const results = comparison.Compares.filter(part => !part.Disabled).map(part => {
      const value = part.OutputNodeToken?.parametersToken?.Parameters?.columns?.DefaultValue?.data[part.OutputIdx];
      if (value === undefined) throw new Error("Missing full-body preview transition control");
      if (part.Operation === 0) return value < part.ReferenceValue;
      if (part.Operation === 1) return value > part.ReferenceValue;
      if (part.Operation === 4) return value === part.ReferenceValue;
      throw new Error("Unsupported full-body preview transition comparison");
    });
    const enabled = comparison.AndConditional ? results.every(Boolean) : results.some(Boolean);
    return Boolean(inversions?.[index]) ? !enabled : enabled;
  });
  return !conditions.length || (transition.AndConditions ? conditions.every(Boolean) : conditions.some(Boolean));
}

const portraitStartNode = machine =>
  machine?.containerToken?.ChildTokens?.[machine.state_machineToken?.StartState]?.Variant;
const portraitNodeID = node => node?.nodeToken?.Name?.toLowerCase();

function portraitMachine(machine) {
  const nodes = new Map((machine?.containerToken?.ChildTokens ?? []).map(({ Variant }) => [portraitNodeID(Variant), Variant]));
  const start = portraitNodeID(portraitStartNode(machine));
  const routes = Object.fromEntries([...nodes].map(([id, entry]) => [id, entry.nodeToken.Transitions.flatMap(({ Variant }) => {
    const timing = Variant.tr_onloopToken;
    const edge = Variant.transitionToken;
    const to = portraitNodeID(edge.EndNode);
    return timing && nodes.has(to) && portraitTransitionEnabled(edge) ?
      [{ to, probability: timing.Probability, lookAhead: timing.LookAhead, blend: edge.Duration }] : [];
  })]));
  return { nodes, sequence: { start, routes } };
}

async function portraitPoseClip(rf, directory, gender, animationSet, node) {
  const animation = node?.anim_sourceToken;
  const spec = animationSet?.AnimationSpecs?.[animation?.AnimationSlot?.SlotIndex];
  const asset = spec?.SourceReference?.SourceFilename?.replaceAll("\\", "/").toLowerCase();
  const match = /^\.\.\/(female|male)\/granny\/([a-z0-9_]+\.gr2)$/.exec(asset ?? "");
  if (!match || match[1] !== gender) throw new Error("Unresolved full-body preview animation source");
  const source = `${directory}/${gender}/granny/${match[2]}`;
  const { root } = await readGranny(rf.read(source), source);
  const { animations, unsupported } = readAnimations(root);
  const clip = animations[spec.AnimationIndex];
  if (!clip || !(clip.duration > 0) || !(animation.Speed > 0) || Object.keys(unsupported).length) {
    throw new Error(`${source}: unsupported full-body preview curves`);
  }
  return { source, duration: clip.duration, speed: animation.Speed, tracks: clip.tracks };
}

async function portraitAdditiveLayer(graph, readClip, layerName) {
  const layer = graph.containerToken.ChildTokens.find(({ Variant }) =>
    Variant?.nodeToken?.Name === layerName)?.Variant;
  const input = name => layer?.nodeToken?.InputEdges?.find(edge => edge.EdgeName === name);
  const amountEdge = input("Amount");
  const forward = amountEdge?.OtherNode?.nodeToken;
  const controlEdge = forward?.InputEdges?.find(edge =>
    edge.EdgeName === forward.OutputEdges[amountEdge.OtherNodeEdge]?.EdgeName);
  const amount = controlEdge?.OtherNode?.parametersToken?.Parameters?.columns?.DefaultValue?.data[controlEdge.OtherNodeEdge];
  const mask = input("Mask")?.OtherNode?.mask_sourceToken?.Mask;
  const delta = input("Delta")?.OtherNode;
  const single = portraitNodeID(delta);
  const { nodes, sequence } = delta?.anim_sourceToken ?
    { nodes: new Map([[single, delta]]), sequence: { start: single, routes: {} } } : portraitMachine(delta);
  if (amount === undefined || !mask || !nodes.has(sequence.start)) throw new Error(`Unresolved preview additive layer: ${layerName}`);
  const base = await readClip(input("Base")?.OtherNode);
  const weights = new Map(mask.Weights.map(({ Name, Weight }) => [Name, Weight]));
  const reference = {};
  const clips = {};
  for (const [name, node] of nodes) {
    const clip = await readClip(node);
    const tracks = {};
    for (const [bone, track] of Object.entries(clip.tracks)) {
      const weight = weights.get(bone) ?? mask.DefaultWeight;
      if (!weight) continue;
      const parts = {};
      const anchors = {};
      for (const [channel, curve] of Object.entries(track)) {
        const neutral = base.tracks[bone]?.[channel];
        if (!curve || !neutral) continue;
        const value = neutral.values.slice(0, neutral.width);
        if (neutral.values.some((item, i) => Math.abs(item - value[i % neutral.width]) > 1e-6)) {
          throw new Error(`${base.source}: moving additive reference ${bone} ${channel}`);
        }
        if (curve.values.every((item, i) => Math.abs(item - value[i % curve.width]) <= 1e-6)) continue;
        parts[channel] = curve;
        anchors[channel] = { times: [0], values: value, width: neutral.width };
      }
      if (!Object.keys(parts).length) continue;
      tracks[bone] = parts;
      const entry = reference[bone] ??= { weight, track: {} };
      Object.assign(entry.track, anchors);
    }
    clips[name] = { ...clip, tracks };
  }
  clips[sequence.start].sequence = sequence;
  return { amount, reference, start: sequence.start, clips };
}

async function extractPortraitPose(rf, gender, outRoot, requestedNode) {
  if (requestedNode === "mannequin") {
    const source = `res:/animation/portraitcreator/${gender}/charactercreation/mannequin.gr2`;
    const { root } = await readGranny(rf.read(source), source);
    const { animations, unsupported } = readAnimations(root);
    const [clip] = animations;
    // The male mannequin's compact uniform-scale curves are at the rig's bind scale.
    // Keep those bind scales and read its authored translation and rotation tracks.
    if (!clip || !(clip.duration > 0) || Object.keys(unsupported).some(format => format !== "D9I1K8uC8u")) {
      throw new Error(`${source}: unsupported mannequin animation`);
    }
    const output = path.join(outRoot, "portrait-head", gender + ".pose", "mannequin.json");
    fs.mkdirSync(path.dirname(output), { recursive: true });
    writeExtracted(output, JSON.stringify({ source, ...clip, speed: 1 }));
    return;
  }
  const directory = "res:/animation/charactercreatorv2";
  const state = `${directory}/gstate/charactercreator_gstate_${gender}_master.gsf`;
  const { root } = await readGranny(rf.read(state), state);
  const graph = portraitStartNode(root.StateMachine);
  const readClip = node => portraitPoseClip(rf, directory, gender, root.AnimationSets[0], node);
  const additiveLayer = requestedNode === "breathing" ? "BreathingAdditive" :
    requestedNode === "expression" ? "FaceAdditive" : null;
  if (additiveLayer) {
    const layer = await portraitAdditiveLayer(graph, readClip, additiveLayer);
    const eyelids = requestedNode === "expression" ?
      await portraitAdditiveLayer(graph, readClip, gender === "female" ? "Additive blend" : "SquintAdditive") : null;
    const file = path.join(outRoot, "portrait-head", gender + ".pose", requestedNode + ".json");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeExtracted(file, JSON.stringify(eyelids ? { ...layer, eyelids } : layer));
    return;
  }
  const base = graph?.containerToken?.ChildTokens?.find(({ Variant }) =>
    /^base_?animations(?:male)?$/i.test(Variant?.nodeToken?.Name))?.Variant;
  const body = portraitStartNode(base);
  if (!/^fullbody(?:male)?$/i.test(body?.nodeToken?.Name ?? "")) {
    throw new Error(`${state}: unresolved full-body starting idle`);
  }
  const { nodes, sequence } = portraitMachine(body);
  const clip = await readClip(nodes.get(requestedNode ?? sequence.start));
  const dir = path.join(outRoot, "portrait-head", ...(requestedNode ? [gender + ".pose"] : []));
  fs.mkdirSync(dir, { recursive: true });
  writeExtracted(path.join(dir, (requestedNode ?? gender + ".pose") + ".json"), JSON.stringify({
    state, ...clip, ...(!requestedNode ? { sequence } : {}),
  }));
}

function extractPortraitArchetype(rf, gender, bloodline, outRoot) {
  const paperDoll = `res:/graphics/character/${gender}/paperdoll`;
  const directory = portraitBloodlineHead.get(bloodline);
  const metadata = rf.read(`${paperDoll}/head/${directory}/metadata.yaml`).toString("utf8");
  const dependency = /archetypes\/([a-z]+shape)###([\d.]+)/.exec(metadata);
  if (!dependency) throw new Error(`${directory}: no portrait archetype dependency`);
  const [, archetype, weight] = dependency;
  const diffuse = rf.list(`${paperDoll}/archetypes/${archetype}/`, new RegExp(`_${gender}_head_d_512\\.png$`))[0];
  if (!diffuse) throw new Error(`${archetype}: no authored portrait diffuse map`);
  const normal = diffuse.replace(/_d_512\.png$/i, "_n_512.png");
  const dir = path.join(outRoot, "portrait-head");
  fs.mkdirSync(dir, { recursive: true });
  writeExtracted(path.join(dir, `${gender}-${bloodline}.archetype.json`), JSON.stringify({
    weight: Number(weight), diffuse: copyRes(rf, diffuse, outRoot), normal: copyRes(rf, normal, outRoot),
  }));
}

async function extractPortraitBrows(rf, gender, bloodline, outRoot, morph) {
  const paperDoll = `res:/graphics/character/${gender}/paperdoll`;
  const directory = portraitBloodlineHead.get(bloodline);
  const metadata = rf.read(`${paperDoll}/head/${directory}/metadata.yaml`).toString("utf8");
  const model = /accessories\/browbase\/([a-z]+)'/i.exec(metadata)?.[1]?.toLowerCase();
  if (!model) throw new Error(`${directory}: no portrait brow dependency`);
  const source = `${paperDoll}/accessories/browbase/${model}/${model}.gr2`;
  const stem = path.join(outRoot, "portrait-head", `${gender}-${bloodline}.brows`);
  if (morph) await extractPortraitMorph(rf, source, morph, path.join(stem, "morphs", `${morph}.json`));
  else await extractPortraitMesh(rf, source, stem + ".glb", "brows");
}

const pngPortraitHairMeshes = new Map([
  ["hair_bun_01", "hair_ponytail_bun_small"],
  ["hair_ponytail_02", "hair_ponytail_01"],
  ["hair_ponytailshort_01", "hair_ponytail_short"],
]);

async function extractPortraitHair(rf, gender, style, outRoot, morph) {
  if (!portraitHair.portraitHairStyle(gender, style)) throw new Error("Unknown portrait hairstyle");
  const paperDoll = `res:/graphics/character/${gender}/paperdoll`;
  const folder = `${paperDoll}/hair/${style}`;
  const scalpMode = portraitHair.portraitScalpMode(style);
  const dir = path.join(outRoot, "portrait-hair", gender);
  const pngMesh = pngPortraitHairMeshes.get(style);
  const source = `${folder}/${pngMesh ?? style}.gr2`;
  if (morph) {
    if (scalpMode) throw new Error("This hairstyle has no skinned mesh");
    await extractPortraitMorph(rf, source, morph, path.join(dir, style, "morphs", morph + ".json"));
    return;
  }
  const base = rf.read(`${paperDoll}/hair/colors/basecolor.base`).toString("utf8");
  const rgb = /\[([^\]]+)\]/.exec(base)?.[1]?.split(",").slice(0, 3).map(Number);
  if (!rgb || rgb.length !== 3 || !rgb.every(value => Number.isFinite(value))) throw new Error("Invalid base hair color");
  fs.mkdirSync(dir, { recursive: true });
  const material = { rgb };
  const croppedMap = filename => ({ url: copyRes(rf, filename, outRoot), rect: portraitPngRect(rf.read(filename)) });
  const installedPng = stem => [`${folder}/${stem}_512.png`, `${folder}/${stem}.png`].find(candidate => rf.has(candidate));
  const finishMaps = part => Object.fromEntries(Object.entries({ normal: "n", specular: "s" }).flatMap(([role, channel]) => {
    const filename = installedPng(`comp_${part}_${channel}`);
    return filename ? [[role, croppedMap(filename)]] : [];
  }));
  if (scalpMode === "implant") {
    const maps = Object.entries({ diffuse: "d", normal: "mn", specular: "s" }).map(([role, channel]) =>
      [role, croppedMap(`${folder}/comp_head_${channel}_512.png`)]);
    material.scalp = { implant: true, ...Object.fromEntries(maps) };
  } else {
    const detail = installedPng("colorize_head_l");
    const zones = detail && installedPng("colorize_head_z");
    const diffuse = zones ? detail : installedPng("comp_head_d");
    if (diffuse) {
      material.scalp = {
        diffuse: copyRes(rf, diffuse, outRoot), diffuseRect: portraitPngRect(rf.read(diffuse)),
        ...(zones && { zones: copyRes(rf, zones, outRoot), zonesRect: portraitPngRect(rf.read(zones)) }),
        finish: finishMaps("head"),
      };
    }
  }
  if (!scalpMode) {
    await extractPortraitMesh(rf, source, path.join(dir, `${style}.glb`), style);
    material.diffuse = copyRes(rf, `${folder}/${pngMesh ? "colorize_hair_l.png" : "colorize_hair_l_256.dds"}`, outRoot);
    material.meshFinish = finishMaps("hair");
    const meshZones = installedPng("colorize_hair_z");
    if (meshZones) material.meshZones = croppedMap(meshZones);
    material.hairMeshBuild = 3;
  }
  writeExtracted(path.join(dir, `${style}.json`), JSON.stringify(material));
}

async function extractPortraitMesh(rf, source, file, name, meshNames) {
  if (fs.existsSync(file)) return;
  const { root } = await readGranny(rf.read(source), source);
  const model = root.Models.find(entry => entry.Skeleton?.Bones?.length && entry.MeshBindings?.length);
  if (!model) throw new Error(`${source}: no skinned character model`);
  const bones = model.Skeleton.Bones;
  const meshes = meshNames ? model.MeshBindings.filter(({ Mesh }) => meshNames.includes(Mesh.Name)) : model.MeshBindings;
  if (!meshes.length) throw new Error(`${source}: no matching character meshes`);
  const lods = meshes.map(({ Mesh }) => ({ ...meshArrays(Mesh), skin: meshSkinArrays(Mesh, bones) }));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeExtracted(file, writeGlb({ name, lods, bones, extras: { source } }));
  console.log(`${path.basename(file)}: ${lods.length} meshes, ${bones.length} bones`);
}

// The paper-doll PNGs store their rectangle as millionths of the untrimmed body map.
function portraitPngRect(buffer) {
  let offset, scale;
  for (let at = 8; at + 12 <= buffer.length;) {
    const size = buffer.readUInt32BE(at), kind = buffer.toString("ascii", at + 4, at + 8);
    if (size === 9 && at + 21 <= buffer.length) {
      if (kind === "oFFs") offset = [buffer.readInt32BE(at + 8), buffer.readInt32BE(at + 12)];
      if (kind === "pHYs") scale = [buffer.readUInt32BE(at + 8), buffer.readUInt32BE(at + 12)];
    }
    at += size + 12;
  }
  if (!offset || !scale || !scale.every((value, index) => value > 0 && offset[index] >= 0 &&
    value + offset[index] <= 1_000_001)) return [0, 0, 1, 1];
  return [...offset, ...scale].map(value => value / 1_000_000);
}

function extractPortraitAugmentation(rf, gender, category, key, outRoot) {
  const [style, typeName] = key.split("/");
  const root = `res:/graphics/character/${gender}/paperdoll/makeup/${category}/${style}`;
  const type = readPaperDollYaml(rf, `${root}/types/${typeName}.type`);
  if (!Array.isArray(type) || typeof type[0] !== "string" || type[0].toLowerCase() !== `makeup/${category}/${style}` ||
      typeof type[1] !== "string" || !/^[a-z0-9_]*$/i.test(type[1])) {
    throw new Error("Unknown portrait augmentation variant");
  }
  const variant = type[1].toLowerCase();
  const layers = variant ? [`${root}/${variant}`, root] : [root];
  const arm = category === "armleft" || category === "armright";
  const palette = arm && typeof type[2] === "string" && /^[a-z0-9_]+$/i.test(type[2]) ? type[2].toLowerCase() : null;
  const paletteFile = palette && layers.map(folder => `${folder}/${palette}.color`).find(file => rf.has(file));
  const colors = paletteFile ? readPaperDollYaml(rf, paletteFile)?.colors?.map(rgb => rgb.slice(0, 3)) : null;
  if (arm && colors?.length !== 3) throw new Error("Missing prosthetic arm palette");
  const parts = {};
  for (const part of ["head", "body"]) {
    const maps = {};
    const color = category === "bodyaugmentations" || arm ? [`colorize_${part}_l`, `comp_${part}_l`] : [`comp_${part}_d`];
    const specular = arm ? [`comp_${part}_s`, `colorize_${part}_s`] : [`comp_${part}_s`];
    const roles = [["diffuse", color], ["normal", [`comp_${part}_n`]],
      ["twist", [`comp_${part}_tn`]], ["specular", specular]];
    if (arm) roles.push(["zones", [`colorize_${part}_z`]]);
    for (const [role, names] of roles) {
      const file = layers.flatMap(folder => names.map(name => `${folder}/${name}.png`)).find(file => rf.has(file));
      if (file) maps[role] = { url: copyRes(rf, file, outRoot), rect: portraitPngRect(rf.read(file)) };
    }
    if (maps.diffuse) parts[part] = maps;
  }
  const metadata = layers.map(folder => `${folder}/metadata.yaml`).find(file => rf.has(file));
  const occludes = metadata ? readPaperDollYaml(rf, metadata)?.occludesModifiers : null;
  const dir = path.join(outRoot, "portrait-head", gender, "makeup", category, style);
  fs.mkdirSync(dir, { recursive: true });
  if (arm && !parts.body?.zones) throw new Error("Missing prosthetic arm body maps");
  writeExtracted(path.join(dir, typeName + ".json"), JSON.stringify({ style, variant, ...parts,
    ...(arm ? { modifier: `makeup/${category}/${style}`, colors } : {}),
    ...(Array.isArray(occludes) && occludes.length ? { occludesModifiers: occludes } : {}),
  }));
}

function extractPortraitHeadTattoo(rf, gender, style, outRoot) {
  const { texture, mask, projection, palettes } = readPortraitHeadTattoo(rf, gender, style);
  const target = path.join(outRoot, "portrait-head", gender, "tattoo", "head", style + ".json");
  fs.mkdirSync(path.dirname(target), { recursive: true });
  writeExtracted(target, JSON.stringify({
    texture: copyRes(rf, texture, outRoot), mask: mask ? copyRes(rf, mask, outRoot) : null,
    projection, palettes,
  }));
}

function extractPortraitHeadScar(rf, gender, key, outRoot) {
  const [style, name] = key.split("/");
  const relative = `scars/head/${style}`;
  const root = `res:/graphics/character/${gender}/paperdoll/${relative}`;
  const type = readPaperDollYaml(rf, `${root}/types/${name}.type`);
  if (type?.[0]?.toLowerCase() !== relative || !["", "v0", "v1"].includes(type[1])) {
    throw new Error("Unknown head scar");
  }
  const variant = type[1];
  const layers = variant ? [`${root}/${variant}`, root] : [root];
  const head = {};
  for (const [role, mark] of [["diffuse", "d"], ["maskedNormal", "mn"], ["twist", "tn"], ["specular", "s"]]) {
    const file = layers.map(folder => `${folder}/comp_head_${mark}.png`).find(asset => rf.has(asset));
    if (file) head[role] = { url: copyRes(rf, file, outRoot), rect: portraitPngRect(rf.read(file)) };
  }
  if (!head.diffuse || !head.twist) throw new Error("Missing head scar maps");
  const target = path.join(outRoot, "portrait-head", gender, "scars", "head", key + ".json");
  fs.mkdirSync(path.dirname(target), { recursive: true });
  writeExtracted(target, JSON.stringify({ head }));
}

function extractPortraitArmTattoo(rf, gender, key, outRoot) {
  const { texture, mask, projection } = readPortraitArmTattoo(rf, gender, key);
  const target = path.join(outRoot, "portrait-head", gender, "tattoo", key + ".json");
  fs.mkdirSync(path.dirname(target), { recursive: true });
  writeExtracted(target, JSON.stringify({
    texture: copyRes(rf, texture, outRoot), mask: mask ? copyRes(rf, mask, outRoot) : null, projection,
  }));
}

async function extractPortraitArmTattooPose(rf, gender, outRoot) {
  const target = path.join(outRoot, "portrait-head", gender, "tattoo", "arm-pose.json");
  const bones = await readPortraitArmTattooPose(rf, gender);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  writeExtracted(target, JSON.stringify({ bones }));
}

function extractPortraitComplexion(rf, gender, group, outRoot) {
  const root = `res:/graphics/character/${gender}/paperdoll/skintype/${group}`;
  const maps = region => {
    const specular = rf.list(`${root}/`, new RegExp(`_${gender}_${region}_s_512\\.png$`))[0];
    return {
      detail: copyRes(rf, `${root}/colorize_${region}_l_512.png`, outRoot),
      zones: copyRes(rf, `${root}/colorize_${region}_z_512.png`, outRoot),
      specular: specular ? copyRes(rf, specular, outRoot) : null,
    };
  };
  const dir = path.join(outRoot, "portrait-head", gender, "complexion");
  fs.mkdirSync(dir, { recursive: true });
  writeExtracted(path.join(dir, group + ".json"), JSON.stringify({ head: maps("head"), body: maps("body") }));
}

function extractPortraitMakeup(rf, gender, category, key, outRoot) {
  if (["augmentations", "bodyaugmentations", "armleft", "armright"].includes(category)) {
    extractPortraitAugmentation(rf, gender, category, key, outRoot);
    return;
  }
  const [style, palette] = key.split("/");
  const [primary, secondary] = palette.split("~");
  const paperdoll = `res:/graphics/character/${gender}/paperdoll`;
  const beard = category === "beard";
  const root = beard ? `${paperdoll}/beard` : `${paperdoll}/makeup/${category}`;
  const linkedHair = (category === "eyebrows" || beard) && primary.startsWith("hair_");
  const typePath = `${root}/${style}/types/${style}.type`;
  const type = parseYaml(rf.read(typePath).toString("utf8"), paperDollYaml);
  const modifier = beard ? `beard/${style}` : `makeup/${category}/${style}`;
  if (!Array.isArray(type) || typeof type[0] !== "string" || type[0].toLowerCase() !== modifier) {
    throw new Error("Unknown makeup style");
  }
  const folder = `${root}/${style}`;
  const slot = category === "eyes" ? "eyes" : `makeup/${category}`;
  const dir = path.join(outRoot, "portrait-head", gender, slot, style);
  if (category === "implants") {
    const map = name => {
      const file = `${folder}/${name}.png`;
      return { url: copyRes(rf, file, outRoot), rect: portraitPngRect(rf.read(file)) };
    };
    const color = readPaperDollYaml(rf, `${folder}/default.color`);
    const bodyPlugs = style !== "drskull";
    const diffuse = map(bodyPlugs ? "colorize_body_l_512" : "colorize_head_l");
    const zones = map(bodyPlugs ? "colorize_body_z" : "colorize_head_z");
    fs.mkdirSync(dir, { recursive: true });
    writeExtracted(path.join(dir, palette + ".json"), JSON.stringify({
      style, palette, colors: color.colors.map(rgb => rgb.slice(0, 3)),
      diffuse: diffuse.url, diffuseRect: diffuse.rect, zones: zones.url, zonesRect: zones.rect,
      ...(bodyPlugs
        ? { twist: map("comp_body_tn_512"), specular: map("comp_body_s_512") }
        : { normal: map(`drskull_${gender}_head_n`), specular: map("colorize_head_s") }),
      specularColor: color.specularColors[0],
    }));
    return;
  }
  if (category === "eyelashes") {
    const file = `${folder}/colorize_head_l_512.png`;
    fs.mkdirSync(dir, { recursive: true });
    writeExtracted(path.join(dir, palette + ".json"), JSON.stringify({
      style, mask: { url: copyRes(rf, file, outRoot), rect: portraitPngRect(rf.read(file)) },
    }));
    return;
  }
  if (category === "scarring" || category === "aging") {
    const map = (part, suffix) => {
      const file = `${folder}/comp_${part}_${suffix}_512.png`;
      return { url: copyRes(rf, file, outRoot), rect: portraitPngRect(rf.read(file)) };
    };
    const bodyTwist = category === "aging" && rf.has(`${folder}/comp_body_tn_512.png`) ? map("body", "tn") : null;
    fs.mkdirSync(dir, { recursive: true });
    writeExtracted(path.join(dir, palette + ".json"), JSON.stringify({
      style, palette, twist: map("head", "tn"), specular: map("head", "s"), ...(bodyTwist ? { bodyTwist } : {}),
    }));
    return;
  }
  const bakedBeard = beard && (style === "stubble" || style === "fiveoc");
  const freckles = category === "freckles";
  const eyeMap = suffix => [`${folder}/colorize_head_${suffix}_512.png`, `${folder}/colorize_head_${suffix}.png`]
    .find(file => rf.has(file));
  const irisLuminance = category === "eyes" ? eyeMap("l") : null;
  const source = category === "eyes" && irisLuminance
    ? irisLuminance : `${folder}/${category === "eyes" || bakedBeard || freckles ? "comp_head_d" : "colorize_head_l"}_512.png`;
  const body = freckles ? `${folder}/comp_body_d_512.png` : null;
  const zone = beard
    ? (bakedBeard ? null : [`${folder}/comp_head_z.png`, `${folder}/colorize_head_z.png`].find(file => rf.has(file)))
    : category === "eyes" ? (irisLuminance ? eyeMap("z") : null) : freckles ? null : `${folder}/colorize_head_z_512.png`;
  const readPalette = name => {
    const paths = linkedHair && name !== "default" ? [`${paperdoll}/hair/colors/${name}.color`]
      : [`${root}/${style}/${name}.color`, `${root}/colors/${name}.color`];
    if (category === "blush") {
      paths.push(...["blush_01", "blush_02", "blush_03"].map(other => `${root}/${other}/${name}.color`));
    }
    const file = paths.find(path => rf.has(path));
    const authored = file ? parseYaml(rf.read(file).toString("utf8"), paperDollYaml)?.colors : null;
    const rows = Array.isArray(authored) ? authored.slice(0, 3) : [];
    return rows.length === 3 && rows.every(rgb => Array.isArray(rgb) && rgb.length >= 3 && rgb.slice(0, 3).every(Number.isFinite))
      ? rows.map(rgb => rgb.slice(0, 3)) : null;
  };
  const primaryColors = linkedHair
    ? (primary === "hair_default" ? null : readPalette(primary.slice(5))) ?? [[0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, 0.5]]
    : readPalette(primary) ?? (primary === "default" ? null : readPalette("default"));
  const secondaryColors = secondary && readPalette(secondary);
  const colors = primaryColors && secondaryColors ? [primaryColors[0], ...secondaryColors.slice(1)]
    : primaryColors ?? [[1, 1, 1], [1, 1, 1], [1, 1, 1]];
  fs.mkdirSync(dir, { recursive: true });
  writeExtracted(path.join(dir, palette + ".json"), JSON.stringify({
    style, palette, colors, diffuse: copyRes(rf, source, outRoot), diffuseRect: portraitPngRect(rf.read(source)),
    ...(body && rf.has(body) ? { body: { url: copyRes(rf, body, outRoot), rect: portraitPngRect(rf.read(body)) } } : {}),
    ...(zone ? { zones: copyRes(rf, zone, outRoot), zonesRect: portraitPngRect(rf.read(zone)) } : {}),
  }));
}

async function extractPortraitPreviewHair(rf, gender, style, variant, outRoot) {
  if (!isPaperDollPreviewHair(gender, style)) throw new Error("Unknown Preview hair style");
  const stem = `${gender}/hair/${style}`;
  const folder = `res:/graphics/character/${gender}/paperdoll/hair/${style}`;
  const type = `${folder}/types/${paperDollOutfitTypeName(variant)}.type`;
  const [category, variation, palette] = readPaperDollYaml(rf, type);
  if (category.toLowerCase() !== `hair/${style}` || ![variation, palette].every(value => /^[a-z0-9_]*$/.test(value))) {
    throw new Error(`${type}: unrecognized hair type`);
  }
  const layers = variation ? [`${folder}/${variation}`, folder] : [folder];
  const find = name => layers.map(layer => `${layer}/${name}.png`).find(file => rf.has(file));
  const cropped = file => ({ url: copyRes(rf, file, outRoot), rect: portraitPngRect(rf.read(file)) });
  const finish = part => Object.fromEntries(Object.entries({ normal: "n", specular: "s" }).flatMap(([role, channel]) => {
    const file = find(`comp_${part}_${channel}`);
    return file ? [[role, cropped(file)]] : [];
  }));
  const diffuse = find("comp_hair_d");
  const fabric = diffuse ?? find("colorize_hair_l");
  const hairZones = diffuse ? null : find("colorize_hair_z");
  const palettePath = layers.map(layer => `${layer}/${palette}.color`).find(file => palette && rf.has(file));
  const colors = palettePath ? readPaperDollYaml(rf, palettePath).colors.map(color => color.slice(0, 3))
    : Array.from({ length: 3 }, () => [0.5, 0.5, 0.5]);
  const bakedScalp = find("comp_head_d");
  const scalpDiffuse = bakedScalp ?? find("colorize_head_l");
  const scalpZones = bakedScalp ? null : find("colorize_head_z");
  const headwearScalp = scalpDiffuse ? {
    diffuse: copyRes(rf, scalpDiffuse, outRoot), diffuseRect: portraitPngRect(rf.read(scalpDiffuse)),
    ...(scalpZones ? { zones: copyRes(rf, scalpZones, outRoot), zonesRect: portraitPngRect(rf.read(scalpZones)) } : {}),
    colors, finish: finish("head"),
  } : null;
  const sourceLayer = layers.find(layer => rf.has(`${layer}/${style}.gr2`));
  const source = sourceLayer ? `${sourceLayer}/${style}.gr2` : null;
  const model = source ? `portrait-outfit/${stem}/${sourceLayer === folder ? "" : variation + "/"}model.glb` : null;
  if (source && model && fabric) await extractPortraitMesh(rf, source, path.join(outRoot, model), style);
  else if (source || !headwearScalp) throw new Error(`${type}: missing hair material`);
  fs.mkdirSync(path.join(outRoot, "portrait-outfit", stem), { recursive: true });
  writeExtracted(path.join(outRoot, "portrait-outfit", stem, variant + ".json"), JSON.stringify({
    source, type, model: model ? `/client-assets/${model}` : null, diffuse: fabric ? copyRes(rf, fabric, outRoot) : null,
    fabricTint: diffuse || hairZones ? null : colors[0], headwearFinish: finish("hair"), headwearScalp,
    ...(hairZones ? { hairZones: cropped(hairZones), hairColors: colors } : {}),
  }));
}

async function extractPortraitOutfit(rf, outfit, outRoot) {
  const parts = outfit.split("/");
  const gender = parts[0], variant = parts.at(-1), style = parts.at(-2);
  const slot = parts.slice(1, -2).join("/") || "outer";
  if (slot === "hair") return extractPortraitPreviewHair(rf, gender, style, variant, outRoot);
  const glasses = slot === "accessories/glasses";
  const monocle = glasses && style.startsWith("monocle_");
  const eyeImplant = glasses && style === "eyeimp01";
  const fittedEyewear = monocle || eyeImplant;
  const footwear = slot === "feet";
  const trousers = slot === "bottomouter";
  const underwear = slot === "bottomunderwear";
  const mannequinLayer = variant === "mannequin" && (trousers || footwear);
  const baseTorso = slot === "topinner" && style === "torso_nude" && variant === "default";
  const skirt = trousers && /^skirtmilf0[12]$/.test(style);
  const spacesuit = style === "spacesuit_01" || style === "spacesuit_top_01";
  const hoodie = slot === "outer" && /^hoodie_[fm]01$/.test(style);
  const explorationSuit = slot === "outer" && /^explorationsuit_[fm]01$/.test(style);
  const factionJacket = slot === "outer" && /^jacketm?fbr01$/.test(style);
  const militaryJacket = slot === "outer" && /^jacketmil[fm]02$/.test(style);
  const militaryCoat = slot === "outer" && /^jacketmil[fm]01$/.test(style);
  const businessJacket = slot === "outer" && /^jacketcorpbusiness[fm]01$/.test(style);
  const pirateJacket = slot === "outer" && /^jacketprt[fm]01$/.test(style);
  const armorSuit = slot === "outer" && /^armorsuit(?:cf|mm)01$/.test(style);
  const vanguardSuit = slot === "outer" && /^vanguard[fm]01$/.test(style);
  const longJacket = slot === "outer" && /^jacketal(?:f_|m)01$/.test(style);
  const caldariJacket = slot === "outer" && /^jacketc[fm]01_r$/.test(style);
  const formalMilitaryJacket = slot === "outer" && /^jacketformalmil[fm]01$/.test(style);
  const militiaJacket = slot === "outer" && /^jacket(?:ag|cm)[fm]01$/.test(style);
  const shortJacket = slot === "outer" && style === "jacketslf_01";
  const uniformShirt = slot === "topouter" && style === "shirtmilm01";
  const classicCoat = slot === "outer" && style === "jacketclm01";
  const scarf = slot === "outer" && /^scarf[fm]01$/.test(style);
  const dwOutfit = slot === "outer" && /^outfitdw_[fm]01$/.test(style);
  const drifterCostume = slot === "outer" && /^costumej[fm]01$/.test(style);
  const augmentationSuit = slot === "outer" && /^augmentationsuit[fm]01$/.test(style);
  const printedShirt = slot === "topmiddle" && /^tshirt[fm]01$/.test(style);
  const quafeShirt = slot === "topmiddle" && /^shirtq[fm]01$/.test(style);
  const engineerShirt = slot === "topmiddle" && /^shirteng[fm]01$/.test(style);
  const sharedFit = footwear || trousers || ["outer", "topouter", "topmiddle", "bottommiddle"].includes(slot);
  const masks = slot === "accessories/masks";
  const headwear = glasses || masks;
  const stem = slot === "outer" ? `${gender}/${style}` : `${gender}/${slot}/${style}`;
  const paperDoll = `res:/graphics/character/${gender}/paperdoll`;
  const folder = `${paperDoll}/${slot}/${style}`;
  const typeVariant = paperDollOutfitTypeName(variant);
  const attachedVanguardMask = masks && style === `mask_big_${gender[0]}` && variant === "default";
  const typePath = attachedVanguardMask || baseTorso || mannequinLayer ? null : `${folder}/types/${typeVariant}.type`;
  const readYaml = resource => readPaperDollYaml(rf, resource);
  let fields = typePath ? readYaml(typePath) : [`${slot}/${style}`, "", "default"];
  if (mannequinLayer) {
    const preset = `res:/graphics/character/dnafiles/mannequin/${gender}mannequin.prs`;
    const layer = readYaml(preset).find(part => part?.category === slot && part.path === `${slot}/${style}`);
    if (!layer) throw new Error(`${preset}: no mannequin layer for ${slot}/${style}`);
    fields = [layer.path, layer.variation ?? "", layer.colorVariation ?? ""];
  }
  if (!Array.isArray(fields) || fields.length < 3 || fields.length > 4 ||
    (fields.length === 4 && !Array.isArray(fields[3])) ||
    typeof fields[0] !== "string" || fields[0].toLowerCase() !== `${slot}/${style}` ||
    !fields.slice(1, 3).every(field => typeof field === "string" && /^[a-z0-9_]*$/.test(field))) {
    throw new Error(`${typePath}: unrecognized outfit type`);
  }
  const [, variation, palette] = fields;
  const layers = variation ? [`${folder}/${variation}`, folder] : [folder];
  const definitionsAt = layer => rf.list(layer + "/", /\.black$/i).filter(res => !res.slice(layer.length + 1).includes("/"));
  const usesVariantMesh = fittedEyewear || footwear || trousers || hoodie || militaryJacket || militaryCoat ||
    businessJacket || pirateJacket || vanguardSuit || formalMilitaryJacket || shortJacket;
  const variantDefinitions = usesVariantMesh && variation
    ? definitionsAt(layers[0]) : [];
  const definitions = variantDefinitions.length ? variantDefinitions : definitionsAt(folder);
  const meshes = definitions.flatMap(res => readBlack(rf.read(res), res).meshes ?? []);
  const geometryPath = mesh => mesh.geometryResPath?.replaceAll("\\", "/").toLowerCase();
  const sources = new Set(meshes.map(geometryPath)
    .filter(resource => resource?.startsWith(folder + "/") && resource.endsWith(".gr2")));
  const textureOnlyTop = (slot === "topmiddle" || slot === "topunderwear") && sources.size === 0;
  const textureOnlyLegs = (slot === "bottommiddle" || underwear) && sources.size === 0;
  if (!textureOnlyTop && !textureOnlyLegs && sources.size !== 1) throw new Error(`${typePath}: expected one authored skinned model`);
  const [source] = sources;
  const texture = (suffixes) => {
    for (const layer of layers) {
      const files = rf.list(layer + "/", /\.(?:png|dds)$/i).filter(res => !res.slice(layer.length + 1).includes("/"));
      for (const suffix of suffixes) {
        const resource = files.find(res => suffix.test(res));
        if (resource) return resource;
      }
    }
    return null;
  };
  const palettePath = layers.map(layer => `${layer}/${palette || "default"}.color`).find(file => rf.has(file));
  const authoredPalette = palettePath ? readYaml(palettePath) : null;
  const authoredColors = authoredPalette?.colors;
  const colors = Array.isArray(authoredColors) && authoredColors.length >= 3 &&
    authoredColors.slice(0, 3).every(color => Array.isArray(color) && color.length === 4 && color.every(Number.isFinite))
    ? authoredColors.slice(0, 3)
    : (quafeShirt || engineerShirt || mannequinLayer) && !palette ? Array.from({ length: 3 }, () => [0.5, 0.5, 0.5, 1]) : [];
  const metadataAt = (base, variant) => paperDollMetadataPath(rf, base, variant);
  const metadataPath = sharedFit ? metadataAt(folder, variation)
    : fittedEyewear ? layers.map(layer => `${layer}/metadata.yaml`).find(resource => rf.has(resource)) : `${folder}/metadata.yaml`;
  const metadata = metadataPath && rf.has(metadataPath) ? readYaml(metadataPath) : null;
  const dependencies = metadata?.dependantModifiers ?? [];
  const occlusions = metadata?.occludesModifiers;
  const occludes = Array.isArray(occlusions) ? occlusions.filter(value => typeof value === "string") : [];
  if (militiaJacket && occludes.includes("hands/hands_nude") && !occludes.includes("hands")) occludes.push("hands");
  if (militaryJacket && dependencies.includes("bottomouter/blank")) occludes.push("bottomouter");
  if ((armorSuit || vanguardSuit || drifterCostume) && occludes.includes("topinner")) occludes.push("topmiddle");
  const vanguardMaskPath = `accessories/masks/mask_big_${gender[0]}`;
  const attachedMask = vanguardSuit && dependencies.some(dependency => dependency.toLowerCase() === vanguardMaskPath)
    ? `/client-assets/portrait-outfit/${gender}/${vanguardMaskPath}/default.json` : null;
  const skinMeshes = spacesuit ? [] : meshes.filter(mesh => geometryPath(mesh) === source &&
    (baseTorso || mesh.opaqueAreas?.some(area => /^c_skin/i.test(area.effect?.name ?? "")))).map(mesh => mesh.name);
  const surface = slot.startsWith("accessories/") ? meshes.flatMap(mesh => mesh.opaqueAreas ?? [])
    .map(area => area.effect?.parameters?.find(parameter => parameter.name === "MaterialDiffuseColor")?.value)
    .find(value => Array.isArray(value) && value.length >= 3 && value.slice(0, 3).every(Number.isFinite))?.slice(0, 3) : null;
  const dir = path.join(outRoot, "portrait-outfit", stem);
  let model = `${stem}/${variantDefinitions.length ? variation + "/" : ""}model.glb`;
  let skinBase = null;
  const bodyParts = [];
  const bodyPartWeights = {};
  const skinDecals = [];
  const extractBodyPart = async (part, name, filename = name) => {
    const relative = `${gender}/body-parts/${part}/${name}.glb`;
    await extractPortraitMesh(rf, `${paperDoll}/dependants/${part}/${name}/${filename}.gr2`,
      path.join(outRoot, "portrait-outfit", relative), part);
    return `/client-assets/portrait-outfit/${relative}`;
  };
  if (textureOnlyTop || baseTorso) {
    model = `${gender}/torso.glb`;
    await extractPortraitMesh(rf, `${paperDoll}/topinner/torso_nude/torso_nude.gr2`,
      path.join(outRoot, "portrait-outfit", model), "torso");
    const bodyDiffuse = gender === "male" ? "head/head_generic/genericmalebody_d_512.png" : "basenude/caucasianbody_d_512.png";
    if (!baseTorso) skinBase = copyRes(rf, `${paperDoll}/${bodyDiffuse}`, outRoot);
    const standardSleeveWeight = gender === "female" ? 2 : 1;
    const parts = new Map([["sleevesupper/standard", standardSleeveWeight], ["sleeveslower/standard", standardSleeveWeight]]);
    for (const dependency of metadata?.dependantModifiers ?? []) {
      if (typeof dependency !== "string") continue;
      const [resource, , , rawWeight = "1"] = dependency.toLowerCase().split("#");
      const match = /^dependants\/((?:sleevesupper|sleeveslower|drape)\/[a-z0-9_]+)$/.exec(resource);
      const weight = Number(rawWeight);
      if (match && Number.isFinite(weight)) parts.set(match[1], Math.max(weight, parts.get(match[1]) ?? 0));
    }
    for (const [resource, weight] of parts) {
      const [part, name] = resource.split("/");
      const asset = await extractBodyPart(part, name);
      bodyParts.push(asset);
      bodyPartWeights[asset] = weight;
      if (baseTorso) {
        const definition = `${paperDoll}/dependants/${resource}/${name}.black`;
        skinMeshes.push(...(readBlack(rf.read(definition), definition).meshes ?? []).map(mesh => mesh.name));
      }
    }
  } else if (textureOnlyLegs) {
    model = `${gender}/legs.glb`;
    await extractPortraitMesh(rf, `${paperDoll}/bottominner/legs_nude/legs_nude.gr2`, path.join(outRoot, "portrait-outfit", model), "legs");
    const bodyDiffuse = gender === "male" ? "head/head_generic/genericmalebody_d_512.png" : "basenude/caucasianbody_d_512.png";
    skinBase = copyRes(rf, `${paperDoll}/${bodyDiffuse}`, outRoot);
  } else {
    await extractPortraitMesh(rf, source, path.join(outRoot, "portrait-outfit", model), style);
  }
  if ((militaryCoat || militiaJacket || classicCoat) && dependencies.includes("dependants/collar/small")) {
    const stem = `${paperDoll}/dependants/collar/small/small`;
    const collar = readBlack(rf.read(stem + ".black"), stem + ".black");
    const opaqueSkin = (collar.meshes ?? []).filter(mesh =>
      mesh.opaqueAreas?.some(area => /^c_skin/i.test(area.effect?.name ?? ""))).map(mesh => mesh.name);
    if (classicCoat) {
      skinDecals.push(...(collar.meshes ?? []).filter(mesh =>
        mesh.decalAreas?.some(area => /^c_skin/i.test(area.effect?.name ?? ""))).map(mesh => mesh.name));
    }
    const collarSkin = [...new Set([...opaqueSkin, ...skinDecals])];
    const relative = `${gender}/body-parts/collar/${skinDecals.length ? "small" : "small-skin"}.glb`;
    await extractPortraitMesh(rf, stem + ".gr2", path.join(outRoot, "portrait-outfit", relative), "collar", collarSkin);
    const asset = `/client-assets/portrait-outfit/${relative}`;
    bodyParts.push(asset);
    bodyPartWeights[asset] = 1;
    skinMeshes.push(...collarSkin);
  }
  const upperSleeve = augmentationSuit ? dependencies.map(value =>
    /^dependants\/sleevesupper\/standard(?:###(\d+(?:\.\d+)?))?$/i.exec(value)).find(Boolean) : null;
  const sleevePart = upperSleeve ? "sleevesupper"
    : (businessJacket || pirateJacket) && gender === "female" ? "sleeveslower" : null;
  if (sleevePart) {
    const asset = await extractBodyPart(sleevePart, "standard");
    bodyParts.push(asset);
    // The female nude lower arm starts at weight two. The jacket hides one layer.
    bodyPartWeights[asset] = upperSleeve ? Number(upperSleeve[1] ?? 1) : 2;
    const sleevePath = `${paperDoll}/dependants/${sleevePart}/standard/standard.black`;
    const sleeve = readBlack(rf.read(sleevePath), sleevePath);
    skinMeshes.push(...(sleeve.meshes ?? []).filter(mesh =>
      mesh.opaqueAreas?.some(area => /^c_skin/i.test(area.effect?.name ?? ""))).map(mesh => mesh.name));
  }
  const foundationRobe = gender === "female" && slot === "outer" && style === "robef01";
  const amarrRobe = slot === "outer" && style === "robeam01" && gender === "male";
  const hoods = [];
  if ((amarrRobe || foundationRobe) && dependencies.some(value => /^dependants\/hood\/robeam1(?:#|$)/.test(value))) {
    const sourceRoot = `${paperDoll}/dependants/hood/robeam1`;
    const hoodSources = ["down.gr2", "v1/down.gr2"];
    if (amarrRobe) hoodSources.push("v2/covered.gr2");
    for (const [variation, source] of hoodSources.entries()) {
      const hood = `${gender}/body-parts/hood/robeam1-${variation}.glb`;
      await extractPortraitMesh(rf, `${sourceRoot}/${source}`, path.join(outRoot, "portrait-outfit", hood), "hood");
      hoods.push(`/client-assets/portrait-outfit/${hood}`);
    }
  }
  const bakedDiffuse = vanguardSuit || caldariJacket || formalMilitaryJacket || militiaJacket || scarf || dwOutfit || augmentationSuit
    ? texture([/\/comp_body_d_512\.png$/i, /\/comp_body_d\.png$/i])
    : printedShirt || ((factionJacket || militaryJacket || shortJacket) && !palette) ? texture([/\/comp_body_d\.png$/i]) : null;
  const diffuseOverlay = engineerShirt ? texture([/\/comp_body_d_512\.png$/i, /\/comp_body_d\.png$/i])
    : pirateJacket ? texture([/\/jacketprt[fm]01_d_512\.png$/i, /\/jacketprt[fm]01_d\.png$/i])
    : foundationRobe ? texture([/\/comp_body_d\.png$/i]) : null;
  const diffuse = bakedDiffuse ?? texture(headwear ? [/\/colorize_acc_l_512\.png$/i, /\/colorize_acc_l\.png$/i, /\/mask_[a-z0-9_]+_d\.png$/i]
    : mannequinLayer ? [/\/colorize_body_l\.png$/i]
    : [/\/colorize_body_l_512\.png$/i, /\/colorize_body_l_256\.png$/i,
      /\/colorize_body_l_256\.dds$/i, /\/colorize_body_l\.png$/i,
      ...(hoodie || explorationSuit ? [/\/comp_body_d\.png$/i] : []), ...(skirt ? [/\/_l_512\.png$/i, /\/_l\.png$/i] : [])]);
  const zones = bakedDiffuse ? null : texture(headwear ? [/\/colorize_acc_z_512\.png$/i, /\/colorize_acc_z\.png$/i]
    : mannequinLayer ? [/\/colorize_body_z\.png$/i]
    : [/\/colorize_body_z_512\.png$/i, /\/colorize_body_z_256\.dds$/i, /\/colorize_body_z\.png$/i]);
  const maskedNormal = augmentationSuit ? texture([/\/comp_body_mn_512\.png$/i, /\/comp_body_mn\.png$/i]) : null;
  const normal = maskedNormal ?? texture(militaryCoat ? [/\/jacketmil[fm]01_n_512\.png$/i, /\/jacketmil[fm]01_n\.png$/i]
    : mannequinLayer ? [/_n\.png$/i] : [/_n_512\.png$/i, /_n\.png$/i]);
  const robeSpecular = foundationRobe ? texture([/\/comp_body_s\.png$/i]) : null;
  const maskSpecular = masks && !attachedVanguardMask ? texture([/_s_512\.png$/i, /_s\.png$/i]) : null;
  const clothingReflection = "res:/texture/global/genericreflection_cube.dds";
  const maskReflection = maskSpecular && rf.has(clothingReflection) ? clothingReflection : null;
  const skinCutout = masks ? layers.map(layer => `${layer}/comp_head_m.png`).find(file => rf.has(file)) : null;
  const bodyCutout = style === "spacesuit_top_01" ? `${folder}/comp_body_m.png`
    : caldariJacket || formalMilitaryJacket || militiaJacket || shortJacket || classicCoat || dwOutfit || foundationRobe
      ? texture([/\/comp_body_m_512\.png$/i, /\/comp_body_m\.png$/i]) : null;
  const innerSleeve = style === "spacesuit_top_01" ? await extractBodyPart("sleeveslower", "standard") : null;
  const bareUpperBody = [];
  if (formalMilitaryJacket || shortJacket || dwOutfit || foundationRobe) {
    const torso = `${gender}/torso.glb`;
    await extractPortraitMesh(rf, `${paperDoll}/topinner/torso_nude/torso_nude.gr2`,
      path.join(outRoot, "portrait-outfit", torso), "torso");
    bareUpperBody.push(`/client-assets/portrait-outfit/${torso}`);
    if (gender === "female" && !dwOutfit && !foundationRobe) {
      if (formalMilitaryJacket) bareUpperBody.push(await extractBodyPart("sleevesupper", "standard"));
      bareUpperBody.push(await extractBodyPart("sleeveslower", "standard"));
    }
  }
  const headDiffuse = eyeImplant ? texture([/\/colorize_head_l_512\.png$/i, /\/colorize_head_l\.png$/i])
    : monocle ? texture([/\/comp_head_d_512\.png$/i, /\/comp_head_d\.png$/i]) : null;
  const headZones = eyeImplant ? texture([/\/colorize_head_z_512\.png$/i, /\/colorize_head_z\.png$/i]) : null;
  const headNormal = fittedEyewear ? texture([/\/comp_head_m?n_512\.png$/i, /\/comp_head_m?n\.png$/i]) : null;
  const headMorphs = fittedEyewear ? (metadata?.dependantModifiers ?? []).flatMap(dependency => {
    const match = /^utilityshapes\/((?:(?:left|right)eye(?:patch|missing)|hidebrow(?:left|right))shape)$/i.exec(dependency);
    return match ? [match[1].toLowerCase()] : [];
  }) : [];
  const trouserFit = footwear ? (metadata?.dependantModifiers ?? []).flatMap(dependency => {
    const match = /^utilityshapes\/(pantstuck[a-z]+shape)(?:###(\d+(?:\.\d+)?))?$/i.exec(dependency);
    return match ? [{ name: match[1].toLowerCase(), weight: Math.min(1, Number(match[2] ?? 1)) }] : [];
  }) : [];
  const outfitFit = [];
  const fitOcclusions = {};
  if (sharedFit && metadata) {
    const visited = new Set();
    const collectFit = (source, data) => {
      if (visited.has(source)) return;
      visited.add(source);
      const rules = (data?.occludesModifiers ?? []).flatMap(value => {
        const match = /^utilityshapes\/([a-z0-9_]+shape)(?:#(-?\d+(?:\.\d+)?))?$/i.exec(value);
        return match ? [{ name: match[1].toLowerCase(), weight: Number(match[2] ?? 1) }] : [];
      });
      if (rules.length) fitOcclusions[source] = rules;
      for (const value of data?.dependantModifiers ?? []) {
        if (typeof value !== "string") continue;
        const [resource, variant, , rawWeight = "1"] = value.toLowerCase().split("#");
        const weight = Number(rawWeight);
        const shape = /^utilityshapes\/([a-z0-9_]+shape)$/.exec(resource);
        if (shape && Number.isFinite(weight)) outfitFit.push({ name: shape[1], weight });
        else if (/^dependants(?:\/[a-z0-9_]+){2}$/.test(resource) && (!variant || /^[a-z0-9_]+$/.test(variant))) {
          const dependency = metadataAt(`${paperDoll}/${resource}`, variant);
          if (dependency) collectFit(resource, readYaml(dependency));
        }
      }
    };
    collectFit(`${slot}/${style}`, metadata);
  }
  const bootMaskName = footwear && (metadata?.dependantModifiers ?? []).find(dependency =>
    /^dependants\/bootmasks\/bootmask[a-z]+$/i.test(dependency));
  const bootMask = bootMaskName ? `res:/graphics/character/${gender}/paperdoll/${bootMaskName.toLowerCase()}/comp_body_m.png` : null;
  const bootTuck = footwear ? paperDollBootTuck(rf, paperDoll) : null;
  if (skinBase && !diffuse) throw new Error(`${typePath}: no authored garment texture`);
  const rect = filename => filename?.endsWith(".png") ? portraitPngRect(rf.read(filename)) : [0, 0, 1, 1];
  const patternName = (armorSuit || longJacket || shortJacket || classicCoat) && typeof authoredPalette?.pattern === "string"
    ? authoredPalette.pattern.toLowerCase() : null;
  const patternData = authoredPalette?.patternColors;
  const patternPath = typeof patternName === "string" && /^[a-z0-9_]+$/.test(patternName)
    ? `res:/graphics/character/patterns/${patternName}_z.dds` : null;
  const pattern = patternPath && rf.has(patternPath) && Array.isArray(patternData) && patternData.length === 7 &&
    patternData.slice(0, 6).every(row => Array.isArray(row) && row.length === 4 && row.every(Number.isFinite)) &&
    Number.isFinite(patternData[6]) ? {
      url: copyRes(rf, patternPath, outRoot), colors: patternData.slice(0, 5), transform: patternData[5], rotation: patternData[6],
    } : null;
  let waistTuck = null;
  const waistRules = trousers ? paperDollWaistTuck(rf, paperDoll, metadata) : null;
  if (waistRules) {
    const tuck = dependencies.map(path => /^dependants\/tuck\/([a-z0-9_]+)(?:#|$)/i.exec(path)).find(Boolean);
    const mask = dependencies.map(path => /^dependants\/masktuck\/([a-z0-9_]+)(?:#|$)/i.exec(path)).find(Boolean);
    const maskSource = mask && `${paperDoll}/dependants/masktuck/${mask[1].toLowerCase()}/comp_body_m.png`;
    waistTuck = { ...waistRules,
      ...(tuck ? { model: await extractBodyPart("tuck", tuck[1].toLowerCase(), "tuck") } : {}),
      ...(maskSource && rf.has(maskSource) ? { mask: { url: copyRes(rf, maskSource, outRoot), rect: rect(maskSource) } } : {}),
    };
  }
  fs.mkdirSync(dir, { recursive: true });
  writeExtracted(path.join(dir, variant + ".json"), JSON.stringify({
    outfitBuild: classicCoat ? 55 : foundationRobe ? 54 : augmentationSuit ? 52 : drifterCostume ? 51 : dwOutfit ? 50
      : scarf ? 49 : uniformShirt ? 47 : shortJacket ? 46
      : militiaJacket ? 45 : formalMilitaryJacket ? 44 : caldariJacket ? 42
      : longJacket ? 40 : vanguardSuit || attachedVanguardMask ? 39
      : armorSuit ? 38 : pirateJacket ? 37 : engineerShirt ? 36
      : businessJacket ? 34 : militaryCoat ? 32
      : militaryJacket ? 30 : factionJacket ? 28 : explorationSuit ? 27 : hoodie ? 26
      : footwear ? 25 : trousers ? 24 : slot === "topmiddle" ? 22
      : bodyCutout ? 20 : sharedFit ? 19 : fittedEyewear ? 12 : masks ? 13 : glasses ? 8 : 4,
    model: `/client-assets/portrait-outfit/${model}`, source, type: typePath, variation, palette, colors: bakedDiffuse ? [] : colors, occludes, skinMeshes,
    ...(skinDecals.length ? { skinDecals } : {}),
    diffuse: diffuse ? copyRes(rf, diffuse, outRoot) : null,
    ...(diffuseOverlay ? { diffuseOverlay: { url: copyRes(rf, diffuseOverlay, outRoot), rect: rect(diffuseOverlay) } } : {}),
    ...(pattern ? { pattern } : {}),
    ...(attachedMask ? { attachedMask } : {}),
    zones: zones ? copyRes(rf, zones, outRoot) : null,
    normal: normal ? copyRes(rf, normal, outRoot) : null,
    ...(maskSpecular ? { maskSpecular: copyRes(rf, maskSpecular, outRoot) } : {}),
    ...(maskReflection ? { maskReflection: copyRes(rf, maskReflection, outRoot) } : {}),
    ...(robeSpecular && authoredPalette?.specularColors?.length === 3 ? { garmentSpecular: {
      url: copyRes(rf, robeSpecular, outRoot), rect: rect(robeSpecular), colors: authoredPalette.specularColors,
    } } : {}),
    ...(maskedNormal ? { normalMasked: true } : {}),
    ...(surface ? { surface } : {}),
    ...(glasses ? { lensAreas: meshes.flatMap(mesh => mesh.transparentAreas ?? []).map(area => area.index ?? 0) } : {}),
    ...(fittedEyewear ? { headMorphs } : {}),
    ...(trouserFit.length ? { trouserFit } : {}),
    ...(outfitFit.length ? { outfitFit } : {}),
    ...(Object.keys(fitOcclusions).length ? { fitOcclusions } : {}),
    ...(waistTuck ? { waistTuck } : {}),
    ...(bootTuck ? { bootTuck } : {}),
    ...(bootMask ? { bootMask: { url: copyRes(rf, bootMask, outRoot), rect: rect(bootMask) } } : {}),
    ...(monocle ? { opaqueLensAreas: meshes.flatMap(mesh => mesh.opaqueAreas ?? [])
      .filter(area => /^C_Custom_Glass/i.test(area.effect?.name ?? "")).map(area => area.index ?? 0) } : {}),
    ...(eyeImplant ? { headSurface: true } : {}),
    ...(headDiffuse ? { headDiffuse: { url: copyRes(rf, headDiffuse, outRoot), rect: rect(headDiffuse) } } : {}),
    ...(headZones ? { headZones: { url: copyRes(rf, headZones, outRoot), rect: rect(headZones) } } : {}),
    ...(headNormal ? { headNormal: { url: copyRes(rf, headNormal, outRoot), rect: rect(headNormal),
      masked: /\/comp_head_mn/i.test(headNormal) } } : {}),
    ...(skinCutout ? { skinCutout: { url: copyRes(rf, skinCutout, outRoot), rect: rect(skinCutout) } } : {}),
    ...(bodyCutout ? { bodyCutout: { url: copyRes(rf, bodyCutout, outRoot), rect: rect(bodyCutout) } } : {}),
    ...(bareUpperBody.length ? { bareUpperBody } : {}),
    ...(innerSleeve ? { innerSleeve } : {}),
    ...(bodyParts.length ? { bodyParts, bodyPartWeights } : {}),
    ...(hoods.length ? { hoods } : {}),
    ...(skinBase ? { skinBase } : {}),
    ...(skinBase || spacesuit || diffuseOverlay || maskedNormal
      ? { diffuseRect: rect(diffuse), zonesRect: rect(zones), normalRect: rect(normal) } : {}),
  }));
}

function parseArgs(argv) {
  const out = { hulls: [], types: [], typeSkins: [], graphics: [], dnas: [], skeletons: [], scenes: [], wormholeNebulas: [], celestials: [], turrets: [], missiles: [], systemCelestials: [], typeGraphics: false, gfxTurrets: false, ammoColors: false, sofMaterials: false, fx: [], effects: [], starMap: false, fittingScene: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--client") out.client = argv[++i];
    else if (a === "--portrait-preview-lighting") out.portraitPreviewLighting = true;
    else if (a === "--portrait-outfit") {
      out.portraitOutfit = argv[++i];
      if (!/^(?:female|male)\/(?:(?:topinner|topouter|topmiddle|topunderwear|bottommiddle|bottomouter|bottomunderwear|feet|hair|accessories\/(?:glasses|masks|nose|nostril|lips|brow|earslow|earshigh|chin))\/)?[a-z0-9_]+\/[a-z0-9_]+$/.test(out.portraitOutfit ?? "")) {
        throw new Error("--portrait-outfit needs gender/[slot/]style/variant");
      }
    }
    else if (a === "--portrait-hands" || a === "--portrait-feet") {
      const gender = argv[++i];
      if (gender !== "female" && gender !== "male") throw new Error(a + " needs female or male");
      if (a === "--portrait-hands") out.portraitHands = gender;
      else out.portraitFeet = gender;
    }
    else if (a === "--out") out.out = argv[++i];
    else if (a === "--portrait-bloodline") {
      out.portraitBloodline = Number(argv[++i]);
      if (!portraitBloodlineHead.has(out.portraitBloodline)) throw new Error("Unknown portrait archetype bloodline");
    }
    else if (a === "--portrait-hair") out.portraitHair = argv[++i];
    else if (a === "--portrait-brows") out.portraitBrows = true;
    else if (a === "--portrait-morph-catalog") out.portraitMorphCatalog = true;
    else if (a === "--sde") out.sde = argv[++i];
    else if (a === "--type-graphics") out.typeGraphics = true;
    else if (a === "--ship-emblems") out.shipEmblems = true;
    else if (a === "--ship-banner-textures") out.shipBannerTextures = true;
    else if (a === "--ship-banner-layout") {
      const hull = argv[++i], faction = argv[++i];
      if (![hull, faction].every(name => /^[a-z0-9_]+$/.test(name ?? ""))) throw new Error("--ship-banner-layout needs SOF hull and faction names");
      out.shipBannerLayout = { hull, faction };
    }
    else if (a === "--first-party-skins") {
      const target = argv[++i];
      out.firstPartySkins = target === "all" || target === "licenses" ? target : Number(target);
      if (typeof out.firstPartySkins === "number" && (!Number.isSafeInteger(out.firstPartySkins) || out.firstPartySkins < 1)) {
        throw new Error("--first-party-skins needs a hull type ID, all or licenses");
      }
    }
    else if (a === "--sof-defaults") out.sofDefaults = true;
    else if (a === "--overview") out.overview = true;
    else if (a === "--hull") out.hulls.push(argv[++i]);
    else if (a === "--type") out.types.push(Number(argv[++i]));
    // --skeleton <res:/....gr2>: an animated hull's skeleton alone, beside its model (an existing extract's, once)
    else if (a === "--skeleton") out.skeletons.push(String(argv[++i]).toLowerCase());
    else if (a === "--type-skin") {
      const typeID = Number(argv[++i]), materialSetID = Number(argv[++i]);
      if (![typeID, materialSetID].every(id => Number.isSafeInteger(id) && id > 0)) throw new Error("--type-skin needs a type ID and material set ID");
      const combination = /^[1-3]{4}$/.test(argv[i + 1] ?? "") ? argv[++i] : null;
      out.typeSkins.push({ typeID, materialSetID, combination });
    }
    else if (a === "--graphic") out.graphics.push(Number(argv[++i]));
    else if (a === "--dna") out.dnas.push(String(argv[++i]));
    else if (a === "--scene") out.scenes.push(argv[++i]);
    else if (a === "--wormhole-nebula") {
      const id = Number(argv[++i]);
      if (!Number.isSafeInteger(id) || id <= 0) throw new Error("--wormhole-nebula needs a scene graphic ID");
      out.wormholeNebulas.push(id);
    }
    else if (a === "--celestial") out.celestials.push(argv[++i]);
    else if (a === "--turret") out.turrets.push(argv[++i]);
    else if (a === "--gfx-turrets") out.gfxTurrets = true;
    else if (a === "--ammo-colors") out.ammoColors = true;
    else if (a === "--asteroid-rules") out.asteroidRules = true;
    else if (a === "--sof-materials") out.sofMaterials = true;
    else if (a === "--fx") out.fx.push(argv[++i]);
    else if (a === "--star-map") out.starMap = true;
    else if (a === "--fitting-scene") out.fittingScene = true;
    else if (a === "--dscan-hologram") out.dscanHologram = true;
    else if (a === "--dscan-cones") out.dscanCones = true;
    else if (a === "--wormhole-transit") out.wormholeTransit = true;
    else if (a === "--warp-tunnel") out.warpTunnel = true;
    else if (a === "--ship-info") out.shipInfo = true;
    else if (a === "--portrait-head") {
      out.portraitHead = argv[++i];
      if (!["female", "male"].includes(out.portraitHead)) throw new Error("--portrait-head needs female or male");
    }
    else if (a === "--portrait-pose") out.portraitPose = true;
    else if (a === "--portrait-pose-node") {
      out.portraitPose = true;
      out.portraitPoseNode = argv[++i];
      if (!/^[a-z0-9_]+$/.test(out.portraitPoseNode ?? "")) throw new Error("Invalid full-body preview pose node");
    }
    else if (a === "--portrait-morph") {
      out.portraitMorph = argv[++i];
      if (!/^[a-z0-9_]+shape$/.test(out.portraitMorph ?? "")) throw new Error("--portrait-morph needs a morph name");
    }
    else if (a === "--portrait-eyes") {
      out.portraitEyes = argv[++i];
      if (!/^eyes_[a-z0-9_]+\/[a-z0-9_]+$/.test(out.portraitEyes ?? "")) throw new Error("--portrait-eyes needs style/palette");
    }
    else if (a === "--portrait-complexion") {
      out.portraitComplexion = argv[++i];
      if (!/^(?:aa|ak|an|ca|cc|cd|gg|gi|gjm|mb|ms|mv)$/.test(out.portraitComplexion ?? "")) throw new Error("Unknown complexion family");
    }
    else if (a === "--portrait-arm-tattoo-pose") out.portraitArmTattooPose = true;
    else if (a === "--portrait-arm-tattoo") {
      out.portraitArmTattoo = argv[++i];
      if (!armTattooName.test(out.portraitArmTattoo ?? "")) throw new Error("Unknown sleeve tattoo");
    }
    else if (a === "--portrait-head-scar") {
      out.portraitHeadScar = argv[++i];
      if (!portraitHeadScars.headScarKey.test(out.portraitHeadScar ?? "")) throw new Error("Unknown head scar");
    }
    else if (a === "--portrait-head-tattoo") {
      out.portraitHeadTattoo = argv[++i];
      if (!headTattooName.test(out.portraitHeadTattoo ?? "")) throw new Error("Unknown head tattoo");
    }
    else if (a === "--portrait-makeup") {
      out.portraitMakeup = argv[++i];
      if (!/^(?:augmentations\/face_(?:01|paint_[fm]01)|bodyaugmentations\/bodyaugmentation_[fm]01|armleft\/cyborgarm[fm]01_l|armright\/cyborgarm[fm]01_r)\/[a-z0-9_ ]+$/.test(out.portraitMakeup ?? "") &&
        !/^implants\/(?:drskull|plugs_0[12])\/default$/.test(out.portraitMakeup ?? "") &&
        !/^(?:(blush|eyebrows|eyeshadow|eyeliner|lipstick|freckles|aging|scarring|eyelashes)\/\1_[a-z0-9_]+|beard\/(?:beard_(?:0[1-9]|10)|stubble|fiveoc))\/[a-z0-9_]+(?:~[a-z0-9_]+)?$/.test(out.portraitMakeup ?? "")) {
        throw new Error("--portrait-makeup needs category/style/palette[~secondary]");
      }
    }
    else if (a === "--portrait-body") {
      out.portraitBody = argv[++i];
      if (!/^(?:female|male)(?:\/[a-z0-9_-]+){1,5}$/.test(out.portraitBody ?? "")) {
        throw new Error("--portrait-body needs an outfit model stem");
      }
    }
    else if (a === "--drifter-collection-explosion") out.drifterCollectionExplosion = true;
    else if (a === "--observatory-environment") out.observatoryEnvironment = true;
    else if (a === "--observatory-vortex") out.observatoryVortex = true;
    else if (a === "--effect") out.effects.push(argv[++i]);
    else if (a === "--missile") out.missiles.push(Number(argv[++i]));
    else if (a === "--system-celestials") out.systemCelestials.push(Number(argv[++i]));
    else throw new Error(`unknown argument ${a}`);
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const client = resolveClient(args.client);
  const build = clientBuild(client);
  const outRoot = path.resolve(args.out ?? path.join(REPO, "_local", "client-assets", build));
  const rf = openResFiles(client);
  fs.mkdirSync(outRoot, { recursive: true });
  console.log(`client ${client} (build ${build}) -> ${outRoot}`);
  const config = { client: path.resolve(client), sde: args.sde ? path.resolve(args.sde) : null, build };
  const configFile = path.join(outRoot, "config.json");
  const old = fs.existsSync(configFile) ? JSON.parse(fs.readFileSync(configFile, "utf8")) : {};
  writeExtracted(configFile, JSON.stringify({ ...old, ...Object.fromEntries(Object.entries(config).filter(([, v]) => v !== null)) }, null, 2));

  // The saved folder can be another machine's: a cache extracted on Windows is also served from a container.
  const localFlight = process.env.EVE_LOCAL_FLIGHT === "1";
  // The build cache may name the graphics export with a sibling map export.
  // The world-wide default is only a fallback for a build without that pair.
  const cachedSde = old.sde && fs.existsSync(old.sde) ? old.sde : null;
  const sde = args.sde ?? cachedSde ?? (localFlight ? process.env.EVE_LOCAL_SDE_DIR : process.env.EVEJS_SDE_DIR) ?? null;
  if (args.shipBannerTextures) {
    const dir = path.join(outRoot, "shipBannerLayouts");
    fs.mkdirSync(dir, { recursive: true });
    const shader = loadSof(rf).data.generic.bannerShader;
    for (const res of ["res:/ui/texture/defaultalliance.dds", "res:/ui/texture/defaultcorporation.dds",
      ...shader.defaultTextures.map(texture => texture.resFilePath)]) {
      writeExtracted(path.join(dir, path.basename(res)), rf.read(res));
    }
    const parameters = Object.fromEntries(shader.defaultParameters.map(parameter => [parameter.name, parameter.value]));
    writeExtracted(path.join(dir, "effect.json"), JSON.stringify(parameters));
  }
  if (args.shipBannerLayout) {
    const { hull, faction } = args.shipBannerLayout;
    const file = path.join(outRoot, "shipBannerLayouts", `${hull}.${faction}.json`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeExtracted(file, JSON.stringify(shipBannerLayout(loadSof(rf), hull, faction)));
  }
  if (args.shipEmblems) {
    if (!sde) throw new Error("--ship-emblems needs the matching client export");
    const rows = buildShipEmblemLicenses(sde);
    writeExtracted(path.join(outRoot, "shipEmblemLicenses.json"), JSON.stringify({ shipEmblemBuild: 2, rows }));
  }
  if (args.firstPartySkins) {
    if (!sde) throw new Error("--first-party-skins needs the matching client export");
    const file = path.join(outRoot, "firstPartySkins",
      args.firstPartySkins === "licenses" ? "licenses.json" : `${args.firstPartySkins}.v2.json`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const rows = args.firstPartySkins === "licenses" ? buildFirstPartySkinLicenseTypes(sde, await loadSkinMarketIndex(client, rf)) :
      buildFirstPartySkins(sde, args.firstPartySkins === "all" ? null : args.firstPartySkins);
    writeExtracted(file, JSON.stringify(rows));
    console.log(`First-party SKINs for ${args.firstPartySkins}: ${rows.length}`);
  }
  if (args.sofDefaults && !sde) throw new Error("--sof-defaults needs the matching export (--sde or a configured export folder)");
  let stockDefaults = {};
  if (args.sofDefaults || args.typeGraphics || args.types.length || args.graphics.length) {
    const file = path.join(outRoot, GRAPHIC_SOF_DEFAULTS);
    if (sde && (args.sofDefaults || args.sde || !fs.existsSync(file))) {
      stockDefaults = buildGraphicSofDefaults(sde);
      const temporary = `${file}.${process.pid}.tmp`;
      writeExtracted(temporary, JSON.stringify(stockDefaults));
      fs.renameSync(temporary, file);
      writtenAssets.add(file);
    } else if (fs.existsSync(file)) stockDefaults = JSON.parse(fs.readFileSync(file, "utf8"));
  }

  let typeGraphics = null;
  const tgFile = path.join(outRoot, "typeGraphics.json");
  if (args.typeGraphics) {
    if (!args.sde) throw new Error("--type-graphics needs --sde <SDE jsonl folder>");
    typeGraphics = await buildTypeGraphics(args.sde, rf);
    writeExtracted(tgFile, JSON.stringify(typeGraphics));
    const all = Object.values(typeGraphics);
    console.log(`typeGraphics.json: ${all.length} types, ${all.filter((t) => t.gr2).length} with a SOF hull model, ${all.filter((t) => t.hull && !t.gr2).length} hulls without one found`);
    const scenes = await buildSystemScenes(args.sde);
    writeExtracted(path.join(outRoot, "systemScenes.json"), JSON.stringify(scenes));
    console.log(`systemScenes.json: ${Object.keys(scenes).length} systems`);
    const br = extractBrackets(rf, outRoot);
    console.log(`brackets.json: ${Object.keys(br.brackets).length} brackets, ${Object.keys(br.byType).length} by type, ${Object.keys(br.byGroup).length} by group`);
    const names = await buildTypeNames(mapSdeDir(args.sde, ["types.jsonl", "groups.jsonl", "mapSolarSystems.jsonl"]));
    writeExtracted(path.join(outRoot, "typeNames.json"), JSON.stringify(names));
    console.log(`typeNames.json: ${Object.keys(names.types).length} types, ${Object.keys(names.groups).length} groups`);
  } else if (fs.existsSync(tgFile)) typeGraphics = JSON.parse(fs.readFileSync(tgFile, "utf8"));

  if (args.asteroidRules) {
    const groups = groupGraphics(rf, client, outRoot);
    const typeGraphicIDs = Object.fromEntries(Object.entries(typeGraphics ?? {}).map(([id, row]) => [id, row.graphicID]));
    const destination = path.join(outRoot, "asteroidRules.json");
    const temporary = `${destination}.${process.pid}.tmp`;
    writeExtracted(temporary, JSON.stringify({ groups, typeGraphicIDs }));
    fs.renameSync(temporary, destination);
    writtenAssets.add(destination);
  }

  const specs = [...args.hulls];
  const meshMissing = (gr2) => {
    const stem = path.join(outRoot, ...gr2.slice("res:/".length, -".gr2".length).split("/"));
    const glb = stem + ".glb";
    return !fs.existsSync(stem + ".json") || !fs.existsSync(glb) || glbBuildOf(fs.readFileSync(glb)) < GLB_BUILD;
  };
  const resolvedGeometry = new Map();
  for (const typeID of args.types) {
    const tg = typeGraphics?.[typeID];
    if (!tg?.gr2 && !tg?.hull) throw new Error(`--type ${typeID}: no SOF hull model known (run --type-graphics with --sde first)`);
    const gr2 = tg.gr2 ?? indexedHullGeometry(rf, loadSof(rf).hulls.get(tg.hull.toLowerCase()));
    if (!tg.gr2) resolvedGeometry.set(typeID, gr2);
    if (!gr2) continue;
    if (meshMissing(gr2)) specs.push(gr2);
    const materialSet = stockDefaults[tg.graphicID];
    const faction = materialSet?.sofFactionName || tg.faction;
    const sofFile = await extractSof(rf, gr2, tg.hull, faction, outRoot, tg.race, { materialSet });
    // (an animated hull - 221 ship gr2s: NormalLoop, the warp and siege states - its skeleton beside its model, which
    // the type answer names where it exists)
    const skeleton = await extractHullSkeleton(rf, gr2, outRoot);
    console.log(`type ${typeID}: ${tg.hull} as ${faction}${sofFile ? " -> " + path.relative(outRoot, sofFile) : " (no SOF hull)"}${skeleton ? ", skeleton" : ""}`);
  }
  if (args.typeSkins.length) {
    if (!sde) throw new Error("--type-skin needs the matching client export (--sde or a configured export folder)");
    const materialSets = loadGraphicMaterialSets(sde);
    const sof = loadSof(rf);
    for (const { typeID, materialSetID, combination } of args.typeSkins) {
      const g = typeGraphics?.[typeID];
      const materialSet = materialSets.get(materialSetID);
      const hull = g?.hull ? sof.hulls.get(g.hull.toLowerCase()) : null;
      const modular = combination && hull ? modularHullParts(
        [...combination].map((variant, slot) => `${g.hull}_s${slot + 1}v${variant}`).join(";"), sof) : null;
      const gr2 = combination ? modular?.geometry : hull && (g.gr2 ?? indexedHullGeometry(rf, hull));
      let descriptor = { sofBuild: SOF_BUILD, gr2: null };
      if (materialSet && gr2 && rf.has(gr2)) {
        const faction = materialSet.sofFactionName || g.faction;
        const file = await extractSof(rf, gr2, g.hull, faction, outRoot, g.race,
          { typeID, materialSet, modularParts: modular?.parts });
        if (file) {
          if (meshMissing(gr2) && !specs.includes(gr2)) specs.push(gr2);
          descriptor = { sofBuild: SOF_BUILD, ...g, typeID, gr2, faction, skinMaterialSetID: materialSetID };
        }
      }
      const suffix = combination ? `.${combination}` : "";
      const file = path.join(outRoot, "typeSkins", `${typeID}.${materialSetID}${suffix}.json`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      writeExtracted(file, JSON.stringify(descriptor));
    }
  }
  // --graphic: a SOF graphic that is no type's (a station hangar: hangarRegistry's hangarModelGraphicID), its hull and
  // faction from the SDE's graphics, its model found by the hull's name in the client's index; graphics/<id>.json.
  if (args.graphics.length) {
    const sdeDir = sde;
    if (!sdeDir) throw new Error("--graphic needs the SDE (--sde, or a config.json that names it)");
    const wanted = new Set(args.graphics);
    const found = new Map();
    for (const line of fs.readFileSync(graphicsFile(sdeDir), "utf8").split(/\r?\n/)) {
      if (!line.trim()) continue;
      const g = JSON.parse(line);
      if (wanted.has(g._key)) found.set(g._key, g);
    }
    for (const graphicID of args.graphics) {
      const g = found.get(graphicID);
      const file = path.join(outRoot, "graphics", `${graphicID}.json`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      // A scene graphic (a hangar's: hangarRegistry's sceneGraphicID): its EveSpaceScene's environment cube maps, sun
      // and ambient, as the hangar is lit by them.
      const sceneFile = g?.graphicFile?.replace(/\\/g, "/").toLowerCase();
      if (sceneFile && /(?:_scene|\/hangar\/modular\/scene\/[^/]+)\.(red|black)$/.test(sceneFile)) {
        const black = sceneFile.replace(/\.red$/, ".black");
        const s = readBlack(rf.read(black), black);
        const copy = (res) => res && rf.has(res) ? copyRes(rf, res, outRoot) : null;
        writeExtracted(file, JSON.stringify({ graphicID, scene: {
          reflection: copy(s.envMapResPath), envMap1: copy(s.envMap1ResPath), blur: copy(s.envMap2ResPath),
          sunDiffuseColor: s.sunDiffuseColor ?? null, sunDirection: s.sunDirection ?? null, ambientColor: s.ambientColor ?? null,
          // the post-process effects drawn so far: the dynamic exposure's values the scene sets (the rest are defaults)
          postprocess: { dynamicExposure: s.postprocess?.dynamicExposure ? Object.fromEntries(Object.entries(s.postprocess.dynamicExposure).filter(([k, v]) => k !== "type" && typeof v === "number")) : null },
        } }));
        console.log(`graphic ${graphicID}: scene ${g.graphicFile}`);
        continue;
      }
      if (!g?.sofHullName) throw new Error(`--graphic ${graphicID}: not a SOF hull or scene graphic`);
      const hull = g.sofHullName.toLowerCase();
      const sof = loadSof(rf);
      const authoredGeometry = sof.hulls.get(hull)?.geometryResFilePath;
      let gr2 = typeof authoredGeometry === "string" ? authoredGeometry.replace(/\\/g, "/").toLowerCase() : null;
      if (!gr2 || !rf.has(gr2)) {
        gr2 = null;
        for (const [key] of rf.entries) if (key.endsWith(`/${hull}.gr2`) && key.startsWith("res:/dx9/model/")) { gr2 = key; break; }
      }
      if (!gr2) throw new Error(`--graphic ${graphicID}: no model ${hull}.gr2 in the client`);
      if (meshMissing(gr2)) specs.push(gr2);
      const materialSet = stockDefaults[graphicID];
      const faction = (materialSet?.sofFactionName || g.sofFactionName) ?? null;
      await extractSof(rf, gr2, g.sofHullName, faction, outRoot, g.sofRaceName ?? null, { materialSet });
      const layout = hangarLayout(sof, g);
      // (a station hangar's own animated bones: ah1's transports, ch1's elevators, chjita's fans and doors)
      const skeleton = await extractHullSkeleton(rf, gr2, outRoot);
      writeExtracted(file, JSON.stringify({ graphicID, hull: g.sofHullName, faction, race: g.sofRaceName ?? null, gr2,
        ...(layout && { hangarLayout: layout }), ...(skeleton && { skeleton }),
        ...(materialSet && { sofMaterialSetID: materialSet._key }) }));
      console.log(`graphic ${graphicID}: ${g.sofHullName} as ${faction ?? "none"}`);
    }
  }
  // --dna <hull:faction:race>: a SOF DNA that is no graphic's (a structure's animation state object -
  // graphicIDs.animationStateObjects, BuildFromDNA), its hull's model found as --graphic finds it; dna/<hull.faction.race>.json.
  for (const dna of args.dnas) {
    const [hullName, factionName = null, raceName = null] = dna.split(":");
    const hull = String(hullName || "").toLowerCase();
    const sof = loadSof(rf);
    const modular = hull.includes(";") ? modularHullParts(hull, sof) : null;
    if (!modular && !/^[a-z0-9_]+$/.test(hull)) throw new Error(`--dna ${dna}: not a hull name`);
    // the hull's own geometry (EveSOFDataHull.geometryResFilePath), else a model of the hull's name
    const sofHull = sof.hulls.get(modular?.base ?? hull) ?? null;
    if (!sofHull) throw new Error(`--dna ${dna}: no SOF hull ${hull}`);
    let gr2 = String(modular?.geometry ?? sofHull.geometryResFilePath ?? "").replace(/\\/g, "/").toLowerCase() || null;
    if (gr2 && !rf.has(gr2)) gr2 = null;
    if (!gr2) for (const [key] of rf.entries) if (key.endsWith(`/${hull}.gr2`) && key.startsWith("res:/dx9/model/")) { gr2 = key; break; }
    if (!gr2) throw new Error(`--dna ${dna}: the hull has no geometry (${String(sofHull.geometryResFilePath ?? "none")})`);
    if (meshMissing(gr2)) specs.push(gr2);
    await extractSof(rf, gr2, modular?.base ?? hullName, factionName, outRoot, raceName, { modularParts: modular?.parts });
    const skeleton = await extractHullSkeleton(rf, gr2, outRoot);
    const file = path.join(outRoot, "dna", `${dna.toLowerCase().replace(/:/g, ".")}.json`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeExtracted(file, JSON.stringify({ dna, hull: hullName, faction: factionName, race: raceName, gr2, ...(skeleton ? { skeleton } : {}) }));
    console.log(`dna ${dna}: ${gr2}`);
  }
  const done = [];
  for (const spec of specs) {
    const res = hullPath(rf, spec);
    const r = await extractHull(rf, res, outRoot);
    console.log(`${res}: ${r.lods} LODs, ${r.textures} texture roles -> ${path.relative(outRoot, r.glb)}`);
    done.push(r.res);
  }
  if (done.length) addToManifest(outRoot, build, client, done);
  for (const [id, gr2] of resolvedGeometry) {
    const file = path.join(outRoot, "typeGeometry", `${id}.json`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeExtracted(file, JSON.stringify({ gr2 }));
  }
  for (const c of args.celestials) console.log(`${c} -> ${path.relative(outRoot, extractCelestial(rf, c, outRoot))}`);
  for (const t of args.turrets) console.log(`${t} -> ${path.relative(outRoot, await extractTurret(rf, t, outRoot))}`);
  for (const gr2 of args.skeletons) console.log(`${gr2}: ${(await extractHullSkeleton(rf, gr2, outRoot)) ?? "no skeleton (one bone or no animations)"}`);
  for (const scene of args.scenes) console.log(`${scene}: ${Object.keys(await extractScene(rf, scene, outRoot)).join(", ")}`);
  for (const id of args.wormholeNebulas) {
    if (!sde) throw new Error("--wormhole-nebula needs matching graphic records");
    console.log(`wormhole nebula ${id}: ${extractWormholeNebula(rf, sde, id, outRoot)}`);
  }
  if (args.wormholeTransit) await extractWormholeTransit(rf, outRoot);
  if (args.warpTunnel) await extractWarpTunnel(rf, outRoot, sde);
  // gfxTurrets.json: an NPC hull's or a sentry's turret module type, by its type (the SDE's gfxTurretID)
  if (args.gfxTurrets) {
    if (!sde) throw new Error("--gfx-turrets needs the SDE (--sde, or a config.json that names it)");
    const map = await buildGfxTurrets(sde);
    writeExtracted(path.join(outRoot, "gfxTurrets.json"), JSON.stringify(map));
    console.log(`gfxTurrets.json: ${Object.keys(map).length} types`);
  }
  // ammoColors.json: the beam colour a charge gives its turret's firing effect, by the charge's typeID
  for (const id of args.effects) {
    if (!sde) throw new Error("--effect needs the SDE (--sde, or a config.json that names it)");
    console.log(`effect ${id} -> ${path.relative(outRoot, await extractEffectGraphic(rf, sde, id, outRoot))}`);
  }
  // starmap.json: the star map's textures (mapView.py: the star particles' TexMap, mapFilterConst's
  // PARTICLE_SPRITE_TEXTURE; mapViewUtil.CreateLineSet's line textures), copied
  // fittingScene.json: the fitting window's ship scene (shipSceneContainer.PrepareSpaceScene's
  // res:/dx9/scene/fitting/fitting.red): its background cube, reflection cubes, sun and ambient
  if (args.fittingScene) {
    const res = "res:/dx9/scene/fitting/fitting.black";
    const s = readBlack(rf.read(res), res);
    const hologramResource = "res:/dx9/model/ui/isiseffect.black";
    const hologram = rf.has(hologramResource) ? readBlack(rf.read(hologramResource), hologramResource) : null;
    const hologramParams = new Map(hologram?.parameters?.map(({ name, value }) => [name, value]));
    const gridResource = "res:/dx9/model/ui/scangrid.black";
    const grid = rf.has(gridResource) ? readBlack(rf.read(gridResource), gridResource) : null;
    const plane = grid?.children?.[0]?.children?.[0];
    const gridEffect = plane?.mesh?.additiveAreas?.[0]?.effect;
    const gridParams = new Map(gridEffect?.parameters?.map(({ name, value }) => [name, value]));
    const gridMaps = new Map(gridEffect?.resources?.map(({ name, resourcePath }) => [name, resourcePath]));
    const gridTexture = gridMaps.get("DiffuseMap1"), gridMask = gridMaps.get("MaskMap");
    const nebula = (s.backgroundEffect?.resources ?? []).find((r) => r.name === "NebulaMap")?.resourcePath ?? null;
    const scene = {
      nebula: nebula && rf.has(nebula.toLowerCase()) ? copyRes(rf, nebula, outRoot) : null,
      reflection: s.envMapResPath ? copyRes(rf, s.envMapResPath, outRoot) : null,
      blur: s.envMap2ResPath ? copyRes(rf, s.envMap2ResPath, outRoot) : null,
      sunDiffuseColor: s.sunDiffuseColor ?? null, sunDirection: s.sunDirection ?? null, ambientColor: s.ambientColor ?? null,
      background: Object.fromEntries(s.backgroundEffect?.constParameters?.items ?? []),
      simulationHologram: hologram ? {
        baseColor: hologramParams.get("BaseColor"),
        fresnel: hologramParams.get("FresnelFactors"),
      } : null,
      simulationGrid: plane && gridTexture && gridMask ? {
        texture: copyRes(rf, gridTexture, outRoot),
        mask: copyRes(rf, gridMask, outRoot),
        planeScale: plane.scaling,
        planeRotation: plane.rotation,
        color: gridParams.get("DiffuseColor"),
        transform: gridParams.get("TextureTransform1"),
        fresnel: gridParams.get("FresnelFactors"),
      } : null,
    };
    writeExtracted(path.join(outRoot, "fittingScene.json"), JSON.stringify(scene));
    console.log(`fittingScene.json: ${Object.keys(scene).filter((k) => scene[k]).join(", ")}`);
  }
  if (args.drifterCollectionExplosion) await extractDrifterCollectionExplosion(rf, outRoot);
  if (args.observatoryEnvironment) extractObservatoryEnvironment(rf, client, outRoot);
  if (args.observatoryVortex) extractObservatoryVortex(rf, outRoot);
  if (args.shipInfo) {
    if (!sde) throw new Error("--ship-info needs the SDE");
    const graphic = (id) => sdeGraphic(sde, id)?.graphicFile;
    const res = graphic(26811)?.toLowerCase().replace(/\.red$/, ".black");
    if (!res) throw new Error("No Ship Info scene in the SDE");
    const scene = readBlack(rf.read(res), res);
    const reflections = scene.envMapResPath ? copyRes(rf, scene.envMapResPath, outRoot) : null;
    const background = readEffectFile(rf, "res:/dx9/scene/showinfo/showinfo_logo_background_01a.red");
    const lightRig = readEffectFile(rf, graphic(27949));
    if (!background?.root || !lightRig?.root) throw new Error("Ship Info effect data is missing");
    // set_faction_background repositions the first container after each controller transition.
    for (const effect of Object.values(background.childEffects)) {
      if (effect?.objects?.[0]?.srt) effect.objects[0].srt.translation = [28000, -12000, -99000];
    }
    for (const effect of [background, lightRig]) await copyChildGraphAssets(rf, [effect.root, ...Object.values(effect.childEffects)], outRoot);
    writeExtracted(path.join(outRoot, "shipInfoScene.json"), JSON.stringify({ reflections,
      sunDiffuseColor: scene.sunDiffuseColor, sunDirection: scene.sunDirection, ambientColor: scene.ambientColor,
      background, lightRig }));
    console.log(`shipInfoScene.json: ${Object.keys(background.childEffects).length} faction effects and light rig`);
  }
  if (args.portraitOutfit) await extractPortraitOutfit(rf, args.portraitOutfit, outRoot);
  if (args.portraitPreviewLighting) {
    const source = "res:/graphics/interior/charactercreation/preview.black";
    const preview = readBlack(rf.read(source), source);
    const lights = (preview.lights ?? []).filter(light => light.type === "Tr2InteriorLightSource")
      .map(({ name, position, color = [1, 1, 1], radius, coneDirection, coneAlphaInner, coneAlphaOuter }) => ({
        name, position, color: color.slice(0, 3), radius, direction: coneDirection, inner: coneAlphaInner, outer: coneAlphaOuter,
      }));
    if (!lights.some(light => light.name === "FrontMain")) throw new Error(`${source}: missing FrontMain light`);
    writeExtracted(path.join(outRoot, "portraitPreviewLights.json"), JSON.stringify({ lights }));
  }
  for (const [part, gender] of [["hands", args.portraitHands], ["feet", args.portraitFeet]]) {
    if (!gender) continue;
    await extractPortraitMesh(rf, `res:/graphics/character/${gender}/paperdoll/${part}/${part}_nude/${part}_nude.gr2`,
      path.join(outRoot, "portrait-outfit", gender, part + ".glb"), part);
  }
  if (args.portraitBody) {
    if (!args.portraitMorph && !args.portraitMorphCatalog) throw new Error("--portrait-body needs a morph or catalog");
    const stem = path.join(outRoot, "portrait-outfit", args.portraitBody);
    const model = readGlbDocument(fs.readFileSync(stem + ".glb"));
    const source = model.nodes?.[0]?.extras?.source;
    const gender = args.portraitBody.split("/")[0];
    if (typeof source !== "string" || !source.toLowerCase().startsWith(`res:/graphics/character/${gender}/paperdoll/`) ||
      !source.toLowerCase().endsWith(".gr2") || !rf.has(source)) throw new Error("Unknown portrait model source");
    if (args.portraitMorphCatalog) await extractPortraitMorphCatalog(rf, source, stem + ".morphs.json");
    else await extractPortraitMorph(rf, source, args.portraitMorph, path.join(stem, "morphs", args.portraitMorph + ".json"));
  }
  if (args.portraitHead) {
    if (args.portraitBrows) {
      if (args.portraitBloodline === undefined) throw new Error("--portrait-brows needs --portrait-bloodline");
      await extractPortraitBrows(rf, args.portraitHead, args.portraitBloodline, outRoot, args.portraitMorph);
    } else if (args.portraitPose) await extractPortraitPose(rf, args.portraitHead, outRoot, args.portraitPoseNode);
    else if (args.portraitHair) await extractPortraitHair(rf, args.portraitHead, args.portraitHair, outRoot, args.portraitMorph);
    else if (args.portraitMorphCatalog) await extractPortraitMorphCatalog(rf,
      `res:/graphics/character/${args.portraitHead}/paperdoll/head/head_generic/head_generic.gr2`,
      path.join(outRoot, "portrait-head", args.portraitHead + ".morphs.json"));
    else if (args.portraitMorph) await extractPortraitMorph(rf,
      `res:/graphics/character/${args.portraitHead}/paperdoll/head/head_generic/head_generic.gr2`, args.portraitMorph,
      path.join(outRoot, "portrait-head", args.portraitHead, "morphs", args.portraitMorph + ".json"));
    else if (args.portraitEyes) extractPortraitMakeup(rf, args.portraitHead, "eyes", args.portraitEyes, outRoot);
    else if (args.portraitHeadTattoo) extractPortraitHeadTattoo(rf, args.portraitHead, args.portraitHeadTattoo, outRoot);
    else if (args.portraitHeadScar) extractPortraitHeadScar(rf, args.portraitHead, args.portraitHeadScar, outRoot);
    else if (args.portraitArmTattoo) extractPortraitArmTattoo(rf, args.portraitHead, args.portraitArmTattoo, outRoot);
    else if (args.portraitArmTattooPose) await extractPortraitArmTattooPose(rf, args.portraitHead, outRoot);
    else if (args.portraitComplexion) extractPortraitComplexion(rf, args.portraitHead, args.portraitComplexion, outRoot);
    else if (args.portraitMakeup) {
      const [category, ...style] = args.portraitMakeup.split("/");
      extractPortraitMakeup(rf, args.portraitHead, category, style.join("/"), outRoot);
    }
    else if (args.portraitBloodline !== undefined) extractPortraitArchetype(rf, args.portraitHead, args.portraitBloodline, outRoot);
    else await extractPortraitHead(rf, args.portraitHead, outRoot);
  }
  if (args.starMap) {
    const textures = {};
    for (const [name, res] of Object.entries({ star: "res:/Texture/Particle/mapStarNew5.dds", heat: "res:/Texture/Particle/mapStarNewHeat.dds", iconAtlas: "res:/Texture/Particle/MapStaticDataCircles_01h.dds",
      line: "res:/UI/Texture/classes/LineSet/lineSegment.dds", lineOverlay: "res:/UI/Texture/classes/MapView/lineSegmentConstellation.dds",
      route: "res:/Texture/Global/lineSolid.dds", routeOverlay: "res:/UI/Texture/Planet/link.dds",
      tube: "res:/Texture/Particle/disk.dds", extra: "res:/Texture/Particle/circleScalingOpacity25.dds",
      convoys: "res:/Texture/Particle/mapStatData_Circle_vanguard_nemesis.dds" })) {
      textures[name] = rf.has(res) ? copyRes(rf, res, outRoot) : null;
    }
    // the abstract layout's positions (evemap/map2d/overriddenCoordinates.py: the packaged
    // bin:/packages/evemap/overriddenCoordinates.json, each system's 2D 'pos' in metres), as {systemID: [x, z]}
    let abstract = null;
    const coords = path.join(client, "tq", "bin64", "packages", "evemap", "overriddenCoordinates.json");
    if (fs.existsSync(coords)) {
      const raw = JSON.parse(fs.readFileSync(coords, "utf8"));
      const out = {};
      for (const [id, v] of Object.entries(raw)) if (Array.isArray(v?.pos)) out[id] = [v.pos[0], v.pos[1]];
      writeExtracted(path.join(outRoot, "starmap-abstract.json"), JSON.stringify(out));
      abstract = "/client-assets/starmap-abstract.json";
    }
    writeExtracted(path.join(outRoot, "starmap.json"), JSON.stringify({ starMapBuild: 6, textures, abstract }));
    console.log("starmap.json");
  }
  for (const guid of args.fx) {
    if (!sde) throw new Error("--fx needs the SDE (--sde, or a config.json that names it)");
    console.log(`${guid} -> ${path.relative(outRoot, await extractFxGraphic(rf, client, sde, guid, outRoot))}`);
  }
  // sofMaterials.json: every SOF material by name (the paint tool's preview swaps its paints' in, modify_dna)
  if (args.sofMaterials) {
    const map = allMaterials(loadSof(rf));
    writeExtracted(path.join(outRoot, "sofMaterials.json"), JSON.stringify(map));
    console.log(`sofMaterials.json: ${Object.keys(map).length} materials`);
  }
  if (args.dscanHologram) {
    const area = loadSof(rf).data.generic?.variants?.find((variant) => variant.name === "dscan_hologram")?.hullArea;
    if (!area || area.shader !== "fx/fx3dv5.fx") throw new Error("The client's dscan_hologram area is unavailable");
    const textures = Object.fromEntries(area.textures.map(({ name, resFilePath }) => [name, copyRes(rf, resFilePath, outRoot)]));
    const parameters = Object.fromEntries(area.parameters.map(({ name, value }) => [name, value]));
    writeExtracted(path.join(outRoot, "dscanHologram.json"), JSON.stringify({ textures, parameters }));
  }
  if (args.dscanCones) {
    const shapes = {};
    for (const [kind, name] of [["cone", "scancone"], ["half", "scanconehalfsphere"], ["sphere", "scanconesphere"]]) {
      const effect = readEffectFile(rf, `res:/dx9/model/ui/${name}.black`);
      if (!effect?.root || effect.root.k !== "container") throw new Error(`The client's ${name} effect is unavailable`);
      await copyChildGraphAssets(rf, [effect.root, ...Object.values(effect.childEffects)], outRoot);
      shapes[kind] = { root: effect.root, childEffects: effect.childEffects };
    }
    const lineTexture = copyRes(rf, "res:/dx9/texture/ui/lineplanarsmoothadditive.dds", outRoot);
    writeExtracted(path.join(outRoot, "dscanCones.json"), JSON.stringify({ lineTexture, shapes }));
  }
  if (args.ammoColors) {
    if (!sde) throw new Error("--ammo-colors needs the SDE (--sde, or a config.json that names it)");
    const map = ammoColors(rf, client, sde);
    writeExtracted(path.join(outRoot, "ammoColors.json"), JSON.stringify(map));
    console.log(`ammoColors.json: ${Object.keys(map).length} types`);
  }
  for (const typeID of args.missiles) {
    if (!sde) throw new Error("--missile needs the SDE (--sde, or a config.json that names it)");
    console.log(`missile ${typeID} -> ${path.relative(outRoot, await extractMissile(rf, client, sde, typeID, outRoot))}`);
  }
  for (const systemID of args.systemCelestials) {
    if (!sde) throw new Error("--system-celestials needs the SDE (--sde, or a config.json that names it)");
    const file = await extractSystemCelestials(rf, sde, systemID, outRoot);
    console.log(`system ${systemID} -> ${path.relative(outRoot, file)}`);
  }
  if (args.overview) {
    const configuredCode = clientCodePath() || (!localFlight && old.clientCode);
    const clientCode = configuredCode ? path.resolve(configuredCode) : undefined;
    const file = extractOverviewPresets(rf, client, outRoot, clientCode);
    if (clientCode && clientCode !== old.clientCode) {
      const saved = JSON.parse(fs.readFileSync(configFile, "utf8"));
      writeExtracted(configFile, JSON.stringify({ ...saved, clientCode }, null, 2));
    }
    console.log(`overview presets -> ${path.relative(outRoot, file)}`);
  }
  if (!done.length && !args.shipBannerTextures && !args.shipBannerLayout && !args.shipEmblems && !args.firstPartySkins && !args.typeGraphics && !args.sofDefaults && !args.overview && !args.scenes.length && !args.wormholeNebulas.length && !args.wormholeTransit && !args.warpTunnel && !args.types.length && !args.typeSkins.length && !args.graphics.length && !args.dnas.length && !args.skeletons.length && !args.celestials.length && !args.turrets.length && !args.missiles.length && !args.gfxTurrets && !args.ammoColors && !args.sofMaterials && !args.asteroidRules && !args.fx.length && !args.effects.length && !args.starMap && !args.fittingScene && !args.shipInfo && !args.portraitHead && !args.portraitBody && !args.portraitOutfit && !args.portraitPreviewLighting && !args.portraitHands && !args.portraitFeet && !args.drifterCollectionExplosion && !args.observatoryEnvironment && !args.observatoryVortex && !args.dscanHologram && !args.dscanCones && !args.systemCelestials.length) throw new Error("nothing to do: give --hull, --type, --type-skin, --scene or --type-graphics");
  await compression.prepareAssets(writtenAssets, (file, error) => console.warn(`Brotli ${path.relative(outRoot, file)}: ${error.message}`));
  if (!(localFlight ? process.env.EVE_LOCAL_DEFER_HULL_COLOR_ENCODING : process.env.EVEJS_DEFER_HULL_COLOR_ENCODING)) {
    await hullColorCompression.prepareHullColors(writtenAssets, path.dirname(outRoot),
      (file, error) => console.warn(`ETC1S ${path.relative(outRoot, file)}: ${error.message}`));
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === ENTRY) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
