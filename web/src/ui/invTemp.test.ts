import test from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { addTempInvLocation, sharedBayName, reconcileTreeRead, treeShownContainer, BAY_LOCATION_LABEL, removeTempInvLocation, tempInvLocations, tempKey } from "./invTemp.ts";

test("two ship services keep independent tree keys and re-opening one refreshes just its binding", () => {
  const ship = { kind: "ship", pilotID: 1, shipID: 2, ownerID: 3, systemID: 4, destinationID: 5, destinationTypeID: 28606 } as const;
  const fleet = { ...ship, kind: "fleet" } as const;
  assert.equal(sharedBayName(ship, "Rorqual", {}).title, "Rorqual – Ship Maintenance Bay");
  assert.deepEqual(sharedBayName(fleet, "Rorqual", { [BAY_LOCATION_LABEL]: "{locationName} · {bayName}",
    "UI/Ship/FleetHangar": "Fleet Hangar" }), { host: "Rorqual", service: "Fleet Hangar", title: "Fleet Hangar · Rorqual" });
  tempInvLocations.set([]);
  try {
    addTempInvLocation(5, ship);
    addTempInvLocation(6);
    addTempInvLocation(5, fleet);
    addTempInvLocation(5, { ...ship, shipID: 7 });
    const keys = () => get(tempInvLocations).map(item => [item.key, item.sharedBay?.shipID]);
    assert.deepEqual(keys(), [["temp:5:ship", 7], ["temp:6", undefined], ["temp:5:fleet", 2]]);
    for (const window of ["primary", "activeShip"] as const) {
      const shown = { key: tempKey(5, fleet), itemID: 5, window };
      treeShownContainer.set(shown);
      reconcileTreeRead({ itemID: 5, sharedBay: fleet });
      assert.deepEqual(get(treeShownContainer), shown);
      reconcileTreeRead({ itemID: 5, sharedBay: ship });
      assert.equal(get(treeShownContainer), null);
      treeShownContainer.set(shown);
      reconcileTreeRead(null);
      assert.equal(get(treeShownContainer), null);
    }
    removeTempInvLocation(tempKey(5, fleet));
    assert.deepEqual(keys(), [["temp:5:ship", 7], ["temp:6", undefined]]);
    removeTempInvLocation(tempKey(6));
    assert.deepEqual(keys(), [["temp:5:ship", 7]]);
  } finally {
    treeShownContainer.set(null);
    tempInvLocations.set([]);
  }
});
