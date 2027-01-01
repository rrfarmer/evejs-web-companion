import { filetimeToUnixMs } from "../bridge/activity.ts";
import { formatTemplate, plainText } from "../bridge/clientWords.ts";
import { shortWrittenInterval } from "../bridge/timeInterval.ts";

type Words = Parameters<typeof shortWrittenInterval>[1];
export const PROBE_TIME_LEFT = "UI/Inflight/Scanner/ProbeTimeLeft";
export const PROBE_EXPIRED = "UI/Inflight/Scanner/Expired";
export const PROBE_ICON_FALLBACK = 17938;

export type ProbeAudioCue = "msg_newscan_probe_launch_play" | "msg_newscan_probe_recover_play"
  | "msg_newscan_probe_analyze_play" | "msg_newscan_probe_analyze_stop";

/** The scan phase starts after any probe travel. The palette can close while the scan is running. */
export function analysisCue(method: string): ProbeAudioCue | null {
  switch (method) {
    case "OnSystemScanStarted": return "msg_newscan_probe_analyze_play";
    case "OnSystemScanStopped":
    case "OnScannerDisconnected":
    case "OnScannerInfoRemoved": return "msg_newscan_probe_analyze_stop";
    default: return null;
  }
}

/** Build 3724492 samples the first deployed probe, truncating to whole simulation seconds. */
export function probeSecondsLeft(expiry: string | undefined, simNowMs: number | null): number | null {
  if (simNowMs === null || !Number.isFinite(simNowMs) || simNowMs <= 0 || !expiry || !/^\d{1,19}$/.test(expiry)) return null;
  const end = filetimeToUnixMs(BigInt(expiry));
  return end === null ? null : Math.max(0, Math.trunc((end - simNowMs) / 1000));
}

export function probeWarning(seconds: number | null): boolean {
  return seconds !== null && seconds > 0 && seconds <= 300;
}

export function probeTimeText(seconds: number | null, words: Words): string {
  if (seconds === null) return "";
  if (seconds === 0) return plainText(words[PROBE_EXPIRED] ?? "Expired");
  const showSeconds = seconds < 3600;
  const fallback = [Math.floor(seconds / 3600) + "h", Math.floor(seconds % 3600 / 60) + "m",
    ...(showSeconds ? [seconds % 60 + "s"] : [])].filter(part => !part.startsWith("0")).join(" ");
  const timeLeft = shortWrittenInterval(BigInt(seconds) * 10_000_000n, words, "day", showSeconds ? "second" : "minute") ?? fallback;
  const text = words[PROBE_TIME_LEFT];
  return text ? plainText(formatTemplate(text, { timeLeft }, { nameOf: () => "" })) : timeLeft + " left";
}
