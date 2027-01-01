<script lang="ts">
  import { onMount, type Snippet } from "svelte";
  import { playUiEvent } from "../play/uiAudio.ts";
  import LabelText from "./LabelText.svelte";
  import { clientTexture } from "./skillGroupIcons.ts";

  let { speaker, line, closeLabel, portrait, close, caption, action, error, bodyFooter, footerControls, dismissInHeader = false, atBottom = false }: {
    speaker: string; line: string; closeLabel: string; portrait: string | null; close: () => void;
    caption?: string; action?: { label: string; run: () => void; disabled?: boolean }; error?: string | null; bodyFooter?: Snippet;
    footerControls?: Snippet;
    dismissInHeader?: boolean;
    atBottom?: boolean;
  } = $props();

  onMount(() => { void playUiEvent("npe_aura_incoming_transmission_play"); });
</script>

<div class="transmission" class:atBottom role="dialog" aria-label={caption ?? speaker} tabindex="-1">
  {#if portrait}<img alt="" src={clientTexture(portrait)} />{/if}
  <div class="content">
    <header>
      {#if dismissInHeader}
        <button type="button" class="dismiss" aria-label={closeLabel} title={closeLabel} onclick={close}>×</button>
      {/if}
      {#if caption}<small>{caption}</small>{/if}{speaker}
    </header>
    <div class="line"><LabelText markup={line} />{#if bodyFooter}{@render bodyFooter()}{/if}</div>
    {#if error}<p role="status">{error}</p>{/if}
    <footer>
      {#if footerControls}{@render footerControls()}{/if}
      {#if action}<button type="button" disabled={action.disabled} onclick={action.run}>{action.label}</button>{/if}
      {#if !dismissInHeader}<button type="button" onclick={close}>{closeLabel}</button>{/if}
    </footer>
  </div>
</div>

<style>
  .transmission {
    position: fixed;
    top: 75px;
    left: clamp(8px, calc(50vw - 215px), 385px);
    z-index: 44;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    box-sizing: border-box;
    width: min(430px, calc(100vw - 16px));
    min-height: 168px;
    max-height: calc(100dvh - 85px);
    overflow: auto;
    color: #edf7ff;
    background: linear-gradient(130deg, #192f40f2, #0a151fee);
    border: 1px solid #789fbc;
    border-radius: 9px 3px;
    box-shadow: 0 0 15px #67aec765, inset 0 0 16px #9adaff30;
  }
  img { align-self: end; width: clamp(95px, 28vw, 150px); height: 100%; min-height: 170px; object-fit: contain; object-position: bottom; }
  .content { grid-column: 2; padding: 8px 10px 10px 8px; }
  .transmission:not(:has(img)) .content { grid-column: 1 / -1; padding-left: 16px; }
  .transmission.atBottom { top: auto; bottom: 75px; }
  header {
    margin-bottom: 7px;
    padding: 2px 5px;
    color: #d5eeff;
    letter-spacing: .075em;
    text-transform: uppercase;
    border-bottom: 1px solid #82a9c58c;
    background: url("/client-res/ui/texture/classes/conversationui/aurawindowtitlebar.png") center / 100% 100% no-repeat;
  }
  header small { display: block; opacity: .75; }
  .line { padding: 0 4px; font-size: 13px; line-height: 1.35; }
  footer { display: flex; justify-content: end; gap: 6px; margin-top: 8px; }
  button { color: #e8f5ff; background: #243c4f; border: 1px solid #8badc6; border-radius: 2px; padding: 3px 13px; cursor: pointer; }
  button.dismiss { float: right; padding: 0 4px; font-size: 16px; line-height: 16px; background: none; border: none; }
  button:hover, button:focus-visible { background: #396185; }
</style>
