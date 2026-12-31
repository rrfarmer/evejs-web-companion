<script lang="ts">
  // A persistent dialog for the round HUD and a hover panel for the preview badge share
  // the same choices, lock rules and crimewatch call.
  import LegacySafetyDialog from "./LegacySafetyDialog.svelte";
  import { playUiEvent } from "../play/uiAudio.ts";
  import { isSessionLost } from "../app/flow.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import { safetyChoices, safetyPress, type SafetyBadge, type SafetyLevel, type SafetyLocks, type SafetyChoice } from "../space/crimewatch.ts";
  import SafetyMenu from "./SafetyMenu.svelte";
  import { plainText } from "../bridge/clientWords.ts";
  let { flow, safety, locks, anchor, opener = null, alignedTop = false, onstartermap, onclose = () => {}, onhover, onleave, words }: {
    flow: AppFlow;
    safety: SafetyBadge;
    locks: SafetyLocks;
    /** The badge's box, or null while the selector is shut. */
    anchor: DOMRect | null;
    opener?: HTMLButtonElement | null;
    alignedTop?: boolean;
    onstartermap?: () => void;
    onclose?: (confirmed?: boolean) => void;
    onhover: () => void;
    onleave: () => void;
    /** The words the page has (store.words' templates). */
    words: Readonly<Record<string, string | null | undefined>>;
  } = $props();
  const LABELS = ["UI/SecurityStatus/StarterSecSafetyMessage", "UI/SecurityStatus/ShowOnMap", "UI/SecurityStatus/LinkText",
    "UI/Crimewatch/SafetyLevel/SafetySettingsCaption", "UI/Crimewatch/SafetyLevel/SafetyLevelSelectionBody", "UI/Common/Confirm",
    "UI/Crimewatch/SafetyLevel/SafetyConfirmHint", "UI/Crimewatch/SafetyLevel/SafetyButtonLocked", "UI/Crimewatch/SafetyLevel/SafetyButtonNoneOptionHintAlphaLocked",
    ...["None", "Partial", "Full"].flatMap((l) => [`UI/Crimewatch/SafetyLevel/SafetyButton${l}`, `UI/Crimewatch/SafetyLevel/SafetyButton${l}OptionHint`])];
  $effect(() => { flow.requestWords(LABELS); });
  // (the hints' markup and colour tags dropped: a title carries text)
  const say = (label: string, own: string): string => {
    const t = words[label];
    return typeof t === "string" && t !== "" ? plainText(t.replace(/\{[^}]*color[^}]*\}/gi, "")).replace(/\r\n/g, "\n") : own;
  };
  let confirming = $state<SafetyLevel | null>(null);
  let setting = $state(false);
  let error = $state("");
  const choices = $derived(safetyChoices(safety.level, locks));
  $effect(() => {
    if (anchor === null) { confirming = null; error = ""; }
    if (confirming !== null && !setting && (choices[confirming]?.locked || !choices[confirming]?.confirms)) confirming = null;
  });

  async function set(level: SafetyLevel): Promise<void> {
    const here = anchor;
    const source = opener;
    const choice = choices[level];
    if (setting || !here || !choice || choice.locked || (choice.confirms && level !== confirming)) return;
    setting = true;
    error = "";
    if (source) void playUiEvent("ui_button_soft4_play");
    try {
      await flow.setSafetyLevel(level);
      if (here !== anchor || source !== opener) return;
      confirming = null;
      if (source) {
        await new Promise(resolve => setTimeout(resolve, 500));
        if (here === anchor && source === opener) onclose(true);
      } else onleave();
    } catch (cause) {
      if (here === anchor) error = isSessionLost(cause) ? "The live session ended (idle timeout or another client took over)." : panelErrorWords(cause);
    } finally {
      setting = false;
      if (here === anchor) confirming = null;
    }
  }
  function press(choice: SafetyChoice): void {
    if (setting) return;
    const does = safetyPress(choice, confirming);
    if (does === "confirm") {
      if (opener) void playUiEvent("ui_button_soft4_play");
      confirming = choice.level;
    } else if (does === "set") void set(choice.level);
  }
</script>

{#snippet menu()}
  <SafetyMenu {choices} {confirming} {setting} {locks} {onstartermap} {error} {say} onpress={press} onconfirm={(level) => void set(level)} oncancel={() => { confirming = null; }} />
{/snippet}

{#if anchor && opener}
  <LegacySafetyDialog {opener} {alignedTop} title={say("UI/Crimewatch/SafetyLevel/SafetySettingsCaption", "Safety Settings")}
    confirming={confirming !== null} oncancel={() => { confirming = null; }} {onclose}>
    {@render menu()}
  </LegacySafetyDialog>
{:else if anchor}
  <div class="hud-safety-pop" role="group" style:left="{Math.max(8, Math.min(anchor.left + anchor.width / 2 - 140, window.innerWidth - 288))}px"
    style:bottom="{window.innerHeight - anchor.top + 6}px" onmouseenter={onhover} onmouseleave={onleave}>
    {@render menu()}
  </div>
{/if}

<style>
  .hud-safety-pop { position: fixed; width: 280px; z-index: 100001; background: rgba(6, 10, 12, 0.92); border: 1px solid rgba(255, 255, 255, 0.15); padding: 6px; }
</style>
