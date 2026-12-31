import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Vector3 } from "three";
import type { Position, Track } from "./tacticalOrders.ts";

const move = [0, 0.678, 0.933] as const;
const attack = [1, 0.1, 0.025] as const;
const orbitSteps = 96, animationSteps = 48;
const up = new Vector3(0, 1, 0), right = new Vector3(1, 0, 0);

export function relativeToShip(p: Position, ship: Position) {
  return new Vector3(p.x - ship.x, p.y - ship.y, ship.z - p.z);
}

function pathLines(g: BufferGeometry, count: number) {
  if (!g.hasAttribute("position") || g.getAttribute("position").count < count) {
    g.dispose();
    const capacity = 2 ** Math.ceil(Math.log2(Math.max(16, count)));
    g.setAttribute("position", new BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(DynamicDrawUsage));
    g.setAttribute("color", new BufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage));
  }
  const pos = g.getAttribute("position"), colors = g.getAttribute("color");
  let next = 0;
  const line = (a: Vector3, b: Vector3, color: readonly [number, number, number] = move, alpha = 0.3, startAlpha = 0.3) => {
    pos.setXYZ(next, a.x, a.y, a.z);
    colors.setXYZW(next++, ...color, startAlpha);
    pos.setXYZ(next, b.x, b.y, b.z);
    colors.setXYZW(next++, ...color, alpha);
  };

  const finish = () => {
    g.setDrawRange(0, next);
    if (next) pos.needsUpdate = colors.needsUpdate = true;
  };
  return { line, finish };
}

/** Direction and elevation share one range circle. The final pick adds the edges of a sweep. */
export function drawPointGuide(g: BufferGeometry, planar: Vector3, dest: Vector3, attackOrder: boolean,
  hull: number, sweep: { start: Vector3; end: Vector3 } | null) {
  // At most two dotted lines of 100 dashes, a 96-segment ring, four solid lines and a 16-dash arc.
  const { line, finish } = pathLines(g, 2 * (200 + orbitSteps + 4 + 16));
  const color = attackOrder ? attack : move;
  const a = new Vector3(), b = new Vector3(), o = new Vector3();
  const segment = (p: Vector3, q: Vector3, alpha: number) => line(p, q, color, alpha, alpha);
  const dotted = (p: Vector3, q: Vector3) => {
    const n = Math.max(2, Math.min(200, Math.round(p.distanceTo(q) / Math.max(1, q.length() * 0.02))));
    for (let i = 0; i < n; i += 2) segment(a.lerpVectors(p, q, i / n), b.lerpVectors(p, q, (i + 1) / n), 1);
  };
  const r = dest.length();
  segment(o, dest, 0.5);
  if (sweep) {
    const start = dest.clone().setLength(hull);
    segment(start, sweep.start, 0.65);
    segment(start, sweep.end, 0.65);
    dotted(sweep.start, sweep.end);
  }
  a.set(r, 0, 0);
  for (let i = 1; i <= orbitSteps; i++) {
    const t = i / orbitSteps * Math.PI * 2;
    b.set(Math.cos(t) * r, 0, Math.sin(t) * r);
    segment(a, b, 0.5);
    a.copy(b);
  }
  const flat = new Vector3(dest.x, 0, dest.z);
  if (flat.lengthSq() === 0) flat.set(1, 0, 0);
  flat.setLength(r);
  dotted(o, flat);
  segment(planar, dest, 0.1);
  const steps = Math.max(2, Math.ceil(dest.angleTo(flat) / 0.05));
  for (let i = 0; i < steps; i += 2) {
    a.lerpVectors(dest, flat, i / steps).setLength(r);
    b.lerpVectors(dest, flat, (i + 1) / steps).setLength(r);
    segment(a, b, 1);
  }
  finish();
}

/** ActionDisplay draws in the ship's frame. Reuse the line buffers as the units move. */
export function drawTacticalPaths(g: BufferGeometry, tracks: readonly Track[], origin: Position,
  shipID: number, maxMove: number, seconds: number) {
  let count = 0;
  for (const t of tracks) count += 2 * (t.kind === "orbit" ? orbitSteps + 1 : t.kind === "pending" ? animationSteps : 1);
  const { line, finish } = pathLines(g, count);

  for (const t of tracks) {
    const from = relativeToShip(t.from, origin), to = relativeToShip(t.to, origin);
    if (t.kind === "attack") {
      line(from, to, attack);
    } else if (t.kind === "pending") {
      const a = new Vector3(), b = new Vector3();
      for (let i = 0; i < animationSteps; i++) {
        const phase = ((i + 0.5) / animationSteps - 4 * seconds) * 0.5;
        const f = phase - Math.floor(phase);
        if (f >= 5 / 16 && f < 11 / 16)
          line(a.lerpVectors(from, to, i / animationSteps), b.lerpVectors(from, to, (i + 1) / animationSteps));
      }
    } else if (t.kind === "orbit") {
      const phi = seconds * 0.001, tilt = (t.actor & 65535) + phi;
      const normal = new Vector3(Math.cos(phi) * Math.cos(tilt), Math.sin(tilt), -Math.sin(phi) * Math.cos(tilt));
      const side = new Vector3().crossVectors(Math.abs(normal.y) < 0.999 ? up : right, normal).normalize();
      const front = new Vector3().crossVectors(side, normal).normalize();
      const prev = to.clone().addScaledVector(front, t.radius), point = new Vector3();
      for (let i = 1; i <= orbitSteps; i++) {
        const angle = i / orbitSteps * Math.PI * 2;
        point.copy(to).addScaledVector(front, Math.cos(angle) * t.radius).addScaledVector(side, Math.sin(angle) * t.radius);
        line(prev, point);
        prev.copy(point);
      }
      const radial = from.clone().sub(to).projectOnPlane(normal);
      if (radial.lengthSq() > 0) line(from, to.add(radial.setLength(t.radius)));
    } else if (t.actor === shipID && maxMove > 0 && from.distanceTo(to) > maxMove) {
      line(from, to.sub(from).setLength(maxMove).add(from), move, 0);
    } else line(from, to);
  }
  finish();
}

/** The velocity arrows, navigation anchors and vertical strips all draw indexed quads. */
export function updateTacticalMesh(g: BufferGeometry, positions: number[], uv: number[], indices: number[],
  channel: "color" | "tint" | "intensity", values: number[]) {
  if (!g.index || g.index.count < indices.length) {
    g.dispose();
    const quads = 2 ** Math.ceil(Math.log2(Math.max(4, indices.length / 6)));
    const attribute = (size: number) => new BufferAttribute(new Float32Array(4 * quads * size), size).setUsage(DynamicDrawUsage);
    g.setAttribute("position", attribute(3));
    g.setAttribute("uv", attribute(2));
    g.setAttribute(channel, attribute(channel === "color" ? 3 : channel === "tint" ? 4 : 1));
    g.setIndex(new BufferAttribute(new Uint32Array(6 * quads), 1).setUsage(DynamicDrawUsage));
  }
  g.setDrawRange(0, indices.length);
  if (!indices.length) return;
  const write = (buffer: BufferAttribute, data: number[]) => {
    buffer.set(data);
    buffer.clearUpdateRanges();
    buffer.addUpdateRange(0, data.length);
    buffer.needsUpdate = true;
  };
  write(g.getAttribute("position") as BufferAttribute, positions);
  write(g.getAttribute("uv") as BufferAttribute, uv);
  write(g.getAttribute(channel) as BufferAttribute, values);
  write(g.index!, indices);
}
