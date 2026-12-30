import * as THREE from "three";

/** Show the shell with a bright rim and a light fill. A full wire grid
 * obscures the handles wherever all eight ranges overlap. */
export function probeShell(color: THREE.Color) {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { tint: { value: color }, highlight: { value: 0 } },
    vertexShader: `
      varying vec3 eye;
      varying vec3 vNormal;
      void main() {
        vec4 point = modelViewMatrix * vec4(position, 1.0);
        eye = -point.xyz;
        vNormal = normalMatrix * normal;
        gl_Position = projectionMatrix * point;
      }
    `,
    fragmentShader: `
      uniform vec3 tint;
      uniform float highlight;
      varying vec3 eye;
      varying vec3 vNormal;
      void main() {
        float facing = clamp(dot(normalize(eye), normalize(vNormal)), 0.0, 1.0);
        float rim = pow(1.0 - facing, 3.0);
        float alpha = mix(0.028 + 0.48 * rim, 0.072 + 0.86 * rim, highlight);
        gl_FragColor = vec4(tint, alpha);
        #include <colorspace_fragment>
      }
    `,
  });
  return new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), material);
}

/** Three can update existing vertices in place, but setFromPoints cannot
 * grow a position attribute created when no probes were active. */
export function drawProbeLinks(lines: THREE.LineSegments, points: readonly THREE.Vector3[]): void {
  const count = points.length;
  lines.visible = count > 0;
  if (!count) return;
  let positions = lines.geometry.getAttribute("position");
  if (!positions || positions.count < count) {
    lines.geometry.dispose();
    const next = new THREE.BufferAttribute(new Float32Array(Math.max(count, 16) * 3), 3);
    next.setUsage(THREE.DynamicDrawUsage);
    lines.geometry = new THREE.BufferGeometry().setAttribute("position", next);
    positions = next;
  }
  for (const [i, v] of points.entries()) positions.setXYZ(i, v.x, v.y, v.z);
  positions.needsUpdate = true;
  lines.geometry.setDrawRange(0, count);
  lines.frustumCulled = false;
}

/** Arrow heads and shafts share their material. Textures belong to the map. */
export function disposeMapObjects(...objects: THREE.Object3D[]): void {
  const materials = new Set<THREE.Material>();
  const geometries = new Set<THREE.BufferGeometry>();
  for (const root of objects) root.traverse(part => {
    if (!(part instanceof THREE.Mesh || part instanceof THREE.Line || part instanceof THREE.Points)) return;
    geometries.add(part.geometry);
    if (Array.isArray(part.material)) for (const material of part.material) materials.add(material);
    else materials.add(part.material);
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
}

/** PickProbes considers a camera-facing disk through each idle sphere.
 * Where disks overlap, the nearer center wins. */
export function probeAtPointer(
  ray: THREE.Ray,
  forward: THREE.Vector3,
  camera: THREE.Vector3,
  spheres: Iterable<{ id: number; at: THREE.Vector3; radius: number }>,
): number | null {
  let nearest: number | null = null;
  let best = Infinity;
  const plane = new THREE.Plane(), hit = new THREE.Vector3();
  for (const { id, at, radius } of spheres) {
    const distance = at.distanceToSquared(camera);
    if (distance >= best || !(radius > 0)) continue;
    plane.setFromNormalAndCoplanarPoint(forward, at);
    if (!ray.intersectPlane(plane, hit) || hit.distanceToSquared(at) > radius * radius) continue;
    nearest = id;
    best = distance;
  }
  return nearest;
}
