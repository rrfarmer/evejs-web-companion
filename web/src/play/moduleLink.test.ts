import assert from "node:assert/strict";
import test from "node:test";
import { ModuleLink } from "./moduleLink.ts";

function node(left = 0, top = 0) {
  const attributes = new Map<string, string>(), names = new Set<string>();
  const children: Array<HTMLElement | SVGElement> = [];
  const animations: { strokeDashoffset: string[]; canceled: boolean }[] = [];
  return {
    left, top, width: 16, height: 16, style: { display: "none" }, isConnected: true, children, animations,
    classList: { add: (s: string) => names.add(s), remove: (s: string) => names.delete(s), contains: (s: string) => names.has(s) },
    append(...nodes: typeof children) { children.push(...nodes); },
    getBoundingClientRect() { return this; },
    getAttribute(name: string) { return attributes.get(name); },
    setAttribute(name: string, value: string) { attributes.set(name, value); },
    animate({ strokeDashoffset }: { strokeDashoffset: string[] }) {
      const animation = { strokeDashoffset, canceled: false };
      animations.push(animation);
      return { cancel() { animation.canceled = true; } };
    },
  };
}

function fixture() {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  let link: ModuleLink;
  try {
    Object.defineProperty(globalThis, "document", { configurable: true, value: { createElementNS: () => node() } });
    link = new ModuleLink();
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else Reflect.deleteProperty(globalThis, "document");
  }
  const root = link.root as unknown as ReturnType<typeof node>;
  const [line, trace] = root.children as unknown as [typeof root, typeof root];
  const slot = node(20, 260), bracket = node(90, 160), weapon = node(80, 14);
  const html = (item: typeof slot) => item as unknown as HTMLElement;
  const rack = { slotElement: (id: number) => id === 42 ? html(slot) : null };
  const assignments = new Map([[42, { targetID: 10, icon: html(weapon) }]]);
  const bar = { linkedWeapon: (id: number) => assignments.get(id) ?? null };
  const brackets = new Map([[10, html(bracket)]]);
  const step = (now: number, enabled = true) => link.update(now, enabled, rack, bar, brackets);
  return { link, root, line, trace, slot, bracket, weapon, assignments, brackets, step, html };
}

test("an assignment arriving after the original hover starts the trace without another pointer event", () => {
  const { link, step, root, trace, line, weapon, assignments } = fixture();
  const original = assignments.get(42)!;
  assignments.clear();
  link.hover(42);
  step(0);
  assert.equal(root.style.display, "none");
  assignments.set(42, original);
  step(51);
  assert.equal(root.style.display, "block");
  assert.equal(line.getAttribute("points"), "28,268 98,168 88,22");
  assert.equal(trace.getAttribute("points"), line.getAttribute("points"));
  assert.equal(trace.getAttribute("pathLength"), "100");
  assert.deepEqual(trace.animations[0]!.strokeDashoffset, ["0px", "-100px"]);
  assert.ok(weapon.classList.contains("tb-linked"));
  link.hover(null);
  assert.ok(trace.animations[0]!.canceled);
  assert.equal(root.style.display, "none");
  assert.ok(!weapon.classList.contains("tb-linked"));
  step(200);
  assert.equal(trace.animations.length, 1);
});

test("a hidden bracket keeps the assigned icon highlighted and rejoins the link when it returns", () => {
  const { link, step, root, trace, line, weapon, bracket, brackets, html } = fixture();
  bracket.width = 0;
  link.hover(42, true);
  step(0);
  assert.equal(root.style.display, "none");
  assert.ok(weapon.classList.contains("tb-linked"));
  bracket.width = 16;
  step(50);
  assert.equal(root.style.display, "block");
  assert.deepEqual(trace.animations[0]!.strokeDashoffset, ["-99px", "0px"]);
  bracket.left += 10;
  step(90);
  assert.equal(line.getAttribute("points"), "28,268 98,168 88,22");
  step(100);
  assert.equal(line.getAttribute("points"), "28,268 108,168 88,22");
  assert.equal(trace.animations.length, 1);
  brackets.clear();
  step(150);
  assert.ok(trace.animations[0]!.canceled);
  assert.equal(root.style.display, "none");
  brackets.set(10, html(bracket));
  step(200);
  assert.equal(trace.animations.length, 2);
});

test("a target icon replacement, settings change and assignment loss retire each highlight and trace", () => {
  const { link, step, root, trace, weapon, assignments, html } = fixture();
  link.hover(42);
  step(0);
  const replacement = node();
  weapon.isConnected = false;
  assignments.set(42, { targetID: 10, icon: html(replacement) });
  step(10);
  assert.ok(!weapon.classList.contains("tb-linked"));
  assert.ok(replacement.classList.contains("tb-linked"));
  assert.ok(trace.animations[0]!.canceled);
  step(20, false);
  assert.ok(!replacement.classList.contains("tb-linked"));
  assert.ok(trace.animations[1]!.canceled);
  assert.equal(root.style.display, "none");
  step(22);
  assert.ok(replacement.classList.contains("tb-linked"));
  assignments.clear();
  step(72);
  assert.ok(!replacement.classList.contains("tb-linked"));
  assert.ok(trace.animations[2]!.canceled);
  assert.equal(root.style.display, "none");
});
