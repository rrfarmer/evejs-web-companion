/**
 * A lost WebGL buffer may be blank or opaque white. Keep it behind the live
 * flight UI until a complete frame has replaced it. Three.js restores the
 * context itself, but a render target has no source pixels to upload again.
 */
export function watchSpaceCanvas(
  canvas: HTMLCanvasElement, discardLighting: () => void, contextLost: () => boolean,
) {
  let disposed = false;
  let lost = false;
  let waitingForFrame = false;
  const cover = () => {
    if (waitingForFrame) return;
    waitingForFrame = true;
    canvas.classList.add("awaiting-space-frame");
  };
  // A pass can observe the loss before the browser delivers webglcontextlost.
  // Stop drawing immediately, but retire targets only after that pass unwinds.
  const unavailable = () => {
    if (disposed || lost) return true;
    if (!contextLost()) return false;
    cover();
    return true;
  };
  const onLost = (event: Event) => {
    event.preventDefault();
    if (lost) return;
    lost = true;
    cover();
    discardLighting();
  };
  const onRestored = () => { lost = false; };
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);
  return {
    get lost() { return unavailable(); },
    painted() {
      if (unavailable()) return false;
      if (waitingForFrame) {
        waitingForFrame = false;
        canvas.classList.remove("awaiting-space-frame");
      }
      return true;
    },
    dispose() {
      disposed = true;
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      canvas.classList.remove("awaiting-space-frame");
    },
  };
}
