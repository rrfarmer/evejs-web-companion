"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

test("a targeted link retains its local mesh and strength bindings without its preview orientation", async () => {
  const { linkEffectRoot } = await import("../tools/client-extract/lib/children.mjs");
  const color = { type: "Tr2Vector4Parameter", name: "BaseColor" };
  const mesh = { type: "Tr2Mesh", geometryResPath: "res:/local/link.gr2", additiveAreas: [{ effect: { parameters: [color] } }] };
  const curve = { type: "Tr2CurveColor" };
  const link = { type: "EveChildLink", mesh, minScreenSize: 15, rotation: [1, 0, 0, 0],
    linkStrengthCurves: [curve], linkStrengthBindings: [{ sourceObject: curve, destinationObject: color }] };
  const root = linkEffectRoot(link);
  assert.equal(root.objects[0].mesh, mesh);
  assert.equal(root.objects[0].minScreenSize, 15);
  assert.equal(root.objects[0].rotation, undefined);
  const set = root.curveSets[0];
  assert.equal(set.playOnLoad, false);
  assert.equal(set.bindings[0].sourceObject, set.curves[0]);
  assert.equal(set.bindings[0].destinationObject, mesh.additiveAreas[0].effect.parameters[0]);
  assert.equal(linkEffectRoot(null), null);
  assert.equal(linkEffectRoot({ ...link, type: "EveChildMesh" }), null);
  assert.equal(linkEffectRoot({ ...link, mesh: {} }), null);
});
