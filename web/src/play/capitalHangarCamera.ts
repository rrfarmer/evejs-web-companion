// The initial shots from modularHangarBehavioursConstants.py, in the client's hangar coordinates.
type Point = readonly [number, number, number];
type Shot = readonly [eye: Point, target: Point, fov: number];
const DREADNOUGHTS: readonly Shot[] = [
  [[4872.93, -2654.53, 8681.48], [-3319.2869, -857.0933, -4592.0674], 0.82],
  [[416.9402, -3287.2087, 8312.957], [17782.9414, 4351.7769, -11191.4043], 0.73],
  [[4610.832, -1437.255, 9349.2461], [-3372.7212, -4670.667, -6637.0093], 0.77],
];
const TITANS: readonly Shot[] = [
  [[5444.7427, 1895.704, 12005.2295], [-41299.582, -20467.1523, -35926.1484], 1],
  [[4427.26, -2705.96, 10374.68], [-5506.1992, 783.7142, -1980.421], 1.2],
  [[10.0821, -1089.0815, 20721.5137], [-237.8054, -666.7568, -20549.0625], 0.41],
  [[-4443.8242, 315.2098, 11118.0244], [7649.5317, -3684.9685, -4091.6868], 1],
];
const SUPERCARRIERS: readonly Shot[] = [
  [[4354.69, -1805.85, 7763.24], [-2197.9038, -4998.0479, -2801.7432], 1],
  [[547.0052, -2406.0664, 6446.3447], [9462.0059, -1717.0839, -7038.4194], 1.2],
  [[4965.1689, -2687.8481, 8404.4502], [-4426.8589, -1868.6879, -6898.1924], 0.5],
];
const FORCE_AUXILIARIES: readonly Shot[] = [
  [[4228.06, -2846.66, 7806.1], [-4223.3691, 296.6928, -4222.8926], 0.95],
  [[4050.6973, -2978.6477, 9327.3213], [-2385.6045, 110.5095, -5427.2505], 0.65],
  [[3754.3704, 189.946, 8036.9219], [-3367.6882, -5063.1665, -6578.5303], 0.95],
  [[-29.7784, -2974.7385, 5863.6021], [8872.2881, 1349.8269, -1069.6536], 1.2],
];
const CARRIERS: readonly Shot[] = [
  [[4334.27, -2351.75, 6206.56], [-2551.7729, -4076.748, -1332.4971], 1],
  [[4224.8784, -2917.3191, 6919.7632], [-2671.8972, -874.185, -5643.4419], 0.73],
  [[2216.0313, -2930.8423, 6675.5537], [7861.8989, -1501.5132, -3819.3167], 0.73],
];
const FREIGHTERS: readonly Shot[] = [
  [[4872.93, -2654.53, 8681.48], [-3319.2869, -857.0933, -4592.0674], 0.75],
  [[5503.5024, -1862.807, 9821.9131], [-3368.6204, -4564.1543, -5448.9756], 0.6],
  [[2258.3635, -3179.9424, 9105.2832], [7339.9058, -280.3324, -1016.624], 0.6],
];

const SHOTS: Record<number, readonly Shot[]> = {
  30: TITANS, 485: DREADNOUGHTS, 4594: DREADNOUGHTS, 659: SUPERCARRIERS, 1538: FORCE_AUXILIARIES,
  547: CARRIERS, 5120: CARRIERS, 883: CARRIERS, 513: FREIGHTERS, 902: FREIGHTERS,
};

export function capitalHangarShot(groupID?: number): Shot {
  const choices = SHOTS[groupID ?? 0];
  return choices?.[Math.floor(Math.random() * choices.length)] ?? [[3150, 2220, 16500], [0, -500, 7500], 1];
}

/** CAPITAL_CAMERA_DEFAULT_START_POSITION, used as both eye and point of interest where a group has no shots. */
const DEFAULT_SHOT: Shot = [[3150, 2220, 16500], [0, -500, 7500], 1];
/** evecamera.ORBIT_MOVE_DIST: a pixel of mouse movement, in Orbit's units. */
export const CAPITAL_ORBIT_MOVE_DIST = 0.012;
/** ModularHangarCapitalCamera's minFov and its instance maxFov. */
const MIN_FOV = 0.3, MAX_FOV = 2.0;

type Vec = [number, number, number];
const lerp = (a: Vec, b: Vec, t: number): Vec => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const distSq = (a: Vec, b: Vec) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
const normalize = (v: Vec): Vec => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/**
 * ModularHangarCapitalCamera, in the client's hangar coordinates: the start shot (_configureCameraStartLocations),
 * Orbit's mapped yaw and pitch about the hull, CapitalOrbitUpdateThread's lerps (0.1 a frame while orbiting, 0.01
 * while going back to a shot) and ResetRotate's return to the shot nearest where the mouse took it. The thread ends
 * once eye and point of interest are within sqrt(5) of their targets, and a release then leaves the camera where it is.
 */
export class CapitalHangarOrbit {
  eye: Vec = [0, 0, 0];
  at: Vec = [0, 0, 0];
  fov = 1;
  private orbitTarget: Vec = [0, 0, 0];
  private poiTarget: Vec = [0, 0, 0];
  private fovTarget: number | null = null;
  private fovSpeed = 1.5;
  private yaw = 0;
  private pitch = 0;
  private lerpingIntoPosition = true;
  private running = false;
  private readonly shots: readonly Shot[];

  constructor(groupID: number | undefined, private modelPos: Vec, private radius: number) {
    this.shots = SHOTS[groupID ?? 0] ?? [DEFAULT_SHOT];
    const [pos, poi, fov] = this.shots[Math.floor(Math.random() * this.shots.length)] ?? DEFAULT_SHOT;
    // SetShip, then AnimEnterHangar: the eye at the shot at once; the shot's point of interest and field of view
    this.eye = [...pos]; this.orbitTarget = [...pos];
    this.at = [...poi]; this.poiTarget = [...poi];
    this.fov = Math.min(MAX_FOV, Math.max(MIN_FOV, fov));
  }

  setModel(modelPos: Vec, radius: number): void { this.modelPos = modelPos; this.radius = radius; }

  private setFovTarget(value: number): void {
    if (this.fov === value) return;
    this.fovTarget = Math.min(MAX_FOV, Math.max(MIN_FOV, value));
  }

  /** CalculateOrbitTarget: 1.4 bounding radii plus 500 m out along +z, turned by the mapped yaw and pitch. */
  private orbitTargetNow(): Vec {
    const r = this.radius || 5000;
    const d = 1.4 * r + 500;
    const n = normalize([0.38 * this.yaw, 0.26 * this.pitch, 1]);
    // QuaternionRotationArc((0,0,1), n) applied to (0,0,d) is n scaled by d
    return [this.modelPos[0] + n[0] * d, this.modelPos[1] + n[1] * d, this.modelPos[2] + n[2] * d];
  }

  /** Orbit(dx, dy) as the controller calls it on a drag with either button, in ORBIT_MOVE_DIST units. */
  orbit(dx: number, dy: number): void {
    this.lerpingIntoPosition = false;
    this.yaw = Math.max(Math.min(this.yaw - dx, 0.5), -1);
    this.pitch = Math.max(Math.min(this.pitch + dy / 2, 1), -0.5);
    this.orbitTarget = this.orbitTargetNow();
    this.poiTarget = [...this.modelPos];
    this.fovSpeed = 5;
    this.setFovTarget(1);
    this.running = true;
  }

  /** OnGlobalMouseUp: ResetRotate (back to the nearest shot while the orbit thread runs) and ResetFOV (1.0). */
  release(): void {
    if (this.running) {
      const at: Vec = normalize([this.yaw, this.pitch, 0]);
      let best = 0, closest = 10;
      this.shots.forEach((shot, i) => {
        const d = distSq(at, normalize([shot[0][0] - this.modelPos[0], shot[0][1] - this.modelPos[1], 0]));
        if (d < closest) { closest = d; best = i; }
      });
      const [pos, poi, fov] = this.shots[best] ?? DEFAULT_SHOT;
      this.setFovTarget(fov);
      this.fovSpeed = 1.5;
      this.poiTarget = [...poi];
      this.orbitTarget = [...pos];
      this.lerpingIntoPosition = true;
    }
    this.yaw = 0; this.pitch = 0;
    this.setFovTarget(1);
  }

  /** One frame of the update threads; dt in seconds, the client's per-frame lerps taken at 60 frames a second. */
  step(dt: number): void {
    if (this.running) {
      const l = this.lerpingIntoPosition ? 0.01 : 0.1;
      const k = 1 - Math.pow(1 - l, dt * 60);
      this.eye = lerp(this.eye, this.orbitTarget, k);
      if (!this.lerpingIntoPosition) this.poiTarget = [...this.modelPos];
      this.at = lerp(this.at, this.poiTarget, k);
      if (distSq(this.at, this.poiTarget) < 5 && distSq(this.eye, this.orbitTarget) < 5) this.running = false;
    }
    if (this.fovTarget !== null) {
      const left = this.fovTarget - this.fov;
      let move = this.fovSpeed * dt;
      if (Math.abs(left) < 0.001) move *= 0.001 / Math.abs(left);
      move = Math.min(move, 1);
      this.fov += move * left;
      if (move === 1 || left === 0) this.fovTarget = null;
    }
  }

  get rotating(): boolean { return this.running; }
}
