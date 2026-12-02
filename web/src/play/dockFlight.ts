// The camera flight between two Upwell docks when the pilot boards a ship in another dock
// (ModularHangarShipBehaviour.SetFlightPath, ModularHangarCamera.SetFlightValueMap, _updateShipChangeLocations and
// EnforceMaxZoom, modularHangarBehavioursConstants). Every point is in the scene's coordinates; the client's per-frame
// lerps are taken at 60 frames a second.
import * as THREE from "three";

const SHIP_SWAP_DURATION = 4;
const TRANSITION_PADDING = 3;
const TRANSITION_TIME_REMAP = [0.14, 0.8] as const;
const FP_SWAP_SPEED = 1.1, FP_SWAP_TIMING = 0.5, FP_SWAP_VALUE = 0.5;
/** PATH_*_RELEVANCY [start, end, boost] for the eye, first exit, first hallway, last hallway, last exit, dock. */
const RELEVANCY: readonly (readonly [number, number, number])[] = [
  [-0.2, 0.2, 2.0], [0.0, 0.45, 1.7], [0.1, 0.7, 2.0], [0.4, 1.2, 2.2], [0.7, 1.1, 9.0], [0.9, 1.1, 2.0],
];
const PATH_BELL_CURVE_CONST = 0;
const CAMERA_FOLLOW_SPEED = 3.0;
const PHASE_1_TO_2_BLEND_DURATION = 3.333;
const PHASE_2_DURATION = 4.0;
const PHASE_2_START_THRESHOLD = 2.0;

const perFrame = (fraction: number, dt: number) => 1 - Math.pow(1 - fraction, dt * 60);

export interface DockFlightPoints {
  /** The old dock's camera transition point and hallway point, the new dock's, and the new dock's ship point. */
  readonly exit1: THREE.Vector3; readonly hallway1: THREE.Vector3;
  readonly hallway2: THREE.Vector3; readonly exit2: THREE.Vector3; readonly dock: THREE.Vector3;
}

export class DockFlight {
  readonly eye: THREE.Vector3;
  readonly at: THREE.Vector3;
  private readonly map: THREE.Vector3[];
  private readonly hallwayTime: number;
  private readonly swapDuration: number;
  private readonly padding: number;
  private target: THREE.Vector3;
  private elapsed = 0;
  private phase: 1 | 2 | 0 = 1;
  private phase2Elapsed = 0;
  private camSpeed = new THREE.Vector3();

  /**
   * eye and focal are where the camera is and looks; lastShip the old focal point (SetShip's lastShipLocation);
   * shipFocal the new ship's focal point; swapRadius its largest shape ellipsoid axis.
   */
  constructor(eye: THREE.Vector3, focal: THREE.Vector3, points: DockFlightPoints, private readonly lastShip: THREE.Vector3,
    private readonly shipFocal: THREE.Vector3, private readonly swapRadius: number, private readonly rest: () => THREE.Vector3) {
    this.eye = eye.clone();
    this.at = focal.clone();
    // SetFlightValueMap
    const hallwayLength = Math.min(0.9, points.hallway1.distanceTo(points.hallway2) / 10000);
    this.hallwayTime = 0.1 + hallwayLength;
    const h1 = this.hallwayTime > 0.4 ? points.hallway1 : points.exit1.clone().lerp(points.hallway1, this.hallwayTime);
    const h2 = this.hallwayTime > 0.4 ? points.hallway2 : points.exit2.clone().lerp(points.hallway2, this.hallwayTime);
    this.map = [this.eye.clone(), points.exit1.clone(), h1.clone(), h2.clone(), points.exit2.clone(), points.dock.clone()];
    // TRANSITION_MODIFY_BY_HALLWAYTIME
    this.swapDuration = 0.7 * SHIP_SWAP_DURATION + 0.3 * SHIP_SWAP_DURATION * this.hallwayTime;
    this.padding = 0.7 * TRANSITION_PADDING + 0.3 * TRANSITION_PADDING * this.hallwayTime;
    this.target = this.eye.clone();
  }

  get done(): boolean { return this.phase === 0; }
  get inPhase(): number { return this.phase; }

  step(dt: number): void {
    if (this.phase === 1) this.phase1(dt);
    else if (this.phase === 2) this.phase2(dt);
  }

  /** _updateShipChangeLocations, then EnforceMaxZoom while changingShip. */
  private phase1(dt: number): void {
    this.elapsed += dt;
    const progress = Math.min(this.elapsed / this.swapDuration, 1);
    const relevancy = RELEVANCY.map(([start, end, boost]) => {
      if (boost === 0) return 0;
      const spike = end - start;
      const front = Math.min(Math.max(progress - start, 0) / spike, 0.5);
      const back = Math.min(Math.max(progress - (end - spike / 2), 0) / spike, 0.5);
      return boost * Math.pow(Math.max(front - back, 0), 1 + PATH_BELL_CURVE_CONST / 100);
    });
    const total = relevancy.reduce((a, b) => a + b, 0);
    if (total !== 0) {
      const sum = new THREE.Vector3();
      this.map.forEach((point, i) => { if (relevancy[i]) sum.addScaledVector(point, relevancy[i]!); });
      this.target = sum.multiplyScalar(1 / total);
      if (this.elapsed > this.swapDuration) {
        const threshold = (PHASE_2_START_THRESHOLD * this.swapRadius) ** 2;
        if (this.eye.distanceToSquared(this.target) < threshold || this.elapsed > this.swapDuration + this.padding) this.endPhase1(dt);
      }
      // the focal point: from the old ship's to the new, dipping under the hallway
      const remapped = Math.min(Math.max(progress - TRANSITION_TIME_REMAP[0], 0) / (TRANSITION_TIME_REMAP[1] - TRANSITION_TIME_REMAP[0]), 1);
      let lerpValue: number;
      if (remapped < FP_SWAP_TIMING) lerpValue = FP_SWAP_VALUE * Math.pow((1 / FP_SWAP_TIMING) * remapped, FP_SWAP_SPEED);
      else lerpValue = 1 - (1 - FP_SWAP_VALUE) * Math.pow((1 / FP_SWAP_TIMING) * Math.max(2 * FP_SWAP_TIMING - remapped, 0), FP_SWAP_SPEED);
      const linearRelevancy = 1 - 0.2 * (0.5 - Math.abs(0.5 - lerpValue));
      lerpValue = lerpValue < 0.5 ? 2 * lerpValue ** 2 : 0.5 + 2 * (lerpValue - 0.5) * (1 - (lerpValue - 0.5));
      const linear = this.lastShip.clone().lerp(this.shipFocal, lerpValue);
      const floor = this.lastShip.clone().lerp(this.shipFocal, 0.5).add(new THREE.Vector3(0, -(500 + 500 * this.hallwayTime), 0));
      this.at.copy(floor.lerp(linear, linearRelevancy));
    }
    if (this.phase === 1) this.eye.lerp(this.target, perFrame(CAMERA_FOLLOW_SPEED / 100, dt));
  }

  /** _EndShipSwapping: the speed the eye had, kept into phase 2. */
  private endPhase1(dt: number): void {
    const lerped = this.eye.clone().lerp(this.target, perFrame(CAMERA_FOLLOW_SPEED / 100, dt));
    this.camSpeed = lerped.sub(this.eye);
    this.phase = 2;
    this.phase2Elapsed = 0;
  }

  /** EnforceMaxZoom after the swap: the kept speed dies away while the eye is drawn onto its resting place. */
  private phase2(dt: number): void {
    this.phase2Elapsed += dt;
    const e = this.phase2Elapsed;
    this.at.copy(this.shipFocal);
    const rest = this.rest();
    if (e >= PHASE_2_DURATION) { this.eye.copy(rest); this.phase = 0; return; }
    const target = this.eye.clone().add(this.camSpeed.clone().multiplyScalar(dt * 60));
    const blendRamp = (PHASE_1_TO_2_BLEND_DURATION - e) / PHASE_1_TO_2_BLEND_DURATION;
    this.camSpeed.multiplyScalar(Math.pow(0.6 + 0.4 * blendRamp, dt * 60));
    const progress = (PHASE_2_DURATION - e) / PHASE_2_DURATION;
    // (the client's lerp by 1 - progress each update, at its own frame rate: per 1/60 s here, as the speed's decay)
    this.eye.copy(target.lerp(rest, perFrame(1 - progress, dt)));
    if (this.eye.distanceToSquared(rest) < 5) this.phase = 0;
  }
}
