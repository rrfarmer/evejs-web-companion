import type { Color, Texture, Vector4, WebGLProgramParametersWithUniforms } from "three";
import { portraitMapSampler, type PortraitMapArray } from "./portraitMapArray.ts";

export interface PortraitColorLayer {
  diffuse: Texture;
  zones: { texture: Texture; rect: Vector4 } | null;
  colors: Color[];
  diffuseRect: Vector4;
  weight: number;
  gloss: number | null;
}

export function compositePortraitColorLayer(shader: WebGLProgramParametersWithUniforms, name: string, layer: PortraitColorLayer,
  overlay = false, coverage?: string, uvSource = "vMapUv", array?: PortraitMapArray): void {
  const detail = portraitMapSampler(shader, name + "Detail", layer.diffuse, array, true);
  const zonesSampler = layer.zones ? portraitMapSampler(shader, name + "Zones", layer.zones.texture, array) : null;
  shader.uniforms[name + "Rect"] = { value: layer.diffuseRect };
  shader.uniforms[name + "Opacity"] = { value: layer.weight };
  if (layer.zones) {
    shader.uniforms[name + "ZonesRect"] = { value: layer.zones.rect };
    shader.uniforms[name + "Colors"] = { value: layer.colors };
  }
  shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>", `
    #include <map_pars_fragment>
    ${detail.declaration}
    uniform vec4 ${name}Rect;
    uniform float ${name}Opacity;
    ${zonesSampler ? `${zonesSampler.declaration}
    uniform vec3 ${name}Colors[3];
    uniform vec4 ${name}ZonesRect;` : ""}
  `).replace("#include <color_fragment>", `
    float ${name}Mask;
    {
      vec2 uv = (${uvSource} - ${name}Rect.xy) / ${name}Rect.zw;
      vec4 detail = ${detail.sample("uv")};
      ${zonesSampler ? `vec2 zoneUV = (${uvSource} - ${name}ZonesRect.xy) / ${name}ZonesRect.zw;
      vec3 zones = ${zonesSampler.sample("zoneUV")}.rgb;
      float weight = dot(zones, vec3(1.0));
      vec3 tint = zones.r * ${name}Colors[0] + zones.g * ${name}Colors[1] + zones.b * ${name}Colors[2];
      tint = mix(${name}Colors[0], tint / max(weight, 0.001), clamp(weight, 0.0, 1.0));` : "vec3 tint = vec3(1.0);"}
      float inside = step(0.0, uv.x) * step(0.0, uv.y) * step(uv.x, 1.0) * step(uv.y, 1.0);
      ${name}Mask = detail.a * inside * ${name}Opacity${coverage ? ` * (${coverage})` : ""};
      ${overlay ? `diffuseColor.rgb *= detail.rgb * tint;
      diffuseColor.a *= ${name}Mask;` : `diffuseColor.rgb = mix(diffuseColor.rgb, detail.rgb * tint, ${name}Mask);`}
    }
    #include <color_fragment>
  `);
  if (layer.gloss !== null) {
    shader.uniforms[name + "Gloss"] = { value: layer.gloss };
    shader.fragmentShader = shader.fragmentShader.replace("#include <roughnessmap_pars_fragment>", `
      #include <roughnessmap_pars_fragment>
      uniform float ${name}Gloss;
    `).replace("#include <roughnessmap_fragment>", `
      #include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, mix(0.92, 0.24, ${name}Gloss), ${name}Mask);
    `);
  }
}
