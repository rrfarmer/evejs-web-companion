import { directionalScannerSuppressed, probeScannerSuppressed, ZARZAKH } from "../bridge/systemRestrictions.ts";
import { shortcutOf } from "./shortcutKeys.ts";
import { hideLabelShortcutTooltip } from "./labelShortcutTooltip.ts";
import { playUiEvent } from "./uiAudio.ts";

/** HudButtonsCont suppresses the whole wheel only where probes, D-scan
 * and the solar system map are all unavailable. */
export function scannerButtonDisabled(system: number | null): boolean {
  return probeScannerSuppressed(system) && directionalScannerSuppressed(system) && system === ZARZAKH;
}

const tex = "/client-res/ui/texture/";
export const scannerActions = [
  { command: "OpenMoonScan", name: "Moon Probe and Analysis", icon: "icons/moonscan", path: "UI/Inflight/Scanner/MoonAnalysis" },
  { command: "OpenDirectionalScanner", name: "Directional Scanner", icon: "icons/d-scan", path: "UI/Inflight/Scanner/DirectionalScanner" },
  { command: "CmdToggleSolarSystemMap", name: "Solar System Map", icon: "classes/probescanner/solarsystemmapbutton", path: "UI/Map/MapPallet/btnSolarsystemMap" },
  { command: "ToggleProbeScanner", name: "Probe Scanner", icon: "icons/probe_scan", path: "UI/Inflight/Scanner/ProbeScanner" },
] as const;

export const SCANNER_STYLE = `
.hud-scanner-menu { position: fixed; width: 118px; height: 118px; z-index: 100010; pointer-events: auto;
  user-select: none; cursor: default; border-radius: 50%; color: white; }
.hud-scanner-menu::before { position: absolute; content: ""; inset: 7px; background: #000c;
  mask: url("${tex}classes/radialmenu/menushadow3.png") center / contain no-repeat; }
.hud-scanner-menu button { position: absolute; left: 17px; top: 0; width: 84px; height: 49px; min-height: 0; padding: 0;
  display: grid; place-items: center; background: transparent; border: 0; box-shadow: none; cursor: pointer;
  transform-origin: 42px 59px; clip-path: polygon(0 30%,25% 0,75% 0,100% 30%,59% 100%,41% 100%); }
.hud-scanner-menu button::before, .hud-scanner-menu button::after { position: absolute; inset: 0; content: "";
  mask: url("${tex}classes/radialmenu/slice_90.png") center / 100% 100% no-repeat; background: #1b252ef2; }
.hud-scanner-menu button::after { mask-image: url("${tex}classes/radialmenu/mouseover_90.png"); background: transparent; }
.hud-scanner-menu button.highlight::after, .hud-scanner-menu button:focus-visible::after { background: #aad2f08c; }
.hud-scanner-menu button:active::before { mask-image: url("${tex}classes/radialmenu/selected_90.png"); background: #719ab7; }
.hud-scanner-menu img { width: 32px; height: 32px; margin-top: 5px; z-index: 1; pointer-events: none; }
.hud-scanner-menu .action-label { position: absolute; bottom: calc(100% + 1px); left: 50%; transform: translateX(-50%);
  padding: 4px 16px; background: linear-gradient(90deg, transparent, #070a0cea 12% 88%, transparent);
  font: bold 14px/18px 'EVE Sans Neue','Segoe UI',sans-serif; white-space: nowrap; pointer-events: none; }
.hud-scanner-menu .action-label:empty { display: none; }
.ship-hud-root .legacy-button.scanner::after { position: absolute; content: ""; inset: 3px;
  background: url("${tex}classes/sensorsuite/radar_sweep.png") center / contain no-repeat; opacity: .65; }
.ship-hud-root .legacy-button.scanner:enabled:hover::after { animation: scanner-sweep 2s linear infinite; }
@keyframes scanner-sweep { to { transform: rotate(360deg); } }
`;

/** The compact ship menu accepts a press-drag-release or a click followed by a choice. */
export function scannerSlice(x: number, y: number): number | null {
  if (!Number.isFinite(x + y) || Math.hypot(x, y) < 13) return null;
  return (Math.round(Math.atan2(x, -y) * 2 / Math.PI) + 4) % 4;
}

export class HudScannerMenu {
  private readonly root = document.createElement("div");
  private readonly label = document.createElement("div");
  private readonly buttons: HTMLButtonElement[] = [];
  private anchor: HTMLButtonElement | null = null;
  private chosen: number | null = null;
  private dragPointer: number | null = null;
  private center = { x: 0, y: 0 };
  private readonly run: (cmd: string) => void;
  private readonly word: (path: string) => string | null;

  constructor(run: (cmd: string) => void, word: (path: string) => string | null) {
    this.run = run;
    this.word = word;
    this.root.className = "hud-scanner-menu";
    this.root.setAttribute("role", "menu");
    this.root.setAttribute("aria-label", "Scanners");
    this.label.className = "action-label";
    this.root.append(this.label);
    scannerActions.forEach((action, index) => {
      const button = document.createElement("button"), image = document.createElement("img");
      button.type = "button";
      button.setAttribute("role", "menuitem");
      button.dataset.command = action.command;
      button.style.transform = "rotate(" + index * 90 + "deg)";
      image.style.transform = "rotate(" + index * -90 + "deg)";
      image.src = tex + action.icon + ".png";
      image.alt = "";
      button.append(image);
      button.addEventListener("focus", () => this.select(index));
      button.addEventListener("click", e => { e.stopPropagation(); this.choose(index); });
      this.root.append(button);
      this.buttons.push(button);
    });
    this.root.addEventListener("click", () => this.close());
    this.root.addEventListener("contextmenu", e => { e.preventDefault(); this.close(); });
  }

  get isOpen(): boolean { return this.anchor !== null; }

  open(anchor: HTMLButtonElement, pointerID: number | null = null): void {
    this.close();
    if (anchor.disabled) return;
    hideLabelShortcutTooltip();
    this.anchor = anchor;
    anchor.setAttribute("aria-expanded", "true");
    this.dragPointer = pointerID;
    const r = anchor.getBoundingClientRect();
    this.center.x = Math.max(59, Math.min(innerWidth - 59, r.left + r.width / 2));
    this.center.y = Math.max(59, Math.min(innerHeight - 59, r.top + r.height / 2));
    this.root.style.left = this.center.x - 59 + "px";
    this.root.style.top = this.center.y - 59 + "px";
    this.buttons.forEach((b, i) => {
      const action = scannerActions[i]!;
      b.setAttribute("aria-label", this.word(action.path) ?? action.name);
    });
    document.body.append(this.root);
    addEventListener("pointerdown", this.down, true);
    addEventListener("pointermove", this.move);
    addEventListener("pointerup", this.up, true);
    addEventListener("pointercancel", this.close);
    addEventListener("keydown", this.key, true);
    addEventListener("resize", this.close);
    addEventListener("blur", this.close);
    void playUiEvent("ui_radial_open_play");
    if (pointerID === null) this.buttons[0]?.focus({ preventScroll: true });
  }

  private select(index: number | null): void {
    if (this.chosen === index) return;
    this.chosen = index;
    this.buttons.forEach((b, i) => b.classList.toggle("highlight", i === index));
    const action = index === null ? null : scannerActions[index];
    this.label.textContent = action ? [this.word(action.path) ?? action.name, shortcutOf(action.command)].filter(Boolean).join("    ") : "";
  }

  private choose(index: number): void {
    if (!this.anchor) return;
    this.close();
    void playUiEvent("ui_radial_select_play");
    this.run(scannerActions[index]!.command);
  }

  private readonly down = (e: PointerEvent) => {
    if (!(e.target instanceof Node && this.root.contains(e.target))) this.close();
  };

  private readonly move = (e: PointerEvent) => {
    const x = e.clientX - this.center.x, y = e.clientY - this.center.y;
    this.select(this.dragPointer === null && Math.hypot(x, y) > 59 ? null : scannerSlice(x, y));
  };

  private readonly up = (e: PointerEvent) => {
    if (e.pointerId !== this.dragPointer) return;
    this.dragPointer = null;
    const option = scannerSlice(e.clientX - this.center.x, e.clientY - this.center.y);
    if (option !== null) {
      e.stopPropagation();
      this.choose(option);
    }
  };

  private readonly key = (e: KeyboardEvent) => {
    const direction = ["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft"].indexOf(e.key);
    if (e.key === "Escape") {
      const anchor = this.anchor;
      this.close();
      anchor?.focus({ preventScroll: true });
    } else if (direction >= 0) this.buttons[direction]?.focus({ preventScroll: true });
    else if (e.key === "Tab") { this.close(); return; }
    else return;
    e.stopPropagation();
    e.preventDefault();
  };

  readonly close = (): void => {
    if (!this.anchor) return;
    this.anchor.setAttribute("aria-expanded", "false");
    this.anchor = null;
    this.dragPointer = null;
    this.select(null);
    this.root.remove();
    removeEventListener("pointerdown", this.down, true);
    removeEventListener("pointermove", this.move);
    removeEventListener("pointerup", this.up, true);
    removeEventListener("pointercancel", this.close);
    removeEventListener("keydown", this.key, true);
    removeEventListener("resize", this.close);
    removeEventListener("blur", this.close);
  };
}
