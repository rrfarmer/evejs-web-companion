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

/** Prefer the side of the link. A second dial (usually the gate cloak) can
 * arrive after the lock, so keep checking the free space during the animation. */
export function gateHighlightPosition(dial: Pick<DOMRect, "left" | "right" | "top" | "bottom">,
    w: number, h: number, width: number, height: number, hasNext: boolean) {
  const edge = (n: number, max: number) => Math.max(0, Math.min(n, max));
  if (!hasNext && dial.right + 8 + w <= width) {
    return { left: dial.right + 8, top: edge((dial.top + dial.bottom - h) / 2, height - h), side: "right", tip: 0 };
  }
  const left = edge(dial.left, width - w);
  const above = dial.bottom + 8 + h > height && dial.top >= 8 + h;
  return {
    left, top: edge(above ? dial.top - 8 - h : dial.bottom + 8, height - h),
    side: above ? "above" : "below", tip: edge((dial.left + dial.right) / 2 - left, w),
  };
}

export function placeGateHighlight(node: HTMLElement, dial: HTMLElement) {
  return followHint(node, dial, (rect, w, h, width, height) => {
    const place = gateHighlightPosition(rect, w, h, width, height, node.classList.contains("stacked"));
    if (node.dataset.side !== place.side) node.dataset.side = place.side;
    node.style.setProperty("--tip", place.tip + "px");
    return place;
  });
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
