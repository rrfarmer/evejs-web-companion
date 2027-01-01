import test from "node:test";
import assert from "node:assert/strict";
import { cameraIDForSystem, RegisteredCamera } from "./registeredCamera.ts";

const amarr = 30002187, zarzakh = 30100000;
const id = "flight.pilot.140000001.spaceCameraID";

function memory() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

test("the same pilot keeps the active space camera across flights, a second pilot starts in orbit", () => {
  const store = memory();
  const local = new RegisteredCamera(140000001, store);
  assert.equal(local.current(amarr), "orbit");
  assert.equal(local.activate("tactical", amarr), "tactical");
  assert.equal(store.values.get(id), "tactical");
  assert.equal(new RegisteredCamera(140000001, store).current(amarr), "tactical");
  const other = new RegisteredCamera(140000002, store);
  assert.equal(other.current(amarr), "orbit");
  other.activate("pov", amarr);
  assert.equal(new RegisteredCamera(140000002, store).current(amarr), "pov");
  assert.equal(store.values.get(id), "tactical");
  local.activate("orbit", amarr);
  assert.equal(store.values.get(id), "shiporbit");
});

test("an unresolved grid and a structure seat do not erase the registered camera", () => {
  const store = memory();
  store.setItem(id, "pov");
  const camera = new RegisteredCamera(140000001, store);
  assert.equal(camera.current(amarr, true), "orbit");
  assert.equal(camera.current(null), "orbit");
  assert.equal(camera.activate("orbit", null), "orbit");
  assert.equal(camera.current(amarr), "pov");
  assert.equal(store.values.get(id), "pov");
});

test("the destination corrects restricted camera IDs before the HUD activates a camera", () => {
  const store = memory();
  const camera = new RegisteredCamera(140000001, store);
  for (const mode of ["pov", "tactical", "orbit"] as const) {
    assert.equal(cameraIDForSystem(mode, zarzakh), "shiporbithazard");
    for (const empty of [32000000, 34999999, 36001234]) {
      assert.equal(cameraIDForSystem(mode, empty), "shiporbitabyssalspace");
    }
    camera.activate(mode, amarr);
    assert.equal(camera.current(zarzakh), "orbit");
    assert.equal(camera.current(amarr), mode);
    assert.equal(camera.activate(mode, zarzakh), "orbit");
    assert.equal(store.values.get(id), "shiporbithazard");
    assert.equal(camera.current(amarr), "orbit");
    camera.activate(mode, amarr);
    assert.equal(camera.current(32000000), "orbit");
    assert.equal(camera.activate(mode, 32000000), "orbit");
    assert.equal(store.values.get(id), "shiporbitabyssalspace");
    assert.equal(camera.current(amarr), "orbit");
  }
});

test("a missing pilot, an invalid camera or blocked storage cannot leak another pilot's selection", () => {
  const store = memory();
  store.setItem(id, "jump");
  const guest = new RegisteredCamera(undefined, store);
  guest.activate("tactical", amarr);
  assert.equal(guest.current(amarr), "tactical");
  assert.equal(store.values.size, 1);
  assert.equal(new RegisteredCamera(140000001, store).current(amarr), "orbit");
  const blocked = new RegisteredCamera(140000001, {
    getItem() { throw Error("blocked"); },
    setItem() { throw Error("blocked"); },
  });
  assert.equal(blocked.activate("pov", amarr), "pov");
  assert.equal(blocked.current(amarr), "pov");
});
