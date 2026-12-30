import type { ContextEntry } from "./contextMenu.ts";
import { ROLE_GML, ROLE_WORLDMOD, sessionHasRole } from "../bridge/gmWrites.ts";
import { fmtDist } from "../space/overview.ts";

export interface ProbeMenuSource {
  readonly probeID: number;
  readonly rangeSteps?: readonly number[] | undefined;
}

export interface ProbeMenuActions {
  role: string | null | undefined;
  word: (label: string) => string | null;
  current: (id: number) => boolean;
  setStep: (probeID: number, step: number) => Promise<void>;
  recover: (probeID: number) => Promise<void>;
  copy: (id: string) => Promise<void>;
  error: (reason: unknown) => void;
}

export const PROBE_MENU_WORDS = ["UI/Inflight/Scanner/ScanRange", "UI/Inflight/Scanner/RecoverProbe"] as const;

/** scanSvc.GetProbeMenu, for one marker or one idle probe sphere. A range
 * edit belongs to the scanner until Analyze submits the formation. */
export function probeMapMenu(probe: ProbeMenuSource, actions: ProbeMenuActions): (ContextEntry | null)[] {
  const { probeID } = probe;
  const entries: (ContextEntry | null)[] = [];
  const run = (action: () => Promise<void>) => () => {
    if (actions.current(probeID)) void action().catch(actions.error);
  };
  if (sessionHasRole(actions.role, ROLE_GML) || sessionHasRole(actions.role, ROLE_WORLDMOD)) {
    entries.push({ label: "CopyID", run: run(() => actions.copy(String(probeID))) }, null);
  }
  const sub = (probe.rangeSteps ?? []).map((range, index) => ({
    label: fmtDist(range), run: run(() => actions.setStep(probeID, index + 1)),
  }));
  if (sub.length) entries.push({ label: actions.word(PROBE_MENU_WORDS[0]) || "Scan Range", sub });
  entries.push({ label: actions.word(PROBE_MENU_WORDS[1]) || "Recover Probe", run: run(() => actions.recover(probeID)) });
  return entries;
}
