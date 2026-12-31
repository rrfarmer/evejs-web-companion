import { hudSettingNow, setHudSetting } from "../store/hudSettings.ts";
import type { CameraMode } from "./flightCamera.ts";

/** tactical.IsTacticalOverlayActive and _SetTacticalOverlayActive. Orbit and
 * tactical remember separate choices. POV and jump have no writable setting. */
export class TacticalOverlayPreference {
  camera: CameraMode | "jump" = "orbit";

  get setting(): "viewTactical" | "viewTactical_camTactical" | null {
    if (this.camera === "orbit") return "viewTactical";
    if (this.camera === "tactical") return "viewTactical_camTactical";
    return null;
  }

  get active(): boolean {
    const key = this.setting;
    return key !== null && hudSettingNow(key);
  }

  visible(uiHidden: boolean): boolean {
    return !uiHidden && this.active;
  }

  toggle(): void {
    const key = this.setting;
    if (key !== null) setHudSetting(key, !hudSettingNow(key));
  }
}
