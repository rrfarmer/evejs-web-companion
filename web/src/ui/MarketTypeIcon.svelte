<script module lang="ts">
  import type { AppFlow } from "../app/flow.ts";
  import { batchedReads } from "./batchedReads.ts";

  type Read = ReturnType<typeof batchedReads<{ readonly categoryID: number | null; readonly groupID: number | null }>>;
  const reads = new WeakMap<AppFlow, Read>();
  /** A type's category and group, the types drawn at the same moment read together. */
  function factsOf(flow: AppFlow): Read {
    let read = reads.get(flow);
    if (!read) {
      read = batchedReads(async (ids) => {
        const facts = await flow.typeFacts(ids);
        return (id) => facts?.get(id) ?? null;
      });
      reads.set(flow, read);
    }
    return read;
  }
</script>

<script lang="ts">
  // A type's icon in the market (GetIconByType, no copy: the market trades originals alone): a blueprint on the blueprint's
  // ground, a reaction formula on its own, any other type plain.
  import BlueprintIcon from "./BlueprintIcon.svelte";
  import { blueprintIconStyle } from "./blueprintIconStyle.ts";
  import TypeIcon from "./TypeIcon.svelte";

  let { flow, typeID, name, size = "sm" }: { flow: AppFlow; typeID: number; name: string; size?: "sm" | "md" | "lg" } = $props();
  let style = $state<ReturnType<typeof blueprintIconStyle>>(null);
  $effect(() => {
    let current = true;
    style = null;
    void factsOf(flow)(typeID).then((type) => { if (current && type) style = blueprintIconStyle(type.categoryID, type.groupID, false); });
    return () => { current = false; };
  });
</script>

{#if style}<BlueprintIcon {typeID} {name} {size} {style} />{:else}<TypeIcon {typeID} {name} {size} />{/if}
