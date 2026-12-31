"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

test("only compatible fixed particle declarations reuse a sprite instance buffer", async () => {
  const { staticEmitterSource } = await import("../tools/client-extract/lib/children.mjs");
  const emitter = { type: "Tr2StaticEmitter", geometryResourcePath: "res:/Local/Points.gr2", meshIndex: 2,
    particleSystem: { system: 0 } };
  const system = { applyAging: false, maxParticleCount: 32, elements: [
    { elementType: 1 }, { customName: "size" }, { customName: "rotation", usageIndex: 1 },
    { customName: "atlasID", usageIndex: 3 }, { customName: "color", usageIndex: 2, dimension: 4 },
  ] };
  const areas = [{ effect: "2layerdynmaskv2" }, { effect: "1layernoatlasv2" }];
  const source = (e = [emitter], s = system, a = areas) => staticEmitterSource(e, [s], 0, a);
  assert.deepEqual(source(), { instanceSource: "res:/local/points.gr2", instanceMeshIndex: 2, instanceLimit: 32 });
  assert.equal(source([{ ...emitter, meshIndex: undefined }], system, areas.toReversed()).instanceMeshIndex, 0);
  assert.equal(source([]), null);
  assert.equal(source([emitter, emitter]), null);
  assert.equal(source([{ ...emitter, type: "Tr2DynamicEmitter" }]), null);
  assert.equal(source([{ ...emitter, particleSystem: { system: 1 } }]), null);
  for (const change of [{ applyAging: true }, { maxParticleCount: 0 }, { forces: [{}] }, { linkID: 8 },
    { elements: system.elements.slice(0, -1) }]) assert.equal(source([emitter], { ...system, ...change }), null);
  assert.equal(source([emitter], system, [{ effect: "motionvector" }]), null);
});
