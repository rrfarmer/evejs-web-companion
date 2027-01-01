<script lang="ts">
  import { CONVERSATION_LABELS, type Dialogue } from "../app/guidedConversation.ts";
  import type { Session } from "../app/sessions.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import type { ShipHud } from "../play/shipHud.ts";
  import { playUiEvent } from "../play/uiAudio.ts";
  import { hudSetting } from "../store/hudSettings.ts";
  import ConversationTransmission from "./ConversationTransmission.svelte";
  import GuidedHighlight from "./GuidedHighlight.svelte";
  import LabelText from "./LabelText.svelte";

  let { session, dialogue, legacyHud }: {
    session: Session; dialogue: Dialogue; legacyHud: ShipHud | null;
  } = $props();
  const controls = $derived(session.flow.guidance);
  const hudTop = hudSetting("shipuialigntop");
  const store = $derived(session.store);
  const words = $derived(store.words);
  const message = (id: number | null) => id ? $words.templates["#" + id] ?? "" : "";
  const label = (key: keyof typeof CONVERSATION_LABELS, fallback: string) =>
    plainText($words.templates[CONVERSATION_LABELS[key]] ?? fallback);
  const current = $derived(dialogue.lines[dialogue.index]!);
  const line = $derived(message(current.textID));
  const speaker = $derived(plainText(message(current.speakerID)));
  const last = $derived(dialogue.index === dialogue.lines.length - 1);
  const ready = $derived(!!line && (!!speaker || current.speakerID === null));
  const close = $derived(plainText($words.templates["UI/Common/Buttons/Close"] ?? "Close"));

  // InstructionsConversationWindow advances three seconds after actual speech
  // ends. With no audio or missing media the pilot can still use Next.
  $effect(() => {
    const from = dialogue, navigation = controls;
    if (!ready || !current.sound) return;
    const voice = new AbortController();
    let delay: ReturnType<typeof setTimeout> | undefined;
    void playUiEvent(current.sound, voice.signal, {
      voice: true,
      onVoiceEnded: () => {
        if (from.index + 1 < from.lines.length) delay = setTimeout(() => navigation.move(from, 1), 3000);
      },
    }).catch(() => {});
    return () => { voice.abort(); clearTimeout(delay); };
  });
</script>

{#if ready}
  <ConversationTransmission {speaker} {line} portrait={current.portrait} closeLabel={close} close={controls.close} dismissInHeader atBottom={!!legacyHud && $hudTop}>
    {#snippet bodyFooter()}
      {#each current.hints as hint}
        {#if message(hint)}<p class="hint"><LabelText markup={message(hint)} /></p>{/if}
      {/each}
    {/snippet}
    {#snippet footerControls()}
      {#if dialogue.index > 0}
        <button type="button" data-dialogue="previous" onclick={() => controls.move(dialogue, -1)}>{label("previous", "Previous")}</button>
      {/if}
      {#if !last}
        <button type="button" data-dialogue="next" onclick={() => controls.move(dialogue, 1)}>{label("next", "Next")}</button>
      {:else if dialogue.showContinue}
        <button type="button" data-dialogue="continue" data-ui-pointer="ConversationContinueButton" onclick={controls.close}>{label("continue", "Continue")}</button>
      {/if}
    {/snippet}
  </ConversationTransmission>
  {#each current.highlights as mark (mark)}
    <GuidedHighlight {store} {mark} {legacyHud} />
  {/each}
{/if}

<style>
  button { color: #e8f5ff; background: #243c4f; border: 1px solid #8badc6; border-radius: 2px; padding: 3px 13px; cursor: pointer; }
  button:hover, button:focus-visible { background: #396185; }
  .hint { margin: 6px 0; color: #add9f3; }
</style>
