import type { WebGLProgramParametersWithUniforms } from "three";
import type { PortraitCroppedTexture } from "./portraitImplant.ts";

export interface PortraitTwist {
  twist: PortraitCroppedTexture;
  weight: number;
}

export interface PortraitSkinFinish extends PortraitTwist {
  specular: PortraitCroppedTexture;
}

export function bindPortraitTwist(shader: WebGLProgramParametersWithUniforms, layer: PortraitTwist, name: string): void {
  shader.uniforms[name + "Twist"] = { value: layer.twist.texture };
  shader.uniforms[name + "TwistRect"] = { value: layer.twist.rect };
  shader.uniforms[name + "Weight"] = { value: layer.weight };
  // The installed grayscale-alpha PNG becomes R8G8 in the native compositor.
  // In the browser the same luminance and alpha arrive in R and A.
  shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>", `
    #include <map_pars_fragment>
    uniform sampler2D ${name}Twist;
    uniform vec4 ${name}TwistRect;
    uniform float ${name}Weight;
    float ${name}Inside(vec2 uv) {
      vec2 inside = step(vec2(0.0), uv) * step(uv, vec2(1.0));
      return inside.x * inside.y;
    }
    vec2 ${name}NormalDelta(vec2 uv) {
      vec2 local = (uv - ${name}TwistRect.xy) / ${name}TwistRect.zw;
      vec2 twist = texture2D(${name}Twist, local).ra * 2.0 - 1.0;
      return twist * (${name}Weight * ${name}Inside(local));
    }
  `);
}

export function bindPortraitSkinFinish(shader: WebGLProgramParametersWithUniforms, layer: PortraitSkinFinish, name: string): void {
  bindPortraitTwist(shader, layer, name);
  shader.uniforms[name + "Specular"] = { value: layer.specular.texture };
  shader.uniforms[name + "SpecularRect"] = { value: layer.specular.rect };
  shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>", `
    #include <map_pars_fragment>
    uniform sampler2D ${name}Specular;
    uniform vec4 ${name}SpecularRect;
  `).replace("#include <roughnessmap_fragment>", `
    #include <roughnessmap_fragment>
    vec2 ${name}SpecularUV = (vMapUv - ${name}SpecularRect.xy) / ${name}SpecularRect.zw;
    vec2 ${name}SpecularSample = texture2D(${name}Specular, ${name}SpecularUV).ra;
    float ${name}Coverage = ${name}SpecularSample.y * ${name}Weight * ${name}Inside(${name}SpecularUV);
    roughnessFactor = mix(roughnessFactor, 1.0 - ${name}SpecularSample.y, ${name}Coverage);
  `).replace("#include <lights_physical_fragment>", `
    #include <lights_physical_fragment>
    material.specularColor *= mix(1.0, ${name}SpecularSample.x, ${name}Coverage);
  `);
}
