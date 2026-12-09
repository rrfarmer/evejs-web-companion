import { readPaperDollYaml } from "./paperDollOutfit.mjs";

export const headTattooName = /^(?:tattooface|tattooelab)[a-z0-9_]+$/;

export function readPortraitHeadTattoo(rf, gender, style) {
  if (!["female", "male"].includes(gender) || !headTattooName.test(style)) throw new Error("Unknown head tattoo");
  const base = `res:/graphics/character/${gender}/paperdoll/tattoo/head`;
  const root = `${base}/${style}`;
  const type = readPaperDollYaml(rf, `${root}/types/${style}.type`);
  if (type?.[0]?.toLowerCase() !== `tattoo/head/${style}`) throw new Error("Unknown head tattoo resource");
  const decal = readPaperDollYaml(rf, `${root}/projection.proj`);
  const texture = decal?.texturePath?.toLowerCase();
  const mask = decal?.maskPath?.toLowerCase();
  if (decal?.mode !== 1 || !decal.headEnabled || decal.bodyEnabled ||
      !/^res:\/graphics\/character\/decals\/tattoos\/face\/[a-z0-9_/-]+\.dds$/.test(texture) || texture.includes("..") ||
      (decal.maskPathEnabled && mask !== "res:/graphics/character/global/tattoomask/tattoomask.dds")) {
    throw new Error("Unsupported head tattoo projector");
  }
  // These are the native SetDecal_t inputs and the head atlas transform from DoBake_t.
  const projection = {
    yawPitchRoll: [decal.yaw, decal.pitch, decal.roll, decal.mode],
    positionAndScale: [decal.posx, decal.posy, decal.posz, decal.scale],
    options: [decal.angleRotation, Number(decal.flipy) * 10 + Number(decal.flipx), decal.offsety, decal.offsetx],
    dimensions: [decal.radius, decal.height, Number(decal.maskPathEnabled)],
    aspectRatio: decal.aspectRatio,
    headUV: [-0.5, 0, 2, 2],
  };
  if (!Object.values(projection).flat().every(Number.isFinite) || decal.radius <= 0 || decal.height <= 0) {
    throw new Error("Invalid head tattoo projector");
  }
  const palettes = Object.fromEntries(["default_a", "blue_a", "green_a", "red_a", "white_a"].map(key => {
    const { colors, specularColors } = readPaperDollYaml(rf, `${base}/colors/${key}.color`);
    return [key, { colors, specularColors }];
  }));
  return { texture, mask: decal.maskPathEnabled ? mask : null, projection, palettes };
}
