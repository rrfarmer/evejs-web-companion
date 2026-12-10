import * as THREE from "three";

export interface FittingHologram {
  readonly baseColor: readonly number[];
  readonly fresnel: readonly number[];
}

/** The fitting simulation replaces opaque and glass surfaces with an additive pass over a depth-only hull. */
export function applyFittingHologram(model: THREE.Object3D, info: FittingHologram): (() => void) | null {
  const lod = model instanceof THREE.LOD ? model : model.children.find(node => node instanceof THREE.LOD) as THREE.LOD | undefined;
  const detail = lod?.levels[0]?.object;
  if (!lod || !detail) return null;
  const surfaces: THREE.Mesh[] = [];
  const hidden: THREE.Mesh[] = [];
  detail.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    const kinds = node.userData.areaKinds as readonly string[] | undefined;
    if (typeof node.userData.sofAreaIndex === "number" &&
        (!kinds || kinds.includes("opaque") || kinds.includes("transparent"))) surfaces.push(node);
    else hidden.push(node);
  });
  if (!surfaces.length) return null;
  lod.autoUpdate = false;
  for (const level of lod.levels) level.object.visible = level.object === detail;
  if (model !== lod) for (const child of model.children) child.visible = child === lod;
  for (const mesh of hidden) mesh.visible = false;
  const depth = new THREE.MeshBasicMaterial({ colorWrite: false });
  const colors = new Map<THREE.Texture | null, THREE.ShaderMaterial>();
  for (const mesh of surfaces) {
    const source = mesh.material;
    const normals = source instanceof THREE.MeshStandardMaterial ? source.normalMap : null;
    let color = colors.get(normals);
    if (!color) {
      color = new THREE.ShaderMaterial({
        uniforms: {
          normals: { value: normals },
          baseColor: { value: new THREE.Vector4().fromArray(info.baseColor) },
          fresnel: { value: new THREE.Vector4().fromArray(info.fresnel) },
        },
        defines: normals ? { HAS_HULL_NORMALS: 1 } : {},
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
        vertexShader: `
          #include <common>
          #include <skinning_pars_vertex>
          varying vec2 hullUv;
          varying vec3 viewPosition;
          varying vec3 viewNormal;
          void main() {
            #include <beginnormal_vertex>
            #include <skinbase_vertex>
            #include <skinnormal_vertex>
            #include <defaultnormal_vertex>
            #include <begin_vertex>
            #include <skinning_vertex>
            #include <project_vertex>
            hullUv = uv;
            viewPosition = mvPosition.xyz;
            viewNormal = normalize(transformedNormal);
          }
        `,
        fragmentShader: `
          uniform sampler2D normals;
          uniform vec4 baseColor, fresnel;
          varying vec2 hullUv;
          varying vec3 viewPosition;
          varying vec3 viewNormal;
          void main() {
            vec3 n = normalize(viewNormal);
            #ifdef HAS_HULL_NORMALS
              vec3 px = dFdx(viewPosition), py = dFdy(viewPosition);
              vec2 ux = dFdx(hullUv), uy = dFdy(hullUv);
              vec3 t = cross(py, n) * ux.x + cross(n, px) * uy.x;
              vec3 b = cross(py, n) * ux.y + cross(n, px) * uy.y;
              float scale = inversesqrt(max(max(dot(t, t), dot(b, b)), 1e-10));
              vec2 detail = (texture2D(normals, hullUv).xy + 0.002) * 2.0 - 1.0;
              n = normalize(n + scale * (t * detail.x + b * detail.y));
            #endif
            float rim = pow(1.0 - clamp(dot(n, normalize(-viewPosition)) - fresnel.z, 0.0, 1.0), fresnel.x);
            gl_FragColor = vec4(baseColor.rgb * (fresnel.w + fresnel.y * rim), 1.0);
          }
        `,
      });
      colors.set(normals, color);
    }
    const depthMesh = mesh.clone(false);
    depthMesh.material = depth;
    mesh.parent?.add(depthMesh);
    mesh.material = color;
  }
  return () => {
    depth.dispose();
    for (const color of colors.values()) color.dispose();
  };
}
