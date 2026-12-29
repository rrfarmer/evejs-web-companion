import type { ClientStore } from "../store/clientStore.ts";
import type { AppFlow } from "../app/flow.ts";
import { formatTemplate, plainText } from "../bridge/clientWords.ts";
import { fleetCommand, type FleetWarpTarget } from "../bridge/fleetWarpMenu.ts";
import { formationInfo } from "../bridge/fleetFormations.ts";
import { WARP_RANGES_M } from "../bridge/movementWrites.ts";
import { fmtDist } from "../space/overview.ts";
import type { ContextEntry } from "../play/contextMenu.ts";
import { notify } from "./notices.ts";

/** menusvc.GetCelestialMenu, _GetWarpOptions and BookmarkMenu share these two entries. */
export type FleetWarpOptions = [] | [
  ContextEntry & { runAt: (metres: number) => void }, ContextEntry,
];
export function fleetWarpCommands(store: ClientStore, flow: AppFlow, target: FleetWarpTarget, live: () => boolean = () => true): FleetWarpOptions {
  const me = store.station.get().online?.characterID ?? null;
  const command = fleetCommand(store.fleet.get(), me);
  const flight = store.flight.get().status;
  if (!command || !flight?.inSpace || flight.structureID || !flight.shipID) return [];

  const { fleetID, group } = command;
  const ship = flight.shipID;
  const system = flight.solarSystemID;
  const title = { fleet: "Fleet", wing: "Wing", squad: "Squad" }[group];
  const toLocation = target.kind === "bookmark" ? "ToLocationWithinDistance" : "";
  const main = "UI/Fleet/Warp" + title + toLocation;
  const within = "UI/Fleet/FleetSubmenus/Warp" + title + "ToWithin";
  const distance = "UI/Inflight/WarpToWithin";
  const setDefault = "UI/Inflight/Submenus/SetDefaultWarpRange";
  const shape = formationInfo(flow.fleetFormation.get());
  flow.requestWords([main, within, distance, setDefault, shape.short]);
  const templates = store.words.get().templates;
  function word(key: string, own: string, args: Record<string, string> = {}) {
    const template = templates[key];
    return typeof template === "string" && template
      ? plainText(formatTemplate(template, args, { nameOf: () => "" })).trim() || own : own;
  }
  const selected = flow.warpDistance.get();
  const fleetFormation = word(shape.short, shape.name);
  const args = { fleetFormation, warpToDistance: fmtDist(selected) };
  const run = (range: number) => () => {
    const pilot = store.station.get().online?.characterID;
    const now = fleetCommand(store.fleet.get(), me);
    const status = store.flight.get().status;
    if (!live() || me !== pilot || now?.fleetID !== fleetID || now.group !== group || !status?.inSpace ||
        status.shipID !== ship || status.solarSystemID !== system) return;
    void flow.warpFleet(target, range).catch(cause => {
      if ((cause as { code?: string } | null)?.code !== "SESSION_REQUEST_RETIRED") {
        notify({ kind: "danger", title: "Fleet", detail: cause instanceof Error ? cause.message : String(cause) });
      }
    });
  };
  return [
    { path: main, label: word(main, `Warp ${title} (${fleetFormation})`, args), run: run(selected), runAt: r => run(r)() },
    { path: within, label: word(within, `Warp ${title} (${fleetFormation}) to Within`, args), sub: [
      ...WARP_RANGES_M.map(r => ({ label: word(distance, `Within ${fmtDist(r)}`, { distance: fmtDist(r) }), run: run(r) })),
      null,
      { label: word(setDefault, "Set Default"), sub: WARP_RANGES_M.map(r => ({
        label: fmtDist(r), checked: r === selected,
        run: () => { if (store.station.get().online?.characterID === me) flow.keepWarpDistance(r); },
      })) },
    ] },
  ];
}
