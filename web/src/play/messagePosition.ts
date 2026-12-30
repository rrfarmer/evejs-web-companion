import { trackMapDrag as trackPointerDrag } from "./mapDrag.ts";

export type MessageAlignment = "left" | "center" | "right";
export interface MessagePosition {
  readonly align: "TOPLEFT" | "CENTERTOP" | "TOPRIGHT";
  readonly textAlign: MessageAlignment;
  /** Gap from the anchored edge, or displacement from the center. */
  readonly left: number;
  /** The message grows upwards from this screen coordinate. */
  readonly topOffset: number;
}

export function readMessagePosition(json: string | null): MessagePosition | null {
  if (!json) return null;
  try {
    const p = JSON.parse(json);
    if (p && ["TOPLEFT", "CENTERTOP", "TOPRIGHT"].includes(p.align) && ["left", "center", "right"].includes(p.textAlign)
      && Number.isFinite(p.left) && Number.isFinite(p.topOffset)) return p;
  } catch { /* Ignore an interrupted write. */ }
  return null;
}

export function defaultMessagePosition(kind: "general" | "combat", height: number, hudTop: boolean, editingHeight = 0): MessagePosition {
  const general = hudTop ? height * 0.75 : Math.max(height * 0.2, 175);
  const combat = hudTop ? height * 0.7 : Math.max(height * 0.32, 225);
  let topOffset = kind === "general" ? general : combat;
  // Keep the lower example clear of the upper frame on compact displays.
  // Saved positions and ordinary notifications retain their original anchors.
  if (editingHeight && (kind === "general") === hudTop) {
    const above = hudTop ? combat : general;
    topOffset = Math.max(topOffset, above + editingHeight + 10);
  }
  return { align: "CENTERTOP", textAlign: "center", left: 0, topOffset };
}

interface Size { readonly width: number; readonly height: number }

/** Newest at the bottom. Preserve the 20 px step for ordinary messages and reserve
 * the actual height of longer lines or larger text before moving the next one up. */
export function combatMessageRows(heights: readonly number[]) {
  let bottom = 5;
  const offsets = heights.map(height => {
    const start = bottom;
    bottom += Math.max(20, Math.ceil(height));
    return start;
  });
  return { offsets, height: bottom + 5 };
}

const fit = (value: number, available: number) => Math.max(0, Math.min(value, available));

/** Keep the entire drag target accessible after a resize, without rewriting its saved anchor. */
export function messageRect(position: MessagePosition, area: Size, box: Size) {
  const width = Math.min(area.width, box.width);
  const room = area.width - width;
  const x = position.align === "TOPLEFT" ? position.left
    : position.align === "TOPRIGHT" ? room - position.left : room / 2 + position.left;
  return { left: fit(x, room), top: fit(position.topOffset - box.height, area.height - box.height), width };
}

export function messageAnchor(x: number, topOffset: number, room: number, alignment: MessageAlignment | "auto"): MessagePosition {
  const left = fit(x, room);
  const right = Math.max(0, room - left);
  // On a small display both edges may be within 200px. Keep the nearer one.
  const textAlign = alignment !== "auto" ? alignment
    : right < 200 && right < left ? "right" : left < 200 && left < right ? "left" : "center";
  if (textAlign === "left") return { align: "TOPLEFT", textAlign, left, topOffset };
  if (textAlign === "right") return { align: "TOPRIGHT", textAlign, left: right, topOffset };
  return { align: "CENTERTOP", textAlign, left: left - room / 2, topOffset };
}

/** Measure from the initial grab point, including across changes in anchor or line count.
 * Only the pointer that released a complete gesture can save a new position. */
export function dragMessage(
  start: PointerEvent, element: HTMLElement, alignment: MessageAlignment | "auto",
  preview: (position: MessagePosition | null) => void, save: (position: MessagePosition) => void,
): () => void {
  const box = element.getBoundingClientRect();
  const grabX = start.clientX - box.left, grabY = start.clientY - box.top;
  let next: MessagePosition | null = null;
  start.preventDefault();
  start.stopPropagation();
  return trackPointerDrag(window, start, {
    active: () => element.isConnected,
    move: event => {
      const height = element.offsetHeight;
      const y = fit(event.clientY - grabY, window.innerHeight - height);
      next = messageAnchor(event.clientX - grabX, y + height, window.innerWidth - element.offsetWidth, alignment);
      preview(next);
    },
    finish: commit => {
      if (commit && next) save(next);
      preview(null);
    },
  });
}
