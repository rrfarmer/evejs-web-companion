<script lang="ts">
  import { getContext, onDestroy, onMount } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { SpaceView } from "../play/spaceView.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { resolvedName } from "../store/names.ts";
  import { ContextMenu } from "../play/contextMenu.ts";
  import { sourceRows, type SquadronEffect } from "../play/fighterEwar.ts";
  import { hideLabelShortcutTooltip, showLabelShortcutTooltip, tooltipDue } from "../play/labelShortcutTooltip.ts";
  import { clientTexture } from "./skillGroupIcons.ts";

  let { flow, store, entry }: { flow: AppFlow; store: ClientStore; entry: SquadronEffect } = $props();

  const view = getContext<() => SpaceView | null>("flightSpaceView");
  const menu = new ContextMenu();
  const bar = $derived(flow.buffBar);
  const words = $derived(store.words);
  const names = $derived(store.names);
  const icon = $derived($bar.iconFiles.get(entry.iconID));
  const pilot = "UI/Inflight/EwarAttacker";
  const npc = "UI/Inflight/EwarAttackerNPC";
  const more = "UI/Inflight/AndMorewarAttackers";
  const nameOf = (kind: Parameters<typeof resolvedName>[1], id: number) => resolvedName($names.resolved, kind, id);
  function text(label: string, args: Record<string, number> = {}) {
    const template = $words.templates[label];
    return template ? plainText(formatTemplate(template, args, { nameOf })) : "";
  }
  const title = $derived(text(entry.hint) || entry.caption);
  const source = (id: number) => store.space.get().snapshot?.entities.find(e => e.itemID === id);
  function rows() {
    return sourceRows(entry, (itemID, num) => {
      const ship = source(itemID);
      if (!ship?.typeID) return null;
      const attackerShipID = ship.typeID, attackerID = ship.characterID;
      const type = nameOf("type", attackerShipID);
      if (!attackerID) return { itemID, name: type, text: text(npc, { attackerShipID, num }) || type + " × " + num };
      const name = nameOf("character", attackerID);
      return { itemID, name, text: text(pilot, { attackerID, attackerShipID, num }) || name + " (" + type + ") × " + num };
    });
  }

  onMount(() => {
    flow.wantBuffBar();
    flow.requestWords([entry.hint, pilot, npc, more]);
  });
  $effect(() => {
    const refs = Array.from(entry.sources.keys()).flatMap(id => {
      const ship = source(id);
      if (!ship?.typeID) return [];
      return [{ kind: "type" as const, id: ship.typeID },
        ...(ship.characterID ? [{ kind: "character" as const, id: ship.characterID }] : [])];
    });
    if (refs.length) flow.requestNames(refs);
    menu.close();
  });

  let anchor = $state<HTMLButtonElement | null>(null);
  function show(event: Event) {
    const button = event.currentTarget as HTMLButtonElement;
    tooltipDue(button, () => { anchor = button; });
  }
  function hide() {
    anchor = null;
    hideLabelShortcutTooltip();
  }
  $effect(() => {
    if (!anchor) return;
    const r = rows();
    if (r.more) r.lines.push(text(more, { num: r.more }) || "And " + r.more + " more");
    showLabelShortcutTooltip(anchor, title, "", r.lines, anchor.getBoundingClientRect().top < 220 ? "top" : "bottom", "wrap");
  });
  function open(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    hide();
    const entries = rows().all.map(row => ({ label: row.name, sub: view()?.menuEntriesFor(row.itemID) ?? [] }));
    if (!entries.length) return;
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    menu.open(event.clientX || box.left, event.clientY || box.bottom, entries);
  }
  onDestroy(() => { if (anchor) hide(); menu.close(); });
</script>

<button type="button" data-fighter-effect={entry.slot} aria-label={title} aria-haspopup="menu"
  onmouseenter={show} onmouseleave={hide} onfocus={show} onblur={hide} oncontextmenu={open} onclick={open}>
  {#if icon}<img alt="" src={clientTexture(icon)} draggable="false" width="20" height="20" />{:else}!{/if}
</button>

<style>
  button {
    display: grid; place-items: center; width: 20px; height: 20px; padding: 0; min-width: 0; min-height: 0;
    background: #080c13b3; border: 0; box-shadow: none; color: white; font: inherit; pointer-events: auto;
    cursor: pointer; touch-action: none;
  }
  button:is(:hover, :focus-visible) { background: #83c8f044; filter: brightness(1.4); }
  img { pointer-events: none; }
</style>
