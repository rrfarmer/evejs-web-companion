import { overshot } from "./hudAnimation.ts";

/** SlotsContainer.InitSlots animates only a change of ship. Regrouping, fitting,
 * remapping and crossing a gate in the same hull leave the controls in place. */
export class RackReveal {
  private ship: number | null = null;
  private earliest: number | null = null;
  private started: number | null = null;
  private lastFrame = 0;
  opacity = 1;

  /** Returns true once when the old buttons should fade out. */
  step(ship: number | null, ready: boolean, now: number, reduced: boolean): boolean {
    const changed = !!this.ship && !!ship && ship !== this.ship;
    if (ship) this.ship = ship;
    if (reduced) {
      this.opacity = 1;
      this.earliest = this.started = null;
      return false;
    }
    const fade = changed && this.opacity > 0;
    if (changed) {
      this.earliest = now + 1000;
      this.started = null;
    }
    if (this.earliest !== null) {
      if (this.started === null && ready) {
        // A late read still gets its reveal, without another second of delay.
        this.started = this.lastFrame = Math.max(this.earliest, now);
      }
      this.opacity = 0;
      if (this.started !== null && now > this.started) {
        this.started += Math.max(0, now - this.lastFrame - 200);
        this.lastFrame = now;
        this.opacity = Math.min(1, overshot((now - this.started) / 1000));
        if (this.opacity === 1) this.earliest = this.started = null;
      }
    }
    return fade;
  }
}

export function rackExitDelay(random = Math.random) { return 900 * random(); }

/** The departing rack is artwork only. Never retain slot event handlers,
 * drag targets, help links, running cycles or the active weapon-group button. */
export function fadeOldRack(box: HTMLElement): HTMLElement | null {
  // The attached fighter tray can hide this rack entirely.
  if (!box.getClientRects().length) return null;
  const copy = box.cloneNode(true) as HTMLElement;
  copy.inert = true;
  copy.setAttribute("aria-hidden", "true");
  copy.className = "retiring-slots";
  copy.style.translate = getComputedStyle(box).translate;
  delete copy.dataset.name;
  delete copy.dataset.uiPointer;
  for (const node of copy.querySelectorAll<HTMLElement>("[data-ui-pointer]")) delete node.dataset.uiPointer;
  for (const node of copy.querySelectorAll(".drag-only, .slot-glow, .slot-sweep, .legacy-reactivation")) node.remove();
  for (const icon of copy.querySelectorAll<HTMLElement>(".module-icon")) icon.style.opacity = "0.25";
  box.before(copy);
  for (const child of copy.children) {
    child.animate([{ opacity: .999 }, { opacity: 0 }], {
      duration: 100, delay: rackExitDelay(), easing: "linear", fill: "forwards",
    });
  }
  return copy;
}
