import * as THREE from "three";
import { CLOUD_FOG, CLOUD_FOG_GLSL } from "./cloudOpacity.ts";
import type { SofChildMeshArea } from "./hullChildren.ts";
import { logDepth } from "./logDepth.ts";
import { SOFT_DEPTH } from "./softDepth.ts";

type TextureLoader = (url: string | null | undefined, anisotropy: number, clamp?: boolean) => Promise<THREE.Texture | null>;

/** Two scrolling layers on the ship's protective link. Its base colour is bound to the strength curve. */
export function linkMaterial(area: SofChildMeshArea, texture: TextureLoader): THREE.ShaderMaterial {
  const vector = (name: string, defaults = [0, 0, 0, 0]) => {
    const value = area.params[name];
    return new THREE.Vector4().fromArray(Array.isArray(value) && value.length === 4 ? value : defaults);
  };
  const transforms = [vector("Layer1Transform", [1, 1, 0, 0]), vector("Layer2Transform", [1, 1, 0, 0])];
  const scroll = [vector("Layer1Scroll"), vector("Layer2Scroll")];
  const uv1 = transforms[0]!.clone(), uv2 = transforms[1]!.clone();
  const uniforms = {
    ...CLOUD_FOG, softDepthSize: SOFT_DEPTH.softDepthSize,
    base: { value: vector("BaseColor", [1, 1, 1, 1]) },
    fresnel: { value: vector("FresnelFactors", [1, 1, 0, 0]) },
    shape: { value: vector("LinkScaleData", [0, 1, 1, 0]) },
    uv1Transform: { value: uv1 }, uv2Transform: { value: uv2 },
    layer1: { value: null as THREE.Texture | null }, layer2: { value: null as THREE.Texture | null },
    mask: { value: null as THREE.Texture | null },
  };
  void texture(area.textures.Layer1Map, 4).then(t => { uniforms.layer1.value = t; });
  void texture(area.textures.Layer2Map, 4).then(t => { uniforms.layer2.value = t; });
  void texture(area.textures.LayerMaskMap, 4, true).then(t => { uniforms.mask.value = t; });
  const material = logDepth(new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      uniform vec4 shape;
      varying vec2 tex;
      varying vec3 viewNormal, eye;
      void main() {
        tex = uv;
        float lengthMetres = 0.5 * length(modelMatrix[1].xyz);
        float t = clamp(position.y * 2.0, 0.0, 1.0);
        // Keep the wide end close to the ship even on a long link. Both endpoints are fixed.
        float reach = smoothstep(shape.w, shape.z, lengthMetres);
        float profile = pow(t, max(1.0, shape.y));
        vec3 p = vec3(position.x, 0.5 * mix(t, profile, reach), position.z);
        p.xz *= 1.0 + shape.x * (1.0 - t) * reach;
        vec4 view = modelViewMatrix * vec4(p, 1.0);
        eye = -view.xyz;
        viewNormal = normalMatrix * normal;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `
      uniform vec4 uv1Transform, uv2Transform, base, fresnel;
      uniform sampler2D layer1, layer2, mask;
      uniform vec2 softDepthSize;
      varying vec2 tex;
      varying vec3 viewNormal, eye;
      ${CLOUD_FOG_GLSL}
      void main() {
        vec3 a = texture2D(layer1, tex * uv1Transform.xy + uv1Transform.zw).rgb;
        vec3 b = texture2D(layer2, tex * uv2Transform.xy + uv2Transform.zw).rgb;
        vec3 m = texture2D(mask, tex).rgb;
        float facing = dot(normalize(eye), normalize(viewNormal));
        float rim = pow(1.0 - clamp(facing - fresnel.z, 0.0, 1.0), max(0.001, fresnel.x));
        float brightness = fresnel.y < 0.0 ? (1.0 - rim) * -fresnel.y : rim * fresnel.y;
        vec3 color = base.rgb * m * a * b * brightness * base.a;
        gl_FragColor = vec4(color * cloudFogTransmission(1.0 / gl_FragCoord.w), 0.0);
      }`,
    side: THREE.DoubleSide, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation,
  }));
  material.forceSinglePass = true;
  // Do the modulo before passing the simulation timestamp to a 32-bit shader.
  const shift = (v: THREE.Vector4, origin: THREE.Vector4, rate: THREE.Vector4, time: number) => {
    v.z = origin.z + (rate.x * time) % 1 + rate.z;
    v.w = origin.w + (rate.y * time) % 1 + rate.w;
  };
  material.userData.setLinkTime = (time: number) => {
    shift(uv1, transforms[0]!, scroll[0]!, time);
    shift(uv2, transforms[1]!, scroll[1]!, time);
  };
  return material;
}
