<script lang="ts">
  import { onMount, untrack } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import { loadCreationPortrait } from "../app/api.ts";
  import { emptyAlbum, type PortraitAlbum } from "../app/creationPortrait.ts";
  import type { CharacterSummary } from "../store/types.ts";
  import { portraitPublished } from "./ownerImages.ts";

  let { flow, pilot, station = false, onSaved, onCancel }: {
    flow: Pick<AppFlow, "requestOptions" | "completeAppearance">;
    pilot: CharacterSummary;
    station?: boolean;
    onSaved: () => void;
    onCancel: () => void;
  } = $props();
  let modal: HTMLDialogElement;
  const first = untrack(() => !station && pilot.paperdollState === 2);
  const original = untrack(() => pilot.gender);
  let model = $state(untrack(() => station ? 1 - (original ?? 0) : original ?? 0));
  let albums = $state.raw<Record<number, PortraitAlbum>>({});
  const album = $derived(albums[model] ?? emptyAlbum());
  const shot = $derived(album.shots[album.active]);
  let editing = $state(false);
  let busy = $state(false);
  let needsUpload = $state(false);
  let error = $state("");
  const cancelLabel = $derived(station ? "Keep current model" : "Back to roster");

  onMount(() => {
    modal.showModal();
    return () => modal.close();
  });

  function back() {
    if (busy) return;
    if (needsUpload) onSaved();
    else if (editing) editing = false;
    else onCancel();
  }
  function openStudio() {
    return Promise.all([import("./PortraitStudio.svelte"), loadCreationPortrait(pilot.bloodlineID!, model, flow.requestOptions())]);
  }
  function usePortrait(saved: PortraitAlbum) {
    albums = { ...albums, [model]: saved };
    editing = false;
  }
  async function save() {
    if (!shot || busy || needsUpload) return;
    busy = true;
    error = "";
    try {
      const published = await flow.completeAppearance(pilot.characterID, shot, station);
      if (published) {
        portraitPublished(pilot.characterID);
        onSaved();
      } else needsUpload = true;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : "Reopen the editor to check the pilot's appearance.";
    } finally {
      busy = false;
    }
  }
</script>

<dialog bind:this={modal} data-avatar aria-label="Pilot appearance" class:editing
  oncancel={event => { event.preventDefault(); back(); }}>
  {#if editing}
    {#await openStudio()}
      <div class="body"><p role="status">Loading local appearance choices…</p><button onclick={back}>Back</button></div>
    {:then [{ default: Studio }, options]}
      <Studio {options} {album} title={pilot.characterName} onCancel={back} onUse={usePortrait} cancelLabel="Back to model" />
    {:catch cause}
      <div class="body"><p role="alert">{cause instanceof Error ? cause.message : "The studio failed to open."}</p>
        <button onclick={back}>Back</button></div>
    {/await}
  {:else}
    <div class="body">
      <div class="name">{pilot.characterName}</div>
      <h2>{needsUpload ? "Appearance saved" : first ? "Create appearance" : "Resculpt pilot"}</h2>
      {#if needsUpload}
        <p>The portrait upload failed. Publish a new photo in Character Recustomization at a station.</p>
        <button class="primary" onclick={onSaved}>{station ? "Return to editor" : "Back to roster"}</button>
      {:else}
        {#if station}
          <p>Switch to the {model ? "male" : "female"} model. Saving replaces your current appearance and any unsaved edits, and completes this resculpt.</p>
        {:else}
          <p>Choose a model and save a portrait before entering the game. Your pilot’s name and bloodline stay the same.</p>
          <div class="models" role="group" aria-label="Body type">
            {#each ["Female", "Male"] as label, index}
              <button disabled={busy} aria-pressed={model === index} onclick={() => { model = index; error = ""; }}>{label}</button>
            {/each}
          </div>
        {/if}
        {#if shot}<img src={`data:image/jpeg;base64,${shot.jpeg}`} alt="Selected portrait" />{/if}
        {#if error}<p role="alert">{error}</p>{/if}
        <div class="actions">
          <button disabled={busy} onclick={back}>{cancelLabel}</button>
          <button class:primary={!shot} disabled={busy} onclick={() => { editing = true; error = ""; }}>
            {shot ? "Edit portrait" : "Customize appearance"}
          </button>
          {#if shot}
            <button class="primary" disabled={busy} onclick={save}>{busy ? "Saving…" : first ? "Save appearance" : "Save resculpt"}</button>
          {/if}
        </div>
      {/if}
    </div>
  {/if}
</dialog>

<style>
  dialog {
    --empire-color: #9edaf2;
    margin: auto;
    padding: 0;
    width: min(510px, 94vw);
    max-height: 94dvh;
    overflow: auto;
    background: linear-gradient(142deg, #172632, #0c141d 72%);
    color: #e1edf5;
    border: 1px solid #435968;
    box-shadow: 0 20px 65px #000b;
    font: 14px/1.5 system-ui, sans-serif;
  }
  dialog.editing { width: min(1120px, 96vw); }
  dialog::backdrop { background: #02070dd9; }
  .body { padding: clamp(18px, 4vw, 34px); }
  .name { text-transform: uppercase; font-size: 12px; letter-spacing: .14em; color: var(--empire-color); }
  h2 { margin: 4px 0 0; font-size: 24px; font-weight: 500; }
  p { margin: 12px 0 22px; color: #bbcfdb; }
  p[role="alert"] { color: #ffa496; }
  .models, .actions { display: flex; gap: 8px; flex-wrap: wrap; }
  .models button { flex: 1; }
  .actions { margin-top: 24px; justify-content: flex-end; }
  img { margin: 18px auto 0; width: min(100%, 32vh, 256px); display: block; border: 1px solid #476576; }
  dialog :global(button), dialog :global(select) {
    font: inherit;
    color: #d3e4ef;
    border: 1px solid #435769;
    background: #14222e;
    padding: 8px 12px;
    cursor: pointer;
  }
  dialog :global(button[aria-pressed="true"]), dialog :global(button.primary) { color: white; background: #1b516c; border-color: #83bcd7; }
  dialog :global(button:hover:not(:disabled)) { border-color: #c7e7fb; color: #fff; }
  dialog :global(button:disabled) { opacity: .6; cursor: wait; }
</style>
