import type { WebGLProgramParametersWithUniforms } from "three";
import type { PortraitCroppedTexture } from "./portraitImplant.ts";

const augmentationNames: Readonly<Record<string, string>> = {
  augmentations: "portraitAugmentation",
  bodyaugmentations: "portraitBodyAugmentation",
  armleft: "portraitLeftProsthetic",
  armright: "portraitRightProsthetic",
};

export function portraitAugmentationName(asset: string): string | undefined {
  const category = /\/makeup\/([a-z]+)\//.exec(asset)?.[1];
  return category ? augmentationNames[category] : undefined;
}

export interface PortraitAugmentationFinish {
  normal: PortraitCroppedTexture | null;
  twist: PortraitCroppedTexture | null;
  specular: PortraitCroppedTexture | null;
  weight: number;
}

export function augmentationFinishKey(finish: PortraitAugmentationFinish | null): string {
  return [finish?.normal, finish?.twist, finish?.specular].map(map => Number(Boolean(map))).join("");
}

export function bindPortraitAugmentationFinish(shader: WebGLProgramParametersWithUniforms, finish: PortraitAugmentationFinish,
  uv: "vUv" | "vMapUv", name = "portraitAugmentation"): void {
  const maps = [["Normal", finish.normal], ["Twist", finish.twist], ["Specular", finish.specular]] as const;
  let declarations = "";
  for (const [role, map] of maps) {
    if (!map) continue;
    const uniform = name + role;
    shader.uniforms[uniform] = { value: map.texture };
    shader.uniforms[uniform + "Rect"] = { value: map.rect };
    declarations += `uniform sampler2D ${uniform}; uniform vec4 ${uniform}Rect;\n`;
  }
  if (!declarations) return;
  const suffix = name[0]!.toUpperCase() + name.slice(1);
  const sample = "sample" + suffix;
  shader.uniforms[name + "Weight"] = { value: finish.weight };
  shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>", `
    #include <map_pars_fragment>
    ${declarations}
    uniform float ${name}Weight;
    vec4 ${sample}(sampler2D map, vec4 rect, vec2 uv, out float inside) {
      vec2 local = (uv - rect.xy) / rect.zw;
      vec2 bounds = step(vec2(0.0), local) * step(local, vec2(1.0));
      inside = bounds.x * bounds.y;
      return texture2D(map, local);
    }
    ${finish.normal || finish.twist ? `
      vec2 apply${suffix}Normal(vec2 xy, vec2 uv, float mask, float skinCoverage) {
        ${finish.normal ? `
          float normalInside;
          vec2 tangent = ${sample}(${name}Normal, ${name}NormalRect,
            uv, normalInside).ag * 2.0 - 1.0;
          xy = mix(xy, tangent, mask * normalInside);
        ` : ""}
        ${finish.twist ? `
          float twistInside;
          vec2 twist = ${sample}(${name}Twist, ${name}TwistRect,
            uv, twistInside).ra * 2.0 - 1.0;
          xy += twist * (skinCoverage * ${name}Weight * twistInside);
        ` : ""}
        return clamp(xy, -1.0, 1.0);
      }
    ` : ""}
  `);
  if (finish.specular) shader.fragmentShader = shader.fragmentShader.replace("#include <roughnessmap_fragment>", `
    #include <roughnessmap_fragment>
    float ${name}SpecularInside;
    vec4 ${name}SpecularSample = ${sample}(${name}Specular, ${name}SpecularRect,
      ${uv}, ${name}SpecularInside);
    float ${name}SpecularWeight = ${name}Mask * ${name}SpecularInside;
    roughnessFactor = mix(roughnessFactor, 1.0 - ${name}SpecularSample.a, ${name}SpecularWeight);
  `).replace("#include <lights_physical_fragment>", `
    #include <lights_physical_fragment>
    material.specularColor *= mix(vec3(1.0), ${name}SpecularSample.rgb, ${name}SpecularWeight);
  `);
}
