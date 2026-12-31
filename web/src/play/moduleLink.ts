type SlotBar = { slotElement(moduleID: number): HTMLElement | null };
type WeaponBar = { linkedWeapon(moduleID: number): { targetID: number; icon: HTMLElement } | null };

function centre(element: Element | undefined | null): string | null {
  const rect = element?.getBoundingClientRect();
  if (!rect?.width || !rect.height) return null;
  return `${rect.left + rect.width / 2},${rect.top + rect.height / 2}`;
}

/** bracketMgr.ShowHairlinesForModule and Weapon.OnMouseEnterWeapon. Resolve
 * the current assignment from the target bar, which can appear after a click,
 * change during a cycle or outlive a module's activation (successful ECM).
 * The flight frame owns the 50 ms updates, so a dock can't leave a timer. */
export class ModuleLink {
  private moduleID: number | null = null;
  private reverse = false;
  private due = 0;
  private icon: HTMLElement | null = null;
  private animation: Animation | null = null;
  private readonly line: SVGPolylineElement;
  private readonly trace: SVGPolylineElement;
  readonly root: SVGSVGElement;

  constructor() {
    const ns = "http://www.w3.org/2000/svg";
    this.root = document.createElementNS(ns, "svg");
    this.root.setAttribute("class", "module-hairlines");
    this.root.setAttribute("fill", "none");
    this.line = document.createElementNS(ns, "polyline");
    this.line.setAttribute("class", "hl-line");
    this.trace = document.createElementNS(ns, "polyline");
    this.trace.setAttribute("class", "hl-trace");
    // Keep the trace one percent of the path as its screen length changes.
    this.trace.setAttribute("pathLength", "100");
    this.trace.setAttribute("stroke-dasharray", "1 200");
    this.root.append(this.line, this.trace);
  }

  hover(moduleID: number | null, reverse = false): void {
    this.clear();
    this.moduleID = moduleID;
    this.reverse = reverse;
    this.due = 0;
  }

  private hideLine(): void {
    if (!this.animation) return;
    this.animation.cancel();
    this.animation = null;
    this.root.style.display = "none";
  }

  private clear(): void {
    this.icon?.classList.remove("tb-linked");
    this.icon = null;
    this.hideLine();
  }

  update(now: number, enabled: boolean, rack: SlotBar, targets: WeaponBar, brackets: ReadonlyMap<number, HTMLElement>): void {
    const id = this.moduleID;
    if (id === null) return;
    if (!enabled) { this.clear(); this.due = 0; return; }
    if (now < this.due && (!this.icon || this.icon.isConnected)) return;
    this.due = now + 50;
    const weapon = targets.linkedWeapon(id);
    if (!weapon) { this.clear(); return; }
    if (weapon.icon !== this.icon) {
      this.clear();
      this.icon = weapon.icon;
      this.icon.classList.add("tb-linked");
    }
    const a = centre(rack.slotElement(id));
    const b = centre(brackets.get(weapon.targetID));
    const c = centre(weapon.icon);
    if (!a || !b || !c) { this.hideLine(); return; }
    const points = `${a} ${b} ${c}`;
    if (this.line.getAttribute("points") !== points) {
      this.line.setAttribute("points", points);
      this.trace.setAttribute("points", points);
    }
    if (this.animation) return;
    this.root.style.display = "block";
    const offsets = this.reverse ? ["-99px", "0px"] : ["0px", "-100px"];
    this.animation = this.trace.animate({ strokeDashoffset: offsets }, { duration: 1000, easing: "linear", fill: "forwards" });
  }
}
