import { Color, SRGBColorSpace, type Texture, type WebGLProgramParametersWithUniforms } from "three";
import type { PortraitComplexion } from "../app/api.ts";

export interface PortraitComplexionMaps {
  detail: string;
  zones: string;
  specular: string | null;
}

export interface PortraitComplexionAsset {
  head: PortraitComplexionMaps;
  body: PortraitComplexionMaps;
}

export interface PortraitComplexionTextures {
  detail: Texture;
  zones: Texture;
  specular: Texture | null;
}

export function updateComplexionColors(colors: readonly Color[], palette: PortraitComplexion["colors"]): void {
  palette.forEach(([r, g, b], i) => colors[i]!.setRGB(r, g, b, SRGBColorSpace));
}

export function bindPortraitComplexion(shader: WebGLProgramParametersWithUniforms, maps: PortraitComplexionTextures,
  colors: readonly Color[], name: string, coverage = "1.0"): void {
  shader.uniforms[name + "Detail"] = { value: maps.detail };
  shader.uniforms[name + "Zones"] = { value: maps.zones };
  shader.uniforms[name + "Colors"] = { value: colors };
  shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>", `
    #include <map_pars_fragment>
    uniform sampler2D ${name}Detail, ${name}Zones;
    uniform vec3 ${name}Colors[3];
  `).replace("#include <color_fragment>", `
    vec4 ${name}Skin = texture2D(${name}Detail, vMapUv);
    vec3 ${name}Mask = texture2D(${name}Zones, vMapUv).rgb;
    vec3 ${name}Tint = (${name}Mask.r * ${name}Colors[0] + ${name}Mask.g * ${name}Colors[1] +
      ${name}Mask.b * ${name}Colors[2]) / max(dot(${name}Mask, vec3(1.0)), 0.001);
    float ${name}Coverage = clamp(4.0 * ${name}Skin.a, 0.0, 1.0) * (${coverage});
    diffuseColor.rgb = mix(diffuseColor.rgb, ${name}Skin.rgb * ${name}Tint, ${name}Coverage);
    #include <color_fragment>
  `);
  if (maps.specular) {
    shader.uniforms[name + "Specular"] = { value: maps.specular };
    shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>", `
      #include <map_pars_fragment>
      uniform sampler2D ${name}Specular;
    `).replace("#include <lights_physical_fragment>", `
      #include <lights_physical_fragment>
      material.specularColor *= mix(vec3(1.0), texture2D(${name}Specular, vMapUv).rgb, ${name}Coverage);
    `);
  }
}
