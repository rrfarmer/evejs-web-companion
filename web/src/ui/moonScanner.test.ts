import assert from "node:assert/strict";
import test from "node:test";
import type { MoonProbe, MoonScan } from "../app/moonSurvey.ts";
import type { FittingSlot } from "../store/types.ts";
import { probeProgress, productColor, sortedProbes, surveyExport, surveyHeader } from "./moonScanner.ts";

const probe: MoonProbe = {
  probeID: 55, number: 1, typeID: 18637, origin: { x: 1, y: 2, z: 3 }, destination: 40000002,
  expiryMs: 200000, delayMs: 135000, range: 1e8,
};
const launcher: FittingSlot = { family: "high", index: 0, module: {
  itemID: 10, typeID: 33272, groupID: 1226, online: true, charge: { itemID: 15, typeID: 18635, quantity: 1 },
} };
test("the first active survey probe takes priority over the loaded charge and a missing launcher", () => {
  assert.deepEqual(surveyHeader([], [probe]), { typeID: 18637, active: true, hint: null });
  assert.equal(surveyHeader([launcher], [probe]).typeID, 18637);
  assert.deepEqual(surveyHeader([launcher], []), { typeID: 18635, active: true, hint: "NoProbesLaunched" });
  assert.equal(surveyHeader([{ ...launcher, module: { ...launcher.module!, charge: null } }], []).hint, "NoProbesInLauncher");
  assert.equal(surveyHeader([{ ...launcher, module: { ...launcher.module!, online: false } }], []).hint, "NoLauncherFitted");
  assert.equal(surveyHeader([], []).typeID, 33270);
});

test("the gauge freezes with simulation time and waits for a remove notice after expiry", () => {
  assert.deepEqual(probeProgress(probe, null), { left: null, percent: 0 });
  assert.deepEqual(probeProgress(probe, 60000), { left: 140000, percent: 0 });
  assert.deepEqual(probeProgress(probe, 132500), { left: 67500, percent: 50 });
  assert.deepEqual(probeProgress(probe, 200300), { left: 0, percent: 100 });
});

test("sorting probes never changes the next launch's identity or the order held by the tracker", () => {
  const rows = [probe, { ...probe, number: 2, expiryMs: 150000, destination: 40000001 }];
  const name = (id: number) => id === probe.destination ? "Z" : "A";
  for (const key of ["expiryMs", "destination"] as const) {
    assert.equal(sortedProbes(rows, key, false, name)[0]!.number, 2);
    assert.equal(sortedProbes(rows, key, true, name)[0]!.number, 1);
  }
  assert.equal(sortedProbes(rows, "number", true, name)[0]!.number, 2);
  assert.equal(rows[0], probe);
});

const scans: readonly MoonScan[] = [
  { moonID: 40178435, solarSystemID: 30002813, name: null,
    products: [{ typeID: 45490, fraction: 0.5751 }, { typeID: 45492, fraction: 0.4249 }] },
  { moonID: 40139393, solarSystemID: 30002187, name: "Amarr V - Moon 1", products: [] },
];
const parents = new Map([[40178435, 40178434]]);
const moonName = (id: number) => id === 40178435 ? "Tama III - Moon 1" : "";
const typeName = (id: number) => id === 45490 ? "Zeolites" : "Bitumens";

test("clipboard groups by moon ID and then product name, retaining empties, IDs and raw fractions", () => {
  assert.equal(surveyExport(scans, parents, moonName, typeName), [
    "Moon\tMoon Product\tQuantity\tOre TypeID\tSolarSystemID\tPlanetID\tMoonID",
    "Amarr V - Moon 1",
    "Tama III - Moon 1",
    "\tBitumens\t0.4249\t45492\t30002813\t40178434\t40178435",
    "\tZeolites\t0.5751\t45490\t30002813\t40178434\t40178435",
  ].join("\r\n"));
  assert.equal(surveyExport([], parents, moonName, typeName, key => key.split("/").at(-1)!)?.split("\t").length, 7);
});

test("export waits for the names and the parent from the original system", () => {
  assert.equal(surveyExport(scans, new Map(), moonName, typeName), null);
  assert.equal(surveyExport(scans, parents, () => "", typeName), null);
  assert.equal(surveyExport(scans, parents, moonName, () => ""), null);
  assert.notEqual(productColor(1884), productColor(1923));
});
