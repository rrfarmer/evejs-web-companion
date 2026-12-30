import { STANDARD_RESULT_FILTERS, type ResultFilterSettings } from "../bridge/probeResults.ts";
import { scanFilterIndex } from "./dscanState.ts";

/** ProbeScannerPalette.ToggleFilterShortcut maps 1 to anomalies and 2–6
 * to the five standard filters. Saved filters never take a number. */
export function probeFilterShortcut(
  e: Pick<KeyboardEvent, "code" | "ctrlKey" | "altKey" | "metaKey" | "shiftKey" | "defaultPrevented">,
  editing: boolean,
  filter: Pick<ResultFilterSettings, "showingAnomalies" | "active">,
) {
  const index = scanFilterIndex(e, editing);
  if (index === null) return null;
  if (!index) return { id: null, enabled: !filter.showingAnomalies };
  const standard = STANDARD_RESULT_FILTERS[index - 1];
  return standard ? { id: standard.id, enabled: !filter.active.includes(standard.id) } : null;
}
