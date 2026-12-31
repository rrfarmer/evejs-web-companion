import { ContextMenu, type ContextEntry } from "./contextMenu.ts";
import { cancelGenericHint, scheduleGenericHint } from "./labelShortcutTooltip.ts";
import { hudSettingNow, setHudSetting, type HudSettingName } from "../store/hudSettings.ts";
import { moveTargetAnchor, readTargetPosition, targetDropAt, type TargetDrop, type TargetGrid, type TargetPosition } from "./targetBarLayout.ts";

const LABEL = "UI/Inflight/TargetListAnchor/";
const OVERLAY = "/Carbon/UI/Controls/Window/";
const UNLOCK_ALL = "UI/Commands/CmdUnlockTargetItems";
const STORAGE_KEY = "companion.ui.targetOrigin";
export const TARGET_LIST_WORDS = [
  ...["TargetListAnchorHint", "AnchorIsMoving", "LockAnchor", "UnlockAnchor", "LockTargets", "UnlockTargets",
    "ArrangeTargetsHorizontally", "ArrangeTargetsVertically"].map(key => LABEL + key),
  OVERLAY + "EnableOverlayMode", OVERLAY + "DisableOverlayMode", UNLOCK_ALL,
];

function readOrigin(): TargetPosition | null {
  try { return readTargetPosition(globalThis.localStorage?.getItem(STORAGE_KEY) ?? null); }
  catch { return null; }
}

/** targetMgr.CreateOrigin places the handle at the corner shared by the first row and column. */
export class TargetListAnchor {
  readonly root = document.createElement("button");
  private readonly menu = new ContextMenu();
  private readonly word: (label: string, fallback: string) => string;
  private readonly unlockAll: () => void;
  private readonly changed: () => void;
  private drag: { id: number; dx: number; dy: number } | null = null;
  position = readOrigin();

  constructor(word: (label: string, fallback: string) => string, unlockAll: () => void, changed: () => void) {
    this.word = word;
    this.unlockAll = unlockAll;
    this.changed = changed;
    const el = this.root;
    el.type = "button";
    el.className = "tb-origin";
    el.setAttribute("aria-haspopup", "menu");
    el.hidden = true;
    el.addEventListener("mouseenter", () => this.hint());
    el.addEventListener("mouseleave", () => cancelGenericHint());
    el.addEventListener("contextmenu", e => {
      e.preventDefault();
      e.stopPropagation();
      this.open(e.clientX, e.clientY);
    });
    el.addEventListener("click", e => {
      e.stopPropagation();
      if (e.detail === 0) {
        const box = el.getBoundingClientRect();
        this.open(box.left, box.bottom);
      }
    });
    el.addEventListener("pointerdown", e => {
      if (e.button !== 0 || this.drag || hudSettingNow("targetOriginLocked")) return;
      e.preventDefault();
      e.stopPropagation();
      this.menu.close();
      const r = el.getBoundingClientRect();
      this.drag = { id: e.pointerId, dx: r.left + 8 - e.clientX, dy: r.top + 8 - e.clientY };
      el.setPointerCapture(e.pointerId);
      el.classList.add("dragging");
      this.hint();
    });
    el.addEventListener("pointermove", e => {
      const { drag } = this;
      if (!drag || drag.id !== e.pointerId) return;
      const [x, y] = moveTargetAnchor(e.clientX + drag.dx, e.clientY + drag.dy, innerWidth, innerHeight);
      this.place(innerWidth * x, innerHeight * y, x > .5, y > .5);
    });
    el.addEventListener("pointerup", e => {
      const { drag } = this;
      if (!drag || drag.id !== e.pointerId) return;
      this.position = moveTargetAnchor(e.clientX + drag.dx, e.clientY + drag.dy, innerWidth, innerHeight);
      try { globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(this.position)); } catch { /* keep the session position */ }
      this.endDrag();
      this.changed();
    });
    el.addEventListener("lostpointercapture", () => {
      if (!this.drag) return;
      this.endDrag();
      this.changed();
    });
  }

  private hint(): void {
    const label = this.drag ? this.word(LABEL + "AnchorIsMoving", "Moving the target list anchor")
      : this.word(LABEL + "TargetListAnchorHint", "Target List Anchor");
    scheduleGenericHint(this.root, label);
  }

  private endDrag(): void {
    if (!this.drag) return;
    const id = this.drag.id;
    this.drag = null;
    this.root.classList.remove("dragging");
    if (this.root.hasPointerCapture(id)) this.root.releasePointerCapture(id);
    cancelGenericHint();
  }

  private open(x: number, y: number): void {
    cancelGenericHint();
    const toggle = (setting: HudSettingName, off: [string, string], on: [string, string], prefix = LABEL): ContextEntry => {
      const current = hudSettingNow(setting);
      const [key, fallback] = current ? on : off;
      const path = prefix + key;
      return { path, label: this.word(path, fallback), run: () => { setHudSetting(setting, !current); this.changed(); } };
    };
    this.menu.open(x, y, [
      toggle("targetOriginLocked", ["LockAnchor", "Lock Target List Anchor Position"], ["UnlockAnchor", "Unlock Target List Anchor Position"]),
      toggle("targetPositionLocked", ["LockTargets", "Disable Target Movement"], ["UnlockTargets", "Enable Target Movement"]),
      toggle("alignHorizontally", ["ArrangeTargetsHorizontally", "Arrange Targets Horizontally"], ["ArrangeTargetsVertically", "Arrange Targets Vertically"]),
      toggle("targetAboveFullscreen", ["EnableOverlayMode", "Enable always above fullscreen views"],
        ["DisableOverlayMode", "Disable always above fullscreen views"], OVERLAY),
      { path: UNLOCK_ALL, label: this.word(UNLOCK_ALL, "Unlock all targets"), run: this.unlockAll },
    ], this.root);
  }

  private place(x: number, y: number, toLeft: boolean, toTop: boolean): void {
    this.root.style.left = `${x - 8}px`;
    this.root.style.top = `${y - 8}px`;
    this.root.classList.toggle("to-left", toLeft);
    this.root.classList.toggle("to-top", toTop);
  }

  update(visible: boolean, x: number, y: number, toLeft: boolean, toTop: boolean): void {
    this.root.hidden = !visible;
    if (!visible) { this.close(); return; }
    this.root.setAttribute("aria-label", this.word(LABEL + "TargetListAnchorHint", "Target List Anchor"));
    if (!this.drag) this.place(x, y, toLeft, toTop);
  }

  close(): void {
    this.endDrag();
    this.menu.close();
  }
}

/** Short drags reposition a card. A stationary press still belongs to the action wheel. */
export class TargetCardDrag {
  private cancelDrag: (() => void) | null = null;
  private suppressClick = false;

  constructor(
    root: HTMLElement,
    grid: () => TargetGrid | null,
    canMove: () => boolean,
    commit: (id: number, drop: TargetDrop) => void,
  ) {
    root.addEventListener("click", e => {
      if (!this.suppressClick) return;
      this.suppressClick = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, true);
    root.addEventListener("pointerdown", down => {
      this.suppressClick = false;
      if (down.button !== 0 || down.ctrlKey || down.altKey || down.shiftKey || down.metaKey || this.cancelDrag) return;
      const bar = (down.target as HTMLElement).closest<HTMLElement>(".tb-bar");
      const card = bar?.closest<HTMLElement>(".tb-target");
      if (!bar || !card || hudSettingNow("targetPositionLocked") || !canMove()) return;
      const id = Number(card.dataset.itemId);
      const controller = new AbortController();
      const opts = { signal: controller.signal };
      let line: HTMLElement | null = null;
      let drop: TargetDrop | null = null;
      const cancel = () => {
        controller.abort();
        this.cancelDrag = null;
        if (!line) return;
        line.remove();
        card.classList.remove("tb-moving");
        if (bar.hasPointerCapture(down.pointerId)) bar.releasePointerCapture(down.pointerId);
      };
      this.cancelDrag = cancel;
      addEventListener("pointermove", e => {
        if (e.pointerId !== down.pointerId) return;
        const layout = grid();
        if (!layout || !card.isConnected || !canMove() || !(e.buttons & 1)) { cancel(); return; }
        if (!line) {
          // Match the movement threshold used by holdToOpen before taking the pointer.
          if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) <= 12) return;
          line = document.createElement("div");
          line.className = "tb-insert";
          root.append(line);
          card.classList.add("tb-moving");
          bar.setPointerCapture(e.pointerId);
          cancelGenericHint();
        }
        const at = targetDropAt(layout, id, e.clientX, e.clientY);
        drop = at;
        line.hidden = !at;
        if (!at) return;
        line.classList.toggle("full", at.full);
        Object.assign(line.style, { left: at.left + "px", top: at.top + "px", width: at.width + "px", height: at.height + "px" });
      }, opts);
      addEventListener("pointerup", e => {
        if (e.pointerId !== down.pointerId || e.button !== 0) return;
        this.suppressClick = !!line;
        cancel();
        if (drop && card.isConnected) commit(id, drop);
      }, opts);
      addEventListener("blur", cancel, opts);
      addEventListener("pointercancel", cancel, opts);
      bar.addEventListener("lostpointercapture", cancel, opts);
    });
  }

  cancel(): void { this.cancelDrag?.(); }
}
