<script module lang="ts">
  const roles = [
    "",
    "res:/UI/Texture/classes/ShipUI/Fighters/roleIcon_Interceptor.png",
    "res:/UI/Texture/classes/ShipUI/Fighters/roleIcon_General.png",
    "res:/UI/Texture/classes/ShipUI/Fighters/roleIcon_Support.png",
    "res:/UI/Texture/classes/ShipUI/Fighters/roleIcon_AntiCapital.png",
    "res:/UI/Texture/classes/ShipUI/Fighters/roleIcon_Bomber.png",
  ];
</script>

<script lang="ts">
  import type { ShipSquadron } from "../bridge/shipFighters.ts";
  import { ATTRIBUTE_FIGHTER_SQUADRON_MAX_SIZE } from "../bridge/dogma/fighters.ts";
  import { fighterDashes, type FighterReading } from "../play/legacyFighters.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import { typeIconUrl } from "./typeIcons.ts";

  let { squad, attributes, flying, reading }: {
    squad: ShipSquadron;
    attributes?: Readonly<Record<number, number>>;
    flying: boolean;
    reading?: FighterReading | null;
  } = $props();
  const icon = $derived(typeIconUrl(squad.typeID));
  const role = $derived(roles[attributes?.[2270] ?? 0]);
  const maximum = $derived(attributes?.[ATTRIBUTE_FIGHTER_SQUADRON_MAX_SIZE]);
  const health = $derived(fighterDashes(squad.squadronSize, maximum, flying,
    reading?.membersAtHit === squad.squadronSize ? reading.shield : null));
</script>

{#if icon}<img alt="" src={icon} draggable="false" class="hull" />{/if}
<span class="rim"></span>
<svg class="health" aria-hidden="true" viewBox="0 0 86 86">
  {#each health as dash}
    <circle cx="43" cy="43" r="30" pathLength="360" stroke-width="2.5" fill="none" stroke={dash.tint}
      stroke-dasharray={dash.span + " 360"} transform={"rotate(" + dash.start + " 43 43)"} />
  {/each}
</svg>
{#if role}<img alt="" class="role" draggable="false" src={clientTexture(role)} />{/if}

<style>
  img, .rim, .health { pointer-events: none; }
  .hull { width: 52px; height: 52px; mask: url("/client-res/ui/texture/classes/shipui/fighters/fighteritemmask.png") center / contain; }
  .role { position: absolute; bottom: 18px; width: 16px; height: 16px; }
  .health, .rim { position: absolute; inset: 0; width: 86px; height: 86px; }
  .rim { background: url("/client-res/ui/texture/classes/shipui/fighters/fighteritemoverlay.png") center / contain no-repeat; }
</style>
