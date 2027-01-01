import test from "node:test";
import assert from "node:assert/strict";
import { CLIENT_FONT_SIZES, clientFontSize, readClientFontSize, saveClientFontSize } from "./clientFont.ts";

test("the expanded menu preserves the installed numeric IDs and the existing Medium metrics", () => {
  assert.deepEqual(CLIENT_FONT_SIZES.map(({ id, offset }) => [id, 12 + offset, 14 + offset, 19 + offset]), [
    [4, 10, 12, 17], [1, 11, 13, 18], [2, 12, 14, 19], [3, 13, 15, 20], [5, 14, 16, 21],
  ]);
  assert.equal(clientFontSize(2).name, "Medium");
  assert.equal(clientFontSize(4).name, "Tiny");
  assert.equal(clientFontSize(5).name, "Huge");
});

test("clientFontSize belongs to the local public UI settings across pilot changes", () => {
  const saved = new Map<string, string>();
  const storage = () => ({
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => { saved.set(key, value); },
  });
  assert.equal(readClientFontSize(storage).id, 2);
  for (const option of CLIENT_FONT_SIZES) {
    assert.equal(saveClientFontSize(option.id, storage), option);
    assert.equal(readClientFontSize(storage), option);
    assert.deepEqual([...saved], [["companion.public.ui.clientFontSize", String(option.id)]]);
  }
  saved.set("companion.public.ui.clientFontSize", "14px");
  assert.equal(readClientFontSize(storage).id, 2);
});

test("denied writes still return the chosen size and invalid settings cannot supply an arbitrary CSS value", () => {
  const blocked = () => { throw Error("private storage"); };
  assert.equal(readClientFontSize(blocked).id, 2);
  assert.equal(saveClientFontSize(5, blocked).offset, 2);
  for (const invalid of [NaN, -1, 0, 3.5, 500, Infinity]) assert.equal(saveClientFontSize(invalid, blocked).offset, 0);
});
