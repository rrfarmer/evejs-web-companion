import type { CameraMode } from "./flightCamera.ts";
import { isEmptySystem, ZARZAKH } from "../bridge/systemRestrictions.ts";

type Store = Pick<Storage, "getItem" | "setItem">;

/** SpaceView.GetRegisteredCameraID and evecamera.locationalcamera. A
 * restricted orbit ID becomes the regular orbit on returning to normal
 * space. The HUD groups all three IDs under the same Orbit button. */
export function cameraIDForSystem(mode: CameraMode, system: number | null) {
  if (isEmptySystem(system)) return "shiporbitabyssalspace";
  if (system === ZARZAKH) return "shiporbithazard";
  return mode === "orbit" ? "shiporbit" : mode;
}

function selectedMode(id: string | null): CameraMode {
  return id === "tactical" || id === "pov" ? id : "orbit";
}

/** settings.char.ui.spaceCameraID. Only the registered space camera is
 * persistent. Entry, undock, explosion and tunnel shots have no saved ID. */
export class RegisteredCamera {
  private readonly key: string | null;
  private readonly store?: Store;
  private id: string | null = null;

  constructor(pilot: number | null | undefined, store?: Store) {
    this.key = pilot && pilot > 0 && Number.isSafeInteger(pilot) ? "flight.pilot." + pilot + ".spaceCameraID" : null;
    if (!this.key) return;
    try {
      this.store = store ?? globalThis.localStorage;
      this.id = this.store?.getItem(this.key) ?? null;
    } catch { /* Still remember the selection during this flight. */ }
  }

  current(system: number | null, structure = false): CameraMode {
    if (structure || system === null) return "orbit";
    return selectedMode(cameraIDForSystem(selectedMode(this.id), system));
  }

  activate(mode: CameraMode, system: number | null): CameraMode {
    if (system === null) return "orbit";
    const id = cameraIDForSystem(mode, system);
    if (id !== this.id) {
      this.id = id;
      if (this.key) {
        try { this.store?.setItem(this.key, id); } catch { /* session only */ }
      }
    }
    return selectedMode(id);
  }
}
