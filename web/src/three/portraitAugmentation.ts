import type { WebGLProgramParametersWithUniforms } from "three";
import type { PortraitCroppedTexture } from "./portraitImplant.ts";
import { portraitMapSampler, type PortraitMapArray } from "./portraitMapArray.ts";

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
  maskedNormal?: boolean;
  twist: PortraitCroppedTexture | null;
  specular: PortraitCroppedTexture | null;
  weight: number;
}

export function augmentationFinishKey(finish: PortraitAugmentationFinish | null): string {
  return [finish?.normal, finish?.maskedNormal, finish?.twist, finish?.specular].map(map => Number(Boolean(map))).join("");
}

export function bindPortraitAugmentationFinish(shader: WebGLProgramParametersWithUniforms, finish: PortraitAugmentationFinish,
  uv: "vUv" | "vMapUv", name = "portraitAugmentation", array?: PortraitMapArray): void {
  const maps = [["Normal", finish.normal], ["Twist", finish.twist], ["Specular", finish.specular]] as const;
  const sample = "sample" + name[0]!.toUpperCase() + name.slice(1);
  const local = sample + "UV";
  let declarations = "";
  for (const [role, map] of maps) {
    if (!map) continue;
    const uniform = name + role;
    const sampler = portraitMapSampler(shader, uniform, map.texture, array);
    shader.uniforms[uniform + "Rect"] = { value: map.rect };
    declarations += `
      ${sampler.declaration}
      uniform vec4 ${uniform}Rect;
      vec4 ${sample}${role}(vec2 uv, out float inside) {
        vec2 localUV = ${local}(${uniform}Rect, uv, inside);
        return ${sampler.sample("localUV")};
      }
    `;
  }
  if (!declarations) return;
  const suffix = name[0]!.toUpperCase() + name.slice(1);
  shader.uniforms[name + "Weight"] = { value: finish.weight };
  shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>", `
    #include <map_pars_fragment>
    uniform float ${name}Weight;
    vec2 ${local}(vec4 rect, vec2 uv, out float inside) {
      vec2 local = (uv - rect.xy) / rect.zw;
      vec2 bounds = step(vec2(0.0), local) * step(local, vec2(1.0));
      inside = bounds.x * bounds.y;
      return local;
    }
    ${declarations}
    ${finish.normal || finish.twist ? `
      vec2 apply${suffix}Normal(vec2 xy, vec2 uv, float mask, float skinCoverage) {
        ${finish.normal ? `
          float normalInside;
          vec4 normal = ${sample}Normal(uv, normalInside);
          vec2 tangent = normal.${finish.maskedNormal ? "rg" : "ag"} * 2.0 - 1.0;
          xy = mix(xy, tangent, ${finish.maskedNormal ? `normal.b * ${name}Weight * skinCoverage` : "mask"} * normalInside);
        ` : ""}
        ${finish.twist ? `
          float twistInside;
          vec2 twist = ${sample}Twist(uv, twistInside).ra * 2.0 - 1.0;
          xy += twist * (skinCoverage * ${name}Weight * twistInside);
        ` : ""}
        return clamp(xy, -1.0, 1.0);
      }
    ` : ""}
  `);
  if (finish.specular) shader.fragmentShader = shader.fragmentShader.replace("#include <roughnessmap_fragment>", `
    #include <roughnessmap_fragment>
    float ${name}SpecularInside;
    vec4 ${name}SpecularSample = ${sample}Specular(${uv}, ${name}SpecularInside);
    float ${name}SpecularWeight = ${name}Mask * ${name}SpecularInside;
    roughnessFactor = mix(roughnessFactor, 1.0 - ${name}SpecularSample.a, ${name}SpecularWeight);
  `).replace("#include <lights_physical_fragment>", `
    #include <lights_physical_fragment>
    material.specularColor *= mix(vec3(1.0), ${name}SpecularSample.rgb, ${name}SpecularWeight);
  `);
}
