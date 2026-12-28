/** The three.js play mode (ui/PlayApp.svelte, branch FarmerThreeJSFun). Not /play: Vite serves web/play.html there. */
export function isFlyPath(pathname: string): boolean { return /^\/fly\/?$/.test(pathname); }

export function isFlightPage(): boolean {
  return typeof location !== "undefined" && isFlyPath(location.pathname);
}

/** Web Companion resource roots and retired pages stay reserved for Core. */
export function reservedPluginPage(id: string): boolean {
  return ["api", "assets", "client-res", "dist", "icon-cache",
    "mining-command-center", "goblin-factory", "pilot-training", "ship-provisioning", "fly"].includes(id);
}
