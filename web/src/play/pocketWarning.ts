import { ABYSS_POCKET_LABELS } from "../bridge/abyssalKeys.ts";
import { formatTemplate, plainText } from "../bridge/clientWords.ts";
import type { PocketTimer } from "../bridge/pocketTimer.ts";

export const POCKET_DIALS = {
  11: { kind: "abyssal", maxMs: 20 * 60_000 },
  14: { kind: "abyssalPvp", maxMs: 15 * 60_000 },
  16: { kind: "voidSpace", maxMs: 30 * 60_000 },
} as const;

export function pocketDial(timer: PocketTimer, simNow: number) {
  const remainingMs = timer.endMs - simNow;
  if (remainingMs <= 0 || !Number.isFinite(remainingMs)) return null;
  return { ...POCKET_DIALS[timer.timerType], remainingMs };
}

export function pocketWarningText(seconds: number, words: Readonly<Record<string, string | null | undefined>>) {
  const say = (path: string, fallback: string) => {
    const template = words[path];
    return template ? plainText(formatTemplate(template, { time: seconds }, { nameOf: () => "" })).trim() : fallback;
  };
  return {
    header: say(ABYSS_POCKET_LABELS.collapseHeader, "Warning"),
    sub: say(ABYSS_POCKET_LABELS.collapseSubject, `Pocket collapses in ${seconds} seconds`),
  };
}
