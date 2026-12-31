import { createSignal, type ReadableSignal } from "../store/signals.ts";
import { hideLabelShortcutTooltip } from "./labelShortcutTooltip.ts";
import { cameraCenterShift } from "./cameraCenter.ts";

export const LEGACY_RACK_WIDTH = 512;
type Sides = { left: number; right: number };

/** ShipUI's center moves between the utility controls and the far end of the rack.
 * On a desktop too small for both, keep the dial reachable. */
export function hudHorizontalOffset(desired: number, width: number, sides: Sides, fighters: boolean, drag = false, center = 0) {
  const half = width / 2;
  const room = Math.max(0, width - sides.left - sides.right);
  const min = sides.left + Math.min(180, room / 2) - half;
  const max = Math.max(min, half - LEGACY_RACK_WIDTH / 2 - (fighters ? 300 : 275) - sides.right);
  const wanted = Number.isFinite(desired) ? desired : 0;
  const result = Math.max(min, Math.min(max, wanted));
  return drag && Math.abs(result - center) <= 8 && min <= center && max >= center ? center : result;
}

/** Leave a small inset on both sides when a dragged gauge approaches the Neocom. */
export function legacyCaptionWidth(width: number, center: number, sides: Sides): number {
  const room = Math.min(center - sides.left, width - sides.right - center);
  return Math.min(800, Math.max(0, 2 * (room - 12)));
}

type Grab = { id: number; startX: number; offset: number; moved: boolean };

/** A character's saved offset is independent of temporary clamps from resizing or switching hulls. */
export class LegacyHudPosition {
  private readonly shift = createSignal(0);
  readonly offset: ReadableSignal<number> = this.shift;
  private sides: Sides = { left: 0, right: 0 };
  private key: string | null = null;
  private fighters = false;
  private cameraOffset = 0;
  private saved = 0;
  private grab: Grab | null = null;

  setPilot(id: number | null) {
    const key = id && id > 0 ? "companion.windows.shipuialignleftoffset." + id : null;
    if (key === this.key) return;
    this.grab = null;
    this.key = key;
    this.saved = 0;
    if (key) {
      try {
        const x = Number(localStorage.getItem(key));
        if (Number.isFinite(x)) this.saved = x;
      } catch { /* local storage may be disabled */ }
    }
    this.resize();
  }

  carrier(on: boolean) {
    this.fighters = on;
    this.resize();
  }

  resize(sides = this.sides, cameraOffset = this.cameraOffset) {
    this.sides = sides;
    this.cameraOffset = cameraOffset;
    const center = cameraCenterShift(innerWidth, this.cameraOffset);
    const wanted = this.grab?.moved ? this.shift.get() : center + this.saved;
    this.shift.set(hudHorizontalOffset(wanted, innerWidth, sides, this.fighters));
  }

  bind(root: HTMLElement, cap: HTMLElement, click: (ctrl: boolean) => void) {
    const off = this.offset.subscribe(x => root.style.left = x ? `calc(50% + ${x}px)` : "");
    this.resize();
    let dragged = false;
    cap.addEventListener("pointerdown", e => {
      if (e.button !== 0 || !e.isPrimary || this.grab) return;
      e.stopPropagation();
      dragged = false;
      this.grab = { id: e.pointerId, startX: e.clientX, offset: this.shift.get(), moved: false };
      cap.setPointerCapture(e.pointerId);
    });
    cap.addEventListener("pointermove", e => {
      const g = this.grab;
      if (!g || g.id !== e.pointerId || !g.moved && g.startX === e.clientX) return;
      if (!g.moved) hideLabelShortcutTooltip();
      dragged = g.moved = true;
      const center = cameraCenterShift(innerWidth, this.cameraOffset);
      this.shift.set(hudHorizontalOffset(g.offset + e.clientX - g.startX, innerWidth, this.sides, this.fighters, true, center));
    });
    cap.addEventListener("pointerup", e => {
      if (e.pointerId !== this.grab?.id) return;
      const old = this.grab;
      this.grab = null;
      if (!old.moved) return;
      this.saved = this.shift.get() - cameraCenterShift(innerWidth, this.cameraOffset);
      if (this.key) {
        try { localStorage.setItem(this.key, String(this.saved)); } catch { /* keep it for this flight */ }
      }
    });
    const cancel = (e: PointerEvent) => {
      if (this.grab?.id !== e.pointerId) return;
      this.grab = null;
      this.resize();
    };
    cap.addEventListener("lostpointercapture", cancel);
    cap.addEventListener("pointercancel", cancel);
    cap.addEventListener("click", e => {
      e.stopPropagation();
      if (!dragged) click(e.ctrlKey);
      dragged = false;
    });
    return off;
  }
}
