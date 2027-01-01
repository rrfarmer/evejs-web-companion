import test from "node:test";
import assert from "node:assert/strict";
import { DroneRecoveryUnreadable, recoverLostDroneFlight, readRecoveryDrones, type RecoveryDrone, type DroneRecoveryState } from "./lostDroneRecovery.ts";

const lost = (id: number): RecoveryDrone => ({ itemID: id, controlled: false, reconnectCandidate: true, activity: "idle" });
const flown = (id: number, activity = "idle"): RecoveryDrone => ({ itemID: id, controlled: true, reconnectCandidate: false, activity });

function harness(options: { inSpace?: boolean | null; drones?: readonly RecoveryDrone[] | null;
  reconnectFails?: boolean; unreadableAfterReconnect?: boolean; neverReturns?: boolean;
  disconnectOnRecall?: boolean; skipReconnectID?: number } = {}) {
  let drones = options.drones === undefined ? [] : options.drones;
  const calls: string[] = [];
  const states: DroneRecoveryState[] = [];
  const pendingIDs = new Set<number>();
  const confirmedIDs = new Set<number>();
  let reconnectDone = false;
  return {
    calls, states, pendingIDs,
    run: () => recoverLostDroneFlight({
      inSpace: async () => { calls.push("flight"); return options.inSpace === undefined ? true : options.inSpace; },
      read: async () => { calls.push("read"); return reconnectDone && options.unreadableAfterReconnect ? null : drones; },
      reconnect: async ids => {
        calls.push(`reconnect:${ids.join(",")}`);
        if (options.reconnectFails) throw new Error("Reconnect refused");
        reconnectDone = true;
        drones = drones?.map(drone => ids.includes(drone.itemID) ? flown(drone.itemID) : drone) ?? null;
        if (options.skipReconnectID !== undefined) drones = drones?.map(drone =>
          drone.itemID === options.skipReconnectID ? lost(drone.itemID) : drone) ?? null;
      },
      recall: async ids => {
        calls.push(`recall:${ids.join(",")}`);
        if (options.disconnectOnRecall) drones = drones?.map(drone =>
          ids.includes(drone.itemID) ? lost(drone.itemID) : drone) ?? null;
        else if (!options.neverReturns) drones = drones?.filter(drone => !ids.includes(drone.itemID)) ?? null;
      },
      sleep: async () => {},
      pendingIDs,
      confirmedIDs,
      report: state => { states.push(state); },
    }),
  };
}

test("docked pilot does not scan drones; empty in-space flight is ready", async () => {
  const docked = harness({ inSpace: false });
  await docked.run();
  assert.deepEqual(docked.calls, ["flight"]);
  assert.equal(docked.states.at(-1)?.phase, "ready");
  const empty = harness();
  await empty.run();
  assert.deepEqual(empty.calls, ["flight", "read"]);
  assert.equal(empty.states.at(-1)?.phase, "ready");
});

for (const role of ["mining", "combat"] as const) {
  test(`${role} lost flight reconnects, confirms control, recalls, confirms empty`, async () => {
    const h = harness({ drones: [lost(1), lost(2)] });
    await h.run();
    assert.deepEqual(h.calls.filter(call => call.startsWith("reconnect") || call.startsWith("recall")),
      ["reconnect:1,2", "recall:1,2"]);
    assert.equal(h.states.at(-1)?.phase, "ready");
    assert.equal(h.pendingIDs.size, 0);
  });
}

test("already-connected normal flight is untouched", async () => {
  const h = harness({ drones: [flown(1)] });
  await h.run();
  assert.deepEqual(h.calls, ["flight", "read"]);
  assert.equal(h.states.at(-1)?.phase, "ready");
});

test("unreadable candidate flag, unreadable snapshot and reconnect refusal fail closed", async () => {
  assert.equal(readRecoveryDrones([{ itemID: 1, controlled: false }]), null);
  await assert.rejects(harness({ drones: null }).run(), /could not be read/);
  await assert.rejects(harness({ drones: [lost(1)], reconnectFails: true }).run(), /Reconnect refused/);
  await assert.rejects(harness({ drones: [lost(1)], unreadableAfterReconnect: true }).run(), /could not be confirmed/);
});

test("a pilot just signed in waits for its park's first state, then recovers the lost flight it finds", async () => {
  // The BFF answers null until the park has a state: blind, not empty. Ready on that would leave the drones out.
  let blind = 3;
  const calls: string[] = [];
  const slept: number[] = [];
  const states: DroneRecoveryState[] = [];
  let drones: readonly RecoveryDrone[] = [lost(1), lost(2)];
  await recoverLostDroneFlight({
    inSpace: async () => true,
    read: async () => { calls.push("read"); if (blind > 0) { blind--; return null; } return drones; },
    reconnect: async ids => { calls.push(`reconnect:${ids.join(",")}`); drones = drones.map(d => ids.includes(d.itemID) ? flown(d.itemID) : d); },
    recall: async ids => { calls.push(`recall:${ids.join(",")}`); drones = drones.filter(d => !ids.includes(d.itemID)); },
    sleep: async ms => { slept.push(ms); },
    pendingIDs: new Set(),
    confirmedIDs: new Set(),
    report: state => { states.push(state); },
  });
  assert.deepEqual(calls.slice(0, 5), ["read", "read", "read", "read", "reconnect:1,2"]);
  assert.deepEqual(slept.slice(0, 3), [2000, 2000, 2000]);
  assert.ok(calls.includes("recall:1,2"));
  assert.equal(states.at(-1)?.phase, "ready");
});

test("a scene still blind after 30 s blocks, and is looked at 15 times first", async () => {
  const h = harness({ drones: null });
  await assert.rejects(h.run(), (error: unknown) => error instanceof DroneRecoveryUnreadable &&
    error.retryable === true && /could not be read\.$/.test(error.message));
  assert.equal(h.calls.filter(call => call === "read").length, 15);
});

test("the blocked reason carries why the read failed, where it is known", async () => {
  const states: DroneRecoveryState[] = [];
  await assert.rejects(recoverLostDroneFlight({
    inSpace: async () => true,
    read: async () => null,
    whyUnreadable: () => "the BFF answered SPACE_SNAPSHOT_UNREADABLE",
    reconnect: async () => {}, recall: async () => {}, sleep: async () => {},
    pendingIDs: new Set(), confirmedIDs: new Set(),
    report: state => { states.push(state); },
  }), /: Nearby drone control state could not be read \(the BFF answered SPACE_SNAPSHOT_UNREADABLE\)\.$/);
  // A refusal after a reconnect is a finding, not an unreadable look.
  const after = harness({ drones: [lost(1)], unreadableAfterReconnect: true });
  await assert.rejects(after.run(), (error: unknown) => !(error instanceof DroneRecoveryUnreadable) && /could not be confirmed/.test(String(error)));
});

test("partial server reconnect never becomes a successful recovery", async () => {
  const h = harness({ drones: [lost(1), lost(2)], skipReconnectID: 2 });
  await assert.rejects(h.run(), /did not reconnect/);
  assert.equal(h.calls.some(call => call.startsWith("recall")), false);
});

test("unconfirmed return stays blocked; retry retains the recovered flight", async () => {
  const h = harness({ drones: [lost(1)], neverReturns: true });
  await assert.rejects(h.run(), /not been confirmed/);
  assert.deepEqual([...h.pendingIDs], [1]);
  await assert.rejects(h.run(), /not been confirmed/);
  assert.equal(h.calls.filter(call => call.startsWith("reconnect")).length, 1);
});

test("a recovered drone that disconnects during return is not a confirmed empty flight", async () => {
  const h = harness({ drones: [lost(1)], disconnectOnRecall: true });
  await assert.rejects(h.run(), /not been confirmed/);
  assert.deepEqual([...h.pendingIDs], [1]);
});

test("login can check 25 distinct candidates together and avoids a truncated request beyond that", async () => {
  const drones = Array.from({ length: 25 }, (_, index) => lost(index + 1));
  const batch = harness({ drones });
  await batch.run();
  assert.deepEqual(batch.calls.filter(call => call.startsWith("reconnect")), ["reconnect:" + drones.map(d => d.itemID).join(",")]);
  assert.equal(batch.pendingIDs.size, 0);
  const h = harness({ drones: [...drones, lost(26)] });
  await assert.rejects(h.run(), /More than 25/);
  assert.equal(h.calls.some(call => call.startsWith("reconnect")), false);
});
