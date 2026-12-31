/** Place a measured Help Pointer caption next to its control, even on a HUD
 * dragged to the edge or a scanner wider than the remaining viewport. */
export function pointerCaption(
  rect: Pick<DOMRect, "left" | "right" | "top" | "bottom">,
  width: number, height: number, screenWidth: number, screenHeight: number,
) {
  const gap = 2;
  const fit = (value: number, end: number) => Math.max(gap, Math.min(value, end - gap));
  const top = fit(rect.top, screenHeight - height);
  if (rect.right + width + 2 * gap <= screenWidth)
    return { left: rect.right + gap, top };
  // Keep the gauges beside a broad rack clear when its right edge is near the screen edge.
  const above = rect.top - height - gap;
  const below = rect.bottom + gap;
  const left = fit(rect.right - width, screenWidth - width);
  const beside = rect.left - width - gap;
  if (rect.right - rect.left < width && beside >= gap) return { left: beside, top };
  if (above >= gap) return { left, top: above };
  if (below + height + gap <= screenHeight) return { left, top: below };
  if (beside >= gap) return { left: beside, top };
  return { left, top };
}
