<script lang="ts">
  // One floating panel window on the desktop: a title bar (drag to move,
  // double-click to put away, buttons to put away/close) over a scrollable body
  // that hosts the real panel. Pure chrome + pointer math: all window STATE lives in
  // the desktop model (desktop.ts); this component only reports moves/resizes up
  // and clamps a drag so the title bar can never leave the desktop.
  import type { Snippet } from "svelte";
  import { MIN_H, MIN_W, type WinState } from "./desktop.ts";
  import { capturePointer, releasePointer } from "./pointerCapture.ts";
  import { dragWindowEdge, resizedWindow, WINDOW_RESIZE_EDGES, type ResizeEdge, type WindowRect } from "./windowResize.ts";

  let {
    win,
    title,
    focused,
    onFocus,
    onClose,
    onToggleMinimize,
    onMove,
    onResize,
    onResizeRect,
    onGeometryCommit,
    onStackDrag,
    stackTabs,
    stackHidden = false,
    stackTarget = false,
    titleActions,
    headerActions,
    loading = false,
    resizable = true,
    resizeWidth = true,
    minWidth = MIN_W,
    minHeight = MIN_H,
    maxWidth = Infinity,
    maxHeight = Infinity,
    showTitle = true,
    caption = null,
    titleHint = null,
    icon = null,
    killable = true,
    frame = "default",
    children,
  }: {
    /** The client's header and content padding (windowFrames.ts), for the play page's styles. */
    frame?: "default" | "bare" | "small";
    /** Window.killable: false (default_isKillable False - the drones window, the overview, Selected Item) draws no close button. */
    killable?: boolean;
    /** The window's caption icon (Window.default_iconNum), a URL; none where null. */
    icon?: string | null;
    win: Pick<WinState, "x" | "y" | "w" | "h" | "z" | "minimized"> & { readonly id?: string | number };
    title: string;
    focused: boolean;
    onFocus: () => void;
    onClose: () => void;
    /** Put the window away. It stays open, and the strip is how it comes back. */
    onToggleMinimize?: () => void;
    onMove: (x: number, y: number) => void;
    onResize?: (w: number, h: number) => void;
    /** Update size and origin together when an edge moves. */
    onResizeRect?: (rect: WindowRect) => void;
    onGeometryCommit?: () => void;
    onStackDrag?: (x: number, y: number, phase: "move" | "drop" | "cancel") => void;
    stackTabs?: Snippet;
    stackHidden?: boolean;
    stackTarget?: boolean;
    /** Small buttons straight after the title (DefaultWindowHeader.extra_content). */
    titleActions?: Snippet;
    headerActions?: Snippet;
    loading?: boolean;
    resizable?: boolean;
    resizeWidth?: boolean;
    minWidth?: number;
    minHeight?: number;
    maxWidth?: number;
    maxHeight?: number;
    showTitle?: boolean;
    /** The window's caption where `title` is cleared (a compact window): its More menu heads with it, as
     *  DefaultWindowControls._get_menu_title. Defaults to `title`. */
    caption?: string | null;
    titleHint?: string | null;
    children: Snippet;
  } = $props();

  let el = $state<HTMLElement | null>(null);

  function clamp(v: number, lo: number, hi: number): number {
    return v < lo ? lo : v > hi ? hi : v;
  }

  // Drag by the title bar. Pointer capture keeps the drag alive if the cursor
  // outruns the bar; we keep at least a grab-strip of the bar on the desktop so a
  // window can always be dragged back into view.
  function startDrag(ev: PointerEvent): void {
    if (ev.button !== 0) return;
    // (LockWindowAction: a locked window neither moves nor resizes)
    if (el?.classList.contains("win-locked")) { onFocus(); return; }
    onFocus();
    const parent = el?.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const startX = ev.clientX;
    const startY = ev.clientY;
    const originX = win.x;
    const originY = win.y;
    const target = ev.currentTarget as HTMLElement;
    capturePointer(target, ev.pointerId);
    let dragging = false;
    const move = (e: PointerEvent): void => {
      if (e.pointerId !== ev.pointerId) return;
      dragging ||= Math.hypot(e.clientX - startX, e.clientY - startY) >= 6;
      if (dragging) onStackDrag?.(e.clientX, e.clientY, "move");
      const nx = originX + (e.clientX - startX);
      const ny = originY + (e.clientY - startY);
      onMove(clamp(nx, 0, Math.max(0, rect.width - 48)), clamp(ny, 0, Math.max(0, rect.height - 30)));
    };
    const up = (e: PointerEvent): void => {
      if (e.pointerId !== ev.pointerId) return;
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      target.removeEventListener("lostpointercapture", up);
      releasePointer(target, ev.pointerId);
      if (dragging) onStackDrag?.(e.clientX, e.clientY, e.type === "pointerup" ? "drop" : "cancel");
      onGeometryCommit?.();
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
    target.addEventListener("lostpointercapture", up);
  }

  const resizeEdges: readonly ResizeEdge[] = ["e", "s", "se"];

  function startResize(ev: PointerEvent, edge: ResizeEdge): void {
    if (ev.button !== 0 || !el || el.classList.contains("win-locked") || el.classList.contains("win-collapsed")) return;
    onFocus();
    const { x, y } = win;
    const box = el.getBoundingClientRect();
    const parent = el.parentElement?.getBoundingClientRect();
    const start = { x, y, w: box.width, h: box.height };
    dragWindowEdge(ev, (dx, dy) => {
      if (onResizeRect) {
        onResizeRect(resizedWindow(edge, start, dx, dy, { w: minWidth, h: minHeight },
          { w: parent?.width || innerWidth, h: parent?.height || innerHeight }, { w: maxWidth, h: maxHeight }));
      } else onResize?.(start.w + (edge.includes("e") ? dx : 0), start.h + (edge.includes("s") ? dy : 0));
    }, onGeometryCommit);
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<section
  bind:this={el}
  class="win"
  data-win={win.id}
  data-stack-target={stackTarget || undefined}
  data-frame={frame}
  class:focused
  class:ship-tree-window={win.id === "shipTree"}
  style:display={win.minimized || stackHidden ? "none" : undefined}
  style:min-width={onResizeRect ? `${minWidth}px` : undefined}
  style="left:{win.x}px; top:{win.y}px; width:{win.w}px; height:{win.h}px; z-index:{win.z};"
  onpointerdown={onFocus}
  aria-label={title}
>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <!--
    ⚠ DOUBLE-CLICKING THE BAR PUTS THE WINDOW AWAY, WHERE IT USED TO SHADE IT.
    It is the same gesture on the same target; what it does now is the thing
    that survived — see the note on the buttons below.
  -->
  <header class="win-bar" onpointerdown={startDrag} ondblclick={onToggleMinimize}
    title={onStackDrag ? "Drag onto another title bar to stack windows" : undefined}>
    {#if icon}<img class="win-icon" draggable="false" src={icon} alt="" />{/if}<span class="win-title" class:beside-actions={!!titleActions} data-title={caption ?? title} title={titleHint ?? undefined}>{#if showTitle}{title}{/if}</span>
    {#if titleActions}{@render titleActions()}{/if}
    {#if headerActions}{@render headerActions()}{/if}
    <span class="win-actions">
      <!--
        ⚠ TWO BUTTONS, NOT THREE. There used to be a "collapse" that shaded a
        window down to its title bar, alongside a "put away" that hid it into
        the strip at the bottom. Two ways to get a window out of the way is one
        too many — and the shade is the weaker of the two: it still occupies the
        desktop, still overlaps whatever is under it, and leaves a stub a pilot
        has to find again. Put-away leaves a chip in the strip, which is a
        better handle than a floating stub.

        So the shade is gone, and `—` — the glyph a player already reads as
        "minimize" — is the put-away.
      -->
      {#if onToggleMinimize}<button
        type="button"
        class="win-btn"
        title="Minimize"
        aria-label="Minimize"
        onpointerdown={(e) => e.stopPropagation()}
        onclick={onToggleMinimize}
      >—</button>{/if}
      {#if killable}<button
        type="button"
        class="win-btn win-close"
        title="Close"
        aria-label="Close"
        onpointerdown={(e) => e.stopPropagation()}
        onclick={onClose}
      >✕</button>{/if}
    </span>
  </header>

  {#if stackTabs}{@render stackTabs()}{/if}
  <div class="win-body" inert={loading} aria-busy={loading}>
    {@render children()}
  </div>
  {#if resizable}
    {#each (onResizeRect ? WINDOW_RESIZE_EDGES : resizeEdges).filter(edge => resizeWidth || edge === "n" || edge === "s") as edge}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <span class="win-resize window-resize win-resize-{edge}" data-edge={edge} onpointerdown={(e) => startResize(e, edge)}></span>
    {/each}
  {/if}
</section>

<style>
  section.win[data-stack-target] > .win-bar {
    background: #17435c;
    box-shadow: inset 0 0 0 2px #85def3;
  }
  section.win[data-stack-target] { outline: 2px solid #85def3; }
  /* The scrollable graph can extend under the title bar during a pan. */
  .ship-tree-window > .win-bar { position: relative; z-index: 1; }
  .ship-tree-window > .win-body { position: relative; isolation: isolate; }
</style>
