import type { WebGLProgramParametersWithUniforms } from "three";
import type { PortraitCroppedTexture } from "./portraitImplant.ts";
import { portraitMapSampler, type PortraitMapArray } from "./portraitMapArray.ts";

export interface PortraitTwist {
  twist: PortraitCroppedTexture;
  weight: number;
}

export interface PortraitSkinFinish extends PortraitTwist {
  specular: PortraitCroppedTexture;
}

export function bindPortraitTwist(shader: WebGLProgramParametersWithUniforms, layer: PortraitTwist, name: string,
  array?: PortraitMapArray): void {
  const twistSampler = portraitMapSampler(shader, name + "Twist", layer.twist.texture, array);
  shader.uniforms[name + "TwistRect"] = { value: layer.twist.rect };
  shader.uniforms[name + "Weight"] = { value: layer.weight };
  // The installed grayscale-alpha PNG becomes R8G8 in the native compositor.
  // In the browser the same luminance and alpha arrive in R and A.
  shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>", `
    #include <map_pars_fragment>
    ${twistSampler.declaration}
    uniform vec4 ${name}TwistRect;
    uniform float ${name}Weight;
    float ${name}Inside(vec2 uv) {
      vec2 inside = step(vec2(0.0), uv) * step(uv, vec2(1.0));
      return inside.x * inside.y;
    }
    vec2 ${name}NormalDelta(vec2 uv) {
      vec2 local = (uv - ${name}TwistRect.xy) / ${name}TwistRect.zw;
      vec2 twist = ${twistSampler.sample("local")}.ra * 2.0 - 1.0;
      return twist * (${name}Weight * ${name}Inside(local));
    }
  `);
}

export function bindPortraitSkinFinish(shader: WebGLProgramParametersWithUniforms, layer: PortraitSkinFinish, name: string,
  array?: PortraitMapArray): void {
  bindPortraitTwist(shader, layer, name, array);
  const specularSampler = portraitMapSampler(shader, name + "Specular", layer.specular.texture, array);
  shader.uniforms[name + "SpecularRect"] = { value: layer.specular.rect };
  shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>", `
    #include <map_pars_fragment>
    ${specularSampler.declaration}
    uniform vec4 ${name}SpecularRect;
  `).replace("#include <roughnessmap_fragment>", `
    #include <roughnessmap_fragment>
    vec2 ${name}SpecularUV = (vMapUv - ${name}SpecularRect.xy) / ${name}SpecularRect.zw;
    vec2 ${name}SpecularSample = ${specularSampler.sample(name + "SpecularUV")}.ra;
    float ${name}Coverage = ${name}SpecularSample.y * ${name}Weight * ${name}Inside(${name}SpecularUV);
    roughnessFactor = mix(roughnessFactor, 1.0 - ${name}SpecularSample.y, ${name}Coverage);
  `).replace("#include <lights_physical_fragment>", `
    #include <lights_physical_fragment>
    material.specularColor *= mix(1.0, ${name}SpecularSample.x, ${name}Coverage);
  `);
}
