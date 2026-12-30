/**
 * A lost WebGL buffer may be blank or opaque white. Keep it behind the live
 * flight UI until a complete frame has replaced it. Three.js restores the
 * context itself, but a render target has no source pixels to upload again.
 */
export function watchSpaceCanvas(canvas: HTMLCanvasElement, discardLighting: () => void) {
  let lost = false;
  let waitingForFrame = false;
  const onLost = (event: Event) => {
    event.preventDefault();
    if (lost) return;
    lost = true;
    waitingForFrame = true;
    canvas.classList.add("awaiting-space-frame");
    discardLighting();
  };
  const onRestored = () => { lost = false; };
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);
  return {
    get lost() { return lost; },
    painted() {
      if (!waitingForFrame || lost) return;
      waitingForFrame = false;
      canvas.classList.remove("awaiting-space-frame");
    },
    dispose() {
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      canvas.classList.remove("awaiting-space-frame");
    },
  };
}
