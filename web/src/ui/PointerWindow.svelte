<script lang="ts">
  import { onMount, tick } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { LINK_DRAG_TYPE } from "../bridge/skillPlanLink.ts";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import { onShortcutsChanged, shortcutOf } from "../play/shortcutKeys.ts";
  import { hideLabelShortcutTooltip, showLabelShortcutTooltip } from "../play/labelShortcutTooltip.ts";
  import { dragUiPointer, STATION_POINTERS, UI_POINTER_COMMAND, UI_POINTER_DRAG_TYPE, visiblePointerTarget, type UiPointerTarget } from "../play/uiPointer.ts";
  import { MODULE_SLOT_LABELS, moduleSlotPointers } from "../play/legacyModulePointers.ts";
  import { AGENCY_POINTERS, MAP_FILTER_POINTERS, SELECTED_ITEM_POINTERS, SKILL_PLAN_POINTERS, dragUiPointerLinks, droppedUiPointerLinks, INTERFACE_POINTERS, NEOCOM_POINTERS, resolveUiPointer, STATION_POINTER_LINK_LABEL, UI_POINTER_BY_NAME as targetByName, UI_POINTER_TARGETS as targets } from "../play/uiPointerCatalog.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { portal } from "./portal.ts";
  import PointerCaption from "./PointerCaption.svelte";
  import { clientTexture } from "./skillGroupIcons.ts";

  let { store, flow }: { store: ClientStore; flow: AppFlow } = $props();
  const paths = {
    about: "UI/Help/AboutHelpPointerWindow", shortcut: "UI/Help/PointerWndTextWithShortcut",
    notSet: "UI/Help/ShortcutNotSet", highlights: "UI/Help/PointerWndShowHighlights",
    highlightHint: "UI/Help/PointerWndShowHighlightsDesc", filter: "UI/Inventory/Filter",
    favorites: "UI/HelpPointers/Wnd/FavoriteGroup", neocom: "UI/Help/PointerWndNeocomHeader",
    interface: "UI/Help/PointerWndUiElements", agency: "UI/Help/PointerAgencyElements", selectedItem: "UI/Help/PointerWndSelectedItemHeader", skillPlans: "UI/Help/PointerWndSkillPlans", mapFilters: "UI/Help/MapFilters",
    station: "UI/Help/PointerWndStationServices", empty: "UI/Common/NothingFound",
    modules: "UI/Fitting/FittingWindow/Modules",
    point: "UI/Help/PointerWndPointTo", missing: "UI/Help/PointerWndNotOnScreen",
    add: "UI/HelpPointers/Wnd/AddToFavoriteRoot", remove: "UI/HelpPointers/Wnd/RemoveFromGroup",
    addToGroup: "UI/HelpPointers/Wnd/AddToFavoriteSubGroup",
    addGroup: "UI/HelpPointers/Wnd/AddGroup", deleteGroup: "UI/HelpPointers/Wnd/DeleteGroup",
    folderName: "UI/Market/Marketbase/FolderName", typeFolderName: "UI/Market/Marketbase/TypeFolderName",
    ok: "UI/Common/Buttons/OK", cancel: "UI/Common/Buttons/Cancel",
    aboutHint: "UI/Help/PointerWndText", shortcutHint: "UI/Help/PointerWndTextWithoutShortcut", commandName: "UI/Commands/CmdGetUiPointer",
  } as const;
  const words = $derived(store.words);
  const fitting = $derived(store.fitting);
  const flight = $derived(store.flight);
  const names = $derived(store.names);
  const shipID = $derived($flight.status?.shipID);
  const moduleSlots = $derived(moduleSlotPointers($fitting, shipID, $names.resolved, $words.templates));
  const session = $derived(store.session);
  const preferenceKey = $derived(`companion.user.${$session.accountID ?? "local"}.pointerWindow`);
  function label(key: keyof typeof paths, fallback: string, values: Record<string, string> = {}): string {
    const template = $words.templates[paths[key]];
    return template ? plainText(formatTemplate(template, values, { nameOf: () => null })) : fallback;
  }
  const pointerIcon = clientTexture("res:/UI/Texture/Classes/HelpPointer/highlightElement.png");
  // MoreInfoIcon (infoIcon.py): moreIcon.png, 16 px, its hint at once (GetTooltipDelay 0) - PointerWndText beside the
  // about line, PointerWndTextWithoutShortcut (cmdName: the command's name) beside the shortcut line
  const moreIcon = clientTexture("res:/ui/Texture/Shared/moreIcon.png");
  function moreInfo(el: HTMLElement, text: string): void { showLabelShortcutTooltip(el, text, "", [], "top", "wrap"); }
  /**
   * pointerToolUtil._GetSortedEntries: each group a ListGroup (id ('uiPointerGroups', header)) whose open state the
   * client keeps and which starts closed; forced open where it holds the selected entry (forceOpen), and the only group
   * of the list opened (GetScrollList: a list of one).
   */
  const groupStateKey = $derived(`companion.user.${$session.accountID ?? "local"}.pointerWindowGroups`);
  let openGroups = $state.raw<Readonly<Record<string, boolean>>>({});
  function rememberGroup(id: string, open: boolean): void {
    if ((openGroups[id] ?? false) === open) return;
    openGroups = { ...openGroups, [id]: open };
    try { localStorage.setItem(groupStateKey, JSON.stringify(openGroups)); } catch { /* preferences are optional */ }
  }
  type FavoriteGroup = { readonly id: number; readonly name: string; readonly entries: readonly string[] };
  const menu = new ContextMenu();
  let panel: HTMLDivElement;
  let filter: HTMLInputElement;
  let favoriteRoot = $state<HTMLDetailsElement>();
  let folderDialog: HTMLDialogElement;
  let folderName = $state("");
  let query = $state("");
  let overlayShortcut = $state(shortcutOf(UI_POINTER_COMMAND));
  let showFrames = $state(false);
  let favorites = $state.raw<readonly string[]>([]);
  let favoriteGroups = $state.raw<readonly FavoriteGroup[]>([]);
  let selected = $state<string | null>(null);
  let pointed = $state<string | null>(null);
  let notice = $state("");
  let frames = $state.raw<readonly { target: UiPointerTarget; rect: DOMRect }[]>([]);
  let hovered: string | null = null;
  let expiry: ReturnType<typeof setTimeout> | null = null;
  const needle = $derived(query.trim().toLocaleLowerCase());
  function matches(target: UiPointerTarget) {
    return target.label.toLocaleLowerCase().includes(needle);
  }

  function visibleFavorites(names: readonly string[]) {
    return names.flatMap(name => {
      const target = moduleSlots.get(name) ?? targetByName.get(name);
      return target && matches(target) ? [target] : [];
    });
  }

  const rootEntries = $derived(visibleFavorites(favorites));
  const folders = $derived(favoriteGroups.map(group => ({ ...group, visibleEntries: visibleFavorites(group.entries) }))
    .filter(group => group.visibleEntries.length || group.name.toLocaleLowerCase().includes(needle)));
  const showFavorites = $derived(!needle || rootEntries.length > 0 || folders.length > 0);
  const groups = $derived([
    { id: "neocom", label: label("neocom", "Neocom"), entries: NEOCOM_POINTERS },
    { id: "selectedItem", label: label("selectedItem", "Selected Item"), entries: SELECTED_ITEM_POINTERS },
    { id: "interface", label: label("interface", "User Interface Elements"), entries: INTERFACE_POINTERS },
    // pointerToolUtil.GetFilteredScrollList: the Agency group follows User Interface Elements
    { id: "agency", label: label("agency", "Agency"), entries: AGENCY_POINTERS },
    { id: "station", label: label("station", "Station Services"), entries: STATION_POINTERS },
    // ... then Skill Plans
    { id: "skillPlans", label: label("skillPlans", "Skill Plans"), entries: SKILL_PLAN_POINTERS },
    // ... then Map Filters
    { id: "mapFilters", label: label("mapFilters", "Map Filters"), entries: MAP_FILTER_POINTERS },
    { id: "modules", label: label("modules", "Modules"), entries: [...moduleSlots.values()].filter(slot => slot.fitted) },
  ].map(group => ({ ...group, entries: group.entries.filter(matches).sort((a, b) => a.label.localeCompare(b.label)) }))
    .filter(group => group.entries.length > 0));

  function savedEntries(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    return [...new Set(value.filter((name): name is string => typeof name === "string" && targetByName.has(name)))];
  }

  onMount(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(preferenceKey) ?? "{}");
      showFrames = saved?.showFrames === true;
      favorites = savedEntries(saved?.favorites);
      if (Array.isArray(saved?.favoriteGroups)) {
        const restored = new Map<number, FavoriteGroup>();
        for (const group of saved.favoriteGroups) {
          if (!Number.isSafeInteger(group?.id) || group.id <= 0 || typeof group.name !== "string" || restored.has(group.id)) continue;
          restored.set(group.id, { id: group.id, name: group.name, entries: savedEntries(group.entries) });
        }
        favoriteGroups = [...restored.values()];
      }
    } catch { /* preferences are optional */ }
    try {
      const kept = JSON.parse(localStorage.getItem(groupStateKey) ?? "{}");
      if (kept && typeof kept === "object") openGroups = Object.fromEntries(Object.entries(kept).filter(([, open]) => typeof open === "boolean")) as Record<string, boolean>;
    } catch { /* preferences are optional */ }
    flow.requestWords([...Object.values(paths), ...MODULE_SLOT_LABELS, STATION_POINTER_LINK_LABEL]);
    filter.focus();
    const unsubscribe = onShortcutsChanged(() => { overlayShortcut = shortcutOf(UI_POINTER_COMMAND); });
    return () => {
      unsubscribe();
      menu.close();
      if (expiry !== null) clearTimeout(expiry);
    };
  });

  function save() {
    try { localStorage.setItem(preferenceKey, JSON.stringify({ showFrames, favorites, favoriteGroups })); } catch { /* preferences are optional */ }
  }

  function updateFrames() {
    if (!panel?.getClientRects().length) { frames = []; return; }
    const shown = showFrames ? targets : targets.filter(target => target.name === pointed);
    frames = shown.flatMap(target => {
      const node = target.name === pointed ? resolveUiPointer(target) : visiblePointerTarget(target.name);
      return node ? [{ target: moduleSlots.get(target.name) ?? target, rect: node.getBoundingClientRect() }] : [];
    });
  }

  $effect(() => {
    if (!showFrames && !pointed) { frames = []; return; }
    updateFrames();
    const timer = setInterval(updateFrames, 200);
    return () => clearInterval(timer);
  });

  function point(target: UiPointerTarget) {
    selected = target.name;
    if (expiry !== null) { clearTimeout(expiry); expiry = null; }
    if (!resolveUiPointer(target)) {
      pointed = null;
      notice = label("missing", `${target.label} is not on screen.`, { elementName: target.label });
      return;
    }
    notice = "";
    pointed = target.name;
    expiry = setTimeout(() => { pointed = null; expiry = null; }, 8000);
  }

  function trackHover(event: PointerEvent) {
    const node = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-ui-pointer]") : null;
    hovered = node?.dataset.uiPointer ?? null;
  }

  async function chooseHovered(event: KeyboardEvent) {
    if (event.key !== "Control" || !showFrames || !panel?.getClientRects().length || !hovered || !targetByName.has(hovered)) return;
    selected = hovered;
    query = "";
    notice = "";
    await tick();
    panel.querySelector('[data-pointer-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }

  function openMenu(event: MouseEvent | KeyboardEvent, entries: ContextEntry[]) {
    event.preventDefault();
    const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
    menu.open(event instanceof MouseEvent && event.clientX ? event.clientX : bounds.left,
      event instanceof MouseEvent && event.clientY ? event.clientY : bounds.bottom, entries);
  }

  function isMenuKey(event: KeyboardEvent) {
    return event.key === "ContextMenu" || event.shiftKey && event.key === "F10";
  }

  function changeEntries(groupID: number, update: (entries: readonly string[]) => readonly string[]) {
    if (groupID === 0) favorites = update(favorites);
    else favoriteGroups = favoriteGroups.map(group => group.id === groupID ? { ...group, entries: update(group.entries) } : group);
    save();
  }

  function addPointer(groupID: number, name: string, before?: string) {
    changeEntries(groupID, entries => {
      if (name === before || !before && entries.includes(name)) return entries;
      const next = entries.filter(entry => entry !== name);
      const index = before ? next.indexOf(before) : -1;
      next.splice(index < 0 ? next.length : index, 0, name);
      return next;
    });
  }

  function favoriteMenu(event: MouseEvent | KeyboardEvent, target: UiPointerTarget, groupID?: number) {
    if (groupID !== undefined) {
      openMenu(event, [{ label: label("remove", "Remove"),
        run: () => changeEntries(groupID, entries => entries.filter(name => name !== target.name)) }]);
      return;
    }
    const entries: ContextEntry[] = [{ label: label("add", "Add to Favorites"), run: () => addPointer(0, target.name) }];
    if (favoriteGroups.length) {
      entries.push({ label: label("addToGroup", "Add to Favorites Group"),
        sub: favoriteGroups.map(group => ({ label: group.name, run: () => addPointer(group.id, target.name) })) });
    }
    openMenu(event, entries);
  }

  function folderMenu(event: MouseEvent | KeyboardEvent, group?: FavoriteGroup) {
    if (!group) {
      openMenu(event, [{ label: label("addGroup", "Add Group"), run: () => {
        folderName = "";
        folderDialog.showModal();
      } }]);
      return;
    }
    openMenu(event, [{ label: label("deleteGroup", "Delete Group"), run: async () => {
      if (!await flow.askClientDialogWith("AskDeleteFavoritePointerGroup", { groupName: group.name },
        `Delete the Favorites group “${group.name}”?`)) return;
      favoriteGroups = favoriteGroups.filter(folder => folder.id !== group.id);
      save();
    } }]);
  }

  function createFolder(event: SubmitEvent) {
    event.preventDefault();
    const name = folderName.trim();
    if (!name) return;
    const id = Math.max(0, ...favoriteGroups.map(group => group.id)) + 1;
    favoriteGroups = [...favoriteGroups, { id, name, entries: [] }];
    folderDialog.close();
    if (favoriteRoot) favoriteRoot.open = true;
    save();
  }

  function allowPointerDrop(event: DragEvent) {
    if (event.dataTransfer?.types.some(type => type === UI_POINTER_DRAG_TYPE || type === LINK_DRAG_TYPE)) event.preventDefault();
  }

  function dropPointer(event: DragEvent, groupID: number, before?: string) {
    const data = event.dataTransfer;
    if (!data) return;
    const name = data.getData(UI_POINTER_DRAG_TYPE);
    const names = name && targetByName.has(name) ? [name] : droppedUiPointerLinks(data);
    if (!names.length) return;
    event.preventDefault();
    if (names.length === 1) {
      addPointer(groupID, names[0]!, before);
      return;
    }
    changeEntries(groupID, entries => {
      const next = [...entries];
      const index = before ? next.indexOf(before) : -1;
      next.splice(index < 0 ? next.length : index, 0, ...new Set(names.filter(item => !entries.includes(item))));
      return next;
    });
  }

  function dragLinks(event: DragEvent, names: readonly string[]) {
    dragUiPointerLinks(event, names, store);
  }

  function dragRow(event: DragEvent, name: string) {
    dragUiPointer(event, name);
    dragLinks(event, [name]);
  }
</script>

{#snippet pointerRow(target: UiPointerTarget, groupID?: number)}
  <button type="button" class="pointer-row" draggable="true" data-pointer-name={target.name}
    data-pointer-selected={selected === target.name} aria-label={label("point", `Point to ${target.label}`, { elementName: target.label })}
    onclick={() => point(target)} oncontextmenu={(event) => favoriteMenu(event, target, groupID)}
    onkeydown={(event) => { if (isMenuKey(event)) favoriteMenu(event, target, groupID); }}
    ondragstart={(event) => dragRow(event, target.name)}
    ondragover={groupID === undefined ? undefined : allowPointerDrop}
    ondrop={groupID === undefined ? undefined : (event) => dropPointer(event, groupID, target.name)}>
    {#if target.icon}<img src={target.icon} alt="" />{:else}<span class="icon-space" aria-hidden="true"></span>{/if}
    <span>{target.label}</span><img src={pointerIcon} alt="" class="point-icon" />
  </button>
{/snippet}

<svelte:window onpointermove={trackHover} onkeydown={chooseHovered} />
<div class="pointer-window" bind:this={panel}>
  <p class="with-info"><img class="more-info" src={moreIcon} alt="" data-pointer-info="about"
      onmouseenter={(event) => moreInfo(event.currentTarget, label("aboutHint", "Pointers show you where controls are."))} onmouseleave={hideLabelShortcutTooltip} />
    <span>{label("about", "Use pointers to find controls on your screen.")}</span></p>
  <p class="with-info"><img class="more-info" src={moreIcon} alt="" data-pointer-info="shortcut"
      onmouseenter={(event) => moreInfo(event.currentTarget, label("shortcutHint", "Set a shortcut for the UI pointer.", { cmdName: label("commandName", "Get UI Pointer") }))} onmouseleave={hideLabelShortcutTooltip} />
    <span>{label("shortcut", "UI Pointer shortcut: {shortcut}", { shortcut: overlayShortcut || label("notSet", "Shortcut not set") })}</span></p>
  <label><input type="checkbox" bind:checked={showFrames} onchange={save} /> {label("highlights", "Show Highlights")}</label>
  {#if showFrames}<p class="hint">{label("highlightHint", "Hold Ctrl over a highlighted control to select it.")}</p>{/if}
  <input class="filter" type="search" maxlength="64" bind:this={filter} bind:value={query} aria-label={label("filter", "Filter")} placeholder={label("filter", "Filter")} />
  {#if notice}<p class="hint" role="status">{notice}</p>{/if}
  {#if showFavorites || groups.length}
    <div class="groups">
      {#if showFavorites}
        <details data-favorite-group="0" bind:this={favoriteRoot} open={Boolean(needle) || favorites.length > 0 || favoriteGroups.length > 0}>
          <summary draggable={favorites.length > 0} ondragstart={(event) => dragLinks(event, favorites)} oncontextmenu={(event) => folderMenu(event)}
            onkeydown={(event) => { if (isMenuKey(event)) folderMenu(event); }}
            ondragover={allowPointerDrop} ondrop={(event) => dropPointer(event, 0)}>{label("favorites", "Favorites")}</summary>
          {#each rootEntries as target (target.name)}
            {@render pointerRow(target, 0)}
          {/each}
          {#each folders as group (group.id)}
            <details class="favorite-folder" data-favorite-group={group.id} open={Boolean(needle)}>
              <summary draggable={group.entries.length > 0} ondragstart={(event) => dragLinks(event, group.entries)} oncontextmenu={(event) => folderMenu(event, group)}
                onkeydown={(event) => { if (isMenuKey(event)) folderMenu(event, group); }}
                ondragover={allowPointerDrop} ondrop={(event) => dropPointer(event, group.id)}>{group.name}</summary>
              {#each group.visibleEntries as target (target.name)}
                {@render pointerRow(target, group.id)}
              {/each}
            </details>
          {/each}
        </details>
      {/if}
      {#each groups as group (group.id)}
        {@const forced = group.entries.some((target) => target.name === selected) || (groups.length === 1 && !showFavorites)}
        <details data-pointer-group={group.id} open={forced || (openGroups[group.id] ?? false)}
          ontoggle={(event) => { if (!forced) rememberGroup(group.id, event.currentTarget.open); }}>
          <summary>{group.label}</summary>
          {#each group.entries as target (target.name)}
            {@render pointerRow(target)}
          {/each}
        </details>
      {/each}
    </div>
  {:else}
    <p role="status">{label("empty", "Nothing found")}</p>
  {/if}
</div>

<dialog bind:this={folderDialog} aria-label={label("folderName", "Folder Name")}>
  <h2>{label("folderName", "Folder Name")}</h2>
  <form onsubmit={createFolder}>
    <label>{label("typeFolderName", "Enter a folder name")}
      <input type="text" bind:value={folderName} maxlength="30" autocomplete="off" required />
    </label>
    <div class="folder-actions">
      <button type="submit" disabled={!folderName.trim()}>{label("ok", "OK")}</button>
      <button type="button" onclick={() => folderDialog.close()}>{label("cancel", "Cancel")}</button>
    </div>
  </form>
</dialog>

{#if frames.length}
  <div class="pointer-layer" aria-hidden="true" use:portal>
    {#each frames as { target, rect } (target.name)}
      <div class="pointer-frame" class:selected={selected === target.name} class:pointed={pointed === target.name}
        data-pointing={target.name} style:left={`${rect.left}px`} style:top={`${rect.top}px`} style:width={`${rect.width}px`} style:height={`${rect.height}px`}>
        {#if pointed === target.name}<PointerCaption {rect} label={target.label} />{/if}
      </div>
    {/each}
  </div>
{/if}

<style>
  .pointer-window { display: grid; gap: 0.4rem; }
  p { margin: 0; }
  .with-info { display: flex; align-items: flex-start; gap: 12px; }
  .with-info span { opacity: 0.75; }
  .more-info { flex: none; width: 16px; height: 16px; }
  .hint { color: var(--color-text-muted); }
  .filter { justify-self: end; width: min(100%, 200px); }
  summary { cursor: pointer; padding: 0.25rem; font-weight: 600; }
  .favorite-folder { margin-left: 10px; }
  dialog { width: min(320px, calc(100vw - 2rem)); color: var(--color-text); background: var(--color-panel); border: 1px solid var(--color-line); }
  form, form label { display: grid; gap: 0.5rem; }
  .folder-actions { display: flex; justify-content: end; gap: 0.5rem; }
  .pointer-row { min-height: 32px; width: 100%; display: flex; align-items: center; gap: 0.6rem; text-align: left; }
  .pointer-row img { width: 24px; height: 24px; object-fit: contain; }
  .icon-space { flex: 0 0 24px; }
  .pointer-row .point-icon { margin-left: auto; width: 20px; height: 20px; }
  .pointer-row[data-pointer-selected="true"] { box-shadow: inset 2px 0 #73c991; }
  .pointer-layer { position: fixed; inset: 0; pointer-events: none; z-index: 950; }
  .pointer-frame { position: fixed; box-sizing: border-box; border: 1px solid rgba(73, 173, 255, 0.72); }
  .pointer-frame.selected { border-color: #73c991; }
  .pointer-frame.pointed { border-width: 2px; box-shadow: 0 0 12px #73c991; }
</style>
