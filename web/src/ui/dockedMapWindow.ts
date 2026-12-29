import type { Session } from "../app/sessions.ts";
import { plainText } from "../bridge/clientWords.ts";
import { loadBrackets } from "../play/brackets.ts";
import { dockedSystemMap } from "../play/dockedSystemMap.ts";
import { SolarSystemMapWindow } from "../play/solarSystemMap.ts";
import { distanceWords } from "../play/spaceView.ts";
import { resolvedName } from "../store/names.ts";
import { celestialRowName, systemSurroundingsWords } from "./systemSurroundings.ts";

/** The same F9 view as in space, but with local map coordinates and no ballpark or ship controls.
 * Scoped to one dock. Closing during either read or undocking invalidates the pending open. */
export function dockedMapWindow(
  { flow, store }: Session, systemID: number, dockID: number, host: HTMLElement,
  raise: (el: HTMLElement) => void, onError: (message: string) => void,
) {
  let view: SolarSystemMapWindow | null = null;
  let pending: object | null = null;

  async function toggle() {
    if (pending) { pending = null; return; }
    if (view?.isOpen) { view.close(); return; }
    const request = pending = {};
    try {
      if (!view) {
        flow.requestWords(["UI/Map/MapPallet/btnSolarsystemMap", ...systemSurroundingsWords]);
        const [objects, structures] = await Promise.all([
          flow.mapSystemObjects(systemID, true), flow.systemStructures(systemID).catch(() => []), loadBrackets(),
        ]);
        if (request !== pending) return;
        const map = dockedSystemMap(systemID, dockID, objects.objects, structures);
        if (!objects.available || !map.celestials.length) throw new Error("Local map coordinates are unavailable for this system.");
        const markerName = (id: number) => {
          const row = map.byID.get(id);
          if (!row) return "";
          if (typeof row.source === "string") return row.source;
          const names = store.names.get().resolved;
          return celestialRowName(row.source, systemID, resolvedName(names, "system", systemID, String(systemID)),
            row.categoryID === 3, store.words.get().templates, names, dest => resolvedName(names, "system", dest, "") || undefined);
        };
        view = new SolarSystemMapWindow({
          celestials: () => map.celestials, ego: () => map.ego, markerName,
          word: path => plainText(store.words.get().templates[path] ?? "") || null,
          primeNames: () => flow.requestNames([
            { kind: "system", id: systemID },
            ...objects.objects.map(row => map.byID.get(row.itemID)?.categoryID === 3
              ? { kind: "station" as const, id: row.itemID } : { kind: "type" as const, id: row.typeID }),
            ...objects.objects.flatMap(row => row.destinationID ? [{ kind: "system" as const, id: row.destinationID }] : []),
          ]),
          label: id => {
            const d = map.distance(id);
            return d === null ? markerName(id) : `${markerName(id)} ${distanceWords(d)}`;
          },
        }, host);
        const el = view.window.root;
        host.appendChild(el);
        el.addEventListener("pointerdown", () => raise(el), true);
      }
      view.open();
      raise(view.window.root);
      view.window.activate();
    } catch (error) {
      if (pending === request) {
        view?.dispose();
        view = null;
        onError((error as Error).message);
      }
    } finally {
      if (pending === request) pending = null;
    }
  }

  return {
    toggle,
    zoom(direction: -1 | 1) {
      if (!view?.isOpen || !view.window.root.classList.contains("pw-active")) return false;
      view.zoomStep(direction);
      return true;
    },
    dispose() { pending = null; view?.dispose(); view = null; },
  };
}
