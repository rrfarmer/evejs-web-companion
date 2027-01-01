import { createSignal, readonlySignal } from "../store/signals.ts";

const key = "companion-user-ui:routeVisualizationEnabled";
function initial(): boolean {
  try { return localStorage.getItem(key) !== "0"; } catch { return true; }
}

const visible = createSignal(initial());
export const routeVisualization = readonlySignal(visible);

export function toggleRoutePath(): void {
  visible.update(value => !value);
  try { localStorage.setItem(key, visible.get() ? "1" : "0"); } catch { /* Session only. */ }
}
