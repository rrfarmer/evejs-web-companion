"use strict";

const { isPortraitApparelType, isPortraitPreviewHairType, isPortraitTuckMetadata } = require("./portraitApparel");
const { isPortraitEyeResource } = require("./portraitEyes");
const { isPortraitMakeupResource } = require("./portraitMakeupControls");
const { isPortraitAugmentationType } = require("./portraitAugmentations");
const { isPortraitSleeveType } = require("./portraitSleeveTattoos");
const { isPortraitHeadScarType } = require("./portraitHeadScars");

// ── The client's own pictures, from the install ───────────────────────────────
//
// The retail client draws much of its UI with textures of its own, named by
// res: paths (res:/UI/Texture/Classes/Skills/doNotHave.png, a skill group's
// icon in skills/skillConst.py ICON_BY_GROUPID). The install keeps each one in
// ResFiles under a hashed name, and tq/resfileindex.txt says which: the path,
// lowercased, then the file under ResFiles. PNG and JPEG textures are stored as they are.
//
// PNGs, JPEGs and the medal atlases' uncompressed BGRA32 DDS format can be read here.
// The index is the whole of what may be read, and nothing else under the install.

const fs = require("node:fs");
const path = require("node:path");
const { readResourceIndex } = require("./clientWords");
const { dds32Png } = require("./dds32Png");

const TEXTURE_PATH = /^res:\/ui\/texture\/[a-z0-9_./-]+\.(?:png|jpg)$/;
const MISSION_ART_PATH = /^res:\/ui\/netres\/mission_content\/[a-z0-9_]+\.(?:png|jpg)$/;
const PORTRAIT_BACKDROP = /^res:\/ui\/texture\/charactercreation\/(?:background|backdrops)\/[a-z0-9_-]+\.dds$/;
const PORTRAIT_LIGHT = /^res:\/graphics\/character\/global\/paperdollsettings\/light(?:settings|colors)\/[a-z]+\.black$/;
// The new HUD's own art (hud/common/hudConst: res:/UI/HUD/background.png, medallion_bg.png, capacitor_00.png, ...).
const HUD_PATH = /^res:\/ui\/hud\/[a-z0-9_]+\.png$/;
const UI_TTF_PATH = /^res:\/ui\/fonts\/(?:iconography|factions\/[a-z]+\/[a-z0-9_-]+)\.ttf$/;
// carbonui.fontconst.EVEFONTFAMILY: the client's UI typeface, EVE Sans Neue and its condensed and expanded cuts
const UI_FONT_PATH = /^res:\/ui\/fonts\/evesansneue-[a-z]+\.otf$/;
// Loopback UI video is limited to these installed files.
const UI_VIDEO_PATH = /^res:\/video\/(?:loading\/loading_(16|32|64)|dialogs\/starterspace\/exit_dialog_opening|hacking\/bgloop_alpha)\.webm$/;
// A graphic's pictures the client renders ahead (eveGraphicIDs iconFolder: res:/dx9/model/.../icons/<graphicID>_64.png),
// which evePhotosvc.GetRenderPath loads for a renderable type: a drone's, a ship's, a structure's. The blueprint and
// the copy of one have a finished picture of their own beside it (<graphicID>_64_BP.png, _64_BPC.png).
const RENDER_PATH = /^res:\/dx9\/model\/[a-z0-9_./-]+\/icons\/[0-9]+_(?:64|128|64_bpc?)\.png$/;
// inventorycommon.typeHelpers.GetHoloIconPath, used for the Ship Tree silhouettes.
const HOLO_PATH = /^res:\/dx9\/model\/[a-z0-9_./-]+\/icons\/[a-z0-9_-]+_isis\.png$/;
const PLANET_RESOURCE_RAMP = "res:/dx9/model/worldobject/planet/resource_colorramp.dds";
const PLANET_RESOURCE_PATTERN = "res:/dx9/texture/ui/resdistpattern1.dds";
const SHIP_PATTERN_MASK = /^res:\/texture\/projection\/[a-z0-9_-]+\.dds$/;

/**
 * The client's textures, read from `clientRoot` (the folder holding `tq` and
 * `ResFiles`), the index read once when first asked.
 *
 *   available()       whether there is a client to read at all
 *   fileFor(resPath)  the file under ResFiles that holds the texture, or null
 *   pngFor(resPath)   a supported DDS converted to PNG bytes, or null
 */
function createClientTextures({ clientRoot = null, readFile = fs.readFileSync } = {}) {
  let index = null;
  const converted = new Map();
  function fileFor(resPath) {
    if (!clientRoot) return null;
    const asked = String(resPath || "").toLowerCase();
    const skinTone = /^res:\/graphics\/character\/(female|male)\/paperdoll\/skintone\/basic\/[a-z]+_(dark|middark|default|midlight|light)\.color$/.test(asked);
    const complexion = /^res:\/graphics\/character\/(female|male)\/paperdoll\/skintype\/(?:aa|ak|an|ca|cc|cd|gg|gi|gjm|mb|ms|mv)\/(?:c(?:[1-9]|1[0-4])\.color|types\/skintype_[fm]_[a-z]+_(?:0[1-9]|1[0-4])\.type)$/.test(asked);
    const hairColor = /^res:\/graphics\/character\/(female|male)\/paperdoll\/hair\/colors\/\d{2}_(a|bc)\.color$/.test(asked);
    if (!(TEXTURE_PATH.test(asked) || MISSION_ART_PATH.test(asked) || PORTRAIT_BACKDROP.test(asked) || skinTone || complexion || hairColor ||
      PORTRAIT_LIGHT.test(asked) || isPortraitApparelType(asked) || isPortraitPreviewHairType(asked) || isPortraitEyeResource(asked) || isPortraitMakeupResource(asked) ||
        isPortraitAugmentationType(asked) || isPortraitSleeveType(asked) || isPortraitHeadScarType(asked) || isPortraitTuckMetadata(asked) ||
        HUD_PATH.test(asked) || RENDER_PATH.test(asked) || HOLO_PATH.test(asked) || UI_TTF_PATH.test(asked) ||
        UI_FONT_PATH.test(asked) || UI_VIDEO_PATH.test(asked) || SHIP_PATTERN_MASK.test(asked) || asked === PLANET_RESOURCE_PATTERN) ||
        asked.includes("..")) return null;
    if (index === null) index = readResourceIndex(readFile(path.join(clientRoot, "tq", "resfileindex.txt"), "utf8"));
    const relative = index.get(asked);
    return relative ? path.join(clientRoot, "ResFiles", relative) : null;
  }
  function pngFor(resPath) {
    const asked = String(resPath || "").toLowerCase();
    if (!clientRoot || !(/^res:\/ui\/(texture|inflight\/tactical)\/[a-z0-9_./-]+\.dds$/.test(asked) || asked === PLANET_RESOURCE_RAMP) || asked.includes("..")) return null;
    if (converted.has(asked)) return converted.get(asked);
    if (index === null) index = readResourceIndex(readFile(path.join(clientRoot, "tq", "resfileindex.txt"), "utf8"));
    const relative = index.get(asked);
    if (!relative) return null;
    let data;
    try { data = readFile(path.join(clientRoot, "ResFiles", relative)); }
    catch (error) { if (error.code === "ENOENT") return null; throw error; }
    const png = dds32Png(data);
    if (png !== null) converted.set(asked, png);
    return png;
  }
  return { available: () => Boolean(clientRoot), fileFor, pngFor };
}

// A missing pre-render is normal for e.g. ammunition. The browser draws those
// from the item icon and the two blueprint layers without requesting a PNG.
function blueprintRenders(staticData, textures, exists = fs.existsSync) {
  const result = { bp: [], bpc: [] };
  for (const { blueprintTypeID: id } of staticData.getAllIndustryBlueprints()) {
    for (const variant of ["bp", "bpc"]) {
      const found = staticData.getTypePictureResPaths(id, 64, variant).some(path => {
        const file = textures.fileFor(path);
        return file && exists(file);
      });
      if (found) result[variant].push(id);
    }
  }
  return result;
}

module.exports = { createClientTextures, blueprintRenders };
