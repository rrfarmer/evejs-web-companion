import { securityStatusRgb } from "../bridge/systemSecurity.ts";
import type { SafetyLevel, SafetyLockReason } from "../space/crimewatch.ts";
import type { TooltipWord } from "./moduleTooltip.ts";
import { HUD_TINTS } from "./hudColors.ts";

export const SAFETY_COLORS = [HUD_TINTS.unsafe, HUD_TINTS.partial, HUD_TINTS.safe] as const;
export const SAFETY_SOUNDS = ["crimewatch_off_play", "crimewatch_partial_play", "crimewatch_on_play"] as const;
export const SAFETY_MODES = ["None", "Partial", "Full"] as const;
const H = "UI/Crimewatch/SafetyLevel/";
const LOCKED = { safe: H + "SafetyLockedToFullInSafeSec", structure: H + "SafetyLockedToFullInHighSecStructures" };

export const SAFETY_HINT_WORDS = [
  ...Object.values(LOCKED),
  ...SAFETY_MODES.flatMap(key => [H + "SafetyButton" + key + "Hint", H + "SafetyButton" + key + "OptionHint"]),
];

export function safetyHint(level: SafetyLevel, reason: SafetyLockReason, word: TooltipWord | null) {
  const key = H + "SafetyButton" + SAFETY_MODES[level];
  const color = SAFETY_COLORS[level];
  const title = word?.(key + "Hint", { color }) || ["Safety disabled", "Partial safety", "Safety enabled"][level]!;
  const lines: string[] = [];
  if (reason) {
    const hex = securityStatusRgb(reason === "safe" ? 1 : .9).map(n => Math.round(255 * n).toString(16).padStart(2, "0")).join("");
    lines.push(word?.(LOCKED[reason], { color: "#ff" + hex }) || (reason === "safe"
      ? "Safety is locked to full in this system." : "Safety is locked to full while controlling a structure in high security space."));
  }
  lines.push(word?.(key + "OptionHint", { color }) || [
    "Allows actions that give you a suspect or criminal flag.",
    "Prevents actions that give you a criminal flag.",
    "Prevents actions that give you a suspect or criminal flag.",
  ][level]!);
  return { title, lines };
}

/** The pointer extends 15 px from the frame with 8 px of clear space to the button. */
export function safetyPosition(anchor: Pick<DOMRect, "left" | "width" | "top" | "bottom">, alignTop: boolean,
  screenWidth: number, screenHeight: number, height: number) {
  const width = Math.max(0, Math.min(280, screenWidth - 16));
  const center = anchor.left + anchor.width / 2;
  const left = Math.max(8, Math.min(center - width / 2, screenWidth - width - 8));
  const above = anchor.top - 23, below = screenHeight - anchor.bottom - 23;
  const down = alignTop ? below >= height + 8 || below >= above : above < height + 8 && below > above;
  const top = down ? anchor.bottom + 23 : Math.max(8, above - height);
  const pointer = Math.max(16, Math.min(width - 16, center - left));
  return { left, width, top, down, pointer, maxHeight: Math.max(0, (down ? below : above) - 8) };
}

/** The starter text contains a "show on map" message, itself containing the clickable words. */
export function starterMapText(say: (key: string, own: string) => string) {
  const prefix = "UI/SecurityStatus/";
  const message = say(prefix + "StarterSecSafetyMessage", "Safety is locked to full in this system. {link}");
  const map = say(prefix + "ShowOnMap", "Show {link} on map.");
  const link = say(prefix + "LinkText", "security rules");
  const text = message.includes("{link}") ? message.replace("{link}", map) : message + " " + map;
  const [before, after] = text.split("{link}");
  return after === undefined ? { before: message.replace("{link}", ""), link: map, after: "" } : { before, link, after };
}
