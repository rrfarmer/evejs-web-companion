import type { WebGLProgramParametersWithUniforms } from "three";
import type { PortraitCroppedTexture } from "./portraitImplant.ts";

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
  uv: "vUv" | "vMapUv"): void {
  const maps = [["Normal", finish.normal], ["Twist", finish.twist], ["Specular", finish.specular]] as const;
  let declarations = "";
  for (const [role, map] of maps) {
    if (!map) continue;
    const name = "portraitAugmentation" + role;
    shader.uniforms[name] = { value: map.texture };
    shader.uniforms[name + "Rect"] = { value: map.rect };
    declarations += `uniform sampler2D ${name}; uniform vec4 ${name}Rect;\n`;
  }
  if (!declarations) return;
  shader.uniforms.portraitAugmentationWeight = { value: finish.weight };
  shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>", `
    #include <map_pars_fragment>
    ${declarations}
    uniform float portraitAugmentationWeight;
    vec4 samplePortraitAugmentation(sampler2D map, vec4 rect, vec2 uv, out float inside) {
      vec2 local = (uv - rect.xy) / rect.zw;
      vec2 bounds = step(vec2(0.0), local) * step(local, vec2(1.0));
      inside = bounds.x * bounds.y;
      return texture2D(map, local);
    }
    ${finish.normal || finish.twist ? `
      vec2 applyPortraitAugmentationNormal(vec2 xy, vec2 uv, float mask, float skinCoverage) {
        ${finish.normal ? `
          float normalInside;
          vec2 tangent = samplePortraitAugmentation(portraitAugmentationNormal, portraitAugmentationNormalRect,
            uv, normalInside).ag * 2.0 - 1.0;
          xy = mix(xy, tangent, mask * normalInside);
        ` : ""}
        ${finish.twist ? `
          float twistInside;
          vec2 twist = samplePortraitAugmentation(portraitAugmentationTwist, portraitAugmentationTwistRect,
            uv, twistInside).ra * 2.0 - 1.0;
          xy += twist * (skinCoverage * portraitAugmentationWeight * twistInside);
        ` : ""}
        return clamp(xy, -1.0, 1.0);
      }
    ` : ""}
  `);
  if (finish.specular) shader.fragmentShader = shader.fragmentShader.replace("#include <roughnessmap_fragment>", `
    #include <roughnessmap_fragment>
    float augmentationSpecularInside;
    vec4 augmentationSpecular = samplePortraitAugmentation(portraitAugmentationSpecular, portraitAugmentationSpecularRect,
      ${uv}, augmentationSpecularInside);
    float augmentationSpecularWeight = portraitAugmentationMask * augmentationSpecularInside;
    roughnessFactor = mix(roughnessFactor, 1.0 - augmentationSpecular.a, augmentationSpecularWeight);
  `).replace("#include <lights_physical_fragment>", `
    #include <lights_physical_fragment>
    material.specularColor *= mix(vec3(1.0), augmentationSpecular.rgb, augmentationSpecularWeight);
  `);
}
