import type { PerspectiveCamera } from "three";

// The scene is horizontally mirrored on screen. Read the vertical components
// of screen right, up and forward after the camera has adopted the ship's bank.
export function attitude(world: readonly number[]) {
  const pitch = Math.asin(Math.min(1, Math.max(-1, -world[9]!)));
  const roll = Math.hypot(world[1]!, world[5]!) < 1e-6 ? 0 : Math.atan2(-world[1]!, world[5]!);
  return { pitch, roll };
}

/** Small heading reference and pitch ladder. It is entirely display-side
 * and never intercepts aiming, scanning, steering or drag gestures. */
export class PovInstrument {
  readonly root = document.createElement("canvas");
  private readonly ctx = this.root.getContext("2d");
  private last = "";

  constructor() {
    this.root.width = 520;
    this.root.height = 440;
    this.root.className = "pov-instrument";
    this.root.setAttribute("aria-label", "First person attitude indicator");
    this.root.hidden = true;
  }

  draw(camera: PerspectiveCamera, height: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const { pitch, roll } = attitude(camera.matrixWorld.elements);
    const degrees = pitch * 180 / Math.PI;
    const key = [Math.round(degrees * 40), Math.round(roll * 500), camera.fov, height].join("/");
    if (key === this.last) return;
    this.last = key;
    const focal = height / 2 / Math.tan(camera.fov * Math.PI / 360);
    ctx.setTransform(2, 0, 0, 2, 260, 220);
    ctx.clearRect(-130, -110, 260, 220);
    ctx.strokeStyle = ctx.fillStyle = "#e3faff";
    ctx.lineWidth = 1;
    ctx.font = "11px sans-serif";
    ctx.textBaseline = "middle";
    ctx.save();
    ctx.rotate(roll);
    const spacing = camera.fov < 20 ? 1 : camera.fov < 45 ? 2 : 5;
    for (let tick = Math.ceil((degrees - 15) / spacing) * spacing; tick <= degrees + 15; tick += spacing) {
      if (Math.abs(tick) > 90) continue;
      const y = focal * Math.tan(pitch - tick * Math.PI / 180);
      if (Math.abs(y) >= 95) continue;
      ctx.globalAlpha = 0.78 * Math.min(1, (95 - Math.abs(y)) / 36);
      const width = tick === 0 ? 75 : 54;
      ctx.setLineDash(tick < 0 ? [4, 3] : []);
      ctx.beginPath();
      for (const side of [-1, 1]) {
        ctx.moveTo(side * 24, y);
        ctx.lineTo(side * width, y);
        ctx.lineTo(side * width, y + Math.sign(tick) * 4);
      }
      ctx.stroke();
      ctx.fillText(String(tick) + "°", width + 7, y);
    }
    ctx.restore();
    ctx.beginPath();
    ctx.moveTo(-17, 0); ctx.lineTo(-6, 0); ctx.lineTo(0, 5); ctx.lineTo(6, 0); ctx.lineTo(17, 0);
    ctx.stroke();
    ctx.fillRect(-1, -2, 2, 2);
  }
}
