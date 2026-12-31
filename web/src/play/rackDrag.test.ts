import test from "node:test";
import assert from "node:assert/strict";
import { LINK_DRAG_TYPE } from "../bridge/skillPlanLink.ts";
import { DRAG_MIME } from "../ui/dragDrop.ts";
import { INV_FROM_DRAG_TYPE, INV_ITEMS_DRAG_TYPE } from "../ui/droneGroups.ts";
import { carriesRackLink, HUD_SLOT_DRAG_TYPE, rackLink, startRackDrag } from "./rackDrag.ts";
import { rackUnloadDrag } from "./rackUnload.ts";
import { sameRackItem } from "../bridge/rackCharges.ts";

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

test("only an active drag from the same ship offers the fitted ammunition, once", () => {
  const drag = rackUnloadDrag(), data = transfer();
  const loaded = { ...gun, charge: stack };
  startRackDrag(data, 27, loaded);
  assert.equal(drag.take(data, 44), null);
  drag.start(44, 27, loaded);
  assert.equal(drag.preview(data, 43), null);
  assert.deepEqual(drag.preview(data, 44)?.stacks, [{ typeID: 222, quantity: 200 }]);
  const source = drag.take(data, 44);
  assert.ok(source);
  assert.equal(source.flag, 27);
  assert.equal(source.moduleID, gun.itemID);
  assert.equal(sameRackItem(source, { ...gun, charge: { ...stack, quantity: 160 } }), true);
  assert.equal(sameRackItem(source, { ...gun, charge: null }), false);
  assert.equal(sameRackItem(source, { ...loaded, itemID: 92 }), false);
  assert.equal(sameRackItem(source, { ...gun, charge: { ...stack, itemID: [44, 28, 222] } }), false);
  assert.equal(drag.take(data, 44), null);
});

test("the rack cannot turn a missing or mismatched sublocation into an unfit", () => {
  const drag = rackUnloadDrag(), data = transfer();
  for (const itemID of [undefined, [45, 27, 222], [44, 27, 223], [44, 29, 222]] as const) {
    const loaded = { ...gun, charge: { ...stack, itemID } };
    startRackDrag(data, 27, loaded);
    drag.start(44, 27, loaded);
    assert.equal(drag.preview(data, 44), null);
    assert.equal(drag.take(data, 44), null);
  }
  drag.start(null, 27, gun);
  assert.equal(drag.preview(data, 44), null);
});

test("a crystal can only be unloaded by the button still holding that crystal", () => {
  const drag = rackUnloadDrag(), data = transfer();
  const crystal = { ...stack, itemID: 78, quantity: 1, crystal: true };
  const loaded = { ...gun, charge: crystal };
  startRackDrag(data, 27, loaded);
  drag.start(44, 27, loaded);
  const source = drag.take(data, 44);
  assert.ok(source);
  assert.ok(sameRackItem(source, loaded));
  assert.equal(sameRackItem(source, { ...gun, charge: { ...crystal, itemID: 79 } }), false);
  assert.equal(sameRackItem(source, { ...gun, charge: stack }), false);
});

test("an empty weapon drag ends on cancellation, changed link, slot swap or a take", () => {
  const drag = rackUnloadDrag(), data = transfer();
  startRackDrag(data, 27, gun);
  const cancel = drag.start(44, 27, gun);
  cancel?.();
  assert.equal(drag.take(data, 44), null);
  drag.start(44, 27, gun);
  startRackDrag(data, 28, gun);
  assert.equal(drag.take(data, 44), null);
  drag.start(44, 28, gun);
  startRackDrag(data, 28, { ...gun, itemID: 92 });
  assert.equal(drag.take(data, 44), null);
  startRackDrag(data, 28, gun);
  drag.start(44, 28, gun);
  cancel?.();
  assert.deepEqual(drag.preview(data, 44)?.stacks, [{ typeID: 561, quantity: 1, singleton: true }]);
  const source = drag.take(data, 44);
  assert.ok(source);
  assert.equal(source.charge, null);
  assert.equal(sameRackItem(source, { ...gun, charge: stack }), false);
  assert.equal(sameRackItem(source, { ...gun, charge: null }), true);
});
