import type { Texture, Vector4, WebGLProgramParametersWithUniforms } from "three";

export interface PortraitCroppedTexture {
  texture: Texture;
  rect: Vector4;
}

export interface PortraitImplantMaps {
  Diffuse: PortraitCroppedTexture;
  Normal: PortraitCroppedTexture;
  Specular: PortraitCroppedTexture;
}

export type PortraitSurfaceFinish = Partial<Pick<PortraitImplantMaps, "Normal" | "Specular">>;

export interface PortraitDrSkullFinish {
  normal: PortraitCroppedTexture;
  specular: PortraitCroppedTexture;
  specularColor: Vector4;
}

export interface PortraitBodyPlugFinish {
  twist: PortraitCroppedTexture;
  specular: PortraitCroppedTexture;
  specularColor: Vector4;
  weight: number;
}

export function bindPortraitBodyPlugFinish(shader: WebGLProgramParametersWithUniforms, finish: PortraitBodyPlugFinish,
  uv: "vUv" | "vMapUv"): void {
  for (const [name, map] of [["Twist", finish.twist], ["Specular", finish.specular]] as const) {
    const uniform = "portraitBodyPlug" + name;
    shader.uniforms[uniform] = { value: map.texture };
    shader.uniforms[uniform + "Rect"] = { value: map.rect };
  }
  shader.uniforms.portraitBodyPlugWeight = { value: finish.weight };
  shader.uniforms.portraitBodyPlugSpecularColor = { value: finish.specularColor };
  shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>", `
    #include <map_pars_fragment>
    uniform sampler2D portraitBodyPlugTwist, portraitBodyPlugSpecular;
    uniform vec4 portraitBodyPlugTwistRect, portraitBodyPlugSpecularRect, portraitBodyPlugSpecularColor;
    uniform float portraitBodyPlugWeight;
    float portraitBodyPlugInside(vec2 uv) {
      vec2 inside = step(vec2(0.0), uv) * step(uv, vec2(1.0));
      return inside.x * inside.y;
    }
    vec2 portraitBodyPlugNormalDelta(vec2 uv) {
      vec2 local = (uv - portraitBodyPlugTwistRect.xy) / portraitBodyPlugTwistRect.zw;
      vec2 twist = texture2D(portraitBodyPlugTwist, local).ra * 2.0 - 1.0;
      return twist * (portraitBodyPlugWeight * portraitBodyPlugInside(local));
    }
  `).replace("#include <roughnessmap_fragment>", `
    #include <roughnessmap_fragment>
    vec2 bodyPlugUV = (${uv} - portraitBodyPlugSpecularRect.xy) / portraitBodyPlugSpecularRect.zw;
    vec4 bodyPlugSpecular = texture2D(portraitBodyPlugSpecular, bodyPlugUV);
    float bodyPlugCoverage = portraitBodyPlugMask * portraitBodyPlugInside(bodyPlugUV);
    float bodyPlugGloss = clamp(bodyPlugSpecular.a * portraitBodyPlugSpecularColor.w, 0.0, 1.0);
    roughnessFactor = mix(roughnessFactor, 1.0 - bodyPlugGloss, bodyPlugCoverage);
  `).replace("#include <lights_physical_fragment>", `
    #include <lights_physical_fragment>
    material.specularColor *= mix(vec3(1.0), bodyPlugSpecular.rgb * portraitBodyPlugSpecularColor.rgb, bodyPlugCoverage);
  `);
}

export function bindPortraitDrSkullFinish(shader: WebGLProgramParametersWithUniforms, finish: PortraitDrSkullFinish): void {
  shader.uniforms.portraitDrSkullNormal = { value: finish.normal.texture };
  shader.uniforms.portraitDrSkullNormalRect = { value: finish.normal.rect };
  shader.uniforms.portraitDrSkullSpecular = { value: finish.specular.texture };
  shader.uniforms.portraitDrSkullSpecularRect = { value: finish.specular.rect };
  shader.uniforms.portraitDrSkullSpecularColor = { value: finish.specularColor };
  shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>", `
    #include <map_pars_fragment>
    uniform sampler2D portraitDrSkullNormal, portraitDrSkullSpecular;
    uniform vec4 portraitDrSkullNormalRect, portraitDrSkullSpecularRect;
    uniform vec4 portraitDrSkullSpecularColor;
    vec4 samplePortraitDrSkull(sampler2D map, vec4 rect, vec2 uv, out float inside) {
      vec2 local = (uv - rect.xy) / rect.zw;
      vec2 bounds = step(vec2(0.0), local) * step(local, vec2(1.0));
      inside = bounds.x * bounds.y;
      return texture2D(map, local);
    }
  `).replace("#include <roughnessmap_fragment>", `
    #include <roughnessmap_fragment>
    float drSkullSpecularInside;
    vec2 drSkullSpecular = samplePortraitDrSkull(portraitDrSkullSpecular, portraitDrSkullSpecularRect,
      vMapUv, drSkullSpecularInside).ra;
    float drSkullSpecularWeight = portraitDrSkullMask * drSkullSpecularInside;
    float drSkullGloss = clamp(drSkullSpecular.y * portraitDrSkullSpecularColor.w, 0.0, 1.0);
    roughnessFactor = mix(roughnessFactor, 1.0 - drSkullGloss, drSkullSpecularWeight);
  `).replace("#include <lights_physical_fragment>", `
    #include <lights_physical_fragment>
    material.specularColor *= mix(vec3(1.0), drSkullSpecular.x * portraitDrSkullSpecularColor.rgb, drSkullSpecularWeight);
  `);
}

export function compositePortraitScalpFinish(shader: WebGLProgramParametersWithUniforms, maps: PortraitSurfaceFinish): void {
  for (const [role, map] of Object.entries(maps)) {
    const name = "portraitScalp" + role;
    shader.uniforms[name] = { value: map.texture };
    shader.uniforms[name + "Rect"] = { value: map.rect };
    shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>", `
      #include <map_pars_fragment>
      uniform sampler2D ${name};
      uniform vec4 ${name}Rect;
    `);
  }
  if (maps.Specular) {
    shader.fragmentShader = shader.fragmentShader.replace("#include <roughnessmap_fragment>", `
      #include <roughnessmap_fragment>
      vec2 scalpSpecularUv = (vMapUv - portraitScalpSpecularRect.xy) / portraitScalpSpecularRect.zw;
      vec2 scalpSpecularInside = step(vec2(0.0), scalpSpecularUv) * step(scalpSpecularUv, vec2(1.0));
      float scalpSpecularWeight = portraitScalpHairMask * scalpSpecularInside.x * scalpSpecularInside.y;
      vec4 scalpSpecular = texture2D(portraitScalpSpecular, scalpSpecularUv);
      roughnessFactor = mix(roughnessFactor, 1.0 - scalpSpecular.a, scalpSpecularWeight);
    `).replace("#include <lights_physical_fragment>", `
      #include <lights_physical_fragment>
      material.specularColor *= mix(1.0, scalpSpecular.r, scalpSpecularWeight);
    `);
  }
}

export function compositePortraitImplant(shader: WebGLProgramParametersWithUniforms, maps: PortraitImplantMaps): void {
  for (const [role, map] of Object.entries(maps)) {
    shader.uniforms["portraitImplant" + role] = { value: map.texture };
    shader.uniforms["portraitImplant" + role + "Rect"] = { value: map.rect };
  }
  shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>", `
    #include <map_pars_fragment>
    uniform sampler2D portraitImplantDiffuse, portraitImplantNormal, portraitImplantSpecular;
    uniform vec4 portraitImplantDiffuseRect, portraitImplantNormalRect, portraitImplantSpecularRect;
    vec4 samplePortraitImplant(sampler2D map, vec4 rect, vec2 uv) {
      vec2 local = (uv - rect.xy) / rect.zw;
      vec2 inside = step(vec2(0.0), local) * step(local, vec2(1.0));
      vec4 sampleColor = texture2D(map, local);
      sampleColor.ba *= inside.x * inside.y;
      return sampleColor;
    }
  `).replace("#include <color_fragment>", `
    vec4 implantDiffuse = samplePortraitImplant(portraitImplantDiffuse, portraitImplantDiffuseRect, vMapUv);
    diffuseColor.rgb = mix(diffuseColor.rgb, implantDiffuse.rgb, implantDiffuse.a);
    #include <color_fragment>
  `).replace("#include <roughnessmap_fragment>", `
    #include <roughnessmap_fragment>
    vec4 implantSpecular = samplePortraitImplant(portraitImplantSpecular, portraitImplantSpecularRect, vMapUv);
    roughnessFactor = mix(roughnessFactor, 1.0 - implantSpecular.a, implantDiffuse.a);
  `).replace("#include <lights_physical_fragment>", `
    #include <lights_physical_fragment>
    material.specularColor *= mix(1.0, implantSpecular.r, implantDiffuse.a);
  `);
}
