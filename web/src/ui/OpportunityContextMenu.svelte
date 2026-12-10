<script module lang="ts">
  import { ContextMenu } from "../play/contextMenu.ts";
  let activeMenu: ContextMenu | null = null;
</script>

<script lang="ts">
  import { onDestroy, type Snippet } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import type { BookmarkPlace } from "../bridge/locationsList.ts";
  import type { ContextEntry } from "../play/contextMenu.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import BookmarkWindow from "./BookmarkWindow.svelte";
  import { mapLocationMenu, mapLocationMenuWords } from "./mapLocationMenu.ts";

  type Handlers = {
    open: (event: MouseEvent) => void;
    key: (event: KeyboardEvent) => void;
  };
  let { store, flow, systemID, onOpen, tracking, onShowSystem, onShowMapBrowser, warp, children }: {
    store: ClientStore; flow: AppFlow; systemID: number;
    onOpen: (separate: boolean) => void;
    tracking: () => { tracked: boolean; toggle: () => void } | null;
    onShowSystem?: (id: number) => void;
    onShowMapBrowser?: (id: number) => void;
    warp?: () => void;
    children: Snippet<[Handlers]>;
  } = $props();
  const labels = {
    location: ["UI/Common/Location", "Location"],
    view: ["UI/Opportunities/ViewOpportunity", "View Opportunity"],
    track: ["UI/Common/Track", "Track"],
    untrack: ["UI/Common/Untrack", "Untrack"],
    warp: ["UI/Objectives/Titles/WarpToSite", "Warp to Site"],
  } as const;
  const menu = new ContextMenu();
  let bookmark = $state.raw<BookmarkPlace | null>(null);
  onDestroy(() => {
    menu.close();
    if (activeMenu === menu) activeMenu = null;
  });
  $effect(() => {
    flow.requestWords([...mapLocationMenuWords, ...Object.values(labels).map(([path]) => path)]);
    if (systemID > 0) flow.requestNames([{ kind: "system", id: systemID }, { kind: "localizedSystem", id: systemID }]);
  });

  const word = ([path, fallback]: readonly [string, string]) =>
    plainText(store.words.get().templates[path] ?? "") || fallback;

  function open(event: MouseEvent | KeyboardEvent): void {
    event.preventDefault();
    event.stopPropagation();
    const id = systemID;
    const entries: (ContextEntry | null)[] = [];
    if (warp) entries.push({ path: labels.warp[0], label: word(labels.warp), run: warp }, null);
    if (id > 0) {
      const names = store.names.get().resolved;
      const name = resolvedName(names, "system", id, String(id));
      const localized = names[`localizedSystem:${id}`] ?? undefined;
      entries.push({
        label: `${word(labels.location)}: ${localized ? `${localized}*` : name}`,
        hint: localized ? name : undefined,
        sub: mapLocationMenu(store, flow, id, () => localized ?? name, place => { bookmark = place; },
          onShowSystem, onShowMapBrowser, 5, localized),
      }, null);
    }
    entries.push({ path: labels.view[0], label: word(labels.view), run: click => onOpen(click?.shiftKey === true) });
    const state = tracking();
    if (state) {
      const { tracked, toggle } = state;
      const label = tracked ? labels.untrack : labels.track;
      entries.push({
        path: label[0], label: word(label),
        icon: tracked ? "res:/UI/Texture/eveicon/control_icons/camera_untrack_16px.png"
          : "res:/UI/Texture/eveicon/system_icons/visibility_16px.png",
        run: toggle,
      });
    }
    const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const pointer = event instanceof MouseEvent && (event.clientX !== 0 || event.clientY !== 0);
    if (activeMenu !== menu) activeMenu?.close();
    activeMenu = menu;
    menu.open(pointer ? event.clientX : bounds.left, pointer ? event.clientY : bounds.bottom, entries);
  }
  const handlers: Handlers = {
    open,
    key: event => { if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) open(event); },
  };
</script>

{@render children(handlers)}
{#if bookmark}<BookmarkWindow {store} {flow} place={bookmark} onDone={() => bookmark = null} />{/if}
