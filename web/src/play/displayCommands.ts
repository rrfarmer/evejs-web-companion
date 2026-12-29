/** WinCmdToggleWindowed applies a two-second guard to repeated toggles. */
export function windowModeShortcut() {
  let last = -Infinity;
  return (time = performance.now()) => {
    if (time - last <= 2_000) return false;
    last = time;
    return true;
  };
}

export async function setWindowed(windowed: boolean, page: Document = document): Promise<void> {
  if (windowed) {
    if (page.fullscreenElement) await page.exitFullscreen();
  } else if (!page.fullscreenElement) {
    if (!page.documentElement.requestFullscreen) throw new Error("Full screen is unavailable in this browser.");
    await page.documentElement.requestFullscreen();
  }
}

/** Reset the browser viewport only. The desktop's monitor selection stays with the OS. */
export async function resetViewport(): Promise<void> {
  await setWindowed(true);
  window.dispatchEvent(new Event("resize"));
}

/** command._BuildScreenshotName uses the local date and time down to seconds. */
export function screenshotName(date = new Date()): string {
  const parts = [date.getFullYear(), date.getMonth() + 1, date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds()];
  return parts.map(v => String(v).padStart(2, "0")).join(".") + ".png";
}

export function downloadFrame(png: Blob): void {
  const link = document.createElement("a");
  const url = URL.createObjectURL(png);
  link.download = screenshotName();
  link.href = url;
  try { link.click(); }
  finally { setTimeout(() => URL.revokeObjectURL(url), 30_000); }
}
