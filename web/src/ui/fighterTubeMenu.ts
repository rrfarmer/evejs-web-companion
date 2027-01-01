import type { AppFlow } from "../app/flow.ts";
import type { FighterTube } from "../bridge/fighterControls.ts";
import { ATTRIBUTE_FIGHTER_SQUADRON_MAX_SIZE as MAX_SIZE } from "../bridge/dogma/fighters.ts";
import type { ContextEntry } from "../play/contextMenu.ts";
import { fighterMenuOrder, type FighterTypes } from "../play/fighterBay.ts";
import type { SpaceView } from "../play/spaceView.ts";
import { showInfo } from "./showInfo.ts";

/** Both the bay and the HUD act on the clicked tube, independent of selection. */
export function fighterTubeMenu(flow: AppFlow, tube: FighterTube, sizes: FighterTypes,
  typeName: (typeID: number) => string, space: SpaceView | null, onBay?: () => void) {
  const controls = flow.fighters, panel = controls.state.get();
  const locked = panel.busy || panel.loading || !!panel.error;
  const stackClass = (type: number) => fighterMenuOrder(sizes[type]);
  const { flag, squadron: squad, task } = tube;
  const entries: (ContextEntry | null)[] = [];
  const disabled = locked ? "Waiting for fighter assignments" : null;
  if (task === "EMPTY" || task === "READY" && squad && squad.squadronSize < (sizes[squad.typeID]?.[MAX_SIZE] ?? 0)) {
    const stacks = (panel.stock ?? []).filter(s => !squad || squad.typeID === s.typeID)
      .sort((a, b) => stackClass(a.typeID) - stackClass(b.typeID) || typeName(a.typeID).localeCompare(typeName(b.typeID)));
    let previous = -1;
    for (const s of stacks) {
      const group = stackClass(s.typeID);
      if (previous >= 0 && previous !== group) entries.push(null);
      previous = group;
      entries.push({ label: (squad ? "Top up · " : "") + typeName(s.typeID) + " × " + Math.max(1, s.quantity),
        disabled, run: () => void controls.load(flag, s.itemID) });
    }
    if (!stacks.length && !squad) entries.push({
      label: panel.stock ? "No fighters in bay" : "Fighter bay unavailable", disabled: "Open the bay or refresh",
    });
    if (entries.length) entries.push(null);
  }
  if (squad && task === "READY") {
    if (panel.inSpace) entries.push({ label: "Launch to Space", disabled, run: () => void controls.launch(false, flag) });
    entries.push({ label: "Unload from Launch Tube", disabled, run: () => void controls.unload(flag) });
  }
  if (squad && panel.inSpace && task === "INSPACE") {
    entries.push({ label: "Recall to Launch Tube", disabled, run: () => void controls.recall(false, flag) },
      { label: "Return and Orbit", disabled, run: () => void controls.moveOne(squad.itemID, "orbit") },
      { label: "Stop", disabled, run: () => void controls.moveOne(squad.itemID, "stop") },
      { label: "Abandon Fighter", disabled, run: () => void controls.abandon(squad.itemID, () =>
        flow.askDialog("ConfirmAbandonFighter", { type: "dict", entries: [] },
          "Abandon this squadron in space? You will lose control of these fighters.", "yesno", { defaultAnswer: "no" })) });
  }
  const ordinary = squad && panel.inSpace && space?.squadronOnGrid(panel.shipID, tube) ? space.menuEntriesFor(squad.itemID) : null;
  if (ordinary?.length) entries.push(null, ...ordinary, null);
  else if (squad) entries.push({ label: "Show Info", info: true,
    run: () => showInfo({ kind: "type", typeID: squad.typeID, itemID: squad.itemID }) }, null);
  if (onBay) entries.push({ label: "Open Fighter Bay", run: onBay });
  entries.push({ label: "Refresh", run: () => void controls.refresh() });
  return { entries, onGrid: !!ordinary };
}
