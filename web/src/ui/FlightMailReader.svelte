<script lang="ts">
  import { onMount } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import { isTrashed, MAIL_STATUS_AUTOMATED } from "../bridge/mail.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { MailOpenMessage } from "../store/types.ts";
  import type { MailResponse, ReaderAddress } from "./mailFocus.ts";
  import MailMessage from "./MailMessage.svelte";

  let { store, flow, address, respond, openSkills, openInventory, dismiss }: {
    store: ClientStore;
    flow: AppFlow;
    address: ReaderAddress;
    respond: (kind: MailResponse) => void;
    openSkills: (url: string) => void;
    openInventory: (url: string) => void;
    dismiss: () => void;
  } = $props();

  const mail = $derived(store.mail);
  const id = $derived(address.header.messageID);
  const status = $derived($mail.statuses.find(row => row.messageID === id));
  const fromTrash = $derived(status && isTrashed(status));
  const canReply = $derived(status && !(status.statusMask & MAIL_STATUS_AUTOMATED));
  let message = $state.raw<MailOpenMessage | null>(null);
  let working = $state(false);
  let error = $state("");
  let confirmRemoval = $state(false);

  async function load() {
    working = true;
    error = "";
    try {
      message = await flow.readMailMessage(id, status?.read === false);
      if (!message) error = $mail.actionError || "Could not load this message.";
    } catch (cause) {
      error = cause instanceof Error ? cause.message : "Could not load this message.";
    } finally { working = false; }
  }

  async function change(operation: "restore" | "trash" | "delete") {
    const needsTrash = operation !== "trash";
    if (working || !status || isTrashed(status) !== needsTrash) return;
    working = true;
    error = "";
    try {
      if (operation === "trash") await flow.trashMail([id]);
      else if (operation === "restore") await flow.restoreMail([id]);
      else if (confirmRemoval) await flow.deleteMail([id]);
      error = $mail.actionError ?? "";
    } catch (cause) {
      error = cause instanceof Error ? cause.message : "Could not update this message.";
    } finally {
      confirmRemoval = false;
      working = false;
    }
  }

  onMount(() => { void load(); });
  $effect(() => {
    if ($mail.loaded && !status) dismiss();
    if (!fromTrash) confirmRemoval = false;
  });
</script>

<section class="reader" aria-label="Read message" data-mail-reader={id}>
  <div class="mail-reader-tools">
    {#if canReply}
      <button type="button" disabled={working} onclick={() => respond("reply")}>Reply</button>
      <button type="button" disabled={working} onclick={() => respond("replyAll")}>Reply to all</button>
    {/if}
    <button type="button" disabled={working} onclick={() => respond("forward")}>Forward</button>
    {#if fromTrash}
      <button type="button" disabled={working} onclick={() => void change("restore")}>Restore</button>
      <button type="button" disabled={working} onclick={() => confirmRemoval = true}>Delete</button>
    {:else}
      <button type="button" disabled={working} onclick={() => void change("trash")}>Trash</button>
    {/if}
  </div>
  {#if confirmRemoval && fromTrash}
    <div class="confirm" role="alertdialog" aria-label="Permanently delete this message?">
      Permanently delete this message?
      <button type="button" disabled={working} onclick={() => void change("delete")}>Delete</button>
      <button type="button" onclick={() => confirmRemoval = false}>Cancel</button>
    </div>
  {/if}
  {#if error}
    <p class="error" role="alert">{error}
      {#if !message}<button type="button" disabled={working} onclick={() => void load()}>Retry</button>{/if}
    </p>
  {/if}
  {#if message}
    <div class="reader-text">
      <MailMessage {store} {flow} {message} {...address} openSkillPlanLink={openSkills} openInventoryFilterLink={openInventory} />
    </div>
  {:else if working}
    <p role="status">Loading message…</p>
  {/if}
</section>

<style>
  .reader { height: 100%; min-height: 0; display: flex; flex-direction: column; gap: 8px; }
  .mail-reader-tools, .confirm { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
  .reader-text { min-height: 0; overflow: auto; flex: 1; padding: 10px; background: rgb(0 0 0 / 24%); border-top: 1px solid rgb(255 255 255 / 13%); }
  .reader-text :global(.mail-message h2) { color: #d6eef5; font-size: 15px; }
</style>
