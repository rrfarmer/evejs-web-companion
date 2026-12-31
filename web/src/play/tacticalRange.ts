import * as THREE from "three";
import type { ModuleRange } from "./moduleTooltip.ts";
import type { HudModule } from "./shipHud.ts";

/** The bracket loses its highlight immediately. ClearModuleRange keeps the
 * compass visible for another 500 ms of simulation time. Read the hovered
 * slot again each frame so a reload or a late beacon radius can update it. */
export class ModuleRangeHover {
  private hovered: HudModule | null = null;
  private clearAt = 0;
  preview: ModuleRange | null = null;
  bracketRange: number | null = null;

  hover(module: HudModule | null, simNow: number) {
    this.hovered = module;
    if (!module) {
      this.clearAt = simNow + 500;
      this.bracketRange = null;
    }
  }

  update(simNow: number, read?: (module: HudModule) => ModuleRange) {
    if (!this.hovered) {
      if (simNow >= this.clearAt) this.preview = null;
      return;
    }
    const range = read?.(this.hovered);
    const [optimal, falloff] = range?.parts ?? [0, 0];
    this.bracketRange = optimal > 0 ? optimal + Math.max(0, falloff) : null;
    this.preview = range && (range.area || optimal > 0) ? range : null;
  }

  clear() {
    this.hovered = null;
    this.preview = null;
    this.bracketRange = null;
    this.clearAt = 0;
  }
}

export function compassCircle(material: THREE.LineBasicMaterial, radius: number, rgba: readonly number[]) {
  const pts: number[] = [], cols: number[] = [];
  for (let i = 0; i <= 128; i++) {
    const a = (i / 128) * Math.PI * 2;
    pts.push(Math.cos(a) * radius, 0, -Math.sin(a) * radius);
    cols.push(rgba[0]!, rgba[1]!, rgba[2]!, rgba[3]!);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(cols, 4));
  return new THREE.Line(g, material);
}

// gradientcircle.fx on a unit plane for the compass (tacticalDarkDisc.red and tacticalOptimal/FalloffGradient.red):
// r = 2 |uv - 0.5|; Color0 to Color1 over GradientControls x..y, to Color2 over y..z; FadeControls.w premultiplies;
// the edge cut beyond FadeControls.z; faded within FadeControls.y of the camera (the scene-depth fade not drawn)
function gradientDisc(diameter: number, c0: readonly number[], c1: readonly number[], c2: readonly number[],
  g: readonly number[], f: readonly number[], additive: boolean, order: number) {
  const v4 = (x: readonly number[]) => new THREE.Vector4(x[0], x[1], x[2], x[3]);
  const m = new THREE.ShaderMaterial({
    uniforms: { c0: { value: v4(c0) }, c1: { value: v4(c1) }, c2: { value: v4(c2) }, g: { value: v4(g) }, f: { value: v4(f) } },
    vertexShader: "varying vec2 vUv; varying float vDepth; void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDepth = -mv.z; gl_Position = projectionMatrix * mv; }",
    fragmentShader: [
      "uniform vec4 c0; uniform vec4 c1; uniform vec4 c2; uniform vec4 g; uniform vec4 f; varying vec2 vUv; varying float vDepth;",
      "void main() {",
      "  float r = 2.0 * length(vUv - 0.5);",
      "  vec4 c = mix(mix(c0, c1, clamp((r - g.x) / (g.y - g.x), 0.0, 1.0)), c2, clamp((r - g.y) / (g.z - g.y), 0.0, 1.0));",
      "  float a = c.a * clamp(vDepth / f.y, 0.0, 1.0);",
      "  vec3 rgb = c.rgb * (f.w * (a - 1.0) + 1.0);",
      "  gl_FragColor = (1.0 - clamp((r - f.z) / (1.0 - f.z), 0.0, 1.0)) * vec4(rgb, a);",
      "}",
    ].join("\n"),
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: additive ? THREE.OneFactor : THREE.SrcAlphaFactor,
    blendDst: additive ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor,
  });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
  plane.rotation.x = -Math.PI / 2;
  plane.scale.setScalar(diameter);
  plane.renderOrder = order;
  plane.frustumCulled = false;
  return plane;
}

function rangeGlow() {
  return gradientDisc(1, [1, 0, 0, 0], [1, 0, 0, 0.0784], [1, 0, 0, 0],
    [0.2, 0.4, 1, 0], [1000, 250, 0.999, 1], true, 0);
}

const ARC_STEPS = 32;

/** Moving range indicators share the overlay's coordinate space and lifetime.
 * Only the fixed kilometre grid depends on the active range. */
export class TacticalRanges {
  readonly targeting: THREE.Line;
  readonly optimal: THREE.Line;
  readonly falloff: THREE.Line;
  readonly optimalGlow = rangeGlow();
  readonly falloffGlow = rangeGlow();
  // rangeSphere is a camera-facing gradient at the actual centre of the effect.
  readonly area = gradientDisc(1, [1, 0, 0, 0], [1, 0, 0, 0.0784], [1, 0, 0, 0.1961],
    [0, 0.5, 1, 0], [1000, 250, 0.98, 0], false, 0);
  private readonly arcPoints = new THREE.BufferAttribute(new Float32Array(3 * (ARC_STEPS + 1)), 3).setUsage(THREE.DynamicDrawUsage);
  readonly arc = new THREE.Line(new THREE.BufferGeometry().setAttribute("position", this.arcPoints),
    new THREE.LineBasicMaterial({ color: new THREE.Color(1, 0.1, 0.025), transparent: true, opacity: 0.1, depthWrite: false }));

  constructor(group: THREE.Group, material: THREE.LineBasicMaterial, outerRadius: number) {
    const ring = (alpha: number) => compassCircle(material, 1, [1, 0.1, 0.025, alpha]);
    this.targeting = ring(0.5);
    this.optimal = ring(0.66);
    this.falloff = ring(0.33);
    this.arc.frustumCulled = false;
    const background = gradientDisc(2 * outerRadius, [0, 0, 0, 0.1961], [0, 0, 0, 0.1569], [0, 0, 0, 0],
      [0, 0.5, 1, 0], [1000, 250, 0.999, 0], false, -1);
    group.add(background, this.targeting, this.optimal, this.falloff, this.optimalGlow, this.falloffGlow, this.area, this.arc);
  }

  /** Return the connector interest distance. Projected areas keep the ship's
   * targeting distance. Ordinary modules use optimal plus falloff. */
  update(base: number, targeting: number, range: ModuleRange | null, facing: THREE.Quaternion | undefined, eye: THREE.Vector3): number {
    this.targeting.visible = targeting > 0;
    if (this.targeting.visible) this.targeting.scale.setScalar(targeting + base);
    const area = range?.area;
    const bomb = area?.kind === "bomb";
    const [optimal, falloff] = range?.parts ?? [0, 0];
    const radius = area ? area.radius + (bomb ? 0 : base) : optimal + base;
    const shown = area ? radius > 0 && (!bomb || !!facing && optimal > 0) : optimal > 0;
    this.optimal.visible = this.optimalGlow.visible = shown;
    this.falloff.visible = this.falloffGlow.visible = shown && !area && falloff > 0;
    this.area.visible = shown && !!area;
    this.arc.visible = false;
    if (!shown) return targeting;

    const centre = this.optimal.position.set(0, 0, 0);
    if (area) {
      const position = this.area.position.set(0, 0, 0);
      if (bomb && facing) {
        // The rendered hull points down its holder's +Z axis. Project the
        // same travel distance onto the XZ plane, preserving the bearing.
        const distance = base + optimal;
        position.set(0, 0, distance).applyQuaternion(facing);
        this.projectBomb(position, distance, centre);
      }
      this.area.scale.setScalar(2 * radius);
      this.area.lookAt(eye);
    }
    this.optimal.scale.setScalar(radius);
    this.optimalGlow.scale.setScalar(2 * radius);
    this.optimalGlow.position.copy(centre);
    if (this.falloff.visible) {
      this.falloff.scale.setScalar(radius + falloff);
      this.falloffGlow.scale.setScalar(2.2 * (radius + falloff));
    }
    return area ? targeting : optimal + Math.max(0, falloff);
  }

  private projectBomb(position: THREE.Vector3, distance: number, centre: THREE.Vector3) {
    const horizontal = Math.hypot(position.x, position.z);
    const x = horizontal > 1e-6 ? position.x / horizontal : 1;
    const z = horizontal > 1e-6 ? position.z / horizontal : 0;
    centre.set(x * distance, 0, z * distance);
    if (Math.abs(position.y) < 1e-6) return;
    const pitch = Math.atan2(position.y, horizontal);
    for (let i = 0; i <= ARC_STEPS; i++) {
      const angle = pitch * (i / ARC_STEPS);
      const r = distance * Math.cos(angle);
      this.arcPoints.setXYZ(i, x * r, Math.sin(angle) * distance, z * r);
    }
    this.arcPoints.needsUpdate = true;
    this.arc.visible = true;
  }
}
