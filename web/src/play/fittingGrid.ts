import * as THREE from "three";
import { loadDds } from "../three/ddsTexture.ts";

export interface FittingGridArt {
  readonly texture: string;
  readonly mask: string;
  readonly planeScale: readonly [number, number, number];
  readonly planeRotation: readonly [number, number, number, number];
  readonly color: readonly number[];
  readonly transform: readonly number[];
  readonly fresnel: readonly number[];
}

export function fittingGridRadius(model: THREE.Object3D, fallback: number): number {
  const authored: unknown = model.userData.boundingSphere?.[3];
  if (typeof authored === "number" && authored > 0) return authored;
  const lod = model instanceof THREE.LOD ? model : model.children.find(node => node instanceof THREE.LOD);
  const mesh = lod?.levels[0]?.object.getObjectByProperty("isMesh", true);
  if (!(mesh instanceof THREE.Mesh)) return fallback;
  mesh.geometry.computeBoundingSphere();
  return mesh.geometry.boundingSphere?.radius || fallback;
}

/** Two single-sided grid planes below the centered hull, as in the native fitting scene. */
export async function createFittingGrid(art: FittingGridArt, radius: number): Promise<{
  object: THREE.Group;
  dispose: () => void;
}> {
  const texture = await loadDds(art.texture);
  const mask = await loadDds(art.mask).catch(error => {
    texture.dispose();
    throw error;
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  // seen almost edge on: without it the lines across the view are blurred away
  texture.anisotropy = 16;
  texture.needsUpdate = true;
  const geometry = new THREE.PlaneGeometry(1, 1);
  const material = new THREE.ShaderMaterial({
    name: "FittingSimulationGrid",
    uniforms: {
      gridMap: { value: texture },
      maskMap: { value: mask },
      tint: { value: new THREE.Vector4().fromArray(art.color) },
      tiles: { value: new THREE.Vector4().fromArray(art.transform) },
      fresnel: { value: new THREE.Vector4().fromArray(art.fresnel) },
    },
    transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec2 gridUv;
      varying vec3 viewPosition, viewNormal;
      void main() {
        gridUv = uv;
        vec4 point = modelViewMatrix * vec4(position, 1.0);
        viewPosition = point.xyz;
        viewNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * point;
      }
    `,
    fragmentShader: `
      uniform sampler2D gridMap, maskMap;
      uniform vec4 tint, tiles, fresnel;
      varying vec2 gridUv;
      varying vec3 viewPosition, viewNormal;
      void main() {
        vec4 grid = texture2D(gridMap, (gridUv - tiles.xy) * tiles.zw + tiles.xy);
        float mask = texture2D(maskMap, gridUv).a;
        float facing = clamp(abs(dot(normalize(viewNormal), normalize(viewPosition))), 0.0, 1.0);
        float falloff = min(1.0, fresnel.y * pow(facing, fresnel.x));
        // The lines stand in the texture's colour (0.82 over 0.18), added whole: its alpha is only noise. The strength is
        // fitted to a picture of the client's window.
        gl_FragColor = vec4(tint.rgb * grid.rgb * 2.2 * mask * falloff, 1.0);
      }
    `,
  });
  const object = new THREE.Group();
  object.position.y = -radius / 2;
  for (const flipped of [false, true]) {
    const plane = new THREE.Mesh(geometry, material);
    const [x, y, z, w] = art.planeRotation;
    plane.quaternion.set(-x, -y, z, w).normalize();
    if (flipped) plane.quaternion.premultiply(new THREE.Quaternion(0, 0, 1, 0));
    plane.scale.fromArray(art.planeScale).multiplyScalar(4);
    object.add(plane);
  }
  return { object, dispose: () => {
    geometry.dispose();
    material.dispose();
    texture.dispose();
    mask.dispose();
  } };
}
