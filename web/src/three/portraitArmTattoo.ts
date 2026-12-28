import { BufferAttribute, Matrix4, SkinnedMesh, Vector3, type Object3D, type Texture,
  type WebGLProgramParametersWithUniforms } from "three";
import type { PortraitMakeup } from "../app/api.ts";

interface ProjectorAsset {
  texture: string;
  mask: string;
  projection: {
    yawPitchRoll: [number, number, number, number];
    positionAndScale: [number, number, number, number];
    options: [number, number, number, number];
    dimensions: [number, number, number];
  };
}

interface Sleeve {
  texture: Texture;
  center: Vector3;
  axis: Vector3;
  radialUp: Vector3;
  radialForward: Vector3;
  heightScale: number;
  angleOffset: number;
  side: number;
  weight: number;
}

export interface PortraitArmTattoos {
  sleeves: Sleeve[];
  mask: Texture;
  pose: Map<string, Matrix4>;
}

export const portraitArmTattooPath = /^\/client-assets\/portrait-head\/(female|male)\/tattoo\/arm(?:left|right)\/sleeve(?:0[1-9]|1[0-5])\.json$/;

async function readJson<T>(url: string): Promise<T | null> {
  const response = await fetch(url);
  return response.ok ? await response.json() as T : null;
}

export async function loadPortraitArmTattoos(gender: "female" | "male", layers: readonly PortraitMakeup[],
  loadTexture: (url: string, color: boolean) => Promise<Texture | null>): Promise<PortraitArmTattoos | null> {
  const saved = layers.filter(layer => portraitArmTattooPath.exec(layer.asset)?.[1] === gender);
  if (!saved.length) return null;
  const [poseAsset, ...projectors] = await Promise.all([
    readJson<{ bones: Record<string, number[]> }>(`/client-assets/portrait-head/${gender}/tattoo/arm-pose.json`),
    ...saved.map(layer => readJson<ProjectorAsset>(layer.asset).catch(() => null)),
  ]);
  const maskPath = "/client-assets/graphics/character/global/tattoomask/tattoomaskarms.dds";
  if (!poseAsset?.bones || !projectors.some(asset => asset?.mask === maskPath)) return null;
  const [mask, sleeves] = await Promise.all([
    loadTexture(maskPath, false),
    Promise.all(projectors.map(async (asset, index): Promise<Sleeve | null> => {
      if (asset?.mask !== maskPath || !asset.projection) return null;
      const { yawPitchRoll: [yaw, pitch, roll, mode], positionAndScale: [x, y, z],
        options: [angle, flip, offsetY, offsetX], dimensions: [, height] } = asset.projection;
      if (mode !== 1 || ![yaw, pitch, roll, x, y, z, offsetX, height].every(Number.isFinite) ||
        height <= 0 || ![0, 10].includes(flip) || angle || offsetY || !x) return null;
      const texture = await loadTexture(asset.texture, true).catch(() => null);
      if (!texture) return null;
      const tilt = pitch + Math.PI / 2;
      const axis = new Vector3(Math.cos(yaw) * Math.cos(tilt), Math.sin(tilt), -Math.sin(yaw) * Math.cos(tilt));
      const radialForward = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
      const radialUp = new Vector3().crossVectors(radialForward, axis);
      return { texture, center: new Vector3(x, y, z), axis, radialForward, radialUp,
        heightScale: (flip === 10 ? -1 : 1) / height, angleOffset: 0.5 + offsetX + roll / (2 * Math.PI),
        side: Math.sign(x), weight: saved[index]!.weight };
    })),
  ]);
  const active = sleeves.filter(layer => layer !== null);
  if (!mask || !active.length) return null;
  const pose = new Map(Object.entries(poseAsset.bones).map(([name, matrix]) => [name, new Matrix4().fromArray(matrix)]));
  return { sleeves: active, mask, pose };
}

// Project on the client’s fixed tattoo pose after body sculpting, independently of idle animation.
export function applyPortraitArmTattooPose(model: Object3D, tattoo: PortraitArmTattoos): void {
  const vertex = new Vector3(), weighted = new Vector3(), point = new Vector3();
  model.traverse(node => {
    if (!(node instanceof SkinnedMesh)) return;
    const { geometry, skeleton } = node;
    if (geometry.hasAttribute("portraitArmTattooPosition")) return;
    const positions = geometry.getAttribute("position");
    const joints = geometry.getAttribute("skinIndex"), weights = geometry.getAttribute("skinWeight");
    const matrices = skeleton.bones.map((bone, index) => tattoo.pose.get(bone.name)?.clone()
      .multiply(skeleton.boneInverses[index]!) ?? new Matrix4());
    const values = new Float32Array(positions.count * 3);
    for (let index = 0; index < positions.count; index++) {
      vertex.fromBufferAttribute(positions, index);
      weighted.set(0, 0, 0);
      for (let influence = 0; influence < 4; influence++) {
        const weight = weights.getComponent(index, influence);
        if (weight) weighted.addScaledVector(point.copy(vertex).applyMatrix4(matrices[joints.getComponent(index, influence)]!), weight);
      }
      values.set([weighted.x, weighted.y, -weighted.z], index * 3);
    }
    geometry.setAttribute("portraitArmTattooPosition", new BufferAttribute(values, 3));
  });
}

export function bindPortraitArmTattoos(shader: WebGLProgramParametersWithUniforms, tattoo: PortraitArmTattoos | null,
  uv: "vUv" | "vMapUv", skinCoverage = "1.0"): void {
  if (!tattoo) return;
  shader.uniforms.portraitArmTattooMask = { value: tattoo.mask };
  shader.vertexShader = shader.vertexShader.replace("#include <common>", `
    #include <common>
    attribute vec3 portraitArmTattooPosition;
    varying vec3 vPortraitArmTattooPosition;
  `).replace("#include <begin_vertex>", `
    #include <begin_vertex>
    vPortraitArmTattooPosition = portraitArmTattooPosition;
  `);
  const names = tattoo.sleeves.map((layer, index) => {
    const name = `portraitArmTattoo${index}`;
    const uniforms = { Texture: layer.texture, Center: layer.center, Axis: layer.axis, Up: layer.radialUp,
      Forward: layer.radialForward, Height: layer.heightScale, Angle: layer.angleOffset, Side: layer.side, Weight: layer.weight };
    for (const [key, value] of Object.entries(uniforms)) shader.uniforms[name + key] = { value };
    return name;
  });
  shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>", `
    #include <map_pars_fragment>
    varying vec3 vPortraitArmTattooPosition;
    uniform sampler2D portraitArmTattooMask;
    ${names.map(name => `
      uniform sampler2D ${name}Texture;
      uniform vec3 ${name}Center, ${name}Axis, ${name}Up, ${name}Forward;
      uniform float ${name}Height, ${name}Angle, ${name}Side, ${name}Weight;
    `).join("")}
  `).replace("#include <color_fragment>", `
    // Invert the native body bake transform (0, 0, 2, 1) to sample the shared atlas mask.
    float sleeveSkin = (${skinCoverage}) * texture2D(portraitArmTattooMask, ${uv} * vec2(0.5, 1.0)).a;
    ${names.map(name => `{
      vec3 local = vPortraitArmTattooPosition - ${name}Center;
      float angle = atan(dot(local, ${name}Up), dot(local, ${name}Forward));
      vec2 texel = vec2(fract(${name}Angle + angle / 6.28318530718), 0.5 + dot(local, ${name}Axis) * ${name}Height);
      vec4 art = texture2D(${name}Texture, texel);
      float inside = step(0.0, texel.y) * step(texel.y, 1.0) * step(0.001, vPortraitArmTattooPosition.x * ${name}Side);
      diffuseColor.rgb = mix(diffuseColor.rgb, art.rgb, art.a * inside * sleeveSkin * ${name}Weight);
    }`).join("")}
    #include <color_fragment>
  `);
}
