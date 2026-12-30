import { fmtDist } from "../space/overview.ts";

/** InSpaceBracketTooltip keeps the order and hit areas picked on entry. Only
 * the values in each row change while the pointer is over the list. */
export class BracketUpdates<T extends { itemID: number }> {
  private nextUpdate = 0;
  readonly objects = new Map<number, (entity: T) => void>();
  readonly sites: (() => boolean)[] = [];

  /** False retires the list. A vanished object must never leave a clickable row. */
  refresh(now: number, entities: readonly T[]): boolean {
    if (now < this.nextUpdate) return true;
    this.nextUpdate = now + 500;
    if (this.objects.size) {
      let count = 0;
      for (const entity of entities) {
        const update = this.objects.get(entity.itemID);
        if (!update) continue;
        update(entity);
        if (++count === this.objects.size) break;
      }
      if (count !== this.objects.size) return false;
    }
    return this.sites.every(update => update());
  }
}

export function bracketRowText(name: string, metres: number, compact: boolean) {
  const distance = metres > 0 && Number.isFinite(metres) ? fmtDist(metres) : "";
  return {
    label: compact && distance ? name + " " + distance : name,
    column: compact ? "" : distance,
  };
}

interface RowValues {
  name: string;
  metres: number;
  tag?: string;
  broadcast?: { icon: string; hint: string } | null;
  selected?: boolean;
}

/** Retain the actual targets of pointerdown, click and the held radial menu. */
export function bracketRow(compact: boolean) {
  const icon = document.createElement("div");
  icon.className = "bo-row";
  const label = document.createElement("div");
  label.className = "bo-label";
  const text = document.createElement("span");
  text.className = "bo-text";
  const main = document.createElement("span");
  const tag = document.createElement("b");
  text.append(main, tag);
  label.append(text);
  const distance = document.createElement("div");
  distance.className = "bo-dist";
  const parts = compact ? [icon, label] : [icon, label, distance];
  let signal: HTMLImageElement | null = null;

  function update(values: RowValues) {
    const value = bracketRowText(values.name, values.metres, compact);
    if (main.textContent !== value.label) main.textContent = value.label;
    if (distance.textContent !== value.column) distance.textContent = value.column;
    if (tag.textContent !== (values.tag ?? "")) tag.textContent = values.tag ?? "";
    icon.classList.toggle("bo-selected", !!values.selected);
    const broadcast = values.broadcast;
    if (broadcast) {
      if (!signal) {
        signal = document.createElement("img");
        signal.className = "bo-broadcast";
        signal.alt = "";
        label.prepend(signal);
      }
      const src = "/client-res/ui/texture/" + broadcast.icon;
      if (signal.getAttribute("src") !== src) signal.src = src;
      if (signal.title !== broadcast.hint) signal.title = broadcast.hint;
    } else if (signal) {
      signal.remove();
      signal = null;
    }
  }
  return { icon, label, distance, parts, update };
}
