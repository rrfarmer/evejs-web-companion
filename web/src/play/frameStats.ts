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

/** Only account for all render passes while the diagnostics window is listening. */
export interface RenderCounters {
  readonly calls: number;
  readonly triangles: number;
  readonly textures: number;
  readonly geometries: number;
}
type PassInfo = Pick<import("three").WebGLRenderer["info"], "autoReset" | "reset" | "memory" | "render">;
const observers = new Set<(stats: RenderCounters) => void>();

export function monitorRenderer(receive: (stats: RenderCounters) => void): () => void {
  observers.add(receive);
  return () => { observers.delete(receive); };
}

export function renderFlightFrame(
  scene: FlightScene, renderer: { info: PassInfo; domElement: HTMLCanvasElement }, render: () => void,
  frameComplete?: () => boolean,
): void {
  const info = observers.size ? renderer.info : null;
  if (!info) render();
  else {
    const reset = info.autoReset;
    info.autoReset = false;
    try {
      info.reset();
      render();
    } finally {
      info.autoReset = reset;
    }
  }
  // Leave any requested screenshot pending through a graphics interruption.
  if (frameComplete && !frameComplete()) return;
  if (info) {
    const { calls, triangles } = info.render;
    const { textures, geometries } = info.memory;
    const stats = { calls, triangles, textures, geometries };
    for (const receive of observers) receive(stats);
  }
  recordFrame(scene, renderer.domElement);
  if (pending?.scene === scene && !pending.started) {
    // Read now, before the browser discards the WebGL drawing buffer.
    const capture = pending;
    capture.started = true;
    try { renderer.domElement.toBlob(blob => capture.finish(blob), "image/png"); }
    catch { capture.finish(null); }
  }
}

interface Screenshot {
  readonly scene: FlightScene;
  started: boolean;
  finish: (blob: Blob | null) => void;
}
let pending: Screenshot | null = null;

/** A single frame from the specified Three.js scene. Never request desktop or tab capture. */
export function captureScene(scene: FlightScene, signal: AbortSignal): Promise<Blob | null> {
  if (pending || signal.aborted) return Promise.resolve(null);
  return new Promise(resolve => {
    const cancel = () => finish(null);
    const timeout = setTimeout(cancel, 5000);
    const finish = (blob: Blob | null) => {
      if (pending?.finish !== finish) return;
      pending = null;
      clearTimeout(timeout);
      signal.removeEventListener("abort", cancel);
      resolve(blob);
    };
    pending = { scene, started: false, finish };
    signal.addEventListener("abort", cancel, { once: true });
  });
}
