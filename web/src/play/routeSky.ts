import * as THREE from "three";
import type { StarMapData } from "../app/api.ts";
import { securityStatusRgb } from "../bridge/systemSecurity.ts";
import { LINE_FS } from "../three/curveLine.ts";
import { loadDds } from "../three/ddsTexture.ts";
import { routeVisualization } from "./routeVisualization.ts";

type Star = StarMapData["systems"][number];
type Chart = ReadonlyMap<number, Star>;
type Textures = readonly [THREE.Texture, THREE.Texture];
type MapLoader = () => Promise<StarMapData>;

/** RouteVisualizer.CreateLineSet. The HUD includes the origin. The sky starts
 * at the next gate's system, so a single jump has no line to draw. */
export function routeGeometry(chart: Chart, route: readonly number[]): THREE.BufferGeometry | null {
  const here = chart.get(route[0]!);
  if (!here || route.length < 3) return null;
  const points = route.slice(1, 16).map((id, index, systems) => {
    const star = chart.get(id);
    if (!star) return null;
    // EVE (-dx, -dy, dz) with Z reflected into Three. Subtract in double
    // precision before normalising these galactic coordinates to the sky.
    const dir = new THREE.Vector3(here[1] - star[1], here[2] - star[2], here[3] - star[3]);
    if (!Number.isFinite(dir.lengthSq()) || !dir.lengthSq()) return null;
    return {
      ray: dir.normalize().multiplyScalar(1000),
      colour: [...securityStatusRgb(star[8] ?? 0), 0.25 * (1 - index / systems.length)],
    };
  });
  const start: number[] = [], end: number[] = [], colourA: number[] = [], colourB: number[] = [];
  const corners: number[] = [], indices: number[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    // Do not bridge over a missing system or a leg back through the observer.
    if (!a || !b || a.ray.distanceToSquared(b.ray) < 1e-12) continue;
    const n = start.length / 3;
    for (let corner = 0; corner < 4; corner++) {
      start.push(a.ray.x, a.ray.y, a.ray.z);
      end.push(b.ray.x, b.ray.y, b.ray.z);
      colourA.push(...a.colour);
      colourB.push(...b.colour);
    }
    corners.push(-1, 0, 1, 0, -1, 1, 1, 1);
    indices.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
  }
  if (!indices.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(start, 3));
  geometry.setAttribute("other", new THREE.Float32BufferAttribute(end, 3));
  geometry.setAttribute("colourA", new THREE.Float32BufferAttribute(colourA, 4));
  geometry.setAttribute("colourB", new THREE.Float32BufferAttribute(colourB, 4));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(corners, 2));
  geometry.setIndex(indices);
  return geometry;
}

// Extrude in screen pixels after clipping each line against the camera plane.
// Translation and camera zoom distance must never move the route relative to the stars.
const ROUTE_VS = `
  attribute vec3 other;
  attribute vec4 colourA, colourB;
  uniform vec2 targetResolution;
  varying vec4 vSide, vColour, vOverride, vOverlay;
  varying vec2 vAlong, vAnimation;
  void main() {
    const float width = 3.0;
    const float horizon = 0.1;
    vec4 a = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
    vec4 b = projectionMatrix * vec4(mat3(viewMatrix) * other, 1.0);
    gl_Position = vec4(2.0, 2.0, 1.0, 1.0);
    if (max(a.w, b.w) <= horizon) return;
    float first = a.w < horizon ? (horizon - a.w) / (b.w - a.w) : 0.0;
    float last = b.w < horizon ? (horizon - a.w) / (b.w - a.w) : 1.0;
    vec4 p = mix(a, b, first);
    vec4 q = mix(a, b, last);
    vec2 delta = (q.xy / q.w - p.xy / p.w) * targetResolution;
    float len = length(delta);
    if (len < 0.001) return;
    vec2 dir = delta / len;
    float signEnd = 2.0 * uv.y - 1.0;
    vec2 offset = width * (signEnd * dir + uv.x * vec2(dir.y, -dir.x));
    vec4 here = mix(p, q, uv.y);
    gl_Position = vec4(here.xy + offset / targetResolution * here.w, here.w, here.w);
    float cap = width / (2.0 * width + len);
    vSide = vec4(0.5 * (uv.x + 1.0), uv.y, cap, 1.0 - cap);
    float at = mix(first, last, uv.y);
    vAlong = vec2(at + signEnd * width * (last - first) / len, -1.0);
    vColour = mix(colourA, colourB, at);
    vOverride = vColour;
    vOverlay = vec4(0.12, 0.12, 0.12, 0.6);
    vAnimation = vec2(-0.35, 1.0);
  }`;

async function routeTextures(): Promise<Textures> {
  const res = await fetch("/client-assets/starmap.json", { redirect: "error" });
  if (!res.ok) throw new Error(`Local star map: HTTP ${res.status}`);
  const { textures } = await res.json();
  const base = textures?.route, overlay = textures?.routeOverlay;
  if (base !== "/client-assets/texture/global/linesolid.dds" || overlay !== "/client-assets/ui/texture/planet/link.dds")
    throw new Error("Local route textures unavailable");
  const line = await loadDds(base);
  try {
    const link = await loadDds(overlay);
    for (const t of [line, link]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      if (!t.mipmaps?.length) t.minFilter = THREE.LinearFilter;
      t.needsUpdate = true;
    }
    return [line, link];
  } catch (error) {
    line.dispose();
    throw error;
  }
}

export class RouteSky {
  private chart: Chart | null = null;
  private material: THREE.ShaderMaterial | null = null;
  private drawn: readonly number[] | null = null;
  private mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;
  private loading = false;
  private closed = false;

  private readonly textures: () => Promise<Textures>;

  constructor(textures: () => Promise<Textures> = routeTextures) {
    this.textures = textures;
  }

  get object() { return this.mesh; }

  private async prepare(loadMap: MapLoader): Promise<void> {
    this.loading = true;
    try {
      const { systems } = await loadMap();
      if (this.closed) return;
      const [line, overlay] = await this.textures();
      if (this.closed) { line.dispose(); overlay.dispose(); return; }
      this.chart = new Map(systems.map(star => [star[0], star]));
      this.material = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, forceSinglePass: true, side: THREE.DoubleSide,
        uniforms: {
          targetResolution: { value: new THREE.Vector2() }, time: { value: 0 },
          texMap: { value: line }, overlayTexMap: { value: overlay }, hasTex: { value: 1 },
        },
        vertexShader: ROUTE_VS, fragmentShader: LINE_FS,
      });
      // Only the next frame knows which route and system are still current.
      this.drawn = null;
    } catch (error) {
      if (!this.closed) console.warn("Route sky unavailable", error);
    } finally {
      this.loading = false;
    }
  }

  update(scene: THREE.Scene, origin: number | null, path: readonly number[] | undefined,
    loadMap: MapLoader | undefined, size: { width: number; height: number }, dt: number): void {
    if (this.closed) return;
    const route = path && path.length > 2 && path[0] === origin && routeVisualization.get() ? path : null;
    if (route !== this.drawn) {
      this.clear();
      this.drawn = route;
      if (!route) return;
      if (!this.chart || !this.material) {
        if (!this.loading && loadMap) void this.prepare(loadMap);
        return;
      }
      const geometry = routeGeometry(this.chart, route);
      if (!geometry) return;
      const mesh = this.mesh = new THREE.Mesh(geometry, this.material);
      mesh.name = "Autopilot route";
      mesh.frustumCulled = false;
      mesh.renderOrder = -0.95; // after the stars, before the sensor sweep
      mesh.raycast = () => {};
    }
    if (!this.mesh) return;
    if (this.mesh.parent !== scene) scene.add(this.mesh);
    const uniforms = this.mesh.material.uniforms;
    uniforms.targetResolution!.value.set(Math.max(1, size.width), Math.max(1, size.height));
    uniforms.time!.value = (uniforms.time!.value + dt) % 20; // seven full overlay cycles
  }

  private clear(): void {
    this.mesh?.removeFromParent();
    this.mesh?.geometry.dispose();
    this.mesh = null;
  }

  dispose(): void {
    this.closed = true;
    this.clear();
    this.material?.uniforms.texMap!.value.dispose();
    this.material?.uniforms.overlayTexMap!.value.dispose();
    this.material?.dispose();
    this.material = null;
    this.chart = null;
    this.drawn = null;
  }
}
