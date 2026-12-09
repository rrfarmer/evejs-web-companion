import { readPaperDollYaml } from "./paperDollOutfit.mjs";
import { Matrix4, Quaternion, Vector3 } from "three";
import { readGranny } from "./granny.mjs";
import { readAnimations } from "./grannyAnim.mjs";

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

export async function readPortraitArmTattooPose(rf, gender) {
  const read = async path => (await readGranny(rf.read(path), path)).root;
  const [body, pose] = await Promise.all([
    read(`res:/graphics/character/${gender}/paperdoll/hands/hands_nude/hands_nude.gr2`),
    read(`res:/graphics/character/global/poses/${gender}tattoopose.gr2`),
  ]);
  const bones = body.Models.find(model => model.Skeleton?.Bones?.length)?.Skeleton.Bones;
  const { animations, unsupported } = readAnimations(pose);
  const tracks = animations[0]?.tracks;
  if (!bones || !tracks || Object.keys(unsupported).length) throw new Error("Unsupported sleeve tattoo pose");
  const inverseBind = bones.map(bone => new Matrix4().fromArray(bone.InverseWorldTransform));
  const world = [];
  const flip = new Matrix4().makeScale(1, 1, -1);
  return Object.fromEntries(bones.map((bone, index) => {
    const parent = bone.ParentIndex;
    const matrix = inverseBind[index].clone().invert();
    if (parent >= 0) matrix.premultiply(inverseBind[parent]);
    const track = tracks[bone.Name];
    if (track) {
      const position = new Vector3(), rotation = new Quaternion(), scale = new Vector3();
      matrix.decompose(position, rotation, scale);
      if (track.position) position.fromArray(track.position.values);
      if (track.orientation) rotation.fromArray(track.orientation.values).normalize();
      if (track.scaleShear) scale.set(1, 1, 1);
      matrix.compose(position, rotation, scale);
      if (track.scaleShear) {
        const [a, b, c, d, e, f, g, h, i] = track.scaleShear.values;
        matrix.multiply(new Matrix4().set(a, d, g, 0, b, e, h, 0, c, f, i, 0, 0, 0, 0, 1));
      }
    }
    if (parent >= 0) matrix.premultiply(world[parent]);
    world.push(matrix);
    return [bone.Name, matrix.clone().premultiply(flip).multiply(flip).toArray()];
  }));
}
