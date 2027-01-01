import type { PerspectiveCamera } from "three";
import { colorTheme } from "./colorThemes.ts";
import { hex, loadImage, tinted } from "./hudSprite.ts";

// The scene is horizontally mirrored on screen. Read the vertical components
// of screen right, up and forward after the camera has adopted the ship's bank.
export function attitude(world: readonly number[]) {
  const pitch = Math.asin(Math.min(1, Math.max(-1, -world[9]!)));
  const roll = Math.hypot(world[1]!, world[5]!) < 1e-6 ? 0 : Math.atan2(-world[1]!, world[5]!);
  return { pitch, roll };
}

/** The sight occupies a unit plane ten metres down the camera's forward axis.
 * Its texture is 500 square pixels, and the canvas is mirrored in space but not in the HUD. */
export function sightProjection(camera: PerspectiveCamera, width: number, height: number) {
  const p = camera.projectionMatrix.elements;
  const fov = camera.fov * Math.PI / 180;
  const focal = height * p[5]! / 2;
  const plane = 10_000 / width * fov ** 0.85;
  return { x: width * (1 + p[8]!) / 2, size: plane * focal / 10 };
}

/** Keep the pitch ladder vertical. Only the two outer markers bank with the horizon. */
export function sightAngles(camera: PerspectiveCamera) {
  const world = camera.matrixWorld.elements;
  const pitch = Math.asin(Math.max(-1, Math.min(1, -world[9]!)));
  // Vertical component of up cross the viewing axis. Screen right is the negative camera X.
  const rightY = camera.up.x * world[10]! - camera.up.z * world[8]!;
  return { ladder: 465 * pitch / Math.PI, bank: Math.asin(Math.max(-1, Math.min(1, rightY))) };
}

type Layers<T> = readonly [T, T, T];

async function sightImages(): Promise<Layers<HTMLImageElement>> {
  const camera = "/client-res/ui/texture/classes/camera/";
  return Promise.all([loadImage(camera + "crosshair.png"), loadImage(camera + "pitch.png"), loadImage(camera + "rotate.png")]);
}

/** Display-only sight. Its fallback remains available while local images load. */
export class PovInstrument {
  readonly root = document.createElement("canvas");
  private readonly ctx = this.root.getContext("2d");
  private last = "";
  private requested = false;
  private images?: Layers<HTMLImageElement>;
  private layers?: Layers<HTMLCanvasElement>;
  private center = NaN;
  private size = NaN;
  private theme = "";

  constructor() {
    this.root.width = 520;
    this.root.height = 440;
    this.root.className = "pov-instrument";
    this.root.setAttribute("aria-label", "First person attitude indicator");
    this.root.hidden = true;
    this.root.addEventListener("contextrestored", () => { this.last = ""; });
  }

  draw(camera: PerspectiveCamera, width: number, height: number, themeID: string) {
    if (!this.ctx || width <= 0 || height <= 0) return;
    const { x, size } = sightProjection(camera, width, height);
    if (this.center !== x) {
      this.center = x;
      this.root.style.left = x + "px";
    }
    if (!this.requested) {
      this.requested = true;
      void sightImages().then(images => { this.images = images; }).catch(() => { /* keep the drawn ladder */ });
    }
    if (!this.images) {
      this.drawFallback(camera, height, this.ctx);
      return;
    }
    if (this.size !== size) {
      this.size = size;
      this.root.style.width = this.root.style.height = size + "px";
    }
    if (!this.layers || this.theme !== themeID) {
      const color = hex(colorTheme(themeID).focus);
      const [crosshair, pitch, roll] = this.images;
      this.layers = [tinted(crosshair, color), tinted(pitch, color), tinted(roll, color)];
      this.theme = themeID;
      this.root.width = this.root.height = 500;
      this.last = "";
    }
    const { ladder, bank } = sightAngles(camera);
    const key = Math.round(ladder * 4) + "/" + Math.round(bank * 1000);
    if (key === this.last) return;
    this.last = key;
    const [crosshair, pitch, roll] = this.layers;
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 250, 250);
    ctx.clearRect(-250, -250, 500, 500);
    ctx.drawImage(crosshair, -250, -250, 500, 500);
    ctx.drawImage(pitch, -250, -250 + ladder, 500, 500);
    ctx.rotate(bank);
    ctx.drawImage(roll, -250, -250, 500, 500);
  }

  private drawFallback(camera: PerspectiveCamera, height: number, ctx: CanvasRenderingContext2D) {
    const { pitch, roll } = attitude(camera.matrixWorld.elements);
    const degrees = pitch * 180 / Math.PI;
    const key = [Math.round(degrees * 40), Math.round(roll * 500), camera.fov, camera.zoom, height].join("/");
    if (key === this.last) return;
    this.last = key;
    const focal = height * camera.projectionMatrix.elements[5]! / 2;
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
