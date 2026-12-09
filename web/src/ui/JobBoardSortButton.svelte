<script lang="ts">
  import { onDestroy } from "svelte";
  import { JOB_SORTS, type JobSort } from "../bridge/jobBoardTags.ts";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import { clientTexture } from "./skillGroupIcons.ts";

  let { selected, onSelect, label, labels, word }: {
    selected: JobSort;
    onSelect: (value: JobSort) => void;
    label: string;
    labels: Readonly<Record<JobSort, string>>;
    word: (path: string) => string;
  } = $props();

  const menu = new ContextMenu();
  const dividers: ReadonlySet<JobSort> = new Set(["name", "num_jumps", "time_remaining"]);
  onDestroy(() => menu.close());

  function toggle(event: MouseEvent): void {
    if (menu.isOpen) { menu.close(true); return; }
    const button = event.currentTarget as HTMLButtonElement;
    const bounds = button.getBoundingClientRect();
    const entries: (ContextEntry | null)[] = JOB_SORTS.flatMap(value => {
      const entry: ContextEntry = {
        path: labels[value],
        label: word(labels[value]) || value,
        checked: selected === value,
        run: () => onSelect(value),
      };
      return dividers.has(value) ? [null, entry] : [entry];
    });
    menu.open(bounds.left, bounds.bottom, entries, button);
  }
</script>

<button type="button" class="jb-sort" aria-haspopup="menu" aria-expanded="false" onclick={toggle}>
  <img alt="" src={clientTexture("res:/UI/Texture/eveicon/system_icons/bars_sort_ascending_16px.png")} />
  {label}
</button>

<style>
  button { display: inline-flex; align-items: center; gap: 6px; height: 24px; padding: 0 6px; background: transparent;
    color: inherit; font: inherit; border: 0; border-radius: 3px; cursor: pointer; white-space: nowrap; }
  button:hover, button[aria-expanded="true"] { background: #ffffff15; }
  img { width: 16px; height: 16px; }
</style>
