import test from "node:test";
import assert from "node:assert/strict";
import { LINK_DRAG_TYPE } from "../bridge/skillPlanLink.ts";
import { DRAG_MIME } from "../ui/dragDrop.ts";
import { INV_FROM_DRAG_TYPE, INV_ITEMS_DRAG_TYPE } from "../ui/droneGroups.ts";
import { carriesRackLink, HUD_SLOT_DRAG_TYPE, rackLink, startRackDrag } from "./rackDrag.ts";

function transfer() {
  const values = new Map<string, string>();
  return {
    effectAllowed: "none" as DataTransfer["effectAllowed"],
    get types() { return [...values.keys()]; },
    getData(key: string) { return values.get(key) ?? ""; },
    setData(key: string, value: string) { values.set(key, value); },
  };
}

const gun = { itemID: 91, typeID: 561, name: "75mm Gatling Rail I" };
const stack = { itemID: [44, 27, 222] as const, typeID: 222, name: "Antimatter Charge S", quantity: 200, crystal: false };

test("a loaded gun carries its fitted flag and a link to the charge, without granting an inventory transfer", () => {
  const data = transfer();
  startRackDrag(data, 27, { ...gun, charge: stack });
  assert.equal(data.getData(HUD_SLOT_DRAG_TYPE), "27");
  assert.ok(carriesRackLink(data.types));
  assert.deepEqual(JSON.parse(data.getData(LINK_DRAG_TYPE)), { url: "showinfo:222", text: stack.name });
  assert.deepEqual(rackLink(data), { typeID: 222, itemID: null });
  assert.equal(data.effectAllowed, "copyMove");
  for (const key of [DRAG_MIME, INV_FROM_DRAG_TYPE, INV_ITEMS_DRAG_TYPE, "text/plain"]) assert.equal(data.getData(key), "");
});

test("when ammunition runs out the link follows the fitted module, including its item ID", () => {
  const data = transfer();
  for (const charge of [null, { ...stack, quantity: 0 }]) {
    startRackDrag(data, 27, { ...gun, charge });
    assert.deepEqual(rackLink(data), { typeID: gun.typeID, itemID: gun.itemID });
    assert.deepEqual(JSON.parse(data.getData(LINK_DRAG_TYPE)), { url: "showinfo:561//91", text: gun.name });
  }
});

test("an individually identified crystal keeps its own item ID and escaped label", () => {
  const data = transfer();
  startRackDrag(data, 30, { ...gun, charge: { itemID: 5, typeID: 246, name: "A & B <S>", quantity: 1, crystal: true } });
  assert.deepEqual(rackLink(data), { typeID: 246, itemID: 5 });
  assert.deepEqual(JSON.parse(data.getData(LINK_DRAG_TYPE)), { url: "showinfo:246//5", text: "A &amp; B &lt;S&gt;" });
});

test("a link alone, an unfamiliar flag, owner fields and malformed item IDs are not rack references", () => {
  const data = transfer();
  assert.equal(rackLink(null), null);
  data.setData(LINK_DRAG_TYPE, JSON.stringify({ url: "showinfo:222" }));
  assert.equal(carriesRackLink(data.types), false);
  assert.equal(rackLink(data), null);
  data.setData(HUD_SLOT_DRAG_TYPE, "35");
  assert.equal(rackLink(data), null);
  data.setData(HUD_SLOT_DRAG_TYPE, "27");
  for (const url of ["showinfo:0", "other:222", "showinfo:222//0", "showinfo:222//5//8", "showinfo:12//-1",
    "showinfo:9007199254740992", "showinfo:222//9007199254740992", 222, null]) {
    data.setData(LINK_DRAG_TYPE, JSON.stringify({ url }));
    assert.equal(rackLink(data), null);
  }
  data.setData(LINK_DRAG_TYPE, "{");
  assert.equal(rackLink(data), null);
});
