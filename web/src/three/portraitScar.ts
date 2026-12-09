import type { WebGLProgramParametersWithUniforms } from "three";
import type { PortraitCroppedTexture } from "./portraitImplant.ts";

export interface PortraitScar {
  twist: PortraitCroppedTexture;
  specular: PortraitCroppedTexture;
  weight: number;
}

export function bindPortraitScar(shader: WebGLProgramParametersWithUniforms, scar: PortraitScar): void {
  for (const [name, map] of [["Twist", scar.twist], ["Specular", scar.specular]] as const) {
    const uniform = "portraitScar" + name;
    shader.uniforms[uniform] = { value: map.texture };
    shader.uniforms[uniform + "Rect"] = { value: map.rect };
  }
  shader.uniforms.portraitScarWeight = { value: scar.weight };
  // The installed grayscale-alpha PNG becomes R8G8 in the native compositor.
  // In the browser the same luminance and alpha arrive in R and A.
  shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>", `
    #include <map_pars_fragment>
    uniform sampler2D portraitScarTwist, portraitScarSpecular;
    uniform vec4 portraitScarTwistRect, portraitScarSpecularRect;
    uniform float portraitScarWeight;
    float portraitScarInside(vec2 uv) {
      vec2 inside = step(vec2(0.0), uv) * step(uv, vec2(1.0));
      return inside.x * inside.y;
    }
    vec2 portraitScarNormalDelta(vec2 uv) {
      vec2 local = (uv - portraitScarTwistRect.xy) / portraitScarTwistRect.zw;
      vec2 twist = texture2D(portraitScarTwist, local).ra * 2.0 - 1.0;
      return twist * (portraitScarWeight * portraitScarInside(local));
    }
  `).replace("#include <roughnessmap_fragment>", `
    #include <roughnessmap_fragment>
    vec2 scarSpecularUV = (vMapUv - portraitScarSpecularRect.xy) / portraitScarSpecularRect.zw;
    vec2 scarSpecular = texture2D(portraitScarSpecular, scarSpecularUV).ra;
    float scarCoverage = scarSpecular.y * portraitScarWeight * portraitScarInside(scarSpecularUV);
    roughnessFactor = mix(roughnessFactor, 1.0 - scarSpecular.y, scarCoverage);
  `).replace("#include <lights_physical_fragment>", `
    #include <lights_physical_fragment>
    material.specularColor *= mix(1.0, scarSpecular.x, scarCoverage);
  `);
}
