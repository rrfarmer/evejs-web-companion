import { Color, SRGBColorSpace, Vector2, Vector3, type Texture, type WebGLProgramParametersWithUniforms } from "three";
import { loadDds } from "./ddsTexture.ts";
import type { PortraitMakeup } from "../app/api.ts";

export interface PortraitHeadTattoo {
  readonly texture: Texture;
  readonly mask: Texture | null;
  readonly center: Vector3;
  readonly height: number;
  readonly flip: Vector2;
  readonly color: Color;
  readonly weight: number;
  readonly gloss: number;
}

export async function loadPortraitHeadTattoo(layer: PortraitMakeup): Promise<PortraitHeadTattoo | null> {
  const response = await fetch(layer.asset);
  if (!response.ok) return null;
  const asset = await response.json() as {
    texture: string;
    mask: string | null;
    projection: {
      yawPitchRoll: number[];
      positionAndScale: [number, number, number, number];
      options: [number, number, number, number];
      dimensions: [number, number, number];
    };
    palettes: Record<string, { colors: [number, number, number, number][] }>;
  };
  const { yawPitchRoll, positionAndScale: [x, y, z], options: [angle, flip, offsetY, offsetX], dimensions: [, height] } = asset.projection;
  if (yawPitchRoll.join(",") !== "0,0,0,1" || angle || offsetX || offsetY ||
      ![x, y, z, height].every(Number.isFinite) || height <= 0) return null;
  const rgb = asset.palettes[layer.tattooPalette ?? "default_a"]?.colors[0];
  if (!rgb || !rgb.slice(0, 3).every(Number.isFinite)) return null;
  const texture = await loadDds(asset.texture);
  try {
    const mask = asset.mask ? await loadDds(asset.mask) : null;
    return { texture, mask, center: new Vector3(x, y, z), height,
      flip: new Vector2(flip % 10 === 1 ? 1 : -1, flip >= 10 ? -1 : 1),
      color: new Color().setRGB(rgb[0], rgb[1], rgb[2], SRGBColorSpace), weight: layer.weight, gloss: layer.gloss ?? 0 };
  } catch (error) {
    texture.dispose();
    throw error;
  }
}

export function bindPortraitHeadTattoo(shader: WebGLProgramParametersWithUniforms, tattoo: PortraitHeadTattoo): void {
  shader.uniforms.portraitTattooTexture = { value: tattoo.texture };
  shader.uniforms.portraitTattooMask = { value: tattoo.mask };
  shader.uniforms.portraitTattooCenter = { value: tattoo.center };
  shader.uniforms.portraitTattooHeight = { value: tattoo.height };
  shader.uniforms.portraitTattooFlip = { value: tattoo.flip };
  shader.uniforms.portraitTattooColor = { value: tattoo.color };
  shader.uniforms.portraitTattooWeight = { value: tattoo.weight };
  shader.uniforms.portraitTattooGloss = { value: tattoo.gloss };
  // The native projector follows the unposed head. Convert glTF's mirrored Z to EVE model space.
  shader.vertexShader = shader.vertexShader.replace("#include <common>", `
    #include <common>
    varying vec3 vPortraitTattooPosition;
  `).replace("#include <skinning_vertex>", `
    vPortraitTattooPosition = vec3(transformed.xy, -transformed.z);
    #include <skinning_vertex>
  `);
  shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>", `
    #include <map_pars_fragment>
    varying vec3 vPortraitTattooPosition;
    uniform sampler2D portraitTattooTexture;
    uniform sampler2D portraitTattooMask;
    uniform vec3 portraitTattooCenter;
    uniform vec2 portraitTattooFlip;
    uniform float portraitTattooHeight;
    uniform vec3 portraitTattooColor;
    uniform float portraitTattooWeight;
    uniform float portraitTattooGloss;
  `).replace("#include <color_fragment>", `
    vec3 tattooLocal = vPortraitTattooPosition - portraitTattooCenter;
    vec2 tattooUV = vec2(0.5) + portraitTattooFlip * vec2(
      atan(tattooLocal.x, tattooLocal.z) / 6.28318530718, tattooLocal.y / portraitTattooHeight);
    vec4 tattooSource = texture2D(portraitTattooTexture, tattooUV);
    float tattooInside = step(0.0, tattooUV.y) * step(tattooUV.y, 1.0);
    // Inverse of the native head bake transform: the head occupies the upper-right atlas tile.
    float tattooMask = ${tattoo.mask ? "texture2D(portraitTattooMask, vMapUv * 0.5 + vec2(0.5, 0.0)).a" : "1.0"};
    float portraitTattooCoverage = tattooSource.a * tattooMask * tattooInside * portraitTattooWeight;
    diffuseColor.rgb = mix(diffuseColor.rgb, portraitTattooColor * (tattooSource.r * 2.0), portraitTattooCoverage);
    #include <color_fragment>
  `).replace("#include <roughnessmap_fragment>", `
    #include <roughnessmap_fragment>
    roughnessFactor = mix(roughnessFactor, 1.0 - portraitTattooGloss, portraitTattooCoverage);
  `);
}
