type Box = Pick<DOMRectReadOnly, "left" | "top" | "width" | "height">;
type Screen = Pick<Box, "width" | "height">;

const POINTER_HALF = 12; // FrameWithPointer uses a 24 px sprite, 16 px outside the frame.
const POINTER_REACH = 16;
const POINTER_GAP = 9;
const GAP = 4;

/** Slide along the current edge first. Keep the pointer aimed at the middle
 * of the control if possible, otherwise at a point inside its bounds. */
function slide(start: number, size: number, limit: number, owner: number, span: number, low: number, high: number) {
  const center = owner + span / 2;
  const inset = Math.min(POINTER_HALF, span / 2);
  const candidates = [Math.ceil(high + GAP), Math.floor(low - GAP - size)];
  candidates.sort((a, b) => Math.abs(a - start) - Math.abs(b - start));
  for (const position of candidates) {
    if (position < 0 || position + size > limit) continue;
    const point = Math.max(position + POINTER_HALF, Math.min(center, position + size - POINTER_HALF));
    if (point >= owner + inset && point <= owner + span - inset) {
      return { position, pointer: Math.round(point - position - POINTER_HALF) };
    }
  }
  return null;
}

/** A tall panel can have too little room above and below a long row.
 * Use a side pointer, staying as close to the owner as the icons allow. */
function beside(panel: Box, owner: Box, bar: Box, screen: Screen) {
  if (panel.height > screen.height) return null;
  const middle = owner.top + owner.height / 2;
  const top = Math.round(Math.max(0, Math.min(middle - panel.height / 2, screen.height - panel.height)));
  const pointerTop = Math.round(middle - top - POINTER_HALF);
  if (pointerTop < 0 || pointerTop + 2 * POINTER_HALF > panel.height) return null;
  const gap = middle + POINTER_HALF > bar.top && middle - POINTER_HALF < bar.top + bar.height ? POINTER_REACH : GAP;
  const right = Math.ceil(Math.max(owner.left + owner.width + POINTER_GAP, bar.left + bar.width + gap));
  const left = Math.floor(Math.min(owner.left - POINTER_GAP, bar.left - gap) - panel.width);
  if (right + panel.width <= screen.width && (left < 0 || owner.left + owner.width / 2 >= bar.left + bar.width / 2)) {
    return { left: right, top, side: "LEFT_2" as const, pointerTop };
  }
  return left >= 0 ? { left, top, side: "RIGHT_2" as const, pointerTop } : null;
}

/** Start from the regular pointer panel's choice, including its desktop edge
 * corrections. Keep the legacy effect icons readable while a tooltip is open. */
export function clearEffectTimers(
  panel: Box, owner: Box, bar: Box, screen: Screen,
): { left: number; top: number; side?: "LEFT_2" | "RIGHT_2"; pointerLeft?: number; pointerTop?: number } | null {
  const { left, top, width, height } = panel;
  const right = bar.left + bar.width, bottom = bar.top + bar.height;
  if (!bar.width || !bar.height || left >= right || left + width <= bar.left ||
      top >= bottom || top + height <= bar.top) return null;

  const above = top + height <= owner.top;
  if (above || top >= owner.top + owner.height) {
    const x = slide(left, width, screen.width, owner.left, owner.width, bar.left, right);
    if (x) return { left: x.position, top, pointerLeft: x.pointer };
    // A wide row can span the entire control. Leave room for the arrow too.
    const beyond = above ? Math.floor(bar.top - POINTER_REACH - height) : Math.ceil(bottom + POINTER_REACH);
    if (beyond >= 0 && beyond + height <= screen.height) return { left, top: beyond };
  } else {
    const y = slide(top, height, screen.height, owner.top, owner.height, bar.top, bottom);
    if (y) return { left, top: y.position, pointerTop: y.pointer };
    const beyond = left < owner.left ? Math.floor(bar.left - POINTER_REACH - width) : Math.ceil(right + POINTER_REACH);
    if (beyond >= 0 && beyond + width <= screen.width) return { left: beyond, top };
  }
  return beside(panel, owner, bar, screen);
}
