import test from "node:test";
import assert from "node:assert/strict";
import { unloadParkingFreight } from "./parkingUnload.ts";
import { createOperation } from "./operation.ts";
import { summarizeFleetRun } from "./operationStore.ts";
import { memoryFleetDocuments, memoryOperationStore } from "./operationStoreFixture.ts";
import { createTargetBoard } from "./targetBoard.ts";
test("parking unload uses exact own freight and reconciles lost transfer without replay", async () => {
  let rows: any[] = [
      {
        itemID: 20,
        typeID: 30,
        ownerID: 3,
        locationID: 13,
        flagID: 134,
        quantity: 10,
        categoryID: 25,
      },
    ],
    hangar: any[] = [],
    saved: unknown = null,
    writes = 0,
    lost = true;
  const list = (r: any[]) => ({
      type: "list",
      items: r.map((fields) => ({ type: "packedrow", fields })),
    }),
    session: any = {
      store: { station: { get: () => ({ online: { characterID: 3, corporationID: 99 } }) } },
      flow: {
        requestOptions: () => ({}),
        flying: {
          bridgeDo: async (s: string, m: string, args: unknown[], kwargs: unknown, of: unknown) => {
            if (s === "invCache") return;
            assert.deepEqual(
              [s, m, args, kwargs, of],
              ["invbroker", "Add", [20, 13], { qty: 10, flag: 4 }, "hangar"],
            );
            writes++;
            const item = rows[0];
            rows = [];
            hangar = [{ ...item, ownerID: 3, locationID: 600, flagID: 4 }];
            if (lost) throw Error("lost reply");
          },
          bridgeAsk: async (_s: string, _m: string, _a: any, k: any, of: any) =>
            list(of === 13 ? rows.filter((r) => r.flagID === k.flag) : hangar),
        },
      },
    },
    run: any = {
      characterID: 3,
      baseUrl: "http://bff",
      fetch: async (input: any, init: any) => {
        const p = new URL(String(input)).pathname;
        let x: any;
        if (p.endsWith("/flight/status"))
          x = {
            flight: {
              shipID: 13,
              docked: true,
              inSpace: false,
              stationID: 600,
              solarSystemID: 300,
            },
          };
        else if (p.endsWith("/resources"))
          x = { resources: [{ typeID: 30, family: "ore", name: "ore" }] };
        else if (p.endsWith("/dogma-types"))
          x = { available: true, types: { 30: { categoryID: 25 } } };
        else if (p.endsWith("/volumes")) x = { volumes: { 30: 1 }, capped: false };
        else throw Error(p);
        return Response.json({ ok: true, ...x });
      },
    },
    doc = {
      read: () => saved,
      write: (v: unknown) => {
        saved = structuredClone(v);
      },
    },
    config = {
      operationID: "op",
      runID: "run",
      shipID: 13,
      delivery: {
        kind: "station" as const,
        destinationID: 600,
        systemID: 300,
        corporationID: null,
        division: null,
      },
      document: doc,
      current() {},
    };
  await assert.rejects(unloadParkingFreight(run, session, config), /lost reply/);
  lost = false;
  const receipt = await unloadParkingFreight(run, session, config);
  assert.equal(receipt?.source.kind, "own-ship-freight");
  assert.equal(writes, 1);

  const storage = memoryFleetDocuments();
  storage.document("mining-fleet-parking-unload:" + JSON.stringify(["op", "run", 3, 13])).write(saved);
  const operation = createOperation(
    memoryOperationStore(),
    createTargetBoard(storage.document("target-board")),
    {
      operationID: "op",
      runID: "run",
      systemID: 300,
      destinationID: config.delivery.destinationID,
      haulMode: "SELF_UNLOAD",
      delivery: config.delivery,
      members: [{ characterID: 3, shipID: 13, role: "MINER" }],
    },
  );
  const selfUnload = { ...operation.snapshot(), stopRequested: true as const };
  assert.equal(summarizeFleetRun(storage, "op", "run", selfUnload, null)?.deliveredUnits, 10);
  const elsewhere = { ...selfUnload, delivery: { ...config.delivery, destinationID: 601 } };
  assert.equal(summarizeFleetRun(storage, "op", "run", elsewhere, null)?.deliveredUnits, 0);
});
