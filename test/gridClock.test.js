"use strict";

const assert = require("node:assert/strict");
const { once } = require("node:events");
const net = require("node:net");
const test = require("node:test");
const { decodeGridClock } = require("../src/gamePort/gridClock");
const { GamePortSession, RETAIL_CLIENT } = require("../src/gamePort/session");
const { createPilotClock } = require("../src/gamePort/pilotClock");
const { connectTcp } = require("../src/gamePort/tcp");

// From EveSharper.Protocol.BlueNetClockFrame.Encode with synthetic clock
// values. Include the flag and frame length to test the TCP reader too.
const clientID = 20000065450;
const attach = Buffer.from("3300001016000000BAC09C1C55FFC1558F315009000000FCCA27E20F00000E0030F38346C71D00000000000000FEE300E128456874DC01", "hex");
const update = Buffer.from("3300001016000000BAC09C1C55FFC1558F315009000000DCEE5E1C0500000E0030F38346C71D00000000000000FEE300E128456874DC01", "hex");
const detach = Buffer.from("1B00001016000000BAC09C1C55FFC1558F3150090000009E45AC9D03000000", "hex");
const sample = { master: 30002187n, simTime: 1766534400000, factor: 0.5, realTime: 1766534410000 };

async function connection(t) {
  const server = net.createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const accepted = once(server, "connection");
  const transport = await connectTcp({ port: server.address().port });
  const [peer] = await accepted;
  t.after(() => { peer.destroy(); transport.close(); server.close(); });
  return { peer, transport };
}

test("split clock frames and ordinary game frames share one ordered connection", { timeout: 5000 }, async t => {
  const { peer, transport } = await connection(t);
  const received = [];
  const result = new Promise((resolve, reject) => {
    transport.onClose = reject;
    transport.onFrame = (payload, clock) => {
      received.push(clock ? decodeGridClock(payload, clientID) : payload.toString());
      if (received.length === 4) resolve();
    };
  });
  peer.write(attach.subarray(0, 2));
  peer.write(Buffer.concat([attach.subarray(2), Buffer.from("020000006f6b", "hex"), update, detach]));
  await result;
  assert.deepEqual(received, [
    { kind: "attach", ...sample }, "ok", { kind: "update", ...sample }, { kind: "detach", master: sample.master },
  ]);
});

test("clock framing rejects unrecognized flags and oversized headers without waiting for a payload", { timeout: 5000 }, async t => {
  for (const length of [0x1000003e, 0x20000002, 0x90000001]) {
    const { transport, peer } = await connection(t);
    const closed = new Promise(resolve => { transport.onClose = resolve; });
    const header = Buffer.alloc(4);
    header.writeUInt32LE(length);
    peer.write(header);
    assert.match((await closed).message, /-byte frame/);
  }
});

test("only valid clock messages for this login reach the grid, independently of marshal", () => {
  const transport = {};
  const session = new GamePortSession({ transport, clientRoot: null, client: {} });
  const heard = [];
  session.loggedIn = true;
  session.clientID = clientID;
  session.onGridClock(event => heard.push(event));
  transport.onFrame(attach.subarray(4), true);
  assert.deepEqual(heard, [{ kind: "attach", ...sample }]);
  assert.equal(session.counters.compressedReceived, 0);
  assert.throws(() => decodeGridClock(update.subarray(4, -1), clientID), /Truncated/);
  session.clientID++;
  transport.onFrame(update.subarray(4), true);
  assert.equal(session.closeReason.code, "BAD_FRAME");
  assert.equal(heard.length, 1);
});

test("attach rebases, scheduled rate follows server wall time and detach cancels pending changes", () => {
  let now = sample.realTime - 100;
  const pilot = createPilotClock({ now: () => now });
  assert.equal(pilot.followGrid({ kind: "attach", ...sample }, 100), -9900);
  assert.equal(pilot.simTime(), sample.simTime);
  now += 200;
  assert.equal(pilot.simTime(), sample.simTime + 100);
  assert.equal(pilot.timeDilation, 0.5);
  const change = { kind: "update", master: sample.master, factor: 0.25,
    realTime: sample.realTime + 400, simTime: sample.simTime + 200 };
  pilot.followGrid(change, 100);
  now += 200;
  assert.equal(pilot.timeDilation, 0.25);
  now += 100;
  assert.equal(pilot.simTime(), sample.simTime + 225);
  pilot.followGrid({ ...change, realTime: now + 5000 }, 100);
  pilot.followGrid({ kind: "detach", master: sample.master }, 100);
  now += 8000;
  assert.equal(pilot.simTime(), sample.simTime + 8225);
  assert.equal(pilot.timeDilation, 1);
});

test("a cache key echoes byte strings as Python strings, including service and method", async () => {
  const session = new GamePortSession({ transport: {}, clientRoot: null, client: RETAIL_CLIENT });
  const id = [Buffer.from("Method Call"), Buffer.from("server"), [Buffer.from("beyonce"), Buffer.from("GetFormations")]];
  const version = [134110080000000000n, 50];
  session._call = async request => {
    const bytes = value => ({ type: "bytes", value });
    assert.equal(request.method, "GetCachableObject");
    assert.deepEqual(request.args, [1, [bytes(id[0]), bytes(id[1]), id[2].map(bytes)], version, 65450]);
    return { type: "object", name: "objectCaching.CachedObject", args: [version, ["formations"]] };
  };
  const answer = await session.fetchCachedObject({ type: "object", name: "cachedObject.CachedObject", args: [id, 65450, version] });
  assert.deepEqual(answer, ["formations"]);
});
