import test from "node:test";
import assert from "node:assert/strict";
import {
  arrangeTargetRows, moveTargetAnchor, readTargetPosition, reorderTarget, targetBarOrigin, targetCorner, targetDropAt,
  targetGridSize, layoutTargetList, targetTracks, type TargetGrid,
} from "./targetBarLayout.ts";

test("a wide Selected Item window leaves its target ring and handle on the unobstructed side", () => {
  const right = { left: 442, top: 16, width: 566 };
  assert.deepEqual(targetBarOrigin(right, 1024, 720), { baseLeft: 597, baseTop: 16, toLeft: true, toTop: false });
  const left = { left: 16, top: 244, width: 566 };
  assert.deepEqual(targetBarOrigin(left, 900, 720), { baseLeft: 597, baseTop: 244, toLeft: false, toTop: false });
  assert.deepEqual(targetBarOrigin(right, 1024, 720, [.75, .25]),
    { baseLeft: 256, baseTop: 180, toLeft: true, toTop: false });
  const clear = { left: 496, top: 216, width: 340 };
  assert.deepEqual(targetBarOrigin(clear, 1440, 900), { baseLeft: 300, baseTop: 16, toLeft: true, toTop: false });
});

test("a moved target anchor keeps the same proportion and can always be grabbed again", () => {
  const position = moveTargetAnchor(300, 675, 1200, 900);
  assert.deepEqual(position, [.25, .75]);
  assert.deepEqual(readTargetPosition(JSON.stringify(position)), position);
  assert.deepEqual(targetBarOrigin({ left: 858, top: 16, width: 566 }, 1600, 1000, position),
    { baseLeft: 400, baseTop: 250, toLeft: false, toTop: true });
  const dragged = moveTargetAnchor(404, 232, 1360, 800);
  assert.deepEqual(targetBarOrigin(null, 1360, 800, dragged), { baseLeft: 404, baseTop: 232, toLeft: false, toTop: false });
  assert.equal(targetBarOrigin(null, 1360, 813, dragged).baseTop, 235);
  assert.deepEqual(moveTargetAnchor(1605, -1, 1600, 1000), [1592 / 1600, 8 / 1000]);
  assert.equal(targetBarOrigin({ left: 500, top: 20, width: 440, reservedTop: 64 }, 800, 600, [.8, .05]).baseTop, 64);
  for (const raw of [null, "", "null", "[]", "[0.1]", "[0,1,2]", "[1.2,0.5]", "[-1,1]", "[true,0.5]", "oops"]) {
    assert.equal(readTargetPosition(raw), null);
  }
});

test("automatic targets wrap at the info panel and retain full rings until a row reaches the HUD", () => {
  for (const horizontal of [true, false]) {
    const layout = (n: number) => layoutTargetList(Array.from({ length: n }, (_, i) => i + 1), [], 588, 704,
      horizontal, false, () => 164, () => 0, { left: 364, bottom: 208 });
    const plain = layout(4);
    assert.equal(plain.compact, null);
    assert.deepEqual(plain.rows, horizontal ? [[1, 2], [3, 4]] : [[1, 2, 3], [4]]);
    const packed = layout(7);
    assert.deepEqual(packed.rows, horizontal ? [[1, 2], [3, 4], [5, 6], [7]] : [[1, 2, 3, 4], [5, 6, 7]]);
    assert.equal(packed.compact?.body, 124);
  }
});

test("a ten-lock list fits between chat, Selected Item and the dial with a two-row fighter control", () => {
  const ids = Array.from({ length: 10 }, (_, i) => i + 1);
  for (const horizontal of [true, false]) {
    const list = layoutTargetList(ids, [], 442, 584, horizontal, false, () => 180, id => id === 1 ? 2 : 0, { left: 328, bottom: 208 });
    assert.deepEqual(list.compact, { body: 32, weapon: 24 });
    assert.deepEqual(list.rows.flat(), ids);
    const grid = { ...list, x: 442, y: 16, toLeft: true, toTop: false, horizontal };
    for (const track of list.tracks) for (const card of track.cards) {
      const p = targetCorner(grid, card.offset, track.start, grid.cardWidth, card.height);
      assert.equal(p.left, 332);
      assert.equal(p.top, card.id === 1 ? 16 : 96 + (card.id - 2) * 32);
      assert.ok(p.top + card.height <= 392);
    }
    const drop = targetDropAt(grid, 2, 387, 107)!;
    assert.equal(drop.full, false);
    assert.equal(drop.track, horizontal ? 1 : 0);
  }
});

test("packed columns reserve the largest control row on each line and release it on removal", () => {
  const ids = [3, 2, 4, 5, 6, 1, 7];
  const layout = (weapons: boolean) => layoutTargetList(ids, [], 588, 704, false, false, () => 180,
    id => weapons && (id === 3 || id === 6) ? 1 : 0, { left: 364, bottom: 208 });
  const active = layout(true);
  assert.deepEqual(active.compact, { body: 118, weapon: 24 });
  assert.deepEqual(active.rows.flat(), ids);
  assert.deepEqual(active.tracks.map(t => t.cards[1]!.offset), [142, 142]);
  assert.deepEqual(layout(false).tracks.map(t => t.cards[1]!.offset), [124, 124]);
});

test("dragging a target anchor supersedes the automatic left column", () => {
  const anchor = { left: 603, top: 16, width: 405, reservedLeft: 364 };
  assert.deepEqual(targetBarOrigin(anchor, 1024, 720, [0.125, 0.5]),
    { baseLeft: 128, baseTop: 360, toLeft: false, toTop: false });
});

test("manual and observer lists keep their standard card size and track limits", () => {
  for (const width of [218, 330, 443, 588, 953]) for (const height of [190, 400, 600, 704]) {
    for (const horizontal of [false, true]) for (let count = 1; count <= 12; count++) {
      const ids = Array.from({ length: count }, (_, i) => i + 1);
      for (const observing of [true, false]) {
        const grid = targetGridSize(width, height, observing, horizontal);
        const list = layoutTargetList(ids, [], width, height, horizontal, observing, () => 190, () => 0);
        assert.equal(list.compact, null);
        assert.equal(list.cardWidth, observing ? 160 : 110);
        assert.deepEqual(list.rows.flat(), ids.slice(0, grid.capacity * grid.tracks));
      }
    }
  }
});

test("vertical layouts share the tallest line and wrap toward the opposite edge", () => {
  const { rows, cardWidth } = arrangeTargetRows([1, 2, 3, 4, 5], [], 650, 600, false, false);
  assert.deepEqual(rows, [[1, 2], [3, 4], [5]]);
  const { capacity, tracks } = targetGridSize(650, 600, false, false);
  const grid: TargetGrid = {
    x: 700, y: 620, toTop: true, toLeft: true, cardWidth, capacity, horizontal: false,
    tracks: targetTracks(rows, tracks, cardWidth, id => id === 3 ? 202 : 160, false, false),
  };
  assert.deepEqual(grid.tracks[0]?.cards.map(c => c.offset), [0, 212]);
  assert.deepEqual(grid.tracks[1]?.cards.map(c => c.offset), [0, 212]);
  for (const track of grid.tracks.slice(0, 2)) {
    const card = track.cards[0]!;
    assert.equal(targetCorner(grid, card.offset, track.start, cardWidth, card.height).top, 408);
  }
  const right = grid.tracks[1]!.cards[1]!;
  assert.deepEqual(targetCorner(grid, right.offset, 110, cardWidth, right.height), { left: 480, top: 238 });
});

test("moving cards within a row or into an empty row changes the list order once", () => {
  const rows = [[1, 2, 3], [4]];
  const grid: TargetGrid = {
    x: 840, y: 16, toTop: false, toLeft: true, cardWidth: 110, capacity: 3, horizontal: true,
    tracks: targetTracks(rows, 3, 110, () => 164, true, false),
  };
  const after = targetDropAt(grid, 1, 685, 60)!;
  assert.deepEqual(after, { track: 0, index: 2, full: false, offset: 220, left: 618, top: 16, width: 2, height: 180 });
  reorderTarget(rows, 1, after);
  assert.deepEqual(rows, [[2, 1, 3], [4]]);
  assert.equal(targetDropAt(grid, 4, 685, 60)?.full, true);
  const lower = targetDropAt(grid, 3, 635, 430)!;
  reorderTarget(rows, 3, lower);
  assert.deepEqual(rows, [[2, 1], [4], [3]]);
  assert.equal(targetDropAt(grid, 4, 400, 850), null);
  reorderTarget(rows, 9, after);
  assert.deepEqual(rows, [[2, 1], [4], [3]]);
});

test("left and top origins insert before a card and bottom origins grow upward", () => {
  const grid: TargetGrid = {
    x: 50, y: 50, toTop: false, toLeft: false, cardWidth: 110, capacity: 2, horizontal: false,
    tracks: targetTracks([[1, 2], [3]], 3, 110, () => 170, false, false),
  };
  assert.deepEqual(targetDropAt(grid, 2, 80, 60),
    { track: 0, index: 0, full: false, offset: 0, left: 50, top: 50, width: 110, height: 2 });
  const bottom = { ...grid, toTop: true, y: 720 };
  assert.equal(targetDropAt(bottom, 1, 190, 600)?.top, 538);
  assert.equal(targetDropAt(bottom, 1, 190, 725)?.index, 0);
  assert.deepEqual(targetCorner(bottom, 180, 110, 110, 176), { left: 160, top: 364 });
});
