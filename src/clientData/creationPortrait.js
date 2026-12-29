"use strict";

const fs = require("node:fs");
const { readBlack } = require("../../tools/client-extract/lib/black.mjs");
const { complexionCatalog, appearanceWithSkinTone, appearanceWithColorSelection } = require("./portraitSkinTones");
const { portraitHairChoices, appearanceWithModifier } = require("./portraitHair");
const { hairColorCatalog, hairColorLocation, appearanceWithHairColors, appearanceWithHairDarkness } = require("./portraitHairColors");
const { portraitEyeCatalog } = require("./portraitEyes");
const { portraitMakeupPresetCatalog } = require("./portraitMakeupControls");
const { portraitApparelChoices } = require("./portraitApparel");
const { portraitSnapshotBytes } = require("./portraitSnapshot");
const { portraitValue } = require("../gamePort/portraitUpdate");

// charactercreator.const. The neutral rig is also the first color choice.
const SETUPS = [10866, 10742, 10743, 10744, 10745, 10746, 10747];
const COLORS = [10866, 10748, 10749, 10750, 10751, 10752, 10753];
const APPAREL = ["topmiddle", "bottomouter", "feet"];

function lighting(graphics, fileFor) {
  const byID = new Map();
  for (const id of new Set([...SETUPS, ...COLORS])) {
    const source = graphics.get(id)?.graphicFile?.toLowerCase().replace(/\.red$/, ".black");
    const file = source && fileFor(source);
    if (!file) continue;
    let scene;
    try { scene = readBlack(fs.readFileSync(file), source); }
    catch { continue; }
    const name = graphics.get(id).graphicFile.split("/").pop().split(".")[0].replace(/([a-z])([A-Z])/g, "$1 $2");
    const lights = (scene.lights ?? []).filter(l => l.type === "Tr2InteriorLightSource").map(l => ({
      name: l.name, color: (l.color ?? [1, 1, 1]).slice(0, 3), position: l.position, direction: l.coneDirection,
      radius: l.radius, inner: l.coneAlphaInner, outer: l.coneAlphaOuter,
    }));
    if (lights.some(l => l.name === "FrontMain")) byID.set(id, { name, id, lights });
  }
  const available = ids => ids.map(id => byID.get(id)).filter(Boolean);
  return { lights: available(SETUPS), lightColors: available(COLORS).map(({ id, name, lights }) => ({
    id, name, colors: Object.fromEntries(lights.map(l => [l.name, l.color])),
  })) };
}

// Resources without a type requirement are available before the first character
// exists. Resolve IDs again at submit time, never accepting a path from the page.
function createPortraitCatalog({ table, graphics, fileFor, backdrop }) {
  let rigs;
  const byOrigin = new Map();
  async function read({ bloodlineID, raceID, genderID }) {
    const model = genderID === 0 ? "female" : "male";
    const [backdrops, colors, names, locations, resources] = await Promise.all([
      table("portraitResources"), table("paperDollColorLocations"), table("paperDollColorNames"),
      table("paperDollModifierLocations"), table("paperDollResources"),
    ]);
    const modifier = slot => Number(Object.keys(locations ?? {}).find(id => locations[id].modifierKey === slot));
    const skin = complexionCatalog(bloodlineID, model, raceID, resources, locations, fileFor);
    const eyes = portraitEyeCatalog(model, raceID, resources, locations, colors, names, fileFor);
    const brows = portraitMakeupPresetCatalog("eyebrows", model, raceID, resources, locations, colors, fileFor);
    const hairColors = hairColorCatalog(model, names, fileFor);
    const clothing = Object.fromEntries(APPAREL.map(slot => [slot,
      portraitApparelChoices(resources, model, raceID, slot, fileFor, new Set(), () => null)]));
    const backgrounds = Object.entries(backdrops ?? {}).flatMap(([key, row]) => {
      const resource = row.typeID == null && backdrop(row);
      const file = resource && fileFor(resource);
      return file && fs.existsSync(file) ? [{ id: Number(key), isDds: resource.endsWith(".dds") }] : [];
    });
    const options = {
      model, bloodlineID, backgrounds, ...catalog.lighting(), complexions: skin.styles, eyes: eyes.styles,
      brows: brows.styles, hair: portraitHairChoices(resources, model, raceID), hairColors, clothing,
    };
    const positions = { skin: skin.location, eyes: eyes.location, eyeColors: eyes.colorSlots, brows: brows.location,
      hair: modifier("hair"), hairColor: hairColorLocation(colors),
      apparel: Object.fromEntries(APPAREL.map(slot => [slot, { location: modifier(slot) }])) };
    if (![options.backgrounds, options.complexions, options.lights, options.lightColors, options.eyes,
      options.brows, hairColors.primary, hairColors.secondary, ...Object.values(clothing)].every(list => list.length) ||
      ![positions.skin, positions.eyes, positions.brows, positions.hair, positions.hairColor, ...positions.eyeColors,
        ...Object.values(positions.apparel).map(g => g.location)].every(id => Number.isSafeInteger(id) && id > 0)) {
      throw new Error("The local portrait resources are incomplete.");
    }
    return { options, positions };
  }
  function catalog(origin) {
    const key = [origin.raceID, origin.bloodlineID, origin.genderID].join("/");
    if (!byOrigin.has(key)) byOrigin.set(key, read(origin).catch(error => { byOrigin.delete(key); throw error; }));
    return byOrigin.get(key);
  }
  catalog.lighting = () => rigs ??= lighting(graphics(), fileFor);
  return catalog;
}

function portraitPoint(point) {
  return Array.isArray(point) && point.length === 3 && point.every(n => Number.isFinite(n) && Math.abs(n) <= 10);
}
function validPortraitFrame(frame) {
  if (!portraitPoint(frame?.position) || !portraitPoint(frame?.target)) return false;
  const distance = Math.hypot(...frame.position.map((n, i) => n - frame.target[i]));
  return distance >= 0.1 && distance <= 5;
}
// Only these three fields can travel from a lighting edit to the portrait dictionary.
function portraitLightSettings({ lights, lightColors }, settings) {
  const { lightID, lightColorID, lightIntensity } = settings ?? {};
  if (!lights.some(row => row.id === lightID) || !lightColors.some(row => row.id === lightColorID) ||
      !Number.isFinite(lightIntensity) || lightIntensity < 0 || lightIntensity > 1) return null;
  return { lightID, lightColorID, lightIntensity };
}

function creationPortrait({ options: o, positions: p }, shot) {
  if (!shot || shot.model !== o.model || shot.bloodlineID !== o.bloodlineID || !validPortraitFrame(shot.frame)) return null;
  const bytes = portraitSnapshotBytes(shot.jpeg);
  const match = (list, id) => list.find(row => row.id === id);
  const valid = (n, lo, hi) => Number.isFinite(n) && n >= lo && n <= hi;
  const eyes = match(o.eyes, shot.eyes);
  const { backgroundID, fieldOfView, hairDarkness } = shot;
  const lights = portraitLightSettings(o, shot);
  if (!bytes || !match(o.backgrounds, backgroundID) || !lights ||
    !valid(fieldOfView, 0.2, 1.5) || !valid(hairDarkness, 0, 1) ||
    !match(o.complexions, shot.skin) || !eyes || !match(eyes.palettes, shot.eyeColor) || !match(o.brows, shot.brows) ||
    (shot.hair !== 0 && !match(o.hair, shot.hair)) ||
    !match(o.hairColors.primary, shot.primary) || !match(o.hairColors.secondary, shot.secondary) ||
    APPAREL.some(slot => !match(o.clothing[slot], shot[slot]))) return null;

  let doll = appearanceWithHairDarkness(appearanceWithSkinTone(null, [], 0), hairDarkness);
  doll = appearanceWithModifier(doll, p.skin, shot.skin, 0);
  doll = appearanceWithModifier(doll, p.eyes, shot.eyes, 0);
  doll = appearanceWithColorSelection(doll, p.eyeColors, shot.eyeColor);
  doll = appearanceWithModifier(doll, p.brows, shot.brows, 0);
  doll = appearanceWithModifier(doll, p.hair, shot.hair);
  doll = appearanceWithHairColors(doll, p.hairColor, { primaryID: shot.primary, secondaryID: shot.secondary });
  for (const slot of APPAREL) doll = appearanceWithModifier(doll, p.apparel[slot].location, shot[slot]);
  if (!doll) return null;
  const portrait = portraitValue({ backgroundID, ...lights, cameraFieldOfView: fieldOfView }, shot.frame);
  return { doll: { ...doll, name: "utillib.KeyVal" }, portrait, bytes };
}

// A recovered create may refer to an existing character with the same name.
// Never overwrite its picture or replay the creation call after an upload failure.
async function publishCreationPortrait(outcome, bytes, call) {
  if (outcome.recovered || !Number.isSafeInteger(outcome.result) || outcome.result <= 0) return false;
  try {
    const reply = await call("photoUploadSvc", "Upload", [outcome.result, bytes.toJSON()]);
    return reply.result === true;
  } catch { return false; }
}

module.exports = { createPortraitCatalog, creationPortrait, portraitLightSettings, validPortraitFrame, publishCreationPortrait };
