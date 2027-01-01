export type ZoomDirection = -1 | 1;
export interface ZoomTarget { zoomStep(direction: ZoomDirection): void }

interface Views {
  planetOpen: boolean;
  planet: ZoomTarget | undefined;
  starMap: ZoomTarget | null;
  mapInFront: boolean;
  activeSystemMap: ZoomTarget | null;
  dockMap: { zoom(direction: ZoomDirection): boolean } | null;
}

/** eveCommands._Zoom. An open planet or foreground star map covers the
 * window layer. Otherwise a focused solar system window takes the step.
 * Returning false leaves it for the ordinary space camera. */
export function zoomOverSpace(direction: ZoomDirection, views: Views): boolean {
  if (views.planetOpen) {
    views.planet?.zoomStep(direction);
    return true;
  }
  if (!views.mapInFront || !views.starMap) {
    if (views.activeSystemMap) {
      views.activeSystemMap.zoomStep(direction);
      return true;
    }
    if (views.dockMap?.zoom(direction)) return true;
  }
  if (!views.starMap) return false;
  views.starMap.zoomStep(direction);
  return true;
}

/** eveCommands._Zoom simulates one notch. PlanetCameraController.ZoomBy
 * converts the scroll to an input for BaseCamera.Zoom. */
export function planetZoomDelta(direction: ZoomDirection) {
  return direction * 120 * .0005;
}
