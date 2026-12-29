import test from "node:test";
import assert from "node:assert/strict";
import { systemLocations } from "./systemLocations.ts";
import type { ActiveBookmarks, Bookmark } from "../bridge/bookmarks.ts";

const epoch = 116_444_736_000_000_000n;
function mark(id: number, change: Partial<Bookmark> = {}): Bookmark {
  return { bookmarkID: id, memo: "Place " + id, note: "", typeID: 5, itemID: null, locationID: 30000001,
    creatorID: 7, created: epoch, expiry: null, folderID: 1, subfolderID: null, x: null, y: null, z: null, ...change };
}
function list(bookmarks: Bookmark[], now = 0, query = "", order: "label" | "folder" | "expiry" = "label", reverse = false) {
  const active: ActiveBookmarks = {
    folders: [1, 2].map(folderID => ({ folderID, folderName: "Routes", description: "", creatorID: 7,
      isPersonal: false, isActive: folderID === 1, accessLevel: 2, adminGroupID: null, manageGroupID: null,
      useGroupID: null, viewGroupID: null })),
    subfolders: [{ folderID: 1, subfolderID: 73, creatorID: 1, subfolderName: "UI/Label" }],
    bookmarks,
  };
  return systemLocations(active, 30000001, 7, now, query, order, reverse, label => label === "UI/Label" ? "Gates" : label);
}

test("current system checks share delay and expiry at FILETIME boundaries without a polling loop", () => {
  const marks = [mark(1), mark(2, { locationID: 30000002 }), mark(3, { creatorID: 11 }),
    mark(4, { creatorID: 11, created: null }), mark(5, { folderID: 2 }), mark(6, { expiry: epoch + 10_000n })];
  assert.deepEqual(list(marks).list.map(x => x.bookmarkID), [1, 6]);
  assert.equal(list(marks).refreshAfter, 1);
  assert.deepEqual(list(marks, 120000).list.map(x => x.bookmarkID), [1]);
  assert.equal(list(marks, 120000).refreshAfter, 1);
  assert.deepEqual(list(marks, 120001).list.map(x => x.bookmarkID), [1, 3]);
  assert.equal(list(marks, 120001).refreshAfter, null);
});

test("filter uses labels alone, sorts each column and resolves subfolders without truncating large groups", () => {
  const marks = [mark(1, { memo: "Near||gate", note: "North" }), mark(2, { memo: "NORTH\tcomment", subfolderID: 73, expiry: epoch + 5n })];
  const filtered = list(marks, 0, " north ");
  assert.deepEqual(filtered.list.map(x => x.bookmarkID), [2]);
  assert.equal(filtered.paths.get(2), "Routes / Gates");
  for (const column of ["label", "folder", "expiry"] as const) {
    assert.deepEqual(list(marks, 0, "", column, true).list.map(x => x.bookmarkID), [2, 1]);
  }
  assert.equal(list(Array.from({ length: 1024 }, (_, i) => mark(i))).list.length, 1024);
});
