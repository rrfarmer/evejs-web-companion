import assert from "node:assert/strict";
import test from "node:test";
import { capSimulatorValues, simulateCapacitor, runSimulation, type CapacitorModule } from "./capacitor.ts";

function cycle(need: number, duration = 1000): CapacitorModule {
  return { capNeeded: need, avgCapNeed: need, duration, reactivationDelay: 0, reloadInfo: null };
}

test("a hull with no drain stays full and an active load reduces the stable level", () => {
  assert.deepEqual(capSimulatorValues(simulateCapacitor(1000, 100_000, [])), {
    delta: 25, deltaPercentage: 100, loadBalance: 1, ttl: null,
  });
  const active = capSimulatorValues(simulateCapacitor(1000, 100_000, [cycle(16)]));
  assert.equal(active.delta, 9);
  assert.equal(active.deltaPercentage, 36);
  assert.ok(Math.abs(active.loadBalance - 0.64) < 1e-12);
  assert.equal(active.ttl, null);
});

test("an unsustainable fit runs down on the second activation in 100 ns ticks", () => {
  const fit = capSimulatorValues(simulateCapacitor(1000, 100_000, [cycle(600)]));
  assert.deepEqual(fit, { delta: -575, deltaPercentage: -2300, loadBalance: 0, ttl: 10_000_000 });
});

test("a module without a cycle contributes no drain to a fitted ship", () => {
  const idle = cycle(0, 0);
  const regular = [cycle(16)];
  const expected = simulateCapacitor(1000, 100_000, regular);
  assert.deepEqual(simulateCapacitor(1000, 100_000, [...regular, idle]), expected);
  // A positive drain with no repeat interval must not run over and over at time zero.
  assert.equal(runSimulation(1000, 100_000, [cycle(900, 0), cycle(600)]), 10_000_000);
});

test("reactivation delay alone can advance the capacitor clock", () => {
  assert.equal(runSimulation(1000, 100_000, [{ ...cycle(600, 0), reactivationDelay: 1 }]), 10_000_000);
});
