"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { createClientGodmaEffectRows } = require("../src/gamePort/clientGodmaEffectRows");
const { createPilotDogma, EFFECT_ONLINE, EFFECT_CATEGORY } = require("../src/gamePort/pilotDogma");

// A native table exposes keys and wrappers. These test rows expose only the
// cells the module panel needs, so projecting a full effect row fails the test.
function table(entries) {
  const values = new Map(entries);
  return {
    keys: () => [...values.keys()],
    getItem: id => values.get(id),
    getAttr(name) {
      assert.equal(name, "__contains__");
      return { call: id => ({ truth: () => values.has(id) }) };
    },
  };
}

function effect(effectID, effectCategory, isActive = true) {
  const cells = { effectID, effectCategory, isActive };
  return {
    kind: "EffectWrapper", cells,
    getAttr(name) {
      assert.ok(Object.hasOwn(cells, name), name);
      if (name === "effectCategory") assert.ok(cells.isActive && effectID !== EFFECT_ONLINE);
      return { scalar: cells[name] };
    },
  };
}

test("the ship panel reads current effect categories once per held module", async () => {
  const laser = effect(901, EFFECT_CATEGORY.TARGET);
  const hot = effect(902, EFFECT_CATEGORY.OVERLOAD);
  const online = effect(EFFECT_ONLINE, EFFECT_CATEGORY.ACTIVATION);
  const inactive = effect(903, EFFECT_CATEGORY.ACTIVATION, false);
  const laserEffects = table([["online", online], ["off", inactive], ["laser", laser], ["heat", hot]]);
  const outer = table([
    [5002n, laserEffects],
    [5003n, table([["area", effect(904, EFFECT_CATEGORY.AREA)]])],
    [5001n, laserEffects],
    [9999n, laserEffects],
  ]);
  const visited = [];
  const managerInstance = {};
  let currentInstance = managerInstance;
  const owner = { getAttr: () => currentInstance };
  const manager = { getAttr: name => name === "godma" ? managerInstance : outer };
  const scope = { manager, assertCurrent() { assert.equal(currentInstance, managerInstance, "retired capture"); } };
  const nativeKeys = {
    call(rows) {
      visited.push(rows);
      const keys = rows.keys();
      return { getItem: i => keys[i], getAttr: () => ({ call: () => ({ scalar: keys.length }) }) };
    },
  };
  const effectModule = {
    getAttr(name) { assert.equal(name, "native_keys"); return nativeKeys; },
  };
  const values = {
    int: Number,
    long: BigInt,
    global: () => ({ call: () => ({ getAttr: () => null }) }),
  };
  const store = createClientGodmaEffectRows({ runtime: { values }, owner, module: effectModule, assertCurrent() {} });
  const dogma = createPilotDogma({
    nativeEffectData: {},
    createNativeClientGodmaHeaders: () => ({
      instance: managerInstance,
      read() { throw Error("Unexpected header read"); },
      prepareFreshness: () => ({ captureWarm: () => scope }),
      prepareInventoryRows: () => null,
      prepareEffectRows: () => store,
    }),
  });
  await dogma.initializeNativeFreshness();
  const dict = entries => ({ type: "dict", entries });
  dogma.loadAllInfo(dict([["shipInfo", dict([5001n, 5003n, 5002n].map(id => [id, dict([])]))]]));
  const panel = () => {
    visited.length = 0;
    const { activeModuleIDs, overloadedModuleIDs } = dogma.shipReadings(5001);
    assert.deepEqual(visited, [outer.getItem(5003n), outer.getItem(5002n)]);
    return [activeModuleIDs, overloadedModuleIDs];
  };
  assert.deepEqual(panel(), [[5002, 5003], [5002]]);
  laser.cells.isActive = false;
  assert.deepEqual(panel(), [[5003], [5002]]);
  const categories = store.forManager(scope).activeCategories(5002, EFFECT_ONLINE);
  laser.cells.isActive = true;
  assert.equal(categories.next().value, EFFECT_CATEGORY.TARGET);
  currentInstance = {};
  assert.throws(() => categories.next(), /retired capture/);
  assert.throws(panel, /retired capture/);
});
