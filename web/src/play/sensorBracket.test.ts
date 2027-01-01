import test from "node:test";
import assert from "node:assert/strict";
import { DepartingSites, showSensorBracket } from "./sensorBracket.ts";

const id = "TST-524";
const position = [50, 30, 80] as const;
const scan = (elapsed: number, instant = false) => ({
  elapsed, viewAngle: 0, delays: instant ? new Map<string, number>() : new Map([[id, 6]]),
});

function fixture() {
  const classes = new Set<string>();
  const actions: { target: string; delay: number; duration: number; iterations: number }[] = [];
  const node = (target: string) => ({
    animate: (_: unknown, { delay = 0, duration, iterations = 1 }: KeyframeAnimationOptions) =>
      actions.push({ target, delay, duration: Number(duration), iterations }),
    getAnimations: () => [],
  });
  let removed = false;
  const el = {
    ...node("site"), dataset: { site: id }, style: { opacity: "", pointerEvents: "" },
    classList: { contains: (s: string) => classes.has(s), add: (s: string) => classes.add(s), remove: (s: string) => classes.delete(s) },
    querySelector: (s: string) => ({ ...node(s), firstElementChild: node("small"), lastElementChild: node("large") }),
    querySelectorAll: (s: string) => Array.from({ length: s === ".ss-outer" ? 4 : 2 }, () => node(s)),
    remove: () => { removed = true; },
  } as unknown as HTMLElement;
  return { el, removed: () => removed, actions, animations: (s: string) => actions.filter(a => a.target === s) };
}

test("the sweep starts one pulse at the site's bearing and enables input only at the end", () => {
  const { el, actions, animations } = fixture();
  showSensorBracket(el, true, scan(0), false);
  assert.equal(el.style.pointerEvents, "none");
  assert.equal(el.style.opacity, "0");
  assert.equal(actions.length, 0);
  showSensorBracket(el, false, scan(6), false);
  showSensorBracket(el, false, scan(6.125), false);
  assert.equal(el.style.opacity, "0.5");
  showSensorBracket(el, false, scan(12.5), false);
  assert.equal(el.style.pointerEvents, "none");
  assert.equal(el.style.opacity, "1");
  assert.deepEqual(animations("small").map(a => a.delay), [200]);
  assert.deepEqual(animations("large").map(a => a.delay), [350]);
  assert.deepEqual(animations(".ss-spin").map(a => a.delay), [300, 300]);
  assert.equal(animations(".ss-outer").filter(a => a.duration === 500 && a.delay === 1000).length, 4);
  assert.deepEqual(animations(".ss-inner").map(a => a.iterations), [4]);
  showSensorBracket(el, false, null, false);
  showSensorBracket(el, false, null, false);
  assert.equal(el.style.pointerEvents, "");
  assert.equal(el.style.opacity, "");
  assert.deepEqual(animations(".ss-inner").map(a => a.iterations), [4, 4]);
});

test("instant marks, late filters and reduced motion keep their distinct access rules", () => {
  const { el, actions, animations } = fixture();
  showSensorBracket(el, true, scan(0, true), false);
  assert.equal(el.style.pointerEvents, "");
  assert.equal(actions.length, 0);
  showSensorBracket(el, true, null, false);
  assert.equal(el.style.pointerEvents, "");
  assert.ok(animations(".ss-inner").some(a => a.delay === 1800));
  const reduced = fixture();
  showSensorBracket(reduced.el, true, scan(7), true);
  assert.equal(reduced.el.style.pointerEvents, "none");
  showSensorBracket(reduced.el, false, null, true);
  assert.equal(reduced.el.style.pointerEvents, "");
  assert.equal(reduced.actions.length, 0);
});

test("a departing mark is inert immediately and follows its position for 1.1 simulation seconds", () => {
  const { el, removed, animations } = fixture();
  const leaving = new DepartingSites();
  leaving.start(id, el, position, 4000);
  assert.equal(el.inert, true);
  assert.equal(el.dataset.site, undefined);
  assert.equal(el.style.pointerEvents, "none");
  assert.deepEqual(animations("site"), [{ target: "site", delay: 600, duration: 500, iterations: 1 }]);
  const seen: unknown[] = [];
  const project = (e: HTMLElement, at: readonly number[]) => { assert.equal(e, el); seen.push(at); };
  leaving.update(5099, project);
  leaving.update(5099, project);
  assert.equal(removed(), false);
  leaving.update(5100, project);
  assert.equal(removed(), true);
  assert.deepEqual(seen, [position, position]);
});

test("invisible marks, rapid filter changes and grid resets leave no fading duplicates", () => {
  const leaving = new DepartingSites();
  const first = fixture(), second = fixture(), hidden = fixture();
  hidden.el.style.opacity = "0";
  leaving.start(id, hidden.el, position, 10);
  assert.equal(hidden.removed(), true);
  leaving.start(id, first.el, position, 100);
  leaving.remove(id);
  assert.equal(first.removed(), true);
  leaving.start(id, second.el, position, 200);
  leaving.clear();
  assert.equal(second.removed(), true);
  leaving.update(300, () => assert.fail("stale site"));
});
