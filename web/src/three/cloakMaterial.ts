import * as THREE from "three";
import { loadDds, loadDds3D } from "./ddsTexture.ts";
import type { SofOverlayFx } from "./hullOverlay.ts";
import { logDepth } from "./logDepth.ts";

// Cloak waves are anchored to the hull. The refraction pattern covers the
// viewport, with its horizontal scale corrected for the camera's aspect.
const vertexShader = `varying vec3 hull, normalWorld, eye;
varying vec4 screen;
void main() {
  hull = position * vec3(1., 1., -1.);
  vec4 world = modelMatrix * vec4(position, 1.);
  normalWorld = normalize(mat3(modelMatrix) * normal);
  eye = normalize(cameraPosition - world.xyz);
  gl_Position = projectionMatrix * viewMatrix * world;
  screen = vec4(gl_Position.xy, projectionMatrix[1][1] / projectionMatrix[0][0], gl_Position.w);
}`;

const fragmentShader = `varying vec3 hull, normalWorld, eye;
varying vec4 screen;
uniform vec4 clipData, hexFactors, distortionFactors;
uniform float clipRadius2Sq;
uniform sampler2D distortionMap;
#ifndef REFRACTION
uniform float time, radius;
uniform vec4 layerTransform, layerScroll, noiseFactors, fxColor, fresnelFactors;
uniform sampler2D layerMap;
uniform highp sampler3D noiseMap;
#endif
void main() {
  vec3 delta = hull - clipData.xyz;
  float distanceSq = dot(delta, delta);
  if (clipData.w <= 0. || distanceSq > clipData.w ||
      sign(clipRadius2Sq) * distanceSq > clipRadius2Sq) discard;
  vec2 uv = screen.xy / screen.w * vec2(.5, -.5) + .5;
  uv *= hexFactors.x * vec2(hexFactors.y * screen.z, 1.);
  vec2 pattern = texture2D(distortionMap, uv).rg * 2. - 1.;
  #ifdef REFRACTION
    // DistortionPass uses signed offsets, a zero background and +Y up.
    gl_FragColor = vec4(pattern * vec2(1., -1.) * distortionFactors.x, 1. / 256., distortionFactors.y);
  #else
    float noise = texture(noiseMap, hull / (radius * max(noiseFactors.y, .001))).r;
    vec2 wave = vec2(distanceSq / (radius * radius), hull.z / radius + noise * noiseFactors.z);
    wave = wave * layerTransform.xy + layerTransform.zw + time * layerScroll.xy + layerScroll.zw;
    vec2 jitter = vec2(.5, 0.) + pattern * hexFactors.z;
    float layer = texture2D(layerMap, wave + jitter).r;
    float grazing = 1. - min(1., abs(dot(eye, normalWorld) - fresnelFactors.z));
    float rim = pow(grazing, fresnelFactors.x) * fresnelFactors.y;
    gl_FragColor = vec4(fxColor.rgb * pow(layer, 4.) + .2 * rim * jitter.x, 1.);
  #endif
}`;

/** Only the pilot gets these two passes. Both use the same clip as the visible hull, inverted. */
export function cloakMaterial(fx: SofOverlayFx, radius: number, clipData: THREE.IUniform<THREE.Vector4>,
  clipRadius2Sq: THREE.IUniform<number>, time: THREE.IUniform<number>): THREE.ShaderMaterial {
  const distortion = fx.shader === "fxcloakdistortionv5";
  const param = (key: string, ...fallback: number[]) => ({ value: new THREE.Vector4().fromArray(fx.params[key] ?? fallback) });
  const mat = logDepth(new THREE.ShaderMaterial({
    name: fx.name ?? fx.shader,
    vertexShader, fragmentShader, defines: distortion ? { REFRACTION: 1 } : {},
    uniforms: {
      clipData, clipRadius2Sq, time, radius: { value: Math.max(.001, radius) },
      hexFactors: param("HexFactors", 100, .666, 1, 0), distortionFactors: param("DistortionFactors", 1, 1, 10000, 1),
      layerTransform: param("Layer1Transform", 1, 1, 0, 0), layerScroll: param("Layer1Scroll", 1, 1, 0, 0),
      noiseFactors: param("NoiseFactors", 0, 1, 0, 0), fxColor: param("FxColor", .6, .7, 1, 1),
      fresnelFactors: param("FresnelFactors", 1, 1, 0, 0),
      distortionMap: { value: null }, layerMap: { value: null }, noiseMap: { value: null },
    },
    transparent: true, depthWrite: false,
    blending: distortion ? THREE.NoBlending : THREE.CustomBlending,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation,
  }));
  mat.userData.distortion = distortion;
  // Keep the pass out of the frame until all its local maps are ready.
  const maps = [["DistortionMap", "distortionMap"], ["Layer1Map", "layerMap"], ["NoiseMap", "noiseMap"]] as const;
  const pending: Promise<void>[] = [];
  for (const [name, uniform] of maps) {
    const url = fx.textures[name];
    if (!url) continue;
    const texture = name === "NoiseMap" ? loadDds3D(url) : loadDds(url);
    pending.push(texture.then(t => { mat.uniforms[uniform]!.value = t; }));
  }
  if (pending.length) {
    mat.visible = false;
    void Promise.all(pending).then(() => { mat.visible = true; mat.uniformsNeedUpdate = true; }).catch(() => {});
  }
  return mat;
}
