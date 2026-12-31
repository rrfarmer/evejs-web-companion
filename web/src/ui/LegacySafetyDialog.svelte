<script lang="ts">
  import type { Snippet } from "svelte";
  import { safetyPosition } from "../play/legacySafety.ts";
  import { playUiEvent } from "../play/uiAudio.ts";
  import { cancelGenericHint } from "../play/labelShortcutTooltip.ts";

  let { opener, alignedTop, title, confirming, oncancel, onclose, children }: {
    opener: HTMLButtonElement;
    alignedTop: boolean;
    title: string;
    confirming: boolean;
    oncancel: () => void;
    onclose: () => void;
    children: Snippet;
  } = $props();

  let panel: HTMLDivElement;
  let body: HTMLDivElement;
  $effect(() => {
    const source = opener;
    source.setAttribute("aria-expanded", "true");
    function outside(e: Event) {
      const path = e.composedPath();
      if (!path.includes(panel) && !path.includes(source)) onclose();
    }
    function key(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      cancelGenericHint();
      if (confirming) {
        oncancel();
        panel.focus({ preventScroll: true });
      } else {
        onclose();
        source.focus({ preventScroll: true });
      }
    }
    function leave() { onclose(); }
    function hover(e: MouseEvent) {
      if (e.target instanceof HTMLButtonElement && !e.target.disabled) void playUiEvent("ui_button_soft1_play");
    }
    panel.focus({ preventScroll: true });
    panel.addEventListener("mouseenter", hover, true);
    panel.addEventListener("click", cancelGenericHint, true);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("blur", leave);
    return () => {
      source.setAttribute("aria-expanded", "false");
      panel.removeEventListener("click", cancelGenericHint, true);
      cancelGenericHint();
      panel.removeEventListener("mouseenter", hover, true);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("blur", leave);
    };
  });
  $effect(() => {
    if (confirming) panel.querySelector<HTMLButtonElement>(".safety-confirm")?.focus({ preventScroll: true });
  });

  // The round HUD can be scaled or dragged without a window resize. Track it only while open.
  $effect(() => {
    const source = opener;
    const top = alignedTop;
    let frame: number;
    let previous = "";
    function position() {
      const rect = source.getBoundingClientRect();
      if (!source.isConnected || !rect.width || !rect.height || source.disabled) { onclose(); return; }
      const height = body.scrollHeight;
      const stamp = [rect.left, rect.top, rect.width, rect.height, height, innerWidth, innerHeight].join(",");
      if (stamp !== previous) {
        previous = stamp;
        const p = safetyPosition(rect, top, innerWidth, innerHeight, height);
        panel.style.left = p.left + "px";
        panel.style.top = p.top + "px";
        panel.style.width = p.width + "px";
        panel.style.setProperty("--pointer", p.pointer + "px");
        panel.dataset.down = String(p.down);
        body.style.maxHeight = p.maxHeight + "px";
      }
      frame = requestAnimationFrame(position);
    }
    position();
    return () => cancelAnimationFrame(frame);
  });
</script>

<div bind:this={panel} class="hud-safety-pop legacy" data-hint-frame data-hint-delay="800" tabindex="-1" role="dialog" aria-label={title}>
  <div bind:this={body} class="content">{@render children()}</div>
</div>

<style>
  .legacy {
    position: fixed; width: 280px; z-index: 99999; outline: none;
    --background: rgba(6, 10, 12, .94); background: var(--background);
    box-shadow: 0 0 12px #0005, inset 0 0 0 1px #ffffff24;
    color: #dbe1e5; animation: arrive 100ms ease-out;
  }
  @keyframes arrive { from { opacity: 0; } }
  .content { overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; }
  .legacy::after {
    position: absolute; top: 100%; left: var(--pointer); margin-left: -15px;
    content: ""; border: 15px solid transparent; border-bottom: none; border-top-color: var(--background);
    pointer-events: none;
  }
  .legacy:global([data-down="true"])::after { top: auto; bottom: 100%; rotate: 180deg; }
  .legacy :global(.safety-menu.client) {
    width: 100%; max-width: none; box-sizing: border-box; padding: 16px;
    display: flex; flex-direction: column; gap: 0; border: 0; background: transparent;
  }
  .legacy :global(.safety-caption) { font-size: 16px; line-height: 20px; }
  .legacy :global(p) { margin: 6px 0 16px; font-size: 13px; line-height: 17px; overflow-wrap: anywhere; }
  .legacy :global(.safety-note) { border-block: 1px solid #ffffff3a; padding: 8px 0; }
  .legacy :global(.safety-error) { color: #ff9797; margin-bottom: 0; }
  .legacy :global(.safety-row) { display: flex; align-items: center; justify-content: center; gap: 8px; }
  .legacy :global(.safety-row + .safety-row) { margin-top: 16px; }
  .legacy :global(button) {
    position: relative; box-sizing: border-box; border-radius: 0; padding: 3px 6px; margin: 0;
    font: inherit; font-size: 13px; cursor: pointer; background: transparent;
  }
  .legacy :global(.safety-choice) {
    width: 160px; flex: 0 1 160px; min-width: 0; min-height: 32px; font-weight: bold; isolation: isolate;
    border: 0; overflow: visible; outline: none; opacity: .85; transition: opacity 100ms;
  }
  .legacy :global(.safety-choice > span) { color: color-mix(in srgb, currentColor 75%, white); }
  .legacy :global(.safety-choice.selected > span) { color: currentColor; }
  .legacy :global(.safety-choice)::before {
    content: ""; position: absolute; inset: 0; z-index: -1; pointer-events: none; background: currentColor;
    mask: url("/client-res/ui/texture/crimewatch/safetybutton_default.png") center / 100% 100% no-repeat;
  }
  .legacy :global(.safety-choice:enabled:is(:hover,:focus-visible))::before {
    mask-image: url("/client-res/ui/texture/crimewatch/safetybutton_highlight.png");
  }
  .legacy :global(.safety-choice:disabled) { cursor: default; opacity: .35; }
  .legacy :global(.safety-choice:is(.selected,.pending,:enabled:hover,:focus-visible)) { opacity: 1; }
  .legacy :global(.safety-choice.pending) { animation: pin 350ms ease-out; }
  @keyframes pin { from { filter: drop-shadow(0 0 5px currentColor) brightness(1.5); } }
  .legacy :global(.safety-choice.selected > span)::before,
  .legacy :global(.safety-choice.selected > span)::after {
    content: ""; position: absolute; width: 16px; height: 13px; top: calc(50% - 6.5px);
    background: currentColor; pointer-events: none;
    mask: url("/client-res/ui/texture/crimewatch/safety_selection.png") center / contain no-repeat;
  }
  .legacy :global(.safety-choice.selected > span)::before { left: -24px; }
  .legacy :global(.safety-choice.selected > span)::after { right: -24px; rotate: 180deg; }
  .legacy :global(button.safety-map-link) {
    display: inline; padding: 0; border: none; color: #efaa37; font-weight: bold; line-height: inherit;
  }
  .legacy :global(.safety-map-link:is(:hover,:focus-visible)) { color: #ffd587; text-decoration: underline; }
  .legacy :global(.safety-confirm) {
    flex: 0 0 auto; min-width: 50px; min-height: 32px; font-size: 12px; border: 1px solid currentColor;
    background: color-mix(in srgb, currentColor 30%, black);
  }
  .legacy :global(.safety-confirm:enabled:is(:hover,:focus-visible)) { filter: brightness(1.3); }
  .legacy :global(button:focus-visible) { outline: 1px solid white; outline-offset: 2px; }
</style>
