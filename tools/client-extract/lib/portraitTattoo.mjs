import { readPaperDollYaml } from "./paperDollOutfit.mjs";

export const headTattooName = /^(?:tattooface|tattooelab)[a-z0-9_]+$/;
export const armTattooName = /^arm(left|right)\/(sleeve(?:0[1-9]|1[0-5]))$/;

function readProjector(rf, path, body) {
  const decal = readPaperDollYaml(rf, path);
  const texture = decal?.texturePath?.toLowerCase();
  const mask = decal?.maskPath?.toLowerCase();
  const validTexture = body
    ? /^res:\/graphics\/character\/decals\/tattoos\/sleeve\/sleeve\d\d\/sleeve\d\d\.dds$/
    : /^res:\/graphics\/character\/decals\/tattoos\/face\/[a-z0-9_/-]+\.dds$/;
  const validMask = `res:/graphics/character/global/tattoomask/tattoomask${body ? "arms" : ""}.dds`;
  if (decal?.mode !== 1 || Boolean(decal.headEnabled) === body || Boolean(decal.bodyEnabled) !== body ||
      !validTexture.test(texture) || texture.includes("..") || (decal.maskPathEnabled && mask !== validMask)) {
    throw new Error("Unsupported tattoo projector");
  }
  const projection = {
    yawPitchRoll: [decal.yaw, decal.pitch, decal.roll, decal.mode],
    positionAndScale: [decal.posx, decal.posy, decal.posz, decal.scale],
    options: [decal.angleRotation, Number(decal.flipy) * 10 + Number(decal.flipx), decal.offsety, decal.offsetx],
    dimensions: [decal.radius, decal.height, Number(decal.maskPathEnabled)],
    aspectRatio: decal.aspectRatio,
    ...(body ? { bodyUV: [0, 0, 2, 1] } : { headUV: [-0.5, 0, 2, 2] }),
  };
  if (!Object.values(projection).flat().every(Number.isFinite) || decal.radius <= 0 || decal.height <= 0) {
    throw new Error("Invalid tattoo projector");
  }
  return { texture, mask: decal.maskPathEnabled ? mask : null, projection };
}

export function readPortraitHeadTattoo(rf, gender, style) {
  if (!["female", "male"].includes(gender) || !headTattooName.test(style)) throw new Error("Unknown head tattoo");
  const base = `res:/graphics/character/${gender}/paperdoll/tattoo/head`;
  const root = `${base}/${style}`;
  const type = readPaperDollYaml(rf, `${root}/types/${style}.type`);
  if (type?.[0]?.toLowerCase() !== `tattoo/head/${style}`) throw new Error("Unknown head tattoo resource");
  const projector = readProjector(rf, `${root}/projection.proj`, false);
  const palettes = Object.fromEntries(["default_a", "blue_a", "green_a", "red_a", "white_a"].map(key => {
    const { colors, specularColors } = readPaperDollYaml(rf, `${base}/colors/${key}.color`);
    return [key, { colors, specularColors }];
  }));
  return { ...projector, palettes };
}

export function readPortraitArmTattoo(rf, gender, key) {
  const match = armTattooName.exec(key);
  if (!["female", "male"].includes(gender) || !match) throw new Error("Unknown sleeve tattoo");
  const [, side, style] = match;
  const root = `res:/graphics/character/${gender}/paperdoll/tattoo/${key}`;
  const typeDir = side === "left" ? "types" : "type";
  const type = readPaperDollYaml(rf, `${root}/${typeDir}/${style}_${gender[0]}_${side}.type`);
  if (type?.[0]?.toLowerCase() !== `tattoo/${key}`) throw new Error("Unknown sleeve tattoo resource");
  return readProjector(rf, `${root}/${style}.proj`, true);
}
