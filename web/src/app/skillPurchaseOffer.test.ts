import test from "node:test";
import assert from "node:assert/strict";

import { createAppFlow } from "./flow.ts";
import { createClientStore } from "../store/clientStore.ts";

const MINING = 3386;
const DIRECT_SALE_LIST = 93;
const BOOK = { categoryID: 16, published: true, basePrice: 30000, computedBasePrice: 80000 };

function makeFlow({
  typeID = MINING,
  lists = [DIRECT_SALE_LIST],
  prices = { available: false, basePrice: {}, published: {} },
  book = BOOK,
}: {
  typeID?: number;
  lists?: readonly number[];
  prices?: { available: boolean; basePrice: Record<number, number | null>; published: Record<number, boolean | null> };
  book?: { categoryID: number; published: boolean; basePrice: number | null; computedBasePrice: number };
} = {}) {
  const requests: string[] = [];
  const flow = createAppFlow(createClientStore(), {
    livePush: false,
    perSessionToken: true,
    initialSessionToken: "test-pilot",
    fetch: async (input, init) => {
      const { pathname, searchParams } = new URL(String(input), "http://companion.test");
      requests.push(pathname);
      switch (pathname) {
        case "/api/types/type-lists":
          assert.equal(searchParams.get("listIDs"), String(DIRECT_SALE_LIST));
          return Response.json({ ok: true, lists: { [typeID]: lists } });
        case "/api/client-data/type-prices":
          return Response.json({ ok: true, ...prices });
        case "/api/client-data/dogma-types":
          assert.equal(searchParams.get("typeIDs"), String(typeID));
          return Response.json({ ok: true, available: true, types: { [typeID]: book } });
        case "/api/client-data/required-skills":
          return Response.json({ ok: true, available: true, required: { [typeID]: {} } });
        case "/api/bridge/call": {
          const call = JSON.parse(String(init?.body));
          assert.equal(call.service, "skillHandler");
          assert.ok(["GetSkills", "GetAllSkills"].includes(call.method));
          return Response.json({
            ok: true, service: call.service, method: call.method,
            result: { type: "list", items: [] }, notifications: [],
          });
        }
        default:
          assert.fail(`Unexpected request to ${pathname}`);
      }
    },
  });
  return { requests, quote: () => flow.skillPurchaseOffer(typeID) };
}

test("direct skillbook purchases use the SDE base price with the existing NPC markup", async () => {
  const { quote, requests } = makeFlow();
  assert.deepEqual(await quote(), { sold: true, price: 39000, requirementsTrained: true });
  assert.ok(requests.includes("/api/client-data/dogma-types"));
});

test("complete type-prices fields take priority, including for a server-added skillbook", async () => {
  const typeID = 90000100;
  const { quote, requests } = makeFlow({
    typeID,
    prices: { available: true, basePrice: { [typeID]: 10000 }, published: { [typeID]: true } },
  });
  assert.equal((await quote())?.price, 13000);
  assert.ok(!requests.includes("/api/client-data/dogma-types"));
});

test("a missing price row still falls back when the type-prices tables were available", async () => {
  const { quote } = makeFlow({
    prices: { available: true, basePrice: { [MINING]: null }, published: { [MINING]: null } },
  });
  assert.equal((await quote())?.price, 39000);
});

test("a publication flag read from type-prices takes priority over Dogma", async () => {
  const { quote } = makeFlow({
    prices: { available: false, basePrice: { [MINING]: null }, published: { [MINING]: false } },
  });
  assert.deepEqual(await quote(), { sold: false, price: null, requirementsTrained: true });
});

test("the purchase list and publication govern direct sales, and non-skills cannot yield a price", async () => {
  const { quote: unlisted } = makeFlow({ lists: [] });
  const { quote: unpublished } = makeFlow({ book: { ...BOOK, published: false } });
  const { quote: otherCategory } = makeFlow({ book: { ...BOOK, categoryID: 7 } });
  assert.equal((await unlisted())?.sold, false);
  assert.equal((await unpublished())?.sold, false);
  assert.equal((await otherCategory())?.price, null);
});

test("the SDE's default zero and a computed base price cannot supply an unknown book price", async () => {
  const { quote } = makeFlow({ book: { ...BOOK, basePrice: 0 } });
  assert.deepEqual(await quote(), { sold: true, price: null, requirementsTrained: true });
});
