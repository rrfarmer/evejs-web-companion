<script lang="ts">
  import { inventoryPasswordText } from "../bridge/inventoryPasswords.ts";
  // The client's name popup (utilWindows.NamePopup, namedPopup.py NamePopupWnd): its caption, the field's word and the
  // field (with what it starts with and how long it may be), OK and Cancel. OK takes what was typed unless the
  // window's check refuses it (CheckName by default: nothing but spaces is refused, with UI/Common/PleaseTypeSomething,
  // which the client says in a dialog and the page says under the field); a check that refuses nothing is given as null.
  let {
    caption,
    label,
    value = "",
    maxLength = null,
    password = false,
    prefix = "",
    refusal,
    okWord,
    cancelWord,
    onok,
    oncancel,
  }: {
    caption: string;
    label: string;
    value?: string;
    maxLength?: number | null;
    password?: boolean;
    /** PrefixedSingleLineEdit's fixed prefix (NamePopup fixedPrefix): kept at the start of the field, the caret held after it. */
    prefix?: string;
    /** What an empty name is refused with; null where the check refuses nothing. */
    refusal: string | null;
    okWord: string;
    cancelWord: string;
    onok: (text: string) => void;
    oncancel: () => void;
  } = $props();

  // svelte-ignore state_referenced_locally
  let typed = $state(prefix && !value.startsWith(prefix) ? prefix + value : value);
  let refused = $state("");

  // PrefixedSingleLineEdit.OnNameEditEdited: an edit with the caret inside the prefix puts the prefix back, keeps what
  // follows the caret without its leading spaces, and moves the caret to the prefix's end.
  function keepPrefix(event: Event): void {
    if (!prefix) return;
    const field = event.currentTarget as HTMLInputElement;
    const caret = field.selectionStart ?? field.value.length;
    if (caret >= prefix.length && field.value.startsWith(prefix)) return;
    typed = prefix + (field.value.length > caret ? field.value.slice(caret).trimStart() : "");
    field.value = typed;
    field.setSelectionRange(prefix.length, prefix.length);
  }

  function holdCaret(event: Event): void {
    if (!prefix) return;
    const field = event.currentTarget as HTMLInputElement;
    if ((field.selectionStart ?? 0) < prefix.length) field.setSelectionRange(prefix.length, Math.max(prefix.length, field.selectionEnd ?? 0));
  }

  function confirm(): void {
    if (password && maxLength !== null) typed = typed.slice(0, maxLength);
    if (refusal !== null && (password ? inventoryPasswordText(typed) === null : typed.trim().length < 1)) {
      refused = refusal;
      return;
    }
    onok(typed);
  }
</script>

<div class="name-popup" role="dialog" aria-label={caption}>
  <h3>{caption}</h3>
  <form class="controls" onsubmit={(event) => { event.preventDefault(); confirm(); }}>
    <label>
      {label}
      <input type={password ? "password" : "text"} bind:value={typed} maxlength={maxLength ?? undefined} autocomplete={password ? "off" : undefined}
        oninput={keepPrefix} onselect={holdCaret} onclick={holdCaret} onkeyup={holdCaret} />
    </label>
    <button type="submit">{okWord}</button>
    <button type="button" class="minor" onclick={oncancel}>{cancelWord}</button>
  </form>
  {#if refused}<p class="error">{refused}</p>{/if}
</div>

<style>
  .name-popup { border: 1px solid rgba(255, 255, 255, 0.15); padding: 0.5rem 0.75rem; margin: 0.5rem 0; }
  .name-popup h3 { margin: 0 0 0.25rem; }
</style>
