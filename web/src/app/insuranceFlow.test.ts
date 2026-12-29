import test from "node:test";
import assert from "node:assert/strict";
import { createAppFlow } from "./flow.ts";
import { createClientStore } from "../store/clientStore.ts";
import { INSURANCE_PACKAGES, insuranceTerms, sameInsuranceShip, stationInsuranceContracts } from "../bridge/stationInsurance.ts";
import type { JsonValue } from "../bridge/wire.ts";

const dock = 60008494, pilot = 140000001, corp = 98000001, office = 1990002000;
const list = (...items: JsonValue[]): JsonValue => ({ type: "list", items });
const filetime = (n: bigint) => ({ type: "long", value: String(n) });
const started = 134430022070820000n;
const contract = (shipID = 81, ownerID = pilot, start = started): JsonValue => ({
  type: "object", name: "utillib.KeyVal", args: { type: "dict", entries: [
    ["shipID", shipID], ["ownerID", ownerID], ["fraction", { type: "real", value: 0.6 }],
    ["startDate", filetime(start)], ["endDate", filetime(start + 72576000000000n)],
  ] },
});
const hull = (id: number, typeID = 603, company = false): JsonValue => ({
  type: "packedrow", fields: { itemID: id, typeID, categoryID: 6, ownerID: company ? corp : pilot,
    flagID: company ? 116 : 4, locationID: company ? office : dock, quantity: 1, singleton: 1 },
});

function insuranceOffice(role = "0") {
  const store = createClientStore();
  const online = { characterID: pilot, characterName: "Pilot", stationID: dock, structureID: null,
    solarSystemID: 30002187, corporationID: corp, corpRole: role };
  store.apply({ type: "character/online", character: online, station: null });
  const calls: { service: string; method: string; args: JsonValue[]; kwargs?: JsonValue }[] = [];
  const state = { policies: list(), conflict: false, price: 98765.43, office: true };
  const flow = createAppFlow(store, { fetch: async (input, init) => {
    const path = String(input);
    if (path === "/api/bridge/inventory") return Response.json({ ok: true, stationID: dock, activeShipID: 81,
      hangar: { list: list(hull(81), hull(82), hull(83, 601), hull(84, 601, true)), capacity: null, error: null },
      cargo: { shipID: 81, list: list(), capacity: null, error: null } });
    if (path !== "/api/bridge/call") return Response.json({ ok: true });
    const body = JSON.parse(String(init?.body));
    calls.push(body);
    const { service, method, args, kwargs } = body;
    const reply = (result: unknown) => Response.json({ ok: true, service, method, result, notifications: [] });
    if (method === "GetContracts") return reply(args[0] === 1 ? list(contract(86, corp)) : state.policies);
    if (method === "GetMyCorporationsOffices") return reply({ type: "objectex", list: state.office ?
      [{ type: "packedrow", fields: { stationID: dock, officeID: filetime(BigInt(office)) } }] : [] });
    if (method === "List") return reply(list(hull(86, 597, true), hull(85)));
    if (method === "GetInsurancePrices") return reply({ type: "dict", entries: [
      [603, { type: "real", value: state.price }], [597, 100000], [601, 0],
    ] });
    if (method === "InsureShip" && state.conflict && !kwargs?.voidOld) return Response.json({ ok: false,
      error: "CALL_REFUSED", refusal: { key: "InsureShipFailedSingleContract", values: { type: "dict", entries: [["ownerName", pilot]] } },
    }, { status: 409 });
    return reply(null);
  } });
  const writes = () => calls.filter(row => row.method === "InsureShip" || row.method === "UnInsureShip");
  const answer = async (yes: boolean) => {
    for (let i = 0; i < 100 && !flow.dialogsSaid.get().length; i++) await new Promise(resolve => setTimeout(resolve, 1));
    const modal = flow.dialogsSaid.get()[0];
    assert.equal(modal?.dialog, "InsureShipAlreadyInsured");
    flow.answerDialog(modal.n, yes);
  };
  return { store, flow, calls, state, writes, answer };
}

test("six quotes use the unrounded client premium, and policies retain the exact FILETIME", () => {
  const premiums = INSURANCE_PACKAGES.map(tier => insuranceTerms(98765.43, tier)?.premium);
  assert.deepEqual(premiums, [0.5, 0.6, 0.7, 0.8, 0.9, 1].map(ratio => 98765.43 * ((ratio - 0.4) * 0.5)));
  assert.equal(insuranceTerms(0, "Platinum"), null);
  const policy = stationInsuranceContracts(list(contract())).get(81)!;
  assert.equal(policy.ownerID, pilot);
  assert.equal(policy.startDate, started);
  assert.equal(policy.expiresAt - policy.startsAt, 12 * 7 * 86400 * 1000);
  const ship = { itemID: 81, ownerID: pilot, typeID: 603, insuredValue: 98765.43, corporate: false, contract: policy };
  assert.equal(sameInsuranceShip(ship, { ...ship, contract: { ...policy, startDate: policy.startDate + 1n } }), false);
  assert.throws(() => stationInsuranceContracts(list(contract(), contract())), /contract/);
  assert.throws(() => stationInsuranceContracts(list(contract(81, 0))), /contract/);
});

test("insurance sends a list of distinct local types and omits uninsurable hulls", async () => {
  const { flow, calls, writes } = insuranceOffice();
  const ships = await flow.loadStationInsurance(dock);
  assert.deepEqual(ships.map(x => x.itemID), [81, 82]);
  assert.deepEqual(calls.filter(c => c.service === "insuranceSvc").map(c => [c.method, c.args]), [
    ["GetContracts", []], ["GetInsurancePrices", [list(603, 601)]],
  ]);
  assert.ok(ships[0]);
  assert.equal(await flow.buyStationInsurance(dock, ships[0], "Basic"), true);
  assert.deepEqual(writes().map(w => [w.method, w.args, w.kwargs ?? null]), [
    ["InsureShip", [81, 98765.43 * ((0.5 - 0.4) * 0.5), false], null],
  ]);
});

test("only the Accountant sees office hulls and the corporation flag follows the quoted owner", async () => {
  const junior = insuranceOffice("4503599627370496");
  assert.deepEqual((await junior.flow.loadStationInsurance(dock)).map(x => x.itemID), [81, 82]);
  assert.deepEqual(junior.calls.filter(c => c.method === "GetContracts").map(c => c.args), [[], [1]]);
  const { flow, writes, state } = insuranceOffice("256");
  const ships = await flow.loadStationInsurance(dock);
  assert.deepEqual(ships.map(s => [s.itemID, s.corporate, s.contract?.ownerID]), [
    [81, false, undefined], [82, false, undefined], [86, true, corp],
  ]);
  const corporate = ships[2];
  assert.ok(corporate);
  await flow.buyStationInsurance(dock, corporate, "Platinum");
  assert.deepEqual(writes()[0]?.args, [86, 30000, true]);
  state.office = false;
  await assert.rejects(flow.cancelStationInsurance(dock, corporate), /changed/);
  assert.equal(writes().length, 1);
});

test("a policy conflict asks first and only retries with voidOld on agreement", async () => {
  for (const confirmed of [false, true]) {
    const { flow, state, writes, answer } = insuranceOffice();
    state.policies = list(contract());
    state.conflict = true;
    const [ship] = await flow.loadStationInsurance(dock);
    assert.ok(ship);
    const result = flow.buyStationInsurance(dock, ship, "Platinum");
    await answer(confirmed);
    assert.equal(await result, confirmed);
    assert.deepEqual(writes().map(c => c.kwargs ?? null), confirmed ? [null, { voidOld: true }] : [null]);
    assert.ok(writes().every(call => call.args[0] === 81 && call.args[2] === false));
  }
});

test("price and policy changes stop a stale purchase or cancellation", async () => {
  const { flow, writes, state } = insuranceOffice();
  state.policies = list(contract());
  const [ship] = await flow.loadStationInsurance(dock);
  assert.ok(ship);
  state.price++;
  await assert.rejects(flow.buyStationInsurance(dock, ship, "Silver"), /changed/);
  state.policies = list(contract(81, pilot, started + 1n));
  await assert.rejects(flow.cancelStationInsurance(dock, ship), /changed/);
  assert.deepEqual(writes(), []);
  const [current] = await flow.loadStationInsurance(dock);
  assert.ok(current);
  await flow.cancelStationInsurance(dock, current);
  assert.deepEqual(writes().map(c => [c.method, c.args]), [["UnInsureShip", [81]]]);
});
