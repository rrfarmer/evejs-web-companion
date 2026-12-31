// targetMgr.CheckViewMode snapshots the windows already open on the main and
// in-flight layers. Windows opened during observation can still be used.
export function hideCombatViewWindows(windows: Iterable<HTMLElement>): () => void {
  const hidden = new Map<HTMLElement, boolean>();
  for (const window of windows) {
    if (hidden.has(window)) continue;
    hidden.set(window, window.inert);
    window.inert = true;
    window.setAttribute("data-combat-view-hidden", "");
  }
  return () => {
    for (const [window, inert] of hidden) {
      window.removeAttribute("data-combat-view-hidden");
      window.inert = inert;
    }
    hidden.clear();
  };
}
