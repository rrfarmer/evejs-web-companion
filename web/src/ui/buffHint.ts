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

/** Follow slot animations, the HUD offset and late-arriving text while visible. */
export function placeBuffHint(node: HTMLElement, anchor: HTMLElement) {
  let frame: number;
  function place() {
    if (!anchor.isConnected) {
      node.style.visibility = "hidden";
      return;
    }
    const { left, top } = buffHintPosition(anchor.getBoundingClientRect(),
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
