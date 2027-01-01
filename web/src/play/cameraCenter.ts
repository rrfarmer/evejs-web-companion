import { PerspectiveCamera } from "three";

/** BaseCamera.UpdateProjection. Keep the control angle intact for wheel
 * input and mode switches. On a wide desktop the centered camera scales
 * the vertical angle. The offset camera scales the frustum extents. */
export class SpaceCamera extends PerspectiveCamera {
  constructor() {
    super(180 / Math.PI, 1, 6, 1e13);
  }

  override updateProjectionMatrix() {
    const k = Math.min(1, 1.6 / this.aspect);
    const half = this.fov * Math.PI / 360;
    this.zoom = k === 1 ? 1 : this.view?.enabled ? 1 / k : Math.tan(half) / Math.tan(half * k);
    super.updateProjectionMatrix();
  }
}

/** Camera Center uses a percentage of half the desktop width. Positive moves the focus right. */
export function cameraCenterPercent(value: number): number {
  return Number.isFinite(value) ? Math.max(-100, Math.min(100, value)) : 0;
}

export function cameraCenterShift(width: number, percent: number): number {
  return cameraCenterPercent(percent) * width / 200;
}

/** The space canvas flips X, so a rightward shift on screen requires viewing farther right in the
 * original frustum. A view offset keeps the orbit, field of view and distances unchanged. */
export function setSpaceProjection(camera: PerspectiveCamera, width: number, height: number, percent: number): void {
  if (!(width > 0 && height > 0)) return;
  const shift = cameraCenterShift(width, percent);
  if (shift) camera.setViewOffset(width, height, shift, 0, width, height);
  else {
    camera.aspect = width / height;
    camera.clearViewOffset();
  }
}

/** Projection for picking and screen labels on the mirrored canvas, including the off-centre term. */
export function screenCamera(camera: PerspectiveCamera, mirror: PerspectiveCamera): PerspectiveCamera {
  mirror.matrixWorld.copy(camera.matrixWorld);
  mirror.matrixWorldInverse.copy(camera.matrixWorldInverse);
  mirror.projectionMatrix.copy(camera.projectionMatrix);
  const e = mirror.projectionMatrix.elements;
  e[0] = -e[0]!; e[4] = -e[4]!; e[8] = -e[8]!; e[12] = -e[12]!;
  mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
  return mirror;
}
