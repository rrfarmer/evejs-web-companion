// uihighlighting/ui/uipointereffect.py starts a three-pass HighlightGauge in
// hpGauges.py immediately and again every 6500 ms until the line is dismissed.
const GAUGES = ["blinkShieldGauge", "blinkArmorGauge", "blinkStructureGauge"] as const;
export const GAUGE_GUIDANCE_PERIOD = 6500;
export const GAUGE_SWEEP_TEXTURE = "/client-res/ui/texture/classes/animations/swoopgradient.png";

export function guidedGauges(effects: readonly string[]): number[] {
  return GAUGES.flatMap((effect, index) => effects.includes(effect) ? [index] : []);
}

/** The right side of the dial is the high rack. Keep the lesson on the open side instead. */
export function dialCaption(rect: Pick<DOMRect, "top" | "bottom" | "left" | "width">,
  width: number, height: number, viewportWidth: number, viewportHeight: number) {
  const inside = (n: number, space: number) => Math.max(2, Math.min(n, space - 2));
  const center = rect.left + rect.width / 2;
  const left = inside(center - width / 2, viewportWidth - width);
  const above = rect.top > viewportHeight - rect.bottom;
  const top = inside(above ? rect.top - height - 18 : rect.bottom + 18, viewportHeight - height);
  return { above, left, top, arrow: Math.max(8, Math.min(width - 8, center - left)) };
}

// The native secondary texture is rotated by 3π/4 and translated -1 to +2
// in texture space. Move the masked layer in the opposite direction.
export function gaugeSweeps(): Keyframe[] {
  const frame = (ms: number, translation: number) => ({
    offset: ms / GAUGE_GUIDANCE_PERIOD,
    transform: `rotate(-135deg) translateX(${translation}%)`,
  });
  return [0, 1000, 2000].flatMap(ms => [frame(ms, 100), frame(ms + 1000, -200)]).concat(frame(GAUGE_GUIDANCE_PERIOD, -200));
}

/** Overlay only the requested ticks. The underlying readings and red damage flashes continue independently. */
export function highlightHealthGauge(canvas: HTMLCanvasElement, index: number, texture: string): () => void {
  const layer = document.createElement("span");
  layer.dataset.guidedGauge = GAUGES[index];
  layer.setAttribute("aria-hidden", "true");
  Object.assign(layer.style, {
    position: "absolute", pointerEvents: "none", top: canvas.style.top, left: canvas.style.left,
    width: canvas.style.width, height: canvas.style.height, mask: `url("${texture}") 0 0 / 100% 100% no-repeat`,
  });
  const band = document.createElement("span");
  Object.assign(band.style, { position: "absolute", inset: "0", backgroundColor: "#4d93c1" });
  layer.appendChild(band);
  canvas.after(layer);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let current: Animation | undefined;
  function update() {
    current?.cancel();
    band.style.mask = reduced.matches ? "none" : `url("${GAUGE_SWEEP_TEXTURE}") 0 0 / 100% 100% no-repeat`;
    if (!reduced.matches) current = band.animate(gaugeSweeps(), { duration: GAUGE_GUIDANCE_PERIOD, iterations: Infinity });
  }
  update();
  reduced.addEventListener("change", update);
  return () => {
    reduced.removeEventListener("change", update);
    current?.cancel();
    layer.remove();
  };
}
