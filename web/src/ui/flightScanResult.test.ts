import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";
import type { FlightScan } from "../play/flightScan.ts";

register("./svelteSsrHook.ts", import.meta.url);
const { render } = await import("svelte/server");
const { createClientStore } = await import("../store/clientStore.ts");
const { default: Panel } = await import("./FlightScanResult.svelte") as { default: unknown };

const target = { targetID: 42, targetName: "Test ship", targetTypeID: 601, rows: [] };
const hull = { ...target, capacitorCharge: 24.5, capacitorCapacity: 50, groups: [] };
function panel(scan: FlightScan) {
  const store = createClientStore();
  return render(Panel as never, { props: { scan, session: { store }, minimized: false, onClose() {} } } as never).body;
}

test("empty scan windows still show their target, result hint and close button", () => {
  const ship = panel(hull);
  assert.match(ship, /data-ship-scan-target="42"/);
  assert.match(ship, /No modules detected/);
  assert.match(ship, /aria-valuenow="49"/);
  assert.match(ship, /24\.50\/50\.00 GJ/);
  assert.match(ship, />Close</);
  const cargo = panel(target);
  assert.match(cargo, /data-cargo-scan-target="42"/);
  assert.match(cargo, /No Items Found/);
  assert.match(cargo, /0 Items/);
  assert.match(cargo, />Close</);
});

test("each fitted item and cargo stack has a selectable row and independent information button", () => {
  const ship = panel({ ...hull, groups: [{ name: "High slots", rows: [{ typeID: 561, quantity: 2 }] }] });
  assert.equal(ship.match(/data-type-id="561"/g)?.length, 2);
  assert.equal(ship.match(/data-slot-group="High slots"/g)?.length, 1);
  const cargo = panel({ ...target, rows: [{ typeID: 222, quantity: 80 }, { typeID: 222, quantity: 68 }] });
  assert.equal(cargo.match(/data-type-id="222"/g)?.length, 2);
  for (const body of [ship, cargo]) {
    assert.equal(body.match(/aria-pressed="false"/g)?.length, 2);
    assert.equal(body.match(/aria-label="Show Info ·/g)?.length, 2);
  }
});

test("dragging the scanner title icon belongs to the window", async () => {
  const { default: Frame } = await import("./DesktopWindow.svelte") as { default: unknown };
  const html = render(Frame as never, { props: {
    win: { id: "shipscan:42", x: 20, y: 30, w: 400, h: 300, minimized: false, z: 5 },
    icon: "/client-res/ui/texture/windowicons/shipscan.png", title: "Scan Result",
    focused: true, onFocus() {}, onClose() {}, onMove() {}, children() {},
  } } as never).body;
  assert.match(html, /<img[^>]*class="win-icon[^"]*"[^>]*draggable="false"/);
});
