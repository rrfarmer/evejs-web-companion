<script lang="ts">
  // HideMessageSettingWindow (chat/client/hide_messages.py): the words whose messages the chat does not show, for the channel's
  // kind and, where the kind has it, for this channel in its place.
  import { onMount } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { HIDDEN_WORDS_MAX_LENGTH, hiddenWords, hiddenWordsOf, hidesPerChannel, setHiddenWords } from "./chatSettings.ts";

  let { flow, store, account, category, room, channelName, close }: {
    flow: AppFlow; store: ClientStore; account: number; category: string; room: string; channelName: string; close: () => void;
  } = $props();
  const words = $derived(store.words);
  const LABELS = {
    title: ["UI/Chat/MessageFilterWindowTitle", "Configure Hidden Messages"],
    kind: ["UI/Chat/MessageFilterCategorySection", "{category_name}"],
    channel: ["UI/Chat/MessageFilterChannelSection", "{channel_name}"],
    override: ["UI/Chat/MessageFilterChannelOverride", "Use different words for this channel"],
    overrideHint: ["UI/Chat/MessageFilterChannelOverrideHint", ""],
    details: ["UI/Chat/MessageFilterDetails", "Separate words with commas"],
    save: ["UI/Common/Buttons/Save", "Save"],
    cancel: ["UI/Common/Buttons/Cancel", "Cancel"],
  } as const;
  /** CATEGORY_LABEL_PATH. */
  const CATEGORY: Readonly<Record<string, readonly [string, string]>> = {
    local: ["UI/Chat/Local", "Local"], corp: ["UI/Common/Corp", "Corp"], alliance: ["UI/Common/Alliance", "Alliance"],
    faction: ["UI/Common/Militia", "Militia"], system: ["UI/Chat/CategoryCustom", "Channels"],
    player: ["UI/Chat/CategoryCustomPlayer", "Player Channels"], incursion: ["UI/Chat/CategoryIncursion", "Incursion"],
  };
  function say(path: string, own: string, values: Record<string, string> = {}): string {
    const template = $words.templates[path];
    return plainText(formatTemplate(typeof template === "string" && template ? template : own, values, { nameOf: () => "" })) || own;
  }
  const label = (key: keyof typeof LABELS, values?: Record<string, string>) => say(LABELS[key][0], LABELS[key][1], values);
  const kindName = $derived(CATEGORY[category] ? say(...CATEGORY[category]) : category);
  // svelte-ignore state_referenced_locally
  const single = hidesPerChannel(category, room);
  // svelte-ignore state_referenced_locally
  let kindWords = $state((hiddenWords(account, category) ?? []).join(","));
  // svelte-ignore state_referenced_locally
  let override = $state(single && hiddenWords(account, room) !== null);
  // svelte-ignore state_referenced_locally
  let roomWords = $state((hiddenWords(account, room) ?? []).join(","));
  let dialog: HTMLDialogElement;

  onMount(() => {
    dialog.showModal();
    flow.requestWords([...Object.values(LABELS).map(([path]) => path), ...Object.values(CATEGORY).map(([path]) => path)]);
  });

  function save(event: SubmitEvent): void {
    event.preventDefault();
    if (single) setHiddenWords(account, room, override ? hiddenWordsOf(roomWords) : null);
    setHiddenWords(account, category, hiddenWordsOf(kindWords));
    close();
  }
</script>

<dialog bind:this={dialog} class="chat-dialog" aria-label={label("title")} oncancel={(event) => { event.preventDefault(); close(); }}>
  <h2>{label("title")}</h2>
  <form onsubmit={save}>
    <label><span class="head">{label("kind", { category_name: kindName })}</span>
      <textarea bind:value={kindWords} maxlength={HIDDEN_WORDS_MAX_LENGTH} placeholder={label("details")}></textarea>
    </label>
    {#if single}
      <span class="head">{label("channel", { channel_name: channelName })}</span>
      <label class="check" title={label("overrideHint")}><input type="checkbox" bind:checked={override} />{label("override")}</label>
      <textarea aria-label={label("channel", { channel_name: channelName })} bind:value={roomWords} disabled={!override}
        maxlength={HIDDEN_WORDS_MAX_LENGTH} placeholder={label("details")}></textarea>
    {/if}
    <div class="actions">
      <button type="submit" class="client-btn">{label("save")}</button>
      <button type="button" class="client-btn" onclick={close}>{label("cancel")}</button>
    </div>
  </form>
</dialog>
