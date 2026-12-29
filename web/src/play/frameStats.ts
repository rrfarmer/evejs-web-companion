/** Sample submissions from the active ThreeJS scene, independently of browser paint callbacks. */
export type FlightScene = "Hangar" | "Space";
export interface FrameStats {
  readonly scene: FlightScene;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly ms: number;
}

const PAUSE_MS = 2500;
export class FrameWindow {
  private scene: FlightScene | null = null;
  private width = 0;
  private height = 0;
  private start = 0;
  private end = 0;
  private intervals = 0;
  private latest: FrameStats | null = null;

  frame(scene: FlightScene, width: number, height: number, time: number): void {
    if (this.scene !== scene || this.end > time || time - this.end > PAUSE_MS) {
      this.start = time;
      this.intervals = 0;
      this.latest = null;
    } else if (time > this.end) {
      this.intervals++;
    }
    this.scene = scene;
    this.width = width;
    this.height = height;
    this.end = time;
  }

  take(now: number): FrameStats | null {
    if (!this.scene || now - this.end > PAUSE_MS) return null;
    if (this.intervals) {
      const ms = (this.end - this.start) / this.intervals;
      this.latest = { scene: this.scene, width: this.width, height: this.height, fps: 1000 / ms, ms };
      this.intervals = 0;
      this.start = this.end;
    }
    return this.latest;
  }
}

const listeners = new Set<FrameWindow>();
export function recordFrame(scene: FlightScene, canvas: Pick<HTMLCanvasElement, "width" | "height">): void {
  if (!listeners.size) return;
  const now = performance.now();
  for (const window of listeners) window.frame(scene, canvas.width, canvas.height, now);
}

export function monitorFrames(receive: (sample: FrameStats | null) => void): () => void {
  const readings = new FrameWindow();
  listeners.add(readings);
  const timer = setInterval(() => receive(readings.take(performance.now())), 500);
  return () => {
    listeners.delete(readings);
    clearInterval(timer);
  };
}
