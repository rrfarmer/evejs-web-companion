import { stanceCommands, stanceName, type ShipStances } from "../bridge/shipStance.ts";
import { onShortcutsChanged, shortcutOf } from "./shortcutKeys.ts";
import { clientTexture } from "./window.ts";

/** Shared by the original and preview ship HUDs. The ship and cooldown come
 * from the pilot's bridge, so keyboard and pointer input have one owner. */
export class StanceButtons {
  private readonly root = document.createElement("div");
  private readonly stances: ShipStances;
  private readonly off: () => void;
  private readonly buttons: HTMLButtonElement[];
  private last = "";

  constructor(host: HTMLElement, stances: ShipStances, run: (command: string) => void) {
    this.stances = stances;
    this.root.className = "tactical-modes";
    this.root.setAttribute("role", "group");
    this.root.setAttribute("aria-label", "Tactical modes");
    this.root.hidden = true;
    this.buttons = stanceCommands.map(mode => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.stance = String(mode.id);
      button.addEventListener("click", () => run(mode.command));
      this.root.appendChild(button);
      return button;
    });
    for (const name of ["pointerdown", "mousedown", "dblclick", "click", "contextmenu"]) {
      this.root.addEventListener(name, event => event.stopPropagation());
    }
    this.off = onShortcutsChanged(() => { this.last = ""; });
    host.appendChild(this.root);
  }

  update(shipID: number | null) {
    const { hull, active, readError, pending } = this.stances;
    if (!hull || shipID !== hull.id) {
      if (!this.root.hidden) this.root.hidden = true;
      this.last = "";
      return;
    }
    const tenths = Math.ceil(this.stances.remainingMs() / 100);
    const key = [hull.type, active, pending, tenths, readError].join("/");
    if (this.last === key) return;
    this.last = key;
    this.root.hidden = false;
    stanceCommands.forEach((mode, index) => {
      const button = this.buttons[index]!;
      const label = stanceName(hull.type, mode);
      const shortcut = shortcutOf(mode.command);
      if (!button.firstElementChild) {
        const icon = document.createElement("img");
        icon.alt = "";
        icon.src = clientTexture(`res:/UI/Texture/Icons/${mode.icon}.png`);
        button.append(icon, document.createElement("span"));
      }
      const selected = active === mode.id;
      const hint = selected ? "Active" : pending === mode.id ? "Switching…" :
        tenths > 0 ? `${(tenths / 10).toFixed(1)} s` : shortcut;
      button.lastElementChild!.textContent = hint || label;
      button.setAttribute("aria-label", label);
      button.setAttribute("aria-pressed", String(selected));
      button.title = label + (shortcut ? " (" + shortcut + ")" : "") +
        (readError ? "\nCurrent mode unavailable. Choose a mode to refresh." : "");
      button.disabled = selected || pending !== null || tenths > 0;
    });
  }

  dispose() {
    this.off();
    this.root.remove();
  }
}
