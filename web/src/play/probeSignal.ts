import { resultColor } from "../bridge/probeResults.ts";

const clamp = (value: number) => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;

// ScanResultNew.Load draws both segments within the *current* signal. A
// decrease larger than the remaining signal leaves only the darker segment.
export function probeSignalBar(certainty: number, previous: number) {
  const now = Number.isFinite(certainty) ? Math.max(0, certainty) : 0;
  const before = Number.isFinite(previous) ? Math.max(0, previous) : 0;
  const delta = now - before;
  const change = Math.min(now, Math.abs(delta));
  return { base: clamp(delta > 0 ? before : now - change), end: clamp(now), gaining: delta > 0 };
}

// SetBrightness replaces HSV value without changing hue or saturation.
// Mixing the icon color directly with black dims the orange and green twice.
export function probeSignalStyle(certainty: number, previous: number): string {
  const { base, end, gaining } = probeSignalBar(certainty, previous);
  const color = resultColor(certainty);
  const rgb = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  const max = Math.max(...rgb);
  const hue = rgb.map(c => Math.round(255 * c / max)).join(" ");
  return `--cert:${color};--bar-hue:rgb(${hue});--base:${base * 100}%;--signal:${end * 100}%;--tail-light:${gaining ? 50 : 20}%`;
}

// One smooth entrance per scan, independent of distance refreshes and sorting.
export function revealSignal(row: HTMLTableRowElement, scan: number | null) {
  if (scan === null) return;
  let animation: Animation | undefined;
  let last: number | null = null;
  const draw = (next: number | null) => {
    if (last === next) return;
    last = next;
    animation?.cancel();
    if (next === null || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    animation = row.animate([{ backgroundSize: "0% 2px" }, { backgroundSize: "100% 2px" }],
      { duration: 500, easing: "ease-in-out" });
  };
  draw(scan);
  return { update: draw, destroy() { animation?.cancel(); } };
}
