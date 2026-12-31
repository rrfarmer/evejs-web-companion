import type { RackInspection } from "../app/flow.ts";
import { CHARGEABLE_GROUP_IDS } from "../bridge/fitModule.ts";
import { hasGmMenu } from "../bridge/gmWrites.ts";
import type { ContextEntry } from "./contextMenu.ts";

interface Graphic {
  readonly graphicID: number | null;
  readonly graphicFile: string | null;
}

export async function moduleGraphic(typeID: number): Promise<Graphic | null> {
  const response = await fetch("/client-assets/type-graphic/" + typeID);
  if (!response.ok) return null;
  return await response.json() as Graphic;
}

interface ModuleExtras {
  role: () => string | null | undefined;
  inspect: () => Promise<RackInspection | null>;
  graphic: (typeID: number) => Promise<Graphic | null>;
  copy: (value: string) => Promise<void>;
  error: (cause: unknown) => void;
  commandError: (cause: unknown) => void;
}

/** ShipModuleButton's elevated menu. Read it on hover, including the current
 * magazine. A charge key identifies a stack at a slot, never its launcher. */
export function legacyModuleExtras(typeID: number, actions: ModuleExtras): ContextEntry | null {
  const allowed = () => hasGmMenu(actions.role());
  if (!allowed()) return null;
  const changed = [{ label: "Module unavailable", disabled: "Reopen the module menu." }];
  return {
    label: "GM / WM Extras",
    sub: [{ label: "Loading…", disabled: "Reading module details" }],
    async loadSub() {
      if (!allowed()) return changed;
      const [rack, graphic] = await Promise.all([actions.inspect(), actions.graphic(typeID).catch(() => null)]);
      if (!rack || rack.moduleTypeID !== typeID || !rack.current() || !allowed()) return changed;
      const entries: (ContextEntry | null)[] = [];
      const copy = (label: string, value: number | string) => entries.push({ label, run: () => {
        if (allowed() && rack.current()) void actions.copy(String(value)).catch(actions.error);
      } });

      const compatible = CHARGEABLE_GROUP_IDS.has(rack.groupID ?? -1);
      copy(compatible ? `Launcher: ${rack.moduleID}` : String(rack.moduleID), rack.moduleID);
      if (compatible && rack.charge) {
        const id = rack.charge.itemID;
        const key = typeof id === "number" ? String(id) : `(${id.join(", ")})`;
        copy(`Charge: ${key}`, key);
      }
      const module = rack.moduleEffect, charge = compatible && rack.chargeEffect;
      if (module || charge) {
        entries.push(null);
        if (module) copy(`Module defaultEffect: ${module.name} (${module.id})`, module.id);
        if (charge) copy(`Charge defaultEffect: ${charge.name} (${charge.id})`, charge.id);
      }
      entries.push(null);
      const named = (label: string, id: number | null, name: string | null) => {
        if (id) copy(`${label}: ${id}${name ? " (" + name + ")" : ""}`, id);
      };
      named("typeID", typeID, rack.typeName);
      named("groupID", rack.groupID, rack.groupName);
      named("categID", rack.categoryID, rack.categoryName);
      if (graphic?.graphicID) {
        copy(`graphicID: ${graphic.graphicID}`, graphic.graphicID);
        if (graphic.graphicFile) copy(`graphicFile: ${graphic.graphicFile}`, graphic.graphicFile);
      }
      if (rack.commands.length) {
        entries.push(null);
        for (const cmd of rack.commands) entries.push({ label: cmd.label, run: event => {
          if (allowed() && rack.current()) void cmd.run(!!event?.shiftKey).catch(actions.commandError);
        } });
      }
      return entries;
    },
  };
}
