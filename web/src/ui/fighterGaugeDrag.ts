import type { FighterControls, FighterTube } from "../bridge/fighterControls.ts";
import { fighterDragOrder, fighterDragSource, type GaugeTarget } from "../play/fighterBay.ts";

const GAUGE = "application/x-companion-fighter-squadron";
const drags = new WeakMap<FighterControls, NonNullable<ReturnType<typeof fighterDragSource>>>();

export function startGaugeDrag(event: DragEvent, controls: FighterControls, tube: FighterTube) {
  const source = fighterDragSource(controls.state.get(), tube);
  drags.delete(controls);
  if (!source || !event.dataTransfer) { event.preventDefault(); return; }
  drags.set(controls, source);
  event.dataTransfer.setData(GAUGE, JSON.stringify(source));
  event.dataTransfer.effectAllowed = "move";
}

export function endGaugeDrag(controls: FighterControls) {
  drags.delete(controls);
}

export function allowGaugeDrop(event: DragEvent, controls: FighterControls, target: GaugeTarget): boolean {
  const source = drags.get(controls);
  if (!event.dataTransfer?.types.includes(GAUGE) || !source || !fighterDragOrder(controls.state.get(), source, target)) return false;
  event.preventDefault();
  event.dataTransfer.dropEffect = "move";
  return true;
}
export function dropGauge(event: DragEvent, controls: FighterControls, target: GaugeTarget): boolean {
  if (!event.dataTransfer || !dropGaugeData(event.dataTransfer, controls, target)) return false;
  event.preventDefault();
  event.stopPropagation();
  return true;
}

export function dropGaugeData(data: Pick<DataTransfer, "types" | "getData">, controls: FighterControls, target: GaugeTarget): boolean {
  if (!data.types.includes(GAUGE)) return false;
  const source = drags.get(controls);
  drags.delete(controls);
  if (!source || data.getData(GAUGE) !== JSON.stringify(source)) return true;
  const order = fighterDragOrder(controls.state.get(), source, target);
  if (order === "unload") void controls.unload(source.flag);
  if (order === "launch") void controls.launch(false, source.flag);
  if (order === "recall") void controls.recall(false, source.flag);
  return true;
}
