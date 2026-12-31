/** Both parts of the effect bar follow the movable ship HUD. Prefer the open
 * side of the button so a hint doesn't cover the capacitor at either edge. */
export function buffHintPosition(slot: Pick<DOMRect, "left" | "right" | "top" | "bottom">,
    width: number, height: number, screenWidth: number, screenHeight: number) {
  const gap = 6;
  const x = (slot.left + slot.right - width) / 2;
  const y = slot.top >= screenHeight - slot.bottom ? slot.top - height - gap : slot.bottom + gap;
  const clamp = (value: number, room: number) => Math.max(gap, Math.min(value, room - gap));
  return { left: clamp(x, screenWidth - width), top: clamp(y, screenHeight - height) };
}

/** The timer hint starts at the center of its 32 px dial. Keep that point
 * on the panel when flipping so the pilot can move into the engagement list. */
export function timerHintPosition(dial: Pick<DOMRect, "left" | "top">,
    width: number, height: number, screenWidth: number, screenHeight: number) {
  const clamp = (value: number, room: number) => Math.max(0, Math.min(value, room));
  const y = dial.top + 16;
  const flip = y + height > screenHeight && y >= height;
  return {
    left: clamp(dial.left + 16, screenWidth - width),
    top: clamp(flip ? y - height : y, screenHeight - height),
  };
}

export function placeBuffHint(node: HTMLElement, anchor: HTMLElement) {
  return followHint(node, anchor, buffHintPosition);
}

export function placeTimerHint(node: HTMLElement, anchor: HTMLElement) {
  return followHint(node, anchor, timerHintPosition);
}

/** Follow slot animations, the HUD offset and late-arriving text while visible. */
function followHint(node: HTMLElement, anchor: HTMLElement, position: typeof buffHintPosition) {
  let frame: number;
  function place() {
    if (!anchor.isConnected) {
      node.style.visibility = "hidden";
      return;
    }
    const { left, top } = position(anchor.getBoundingClientRect(),
      node.offsetWidth, node.offsetHeight, innerWidth, innerHeight);
    node.style.left = left + "px";
    node.style.top = top + "px";
    frame = requestAnimationFrame(place);
  }
  place();
  return {
    update(next: HTMLElement) {
      anchor = next;
      cancelAnimationFrame(frame);
      node.style.visibility = "";
      place();
    },
    destroy() { cancelAnimationFrame(frame); },
  };
}
