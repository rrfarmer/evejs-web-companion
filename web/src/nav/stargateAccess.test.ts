import assert from "node:assert/strict";
import test from "node:test";
import { autopilotMap, autopilotPath, autopilotJumpCount, autopilotDistances } from "./autopilotRoute.ts";
import { buildSystemGraph, routeAlong } from "./routeSolver.ts";
import { gateAllowed, gatesForRoute, type StargateAccess } from "./stargateAccess.ts";

const a = 30002086, z = 30100000, b = 30001041, c = 30000001, d = 30000002;
const graph = buildSystemGraph({
  systems: { [a]: "Turnur", [z]: "Zarzakh", [b]: "G-0Q86", [c]: "C", [d]: "D" },
  security: { [a]: 0.4, [z]: -1, [b]: -0.1, [c]: 0, [d]: 0 },
  edges: [
    [a, z, 10, 11], [z, a, 11, 10], [z, b, 12, 13], [b, z, 13, 12],
    [a, c, 14, 15], [c, d, 16, 17], [d, b, 18, 19],
  ],
});
const shortest = { routeType: "shortest", penalty: 0, avoid: [] } as const;
const outside: StargateAccess = { restricted: new Set([z]), inside: null, exitGateID: null };

test("a listed system can be a destination but not a shortcut, even without avoidance", () => {
  assert.deepEqual(autopilotPath(autopilotMap(graph), a, b, shortest), [a, z, b]);
  const gates = gatesForRoute(graph, outside);
  const map = autopilotMap(gates);
  assert.deepEqual(autopilotPath(map, a, z, shortest), [a, z]);
  assert.deepEqual(autopilotPath(map, b, z, shortest), [b, z]);
  assert.deepEqual(autopilotPath(map, a, b, shortest), [a, c, d, b]);
  assert.equal(autopilotJumpCount(map, a, b, shortest), 3);
  assert.equal(autopilotDistances(map, a, shortest).get(b), 3);
  assert.equal(autopilotPath(map, z, a, shortest), null);
  assert.equal(gates.edgeCount, graph.edgeCount - 2);
  assert.equal(graph.neighbors(z).length, 2, "overview retains both stargates");
});

test("an arrival lock permits only its own gate and other listed systems stay closed", () => {
  const active = { ...outside, inside: z, exitGateID: 11 };
  const gates = gatesForRoute(graph, active);
  const way = autopilotPath(autopilotMap(gates), z, b, shortest);
  assert.deepEqual(way, [z, a, c, d, b]);
  assert.equal(routeAlong(gates, way!).hops[0]?.gateToWarpID, 11);
  assert.equal(routeAlong(gates, [z, b]).reachable, false);
  assert.equal(gateAllowed(active, z, 12), false);
  const cleared = gatesForRoute(graph, { ...active, exitGateID: null, restricted: new Set([z, c]) });
  assert.equal(cleared.neighbors(c).length, 0);
  assert.equal(routeAlong(cleared, [z, b]).hops[0]?.gateToWarpID, 12);
  assert.equal(gatesForRoute(graph, { ...outside, restricted: new Set() }), graph);
});

test("an early notice selects one gate even on parallel links and leaves one-way structure jumps available", () => {
  const double = buildSystemGraph({ systems: {}, edges: [[z, b, 10, 11], [z, b, 12, 13]] });
  const active = { restricted: new Set<number>(), inside: z, exitGateID: 12 };
  assert.equal(routeAlong(gatesForRoute(double, active), [z, b]).hops[0]?.gateToWarpID, 12);
  const jumps = [{ fromSystemID: z, toSystemID: d, structureID: 888 }];
  const gates = gatesForRoute(graph, outside);
  const map = autopilotMap(gates, jumps);
  assert.deepEqual(autopilotPath(map, z, d, shortest), [z, d]);
  assert.deepEqual([...map.neighbors(d)], [b]);
  assert.equal(routeAlong(gates, [z, d], jumps).hops[0]?.throughJumpGate, true);
});
