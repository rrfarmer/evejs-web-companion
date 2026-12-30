/** A map gesture belongs to the pointer and button that started it. A mouse
 * chord does not emit another pointerdown while the first button is down.
 * Listen for the right mouse button's release as well as pointer events. */
export function trackMapDrag(
  target: Window,
  start: Pick<PointerEvent, "pointerId" | "button" | "clientX" | "clientY">,
  handlers: {
    active: () => boolean;
    move: (event: PointerEvent) => void;
    finish: (commit: boolean) => void;
  },
): () => void {
  const controller = new AbortController();
  const options = { signal: controller.signal, capture: true };
  const end = (commit: boolean) => {
    if (controller.signal.aborted) return;
    controller.abort();
    handlers.finish(commit && handlers.active());
  };
  const cancel = () => end(false);
  let x = start.clientX, y = start.clientY;
  target.addEventListener("pointermove", e => {
    if (e.pointerId !== start.pointerId) return;
    if (!handlers.active()) return cancel();
    if (e.clientX === x && e.clientY === y) return;
    x = e.clientX;
    y = e.clientY;
    handlers.move(e);
  }, options);
  target.addEventListener("pointerup", e => {
    if (e.pointerId === start.pointerId) end(e.button === start.button);
  }, options);
  target.addEventListener("pointercancel", e => {
    if (e.pointerId === start.pointerId) cancel();
  }, options);
  if (start.button === 0) {
    target.addEventListener("mouseup", e => {
      if (e.button === 2 && (e.buttons & 1) !== 0) cancel();
    }, options);
    target.addEventListener("contextmenu", e => e.preventDefault(), options);
  }
  target.addEventListener("keydown", e => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancel(); }
  }, options);
  target.addEventListener("blur", cancel, { signal: controller.signal });
  return cancel;
}
