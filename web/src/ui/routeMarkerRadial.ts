import type { ContextEntry } from "../play/contextMenu.ts";
import { RADIAL_ICON, type RadialOption } from "../play/radialMenu.ts";
import { ACTION, objectMenu, radialCommand } from "../play/spaceRadialActions.ts";

type Kind = "system" | "station" | "structure";

const actions = {
  dock: [ACTION.dock, "Dock", 9],
  jump: ["UI/Inflight/JumpThroughStargate", "Jump Through Stargate", 39],
  bridge: ["UI/Inflight/JumpThroughJumpgate", "Jump Through Jump Gate", 39],
  destination: ["UI/Inflight/SetDestination", "Set Destination", "res:/UI/Texture/classes/RadialMenuActions/setDestination.png"],
  orbit: [ACTION.orbit, "Orbit", 21],
  keep: [ACTION.keep, "Keep at Range", 22],
  lock: [ACTION.lock, "Lock Target", 17],
  approach: [ACTION.approach, "Approach", 23],
  info: ["UI/Commands/ShowInfo", "Show Info", 24],
  warp: [ACTION.warp, "Warp to Within", 18],
  look: ["UI/Inflight/LookAtObject", "Look At", 20],
  save: ["UI/Inflight/BookmarkLocation", "Save Location…", "res:/UI/Texture/Icons/bookmark.png"],
  track: ["UI/Inflight/SetAsCameraInterest", "Set as Camera Interest", 65],
  transfer: ["UI/Inflight/AccessHangarTransfer", "Access Hangar Transfer", 35],
} as const;

export const markerRadialWords = Object.values(actions).map(([path]) => path);

/** Off-grid destinations use GetMenuFromItemIDTypeID. A station on the
 * current grid uses SpaceView's full object menu and range controls. */
export function markerRadialOptions(kind: Kind, entries: () => readonly (ContextEntry | null)[],
  word: (path: string) => string): RadialOption[] {
  const menu = objectMenu(entries());
  const command = radialCommand(menu, () => objectMenu(entries()));
  const option = (key: keyof typeof actions) => {
    const [path, fallback, icon] = actions[key];
    return command(path, word(path) || fallback, RADIAL_ICON(typeof icon === "number" ? `res:/UI/Texture/Icons/44_32_${icon}.png` : icon));
  };
  const candidates = kind === "system" ? ["jump", "bridge", "destination"] as const
    : ["dock", "jump", "bridge", "destination"] as const;
  const top = candidates.find(key => menu.get(actions[key][0])?.run) ?? candidates[0];
  const more = [option("look"), option("save"), option("track")];
  if (kind === "structure") more.push(option("transfer"));
  return [
    option(top), option("orbit"), { label: "More", icon: "", more }, option("keep"),
    option("lock"), option("approach"), option("info"), option("warp"),
  ];
}
