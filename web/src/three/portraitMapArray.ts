import { DataArrayTexture, LinearFilter, Vector3, type Texture, type WebGLProgramParametersWithUniforms,
  type WebGLRenderer } from "three";

export interface PortraitMapArray {
  texture: DataArrayTexture;
  coordinates: ReadonlyMap<Texture, Vector3>;
}

/** Keep the source maps separate while fitting the head layers into one fragment sampler. */
export function packPortraitMaps(renderer: WebGLRenderer, maps: readonly Texture[]): PortraitMapArray {
  const sources = [...new Set(maps)];
  const width = Math.max(...sources.map(map => map.width));
  const height = Math.max(...sources.map(map => map.height));
  const texture = new DataArrayTexture(null, width, height, sources.length);
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.source.dataReady = false;
  texture.needsUpdate = true;
  const coordinates = new Map<Texture, Vector3>();
  sources.forEach((map, layer) => {
    renderer.copyTextureToTexture(map, texture, null, new Vector3(0, 0, layer));
    coordinates.set(map, new Vector3(map.width, map.height, layer));
  });
  return { texture, coordinates };
}

export function portraitMapSampler(shader: WebGLProgramParametersWithUniforms, name: string, texture: Texture,
  array?: PortraitMapArray, srgb = false): { declaration: string; sample: (uv: string) => string } {
  const coordinates = array?.coordinates.get(texture);
  if (!array || !coordinates) {
    shader.uniforms[name] = { value: texture };
    return { declaration: `uniform sampler2D ${name};`, sample: uv => `texture2D(${name}, ${uv})` };
  }
  if (!shader.uniforms.portraitHeadMapArray) {
    shader.uniforms.portraitHeadMapArray = { value: array.texture };
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `
      #include <common>
      uniform highp sampler2DArray portraitHeadMapArray;
      vec4 samplePortraitHeadMap(vec2 uv, vec3 layer) {
        vec2 texel = clamp(uv * layer.xy, vec2(0.5), layer.xy - 0.5);
        vec2 extent = vec2(textureSize(portraitHeadMapArray, 0).xy);
        return texture(portraitHeadMapArray, vec3(texel / extent, layer.z));
      }
    `);
  }
  const layer = name + "Layer";
  shader.uniforms[layer] = { value: coordinates };
  return { declaration: `uniform vec3 ${layer};`, sample: uv => {
    const texel = `samplePortraitHeadMap(${uv}, ${layer})`;
    return srgb ? `sRGBTransferEOTF(${texel})` : texel;
  } };
}
