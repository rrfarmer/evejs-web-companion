import test from "node:test";
import assert from "node:assert/strict";
import { emptyMailSelection, mailActionTargets, mailLayout, selectMail, visibleMailSelection } from "./mailSelection.ts";

const page = [8, 9, 4, 2, 3];

test("range selection follows the visible sort, also when reversed or shortened", () => {
  const start = selectMail(emptyMailSelection, page, 2);
  const up = selectMail(start, page, 8, true);
  assert.deepEqual(up.ids, [8, 9, 4, 2]);
  assert.deepEqual(selectMail(up, page, 4, true).ids, [4, 2]);
  assert.deepEqual(selectMail(start, page, 3, true).ids, [2, 3]);
});

test("toggle, right-click and removal never act on a different row or another page", () => {
  const one = selectMail(emptyMailSelection, page, 4);
  const both = selectMail(one, page, 8, false, true);
  assert.deepEqual(mailActionTargets(both, page, 8), [8, 4]);
  assert.deepEqual(mailActionTargets(both, page, 2), [2]);
  assert.deepEqual(mailActionTargets(both, [8], 4), []);
  assert.deepEqual(visibleMailSelection(both, [4]), { ids: [4], cursor: 4, anchor: 4 });
  assert.deepEqual(visibleMailSelection(both, [6]), emptyMailSelection);
  assert.deepEqual(selectMail(both, page, 4, false, true).ids, [8]);
});

test("saved reader settings accept a closed pane and bound broken geometry", () => {
  assert.deepEqual(mailLayout(null), { expanded: true, height: 185, width: 200 });
  assert.deepEqual(mailLayout({ expanded: false, height: 0, width: 10000 }), { expanded: false, height: 95, width: 370 });
  assert.deepEqual(mailLayout({ expanded: "false", width: Infinity, height: 145.7 }), { expanded: true, width: 200, height: 146 });
});
