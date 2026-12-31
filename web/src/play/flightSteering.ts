import { Vector3, type Quaternion } from "three";

/** The command names also supply the rows in the legacy first-person camera hint. */
export type SteeringKey = "up" | "down" | "left" | "right";
export const FLIGHT_KEYS: Readonly<Record<string, SteeringKey>> = {
  CmdFlightControlsUp: "up", CmdFlightControlsDown: "down", CmdFlightControlsLeft: "left", CmdFlightControlsRight: "right",
};

type Key = Pick<KeyboardEvent, "code" | "ctrlKey" | "shiftKey" | "altKey" | "metaKey">;
type Axes = { yaw: number; pitch: number };
const modifiers = (e: Key) => Number(e.ctrlKey) + 2 * Number(e.altKey) + 4 * Number(e.shiftKey) + 8 * Number(e.metaKey);
const decay = (v: number, dt: number) => Math.sign(v) * Math.max(0, Math.abs(v) - 1.2 * dt);

/** KeyboardControls and FlightSimulation use simulation time, including the 400 ms
 * interval between CmdSteerDirection calls. Inputs continue to ramp between calls. */
export class FlightSteering {
  private readonly keys = new Map<string, { direction: SteeringKey; mods: number }>();
  private mods = 0;
  private time: number | null = null;
  private sent = -Infinity;
  private pending = false;
  private pitch = 0;
  private yaw = 0;

  get active() { return !!(this.keys.size || this.pitch || this.yaw || this.pending); }

  keyDown(e: Key, direction?: SteeringKey) {
    this.mods = modifiers(e);
    if (direction) this.keys.set(e.code, { direction, mods: this.mods });
  }

  keyUp(e: Key) {
    this.keys.delete(e.code);
    this.mods = modifiers(e);
  }

  clear() {
    this.keys.clear();
    this.mods = 0;
    this.pending = false;
    this.pitch = this.yaw = 0;
  }

  reset() {
    this.clear();
    this.sent = -Infinity;
    this.time = null;
  }

  step(mode: string, now: number): Axes | null {
    if (!Number.isFinite(now) || (this.time !== null && now < this.time)) {
      this.reset();
      return null;
    }
    const dt = this.time === null ? 0 : Math.min(.25, (now - this.time) / 1000);
    this.time = now;
    if (mode !== "ORBIT" && mode !== "FOLLOW" && mode !== "GOTO") {
      this.pending = false;
      this.yaw = this.pitch = 0;
      return null;
    }
    if (!dt || !this.active) return null;
    this.pitch = decay(this.pitch, dt);
    this.yaw = decay(this.yaw, dt);
    let up = false, down = false, right = false, left = false;
    for (const { direction, mods } of this.keys.values()) {
      // commandForKey already checked the binding on key down. Ignore extra
      // modifiers and a released required modifier, even if a key stays down.
      if (this.mods !== mods) continue;
      if (direction === "up") up = true;
      if (direction === "down") down = true;
      if (direction === "right") right = true;
      if (direction === "left") left = true;
    }
    if (up) this.pitch = Math.max(-1.3, this.pitch - 2.2 * dt);
    if (down) this.pitch = Math.min(1.3, this.pitch + 2.2 * dt);
    if (right) this.yaw = Math.max(-1.3, this.yaw - 2.2 * dt);
    if (left) this.yaw = Math.min(1.3, this.yaw + 2.2 * dt);
    this.pending ||= !!(this.pitch || this.yaw);
    if (!this.pending || this.sent + 400 >= now) return null;
    this.sent = now;
    this.pending = false;
    return { yaw: this.yaw, pitch: this.pitch };
  }
}

/** Transform the pilot's yaw and pitch into a direction in the park's axes.
 * In first person the controls use the entire ship orientation, including bank.
 * SpaceView renders the hull with a half turn about Y and negates world Z. */
export function steeringDirection(holder: Quaternion, { yaw, pitch }: Axes, firstPerson: boolean): Vector3 {
  if (firstPerson) {
    const local = new Vector3(-Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    local.applyQuaternion(holder);
    local.z = -local.z;
    return local;
  }
  // Orbit and tactical stay level with the world. Pitch stops at the poles.
  const heading = new Vector3(0, 0, 1).applyQuaternion(holder);
  const bearing = Math.atan2(heading.x, -heading.z);
  const elevation = Math.asin(Math.max(-1, Math.min(1, heading.y)));
  const p = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, pitch - elevation));
  const x = Math.sin(yaw), z = Math.cos(yaw) * Math.cos(p);
  return new Vector3(x * Math.cos(bearing) + z * Math.sin(bearing),
    -Math.cos(yaw) * Math.sin(p), z * Math.cos(bearing) - x * Math.sin(bearing));
}
