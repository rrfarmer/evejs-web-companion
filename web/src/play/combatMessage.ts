// The client's in-space combat notification (eve/client/script/ui/control/message.py CombatMessage, on
// carbonui/control/message.py's MessageParentClass; fed by uilog.Logger.Say from AddCombatMessage).
//  - Six line containers, bottom-aligned in the box (CENTERBOTTOM, or BOTTOMLEFT / BOTTOMRIGHT by the text alignment):
//    the new line at the bottom (top 0), the others raised by at least 20 px per message (MorphScalar top, 0.4 s, or 0.166 s while
//    more than eight were shown in the last 8 s), the fifth of them fading out (FadeOut over a step); each line's
//    opacity [0,0] [0.2|0.05,1] [1,0] over 5 s (fadeOutTime).
//  - One message put up each 1/6 s (numMessagePerSec), one older than 5 s dropped (expiryTime); an attacker's miss
//    once in 10 s (noDamageMsgTimer), its damage not shown; the damage (damage_html) in its own label before the text.
// Positions are saved per pilot. The oldest lines grow upward from the selected anchor.
// The Log can also show a sample in a station, where there is no active flight renderer.
import { labelColorCss, labelLines } from "../bridge/labelMarkup.ts";
import { combatAlignment, combatFlags, combatFontSize, combatMovingMode, messageBoxes, type CombatAlignment } from "../ui/combatSettings.ts";
import { hudSetting } from "../store/hudSettings.ts";
import { combatMessageRows, defaultMessagePosition, dragMessage, messageAnchor, messageRect, type MessagePosition } from "./messagePosition.ts";

const PER_SECOND = 6;
const EXPIRY_MS = 5000;
const FADE_S = 5;
const LINES = 6;
const NO_DAMAGE_MS = 10_000;

/** An icon drawn before the text (apply_message_to_container: Sprites in the icon container, the label's height
 *  square, in the message's icon_color). */
export interface CombatMessageIcon { readonly src: string; readonly color: string | null }
interface Queued { readonly at: number; readonly markup: string; readonly damage: { readonly amount: number; readonly color: string } | null; readonly icons: readonly CombatMessageIcon[] }

/** Client markup as spans: each run's text in its colour, weight and (where it names one) size. */
export function markupToElement(markup: string): HTMLElement {
  const out = document.createElement("span");
  for (const line of labelLines(markup)) {
    for (const run of line.tabs.flat()) {
      const span = document.createElement("span");
      span.textContent = run.text;
      if (run.bold) span.style.fontWeight = "bold";
      if (run.italic) span.style.fontStyle = "italic";
      if (run.color !== null) span.style.color = labelColorCss(run.color);
      if (run.fontSize !== null) span.style.fontSize = `${run.fontSize}px`;
      out.appendChild(span);
    }
  }
  return out;
}

export class CombatMessage {
  private readonly root = document.createElement("div");
  private readonly queue: Queued[] = [];
  /** The shown lines, newest first. */
  private readonly lines: HTMLDivElement[] = [];
  private readonly noDamage = new Map<number, number>();
  private readonly shown: number[] = [];
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly unsubscribe: (() => void)[] = [];
  private readonly saved: ReturnType<typeof messageBoxes>["combat"];
  private config: MessagePosition | null = null;
  private preview: MessagePosition | null = null;
  private alignment: CombatAlignment = "auto";
  private cancelDrag: (() => void) | null = null;
  private hudTop = false;
  private moving = false;
  private frame: HTMLDivElement | null = null;
  private fake: HTMLDivElement | null = null;
  private example = "";
  /** What was put up, for checks: each line's text, newest first. */
  get text(): string[] { return this.lines.map((l) => l.textContent ?? ""); }
  /** The box's place, for checks. */
  get box(): { left: number; top: number; width: number; height: number; textAlign: string } {
    const r = this.root.getBoundingClientRect(), p = (this.root.parentElement ?? this.parent).getBoundingClientRect();
    return { left: Math.round(r.left - p.left), top: Math.round(r.top - p.top), width: Math.round(r.width), height: Math.round(r.height), textAlign: this.textAlign() };
  }

  constructor(private readonly parent: HTMLElement, pilotID: number | null) {
    this.saved = messageBoxes(pilotID).combat;
    this.root.className = "combat-msg";
    this.parent.appendChild(this.root);
    this.timer = setInterval(() => this.step(), 1000 / PER_SECOND);
    this.unsubscribe.push(
      combatFontSize.subscribe((size) => { this.root.style.fontSize = `${size}px`; this.place(); }),
      this.saved.subscribe(config => { this.config = config; this.place(); }),
      combatAlignment.subscribe(alignment => this.changeAlignment(alignment)),
      hudSetting("shipuialigntop").subscribe(on => { this.hudTop = on; this.place(); }),
      // _on_show_inflight_messages_setting_changed: the box closed
      combatFlags.subscribe((flags) => { if (flags.damageMessageShowInspaceNotifications === false) this.clear(); }),
    );
    this.root.addEventListener("pointerdown", (e) => this.beginDrag(e));
    // OnEndChangeDevice: the default place again for the new size
    addEventListener("resize", this.onResize);
  }
  private readonly onResize = () => this.place();

  /** AddMessage: a combat line - a miss from the same attacker put up once in 10 s, its damage shown only on a hit. */
  add(markup: string, hitQuality: number | null, attackerID: number | null, damage: { amount: number; color: string } | null,
    icons: readonly CombatMessageIcon[] = []): void {
    const now = performance.now();
    if (hitQuality === 0 && attackerID) {
      const last = this.noDamage.get(attackerID);
      if (last !== undefined && last > now - NO_DAMAGE_MS) return;
      this.noDamage.set(attackerID, now);
      damage = null;
    } else if (attackerID) this.noDamage.delete(attackerID);
    this.queue.push({ at: now, markup, damage, icons });
  }

  /** AddActionMessage: a mining / bounty line (logger.SayMessage), its icons before it. */
  addAction(markup: string, icons: readonly CombatMessageIcon[] = []): void {
    this.queue.push({ at: performance.now(), markup, damage: null, icons });
  }

  /** The in-space notifications turned off (_on_show_inflight_messages_setting_changed: the box closed). */
  clear(): void {
    this.queue.length = 0;
    for (const l of this.lines) l.remove();
    this.lines.length = 0;
    this.place();
  }

  /** GetDefaultAlignmentValues, or the saved damageMessages_config. */
  private current(editingHeight = 0): MessagePosition {
    const host = this.root.parentElement ?? this.parent;
    return this.preview ?? this.config ?? defaultMessagePosition("combat", host.clientHeight, this.hudTop, editingHeight);
  }

  /** The text alignment shown: the setting's where it names one (SetTextAlignmentIfNeeded), else the place's. */
  private textAlign(): "left" | "right" | "center" {
    return this.alignment !== "auto" ? this.alignment : this.current().textAlign;
  }

  /** ShowMsg: one message each step, the stale dropped; the new line in at the bottom, the shown ones up. */
  private step(): void {
    const now = performance.now();
    this.shown.push(0);
    let message: Queued | undefined;
    while ((message = this.queue.shift()) && message.at < now - EXPIRY_MS) { /* discarded */ }
    if (!message) { this.trimShown(); return; }
    this.shown[this.shown.length - 1] = 1;
    this.trimShown();
    // the example text goes when a line comes
    this.fake?.remove();
    this.fake = null;
    const busy = this.shown.reduce((a, b) => a + b, 0) > 8;
    const line = document.createElement("div");
    line.className = "combat-msg-line";
    const inner = document.createElement("span");
    inner.className = "combat-msg-text";
    inner.style.animationDuration = `${FADE_S}s`;
    inner.style.animationName = busy ? "combat-msg-fade-busy" : "combat-msg-fade";
    if (message.damage) {
      const n = document.createElement("b");
      n.textContent = `${Math.round(message.damage.amount)} `;
      n.style.color = message.damage.color;
      inner.appendChild(n);
    }
    for (const icon of message.icons) {
      const i = document.createElement("span");
      i.className = "combat-msg-icon";
      i.style.setProperty("--icon", `url("${icon.src}")`);
      if (icon.color) i.style.backgroundColor = icon.color;
      inner.appendChild(i);
    }
    // a line with icons has a space before its text
    inner.appendChild(markupToElement(message.icons.length ? ` ${message.markup}` : message.markup));
    line.appendChild(inner);
    line.style.bottom = "5px";
    this.root.appendChild(line);
    // the others up a step each (sorted by their top: the newest lowest); the fifth fades out; past six gone
    const move = busy ? 0.166 : 0.4;
    this.lines.forEach((l, i) => {
      l.style.transition = `bottom ${move}s linear, opacity ${1 / PER_SECOND}s linear`;
      if (i === 4) l.style.opacity = "0";
    });
    this.lines.unshift(line);
    while (this.lines.length > LINES) this.lines.pop()!.remove();
    this.place();
    // a line gone by its fade is let go
    setTimeout(() => {
      const i = this.lines.indexOf(line);
      if (i >= 0) { this.lines.splice(i, 1); line.remove(); this.place(); }
    }, FADE_S * 1000);
  }

  private trimShown(): void { while (this.shown.length > 8 * PER_SECOND) this.shown.shift(); }

  /** SetSizeAndPosition, and the box placed by its align and left. */
  private place(): void {
    if (this.moving && !this.lines.length && !this.fake) {
      this.fake = document.createElement("div");
      this.fake.className = "combat-msg-fake";
      this.fake.textContent = this.example;
      this.root.appendChild(this.fake);
    }
    const host = this.root.parentElement ?? this.parent;
    const area = { width: host.clientWidth, height: host.clientHeight };
    this.root.dataset.textAlign = this.textAlign();
    let width: number, height: number;
    if (this.lines.length === 0 && this.fake) {
      width = Math.min(area.width, 400);
      this.root.style.width = width + "px";
      height = this.fake.offsetHeight + 20;
    } else {
      // The text can wrap at the edge of the screen. Measure at the available width
      // independently of the previous message. Keep the handles clear while editing.
      const margin = this.moving ? 52 : 30;
      this.root.style.setProperty("--combat-line-width", Math.max(1, area.width - margin) + "px");
      const widths = this.lines.map(l => (l.firstElementChild as HTMLElement | null)?.offsetWidth ?? 0);
      const rows = combatMessageRows(this.lines.map(l => l.offsetHeight));
      this.lines.forEach((line, i) => { line.style.bottom = rows.offsets[i] + "px"; });
      width = Math.max(100, ...widths) + margin;
      height = rows.height;
    }
    const config = this.current(this.moving ? height : 0);
    const rect = messageRect(config, area, { width, height });
    Object.assign(this.root.style, { width: `${rect.width}px`, height: `${height}px`, top: `${rect.top}px`, left: `${rect.left}px` });
  }

  private changeAlignment(alignment: CombatAlignment): void {
    if (this.alignment === alignment) return;
    this.cancelDrag?.();
    this.alignment = alignment;
    const host = this.root.parentElement;
    if (!this.config || !host?.clientWidth) { this.place(); return; }
    const box = this.root.getBoundingClientRect();
    this.saved.set(messageAnchor(box.left - host.getBoundingClientRect().left, this.config.topOffset, host.clientWidth - box.width, alignment));
  }

  /** During editing the Log and the ship HUD use the same layer above the windows. */
  enterDragMode(host: HTMLElement, example: string, exitHint: string): void {
    if (this.moving) return;
    this.moving = true;
    this.example = example;
    host.appendChild(this.root);
    this.root.classList.add("moving");
    this.frame = document.createElement("div");
    this.frame.className = "combat-msg-frame";
    const close = document.createElement("button");
    close.type = "button";
    close.className = "combat-msg-close";
    close.title = exitHint;
    close.setAttribute("aria-label", exitHint);
    close.addEventListener("pointerdown", (e) => e.stopPropagation());
    close.addEventListener("click", () => combatMovingMode.set(false));
    this.frame.appendChild(close);
    this.root.appendChild(this.frame);
    this.place();
  }

  exitDragMode(): void {
    if (!this.moving) return;
    this.cancelDrag?.();
    this.moving = false;
    this.root.classList.remove("moving");
    if (this.root.parentElement !== this.parent) this.parent.appendChild(this.root);
    this.frame?.remove();
    this.frame = null;
    this.fake?.remove();
    this.fake = null;
    this.place();
  }

  private beginDrag(e: PointerEvent): void {
    if (!this.moving || e.button !== 0 || !e.isPrimary) return;
    this.cancelDrag?.();
    this.cancelDrag = dragMessage(e, this.root, this.alignment, next => {
      this.preview = next;
      if (!next) this.cancelDrag = null;
      this.place();
    }, this.saved.set);
  }

  dispose(): void {
    this.exitDragMode();
    this.clear();
    clearInterval(this.timer);
    removeEventListener("resize", this.onResize);
    for (const off of this.unsubscribe) off();
    this.root.remove();
  }
}
