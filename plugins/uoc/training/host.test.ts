import { mkdtempSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  createTrainingRun,
  trainingRun,
  trainingInspectRun,
  trainingTargets,
  fitTypes,
} from "./host.ts";
import { fields } from "./funding.ts";
import { expandTrainingInspection, skillReviewKey, trainingSheetFromProof } from "./queue.ts";
import type { PluginRunContext } from "../../../web/src/plugin-api/backend.ts";
import type { TrainingSheet } from "../restored/training/types.ts";
import { installTrainingAdapter, runTrainingGoal } from "../restored/adapters/training.ts";

function fixture(
  failPurchase = false,
  corp = false,
  wallet?: { corporateBalance?: number; roles?: string },
  initial?: Pick<TrainingSheet, "skills" | "queue">,
) {
  let balance = corp ? 30 : 200,
    corpBalance = wallet?.corporateBalance ?? 1000,
    bought = false,
    queue: any[] = [...(initial?.queue.entries ?? [])],
    active = initial?.queue.active ?? false;
  const transfers: { amount: number; reason: string }[] = [];
  const calls: string[] = [],
    reports: any[] = [];
  const response = (value: unknown) => Response.json({ ok: true, ...(value as object) });
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url));
    if (u.pathname === "/api/client-data/required-skills")
      return response({ available: true, required: { 100: { 10: 1 }, 10: {} } });
    if (u.pathname === "/api/client-data/type-prices")
      return u.searchParams.get("typeIDs") === "100"
        ? response({ available: true, categoryID: { 100: 6 }, published: { 100: true } })
        : response({ available: true, basePrice: { 10: 100 }, published: { 10: true } });
    if (u.pathname === "/api/types/type-lists") return response({ lists: { 10: [93] } });
    if (u.pathname === "/api/bridge/skills") {
      calls.push("readSkills");
      return response({
        skills: {
          characterID: 7,
          skills: [...(initial?.skills ?? []), ...(bought ? [{ typeID: 10, level: 0 }] : [])],
          queue: { active, entries: queue, maxEntries: initial?.queue.maxEntries ?? 50 },
        },
      });
    }
    const body = JSON.parse(String(init?.body));
    calls.push(body.method);
    if (body.method === "GetCashBalance")
      return response({ result: body.args[0] === 1 ? corpBalance : balance });
    if (body.method === "GetCorporation")
      return response({ result: { type: "packedrow", fields: { corporationID: 98 } } });
    if (body.method === "GetMember")
      return response({
        result: {
          type: "packedrow",
          fields: { characterID: 7, corporationID: 98, roles: wallet?.roles ?? "134217728" },
        },
      });
    if (body.method === "GetTransactions") {
      const corporate = body.args[3] === true;
      const transferred = transfers.map(({ amount, reason }) => ({
        type: "packedrow",
        fields: {
          transactionID: corporate ? 2 : 1,
          description: reason,
          amount: corporate ? -amount : amount,
          ownerID1: 98,
          ownerID2: 7,
        },
      }));
      return response({
        result: {
          type: "list",
          items: [
            ...transferred,
            ...(!corporate && bought
              ? [
                  {
                    type: "packedrow",
                    fields: {
                      transactionID: 3,
                      description: "Skill purchase",
                      amount: -130,
                      referenceID: 10,
                    },
                  },
                ]
              : []),
          ],
        },
      });
    }
    if (body.method === "GiveCashFromCorpAccount") {
      assert.equal(body.of, 98);
      assert.equal(body.args[0], 7);
      assert.equal(body.args[2], 1000);
      const amount = Number(body.args[1]);
      transfers.push({ amount, reason: body.kwargs.reason });
      balance += amount;
      corpBalance -= amount;
      return response({ result: null });
    }
    if (body.method === "PurchaseSkills") {
      if (failPurchase) throw Error("unknown");
      bought = true;
      balance -= 130;
      return response({ result: null });
    }
    if (body.method === "SaveNewQueue") {
      queue = body.args[0].entries.map((x: any) => ({ typeID: x[1][0], toLevel: x[1][1] }));
      active = body.kwargs.activate;
      return response({ result: null });
    }
    throw Error(`Unexpected ${body.method}`);
  };
  const run = {
    botID: "run",
    accountID: 1,
    characterID: 7,
    held: { characterID: 7 },
    resumed: false,
    setup: {
      goalTypeID: 100,
      maxSpendISK: 150,
      ...(corp ? { corporateFunding: true, corporationID: 98 } : {}),
    },
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    baseUrl: "http://local",
    fetch: fetcher,
    report: (v: unknown) => reports.push(v),
  } as unknown as PluginRunContext;
  let funding: unknown = null;
  const fundingDocument = () => ({
    read: () => structuredClone(funding),
    write(value: unknown) {
      funding = structuredClone(value);
    },
  });
  const worker = () => createTrainingRun({ reconcileDelayMs: 1, fundingDocument });
  return {
    run,
    worker,
    calls,
    reports,
    transfers,
    fundingDocument,
    deposit: (isk: number) => {
      corpBalance += isk;
    },
    balances: () => ({ personal: balance, corporate: corpBalance }),
  };
}
async function finish(reports: any[]) {
  for (let i = 0; i < 100 && !reports.length; i++) await new Promise((r) => setTimeout(r, 1));
  assert.ok(reports.length);
}
test("recursive target order preserves prerequisite levels and rejects unknown graph", () => {
  assert.deepEqual(trainingTargets(100, { 100: { 20: 1 }, 20: { 10: 2 }, 10: {} }), [
    { typeID: 10, toLevel: 1 },
    { typeID: 10, toLevel: 2 },
    { typeID: 20, toLevel: 1 },
  ]);
  assert.throws(() => trainingTargets(100, { 100: { 10: 1 } }), /incomplete/);
});
test("corporation fit uses exact owner, hull and canonical fingerprint", () => {
  const tuples = [
      [20, 27, 1],
      [30, 87, 5],
      [40, 5, 100],
    ],
    canonical = [...tuples].sort((a, b) => a[0]! - b[0]!);
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([100, canonical]))
    .digest("hex");
  const fields = {
    fittingID: 5,
    ownerID: 98,
    shipTypeID: 100,
    fitData: { type: "list", items: tuples },
  };
  const fit = {
    type: "dict",
    entries: [[5, { type: "object", args: { type: "dict", entries: Object.entries(fields) } }]],
  };
  assert.deepEqual(
    fitTypes(fit, {
      goalTypeID: 100,
      maxSpendISK: 0,
      corporationID: 98,
      fittingID: 5,
      fingerprint,
    }),
    [100, 20, 30],
  );
  assert.throws(
    () =>
      fitTypes(fit, {
        goalTypeID: 100,
        maxSpendISK: 0,
        corporationID: 98,
        fittingID: 5,
        fingerprint: "0".repeat(64),
      }),
    /changed/,
  );
});
test("purchase and queue are verified on the current skill sheet", async () => {
  const f = fixture(),
    run = createTrainingRun({ reconcileDelayMs: 1 });
  await run.start(f.run);
  await finish(f.reports);
  assert.equal(f.reports[0].phase, "Training queued");
  assert.equal(f.reports[0].readout.totalCents, 13000);
  assert.equal(f.calls.filter((x) => x === "readSkills").length, 4);
  assert.equal(f.calls.includes("GetTransactions"), false);
  assert.equal(f.calls.filter((x) => x === "PurchaseSkills").length, 1);
  assert.equal(f.calls.filter((x) => x === "SaveNewQueue").length, 1);
  assert.deepEqual(f.balances(), { personal: 70, corporate: 1000 });
});

test("fitting Apply reads hull and equipment metadata together and still rechecks the live fit", async () => {
  const f = fixture();
  const items = [[20, 27, 1]];
  const fitting = { fittingID: 5, ownerID: 98, shipTypeID: 100, fitData: { type: "list", items } };
  const metadataReads: string[] = [];
  let fitReads = 0;
  await f.worker().start({
    ...f.run,
    setup: {
      goalTypeID: 100,
      maxSpendISK: 130,
      corporationID: 98,
      fittingID: 5,
      fingerprint: createHash("sha256").update(JSON.stringify([100, items])).digest("hex"),
    },
    fetch: async (url, init) => {
      const path = new URL(String(url));
      if (path.pathname === "/api/client-data/type-prices" && path.searchParams.get("typeIDs") !== "10") {
        metadataReads.push(path.searchParams.get("typeIDs")!);
        return Response.json({
          ok: true,
          available: true,
          categoryID: { 100: 6, 20: 7 },
          published: { 100: true },
        });
      }
      if (path.pathname === "/api/client-data/required-skills") {
        return Response.json({ ok: true, available: true, required: { 100: { 10: 1 }, 20: {}, 10: {} } });
      }
      if (path.pathname === "/api/bridge/call" && JSON.parse(String(init?.body)).method === "GetFittings") {
        fitReads++;
        return Response.json({
          ok: true,
          result: {
            type: "dict",
            entries: [[5, { type: "object", args: { type: "dict", entries: Object.entries(fitting) } }]],
          },
        });
      }
      return f.run.fetch(url, init);
    },
  });
  await finish(f.reports);
  assert.equal(f.reports[0].phase, "Training queued", f.reports[0].why);
  assert.deepEqual(metadataReads, ["100,20"]);
  assert.equal(fitReads, 3, "initial fit and fresh checks before purchase and queue submission");
  assert.equal(f.calls.filter((method) => method === "SaveNewQueue").length, 1);
});

test("pilot wallet only refuses insufficient personal funds before any transfer or purchase", async () => {
  const f = fixture(false, true);
  await createTrainingRun({ reconcileDelayMs: 1 }).start({
    ...f.run,
    setup: {
      goalTypeID: 100,
      maxSpendISK: 130,
      fundingPolicy: "CHARACTER_WALLET_ONLY",
    },
  });
  await finish(f.reports);
  assert.match(f.reports[0].why, /INSUFFICIENT_PERSONAL_FUNDS/);
  assert.equal(f.calls.includes("GetMember"), false);
  assert.equal(f.calls.includes("PurchaseSkills"), false);
  assert.deepEqual(f.balances(), { personal: 30, corporate: 1000 });
});

const corporateOnlySetup = {
  goalTypeID: 100,
  maxSpendISK: 130,
  corporationID: 98,
  fundingPolicy: "CORPORATION_WALLET_ONLY",
};

test("a definitive funding refusal frees the next Start without a second payment", async (t) => {
  for (const [error, message] of [
    ["CALL_REFUSED", "Corporation cash transfers require the game port."],
    ["CALL_REFUSED", "NotEnoughMoney"],
    ["SESSION_REQUEST_RETIRED", "This cash transfer belongs to the pilot's previous corporation."],
  ])
    await t.test(message!, async () => {
      const f = fixture();
      let attempts = 0;
      const fetch: typeof f.run.fetch = async (url, init) => {
        if (
          init?.body &&
          JSON.parse(String(init.body)).method === "GiveCashFromCorpAccount" &&
          ++attempts === 1
        )
          return Response.json({ ok: false, error, message }, { status: 409 });
        return f.run.fetch(url, init);
      };
      for (const botID of ["refused", "retry", "already purchased"]) {
        f.reports.length = 0;
        await f.worker().start({ ...f.run, botID, setup: corporateOnlySetup, fetch });
        await finish(f.reports);
        if (botID === "refused") {
          assert.equal(f.reports[0].status, "error");
          assert.ok(f.reports[0].why.includes(message!));
          assert.equal(f.fundingDocument().read(), null);
          assert.equal(
            f.calls.filter((m) => m === "GetTransactions").length,
            2,
            "only the two preflight reads",
          );
        } else assert.equal(f.reports[0].phase, "Training queued", f.reports[0].why);
      }
      assert.equal(attempts, 2);
      assert.deepEqual(
        f.transfers.map((t) => t.amount),
        [130],
      );
      assert.equal(f.calls.filter((m) => m === "PurchaseSkills").length, 1);
    });
});

test("a stored intent survives a crash before dispatch and a fresh Start funds exactly once", async (t) => {
  const f = fixture();
  const dir = mkdtempSync(path.join(tmpdir(), "uoc-training-intent-")),
    file = path.join(dir, "training-onboarding.sqlite");
  const { createDocumentStore } = createRequire(import.meta.url)("../documentStore.cjs");
  t.after(() => {
    unlinkSync(file);
    rmdirSync(dir);
  });
  for (const botID of ["interrupted", "restart", "again"]) {
    const db = createDocumentStore(file),
      doc = db.document("funding:7");
    try {
      const worker = createTrainingRun({
        reconcileDelayMs: 1,
        fundingDocument: () => ({
          read: doc.read,
          write(value) {
            doc.write(value);
            if (botID === "interrupted") throw Error("simulated process exit after intent commit");
          },
        }),
      });
      f.reports.length = 0;
      await worker.start({ ...f.run, botID, setup: corporateOnlySetup });
      await finish(f.reports);
      if (botID === "interrupted") {
        assert.match(f.reports[0].why, /simulated process exit/);
        assert.ok(doc.read());
        assert.equal(f.transfers.length, 0);
      } else assert.equal(f.reports[0].phase, "Training queued", f.reports[0].why);
    } finally {
      db.close();
    }
  }
  assert.deepEqual(
    f.transfers.map((t) => t.amount),
    [130],
  );
  assert.equal(f.calls.filter((m) => m === "PurchaseSkills").length, 1);
});

test("unrelated corporation income does not fund the same skillbooks twice on Start", async () => {
  const f = fixture();
  const fetch: typeof f.run.fetch = async (url, init) => {
    const response = await f.run.fetch(url, init);
    if (init?.body && JSON.parse(String(init.body)).method === "GiveCashFromCorpAccount")
      f.deposit(1);
    return response;
  };
  for (const botID of ["first", "second"]) {
    f.reports.length = 0;
    await f.worker().start({ ...f.run, botID, setup: corporateOnlySetup, fetch });
    await finish(f.reports);
    assert.equal(f.reports[0].phase, "Training queued", f.reports[0].why);
  }
  assert.deepEqual(
    f.transfers.map((t) => t.amount),
    [130],
  );
  assert.equal(f.calls.filter((c) => c === "PurchaseSkills").length, 1);
  assert.deepEqual(f.balances(), { personal: 200, corporate: 871 });
});

test("a crash at the dispatch boundary keeps the original reference until absence is confirmed", async (t) => {
  const f = fixture(),
    dir = mkdtempSync(path.join(tmpdir(), "uoc-training-dispatch-"));
  const file = path.join(dir, "training-onboarding.sqlite");
  const { createDocumentStore } = createRequire(import.meta.url)("../documentStore.cjs");
  t.after(() => {
    unlinkSync(file);
    rmdirSync(dir);
  });
  const start = async (setup: any, crash = false) => {
    const db = createDocumentStore(file),
      doc = db.document("funding:7");
    try {
      f.reports.length = 0;
      const worker = createTrainingRun({
        reconcileDelayMs: 1,
        fundingDocument: () => ({
          read: doc.read,
          write(value: any) {
            doc.write(value);
            if (crash && value?.dispatchStartedAt) throw Error("simulated exit at dispatch");
          },
        }),
      });
      await worker.start({ ...f.run, setup });
      await finish(f.reports);
      return f.reports[0];
    } finally {
      db.close();
    }
  };
  assert.match((await start(corporateOnlySetup, true)).why, /simulated exit/);
  assert.match((await start(corporateOnlySetup)).why, /transfer could not be verified/);
  const review = await start({ verifyFunding: true });
  assert.match(review.why, /was attempted at/);
  assert.equal(f.transfers.length, 0);
  assert.match(
    (await start({ verifyFunding: true, confirmedAbsent: review.readout.reference })).why,
    /released/,
  );
  assert.equal(
    f.transfers.length,
    0,
    "checking the previous transfer never issues the replacement",
  );
  assert.equal((await start(corporateOnlySetup)).phase, "Training queued");
  assert.deepEqual(
    f.transfers.map((t) => t.amount),
    [130],
  );
});

test("a reply lost after the debit, including a retired tasklet, reuses the journal pair on retry", async (t) => {
  for (const loss of ["network", "retired tasklet"])
    await t.test(loss, async () => {
      const f = fixture();
      let hideCredit = true;
      const fetch: typeof f.run.fetch = async (url, init) => {
        const method = init?.body && JSON.parse(String(init.body));
        const reply = await f.run.fetch(url, init);
        if (method?.method === "GiveCashFromCorpAccount") {
          if (loss === "network") throw Error("The transfer response was lost.");
          return Response.json(
            {
              ok: false,
              error: "SESSION_REQUEST_RETIRED",
              message: "The calling tasklet has retired.",
            },
            { status: 409 },
          );
        }
        if (hideCredit && method?.method === "GetTransactions" && !method.args[3])
          return Response.json({ ok: true, result: { type: "list", items: [] } });
        return reply;
      };
      const start = async (setup: any) => {
        f.reports.length = 0;
        await f.worker().start({ ...f.run, setup, fetch });
        await finish(f.reports);
        return f.reports[0];
      };
      assert.match((await start(corporateOnlySetup)).why, /Check pending funding/);
      const ref = f.transfers[0]!.reason;
      assert.match(
        (await start({ verifyFunding: true, confirmedAbsent: ref })).why,
        /incomplete or disagree/,
      );
      assert.equal(f.calls.filter((m) => m === "PurchaseSkills").length, 0);
      hideCredit = false;
      assert.match(
        (await start({ verifyFunding: true, confirmedAbsent: ref })).why,
        /Both wallets confirm/,
      );
      assert.equal((await start(corporateOnlySetup)).phase, "Training queued");
      assert.equal((await start(corporateOnlySetup)).phase, "Training queued");
      assert.deepEqual(
        f.transfers.map((t) => t.amount),
        [130],
      );
      assert.equal(f.calls.filter((m) => m === "PurchaseSkills").length, 1);
      assert.deepEqual(f.balances(), { personal: 200, corporate: 870 });
    });
});

test("an unmatched legacy transfer needs an exact, manually checked absence before another Start", async () => {
  const f = fixture(),
    doc = f.fundingDocument();
  const reason = "UOC Training 12aaade3-5b8a-4370-b067-0bf856764055";
  const prior = {
    books: [77],
    total: 13000,
    policy: "CORPORATION_WALLET_ONLY",
    transfer: { corporationID: 98, shortfall: 13000, balance: 20000, reason },
  };
  doc.write(prior);
  let journals: "okay" | "unreadable" | "other corp" = "okay";
  const fetch: typeof f.run.fetch = async (url, init) => {
    const call = init?.body && JSON.parse(String(init.body));
    if (journals === "unreadable" && call?.method === "GetTransactions" && call.args[3])
      return Response.json({
        ok: true,
        result: { type: "list", items: [{ type: "packedrow", fields: {} }] },
      });
    if (journals === "other corp" && call?.method === "GetCorporation")
      return Response.json({
        ok: true,
        result: { type: "packedrow", fields: { corporationID: 99 } },
      });
    return f.run.fetch(url, init);
  };
  const start = async (setup: any) => {
    f.reports.length = 0;
    await f.worker().start({ ...f.run, setup, fetch });
    await finish(f.reports);
    return f.reports[0];
  };
  assert.match((await start(corporateOnlySetup)).why, /Check pending funding/);
  const verification = await start({ verifyFunding: true });
  assert.equal(verification.readout.reference, reason);
  assert.match(verification.why, /130 ISK.*98.*Division 1.*pilot 7/);
  assert.deepEqual(doc.read(), prior);
  assert.match(
    (await start({ verifyFunding: true, confirmedAbsent: reason.replace("12aa", "13aa") })).why,
    /reference changed/,
  );
  for (const invalid of ["unreadable", "other corp"] as const) {
    journals = invalid;
    assert.equal((await start({ verifyFunding: true, confirmedAbsent: reason })).status, "error");
    assert.deepEqual(doc.read(), prior);
  }
  journals = "okay";
  assert.match((await start({ verifyFunding: true, confirmedAbsent: reason })).why, /released/);
  assert.equal(doc.read(), null);
  assert.equal(f.transfers.length, 0);
  assert.equal(f.calls.includes("PurchaseSkills"), false);
  assert.equal((await start(corporateOnlySetup)).phase, "Training queued");
  assert.deepEqual(
    f.transfers.map((t) => t.amount),
    [130],
  );
  assert.notEqual(f.transfers[0]!.reason, reason);
});

test("a rolled-off wallet history cannot clear a transfer that actually moved ISK", async () => {
  const f = fixture();
  let hide = true;
  const fetch: typeof f.run.fetch = async (url, init) => {
    const call = init?.body && JSON.parse(String(init.body));
    const reply = await f.run.fetch(url, init);
    if (call?.method !== "GetTransactions") return reply;
    const before = {
      type: "packedrow",
      fields: { transactionID: call.args[3] ? 90 : 91, description: null },
    };
    const body = await reply.json();
    body.result.items = f.transfers.length && hide ? [] : [before, ...body.result.items];
    return Response.json(body);
  };
  const start = async (setup: any) => {
    f.reports.length = 0;
    await f.worker().start({ ...f.run, setup, fetch });
    await finish(f.reports);
    return f.reports[0];
  };
  assert.equal((await start(corporateOnlySetup)).status, "error");
  const ref = f.transfers[0]!.reason;
  assert.match(
    (await start({ verifyFunding: true, confirmedAbsent: ref })).why,
    /history cannot establish absence/,
  );
  hide = false;
  assert.match((await start({ verifyFunding: true })).why, /Both wallets confirm/);
  hide = true;
  assert.match(
    (await start({ verifyFunding: true, confirmedAbsent: ref })).why,
    /Both wallets confirm/,
  );
  assert.equal((await start(corporateOnlySetup)).phase, "Training queued");
  assert.deepEqual(
    f.transfers.map((t) => t.amount),
    [130],
  );
  assert.equal(f.calls.filter((m) => m === "PurchaseSkills").length, 1);
});

test("restarted Training rechecks an ambiguous transfer before spending or funding again", async (t) => {
  const f = fixture();
  const dir = mkdtempSync(path.join(tmpdir(), "uoc-training-funding-"));
  const file = path.join(dir, "training-onboarding.sqlite");
  const { createDocumentStore } = createRequire(import.meta.url)("../documentStore.cjs");
  t.after(() => {
    unlinkSync(file);
    rmdirSync(dir);
  });
  let evidence: "duplicate" | "wrong recipient" | "wrong amount" | "visible" = "duplicate";
  const fetch: typeof f.run.fetch = async (url, init) => {
    const response = await f.run.fetch(url, init);
    const call = init?.body && JSON.parse(String(init.body));
    if (
      evidence !== "visible" &&
      call?.method === "GetTransactions" &&
      call.args[3] &&
      f.transfers.length
    ) {
      const body = await response.json(),
        row = body.result.items[0];
      if (evidence === "duplicate")
        body.result.items.push({ ...row, fields: { ...row.fields, transactionID: 99 } });
      if (evidence === "wrong recipient") row.fields.ownerID2 = 8;
      if (evidence === "wrong amount") row.fields.amount = -129;
      return Response.json(body);
    }
    return response;
  };
  for (const botID of ["duplicate", "wrong recipient", "wrong amount", "visible"] as const) {
    evidence = botID;
    f.reports.length = 0;
    const sqlite = createDocumentStore(file);
    try {
      const worker = createTrainingRun({
        reconcileDelayMs: 1,
        fundingDocument: (id) => sqlite.document("funding:" + id),
      });
      await worker.start({ ...f.run, botID, setup: corporateOnlySetup, fetch });
      await finish(f.reports);
    } finally {
      sqlite.close();
    }
    assert.equal(
      f.reports[0].status,
      evidence === "visible" ? "stopped" : "error",
      f.reports[0].why,
    );
    assert.equal(
      f.calls.filter((c) => c === "PurchaseSkills").length,
      evidence === "visible" ? 1 : 0,
    );
    assert.equal(f.transfers.length, 1, "only the original transfer may be sent");
  }
  assert.deepEqual(f.balances(), { personal: 200, corporate: 870 });
});

test("learning earlier books elsewhere does not release an unverified transfer for another purchase", async () => {
  const f = fixture(),
    pending = {
      books: [77],
      total: 13000,
      policy: "CORPORATION_WALLET_ONLY",
      transfer: {
        corporationID: 98,
        shortfall: 13000,
        balance: 20000,
        reason: "UOC Training 12aaade3-5b8a-4370-b067-0bf856764055",
      },
    };
  const worker = createTrainingRun({
    reconcileDelayMs: 1,
    fundingDocument: () => ({
      read: () => pending,
      write() {
        assert.fail("unverified funding was cleared");
      },
    }),
  });
  const fetch: typeof f.run.fetch = async (url, init) => {
    const response = await f.run.fetch(url, init);
    if (new URL(String(url)).pathname !== "/api/bridge/skills") return response;
    const body = await response.json();
    body.skills.skills.push({ typeID: 77, level: 1 });
    return Response.json(body);
  };
  await worker.start({ ...f.run, setup: corporateOnlySetup, fetch });
  await finish(f.reports);
  assert.match(f.reports[0].why, /earlier corporation transfer could not be verified/);
  assert.equal(f.transfers.length, 0);
  assert.equal(f.calls.includes("PurchaseSkills"), false);
});

test("corporation wallet only verifies a transfer of the entire cost and preserves an ample personal balance", async () => {
  const f = fixture();
  await f.worker().start({ ...f.run, setup: corporateOnlySetup });
  await finish(f.reports);
  assert.equal(f.reports[0].phase, "Training queued", f.reports[0].why);
  assert.deepEqual(
    f.transfers.map((transfer) => transfer.amount),
    [130],
  );
  const transferAt = f.calls.indexOf("GiveCashFromCorpAccount");
  const proofAt = f.calls.indexOf("GetTransactions", transferAt);
  assert.ok(transferAt >= 0 && proofAt > transferAt && proofAt < f.calls.indexOf("PurchaseSkills"));
  assert.equal(f.reports[0].readout.transferReceipt.shortfall, 13000);
  assert.equal(f.reports[0].readout.totalCents, 13000);
  assert.deepEqual(f.balances(), { personal: 200, corporate: 870 });
});

test("corporation wallet only refuses insufficient funds or authority even with a funded trainee", async () => {
  for (const [wallet, reason] of [
    [{ corporateBalance: 129 }, /INSUFFICIENT_CORPORATION_FUNDS/],
    [{ roles: "0" }, /CORPORATION_WALLET_TAKE_DENIED/],
  ] as const) {
    const f = fixture(false, false, wallet);
    await f.worker().start({ ...f.run, setup: corporateOnlySetup });
    await finish(f.reports);
    assert.match(f.reports[0].why, reason);
    assert.deepEqual(f.transfers, []);
    assert.equal(f.calls.includes("PurchaseSkills"), false);
    assert.equal(f.balances().personal, 200);
  }
});

test("corporation wallet only refuses to buy while the transfer is unconfirmed", async () => {
  const f = fixture();
  let transfers = 0;
  const fetcher: typeof fetch = async (url, init) => {
    if (init?.body && JSON.parse(String(init.body)).method === "GiveCashFromCorpAccount") {
      transfers++;
      throw Error("Transfer response lost");
    }
    return f.run.fetch(url, init);
  };
  for (const botID of ["first", "retry"]) {
    f.reports.length = 0;
    await f.worker().start({ ...f.run, botID, setup: corporateOnlySetup, fetch: fetcher });
    await finish(f.reports);
    assert.match(f.reports[0].why, /transfer could not be verified/);
  }
  assert.equal(transfers, 1);
  assert.equal(f.calls.includes("PurchaseSkills"), false);
  assert.deepEqual(f.balances(), { personal: 200, corporate: 1000 });
});

test("corporation wallet only checks the funded balance again before the trainee wallet is charged", async () => {
  const f = fixture();
  let personalReadsAfterTransfer = 0;
  const fetcher: typeof fetch = async (url, init) => {
    const call = init?.body && JSON.parse(String(init.body));
    if (
      f.transfers.length &&
      call?.method === "GetCashBalance" &&
      call.args[0] === 0 &&
      ++personalReadsAfterTransfer === 1
    )
      return Response.json({ ok: true, result: 329 });
    return f.run.fetch(url, init);
  };
  await f.worker().start({ ...f.run, setup: corporateOnlySetup, fetch: fetcher });
  await finish(f.reports);
  assert.match(f.reports[0].why, /funding no longer covers the purchase/);
  assert.match(f.reports[0].why, /Verified corporation transfer: 130 ISK/);
  assert.equal(f.calls.includes("PurchaseSkills"), false);

  f.reports.length = 0;
  await f.worker().start({ ...f.run, botID: "retry", setup: corporateOnlySetup, fetch: fetcher });
  await finish(f.reports);
  assert.equal(f.reports[0].status, "stopped", f.reports[0].why);
  assert.deepEqual(
    f.transfers.map((t) => t.amount),
    [130],
  );
  assert.equal(f.calls.filter((c) => c === "PurchaseSkills").length, 1);
  assert.deepEqual(f.balances(), { personal: 200, corporate: 870 });
});

test("reviewed planner goals add native skill levels through the existing purchase and queue executor", async () => {
  const f = fixture(),
    original = f.run.fetch;
  (f.run as any).setup = { ...(f.run.setup as object), skillGoals: [{ typeID: 10, level: 2 }] };
  (f.run as any).fetch = async (url: any, init: any) => {
    if (
      new URL(String(url)).pathname.endsWith("/type-prices") &&
      new URL(String(url)).searchParams.get("typeIDs") === "10"
    )
      return Response.json({
        ok: true,
        available: true,
        categoryID: { 10: 16 },
        basePrice: { 10: 100 },
        published: { 10: true },
      });
    return original(url, init);
  };
  await createTrainingRun({ reconcileDelayMs: 1 }).start(f.run);
  await finish(f.reports);
  assert.equal(f.reports[0].phase, "Training queued", JSON.stringify(f.reports));
  assert.deepEqual(
    f.reports[0].readout.queue.entries.map((e: any) => [e.typeID, e.toLevel]),
    [
      [10, 1],
      [10, 2],
    ],
  );
  assert.equal(f.calls.filter((x) => x === "PurchaseSkills").length, 1);
  assert.equal(f.calls.filter((x) => x === "SaveNewQueue").length, 1);
});
test("ambiguous purchase is never repeated within the same run", async () => {
  const f = fixture(true),
    run = createTrainingRun({ reconcileDelayMs: 1 });
  await run.start(f.run);
  await finish(f.reports);
  assert.equal(f.reports[0].status, "error");
  assert.match(f.reports[0].why, /not visible/);
  assert.equal(f.calls.filter((x) => x === "PurchaseSkills").length, 1);
  assert.equal(f.calls.includes("SaveNewQueue"), false);
});
test("authorized held pilot uses personal money first and proves corporation shortfall on both wallets", async () => {
  const f = fixture(false, true),
    run = f.worker();
  await run.start(f.run);
  await finish(f.reports);
  assert.equal(f.reports[0].phase, "Training queued");
  assert.equal(f.reports[0].readout.transferReceipt.shortfall, 10000);
  assert.equal(f.calls.filter((x) => x === "GiveCashFromCorpAccount").length, 1);
});
test("unreadable corporate role stops before any monetary dispatch", async () => {
  const f = fixture(false, true),
    original = f.run.fetch;
  (f.run as any).fetch = async (url: unknown, init: any) => {
    if (init?.body && JSON.parse(init.body).method === "GetMember")
      return Response.json({
        ok: true,
        result: { type: "packedrow", fields: { characterID: 7, corporationID: 98, roles: "0" } },
      });
    return original(url as string, init);
  };
  await f.worker().start(f.run);
  await finish(f.reports);
  assert.match(f.reports[0].why, /CORPORATION_WALLET_TAKE_DENIED/);
  assert.equal(
    f.calls.filter((x) => x === "GiveCashFromCorpAccount" || x === "PurchaseSkills").length,
    0,
  );
});
test("ambiguous corporation transfer stops the current run before buying books", async () => {
  const f = fixture(false, true),
    original = f.run.fetch;
  let transfers = 0;
  (f.run as any).fetch = async (url: unknown, init: any) => {
    if (init?.body && JSON.parse(init.body).method === "GiveCashFromCorpAccount") {
      transfers++;
      throw Error("unknown");
    }
    return original(url as string, init);
  };
  const run = f.worker();
  await run.start(f.run);
  await finish(f.reports);
  assert.match(f.reports[0].why, /transfer could not be verified/);
  assert.equal(transfers, 1);
  assert.equal(f.calls.includes("PurchaseSkills"), false);
});
test("lost purchase response is verified from fresh skills without replay", async () => {
  const f = fixture(),
    original = f.run.fetch;
  let bought = false,
    lost = 0;
  (f.run as any).fetch = async (url: unknown, init: any) => {
    const method = init?.body && JSON.parse(init.body).method;
    if (method === "PurchaseSkills") {
      await original(url as string, init);
      bought = true;
      throw Error("response lost");
    }
    if (String(url).endsWith("/api/bridge/skills") && bought && lost++ < 3) {
      throw Error("read unavailable");
    }
    return original(url as string, init);
  };
  const run = createTrainingRun({ reconcileDelayMs: 1 });
  await run.start(f.run);
  await finish(f.reports);
  assert.ok(lost >= 3);
  assert.equal(f.reports[0].phase, "Training queued");
  assert.equal(f.calls.filter((x) => x === "PurchaseSkills").length, 1);
});

for (const key of ["NotEnoughMoney", "SkillPurchaseDisabled"]) {
  test(`hosted PurchaseSkills returns ${key} without readback or replay`, async () => {
    const f = fixture();
    let attempts = 0;
    let readsAtPurchase = 0;
    await f.worker().start({
      ...f.run,
      fetch: async (url, init) => {
        if (init?.body && JSON.parse(String(init.body)).method === "PurchaseSkills") {
          attempts++;
          readsAtPurchase = f.calls.length;
          return Response.json({
            ok: false, error: "CALL_REFUSED", message: "Purchase refused", refusal: { key, values: null },
          }, { status: 409 });
        }
        return f.run.fetch(url, init);
      },
    });
    await finish(f.reports);
    assert.equal(f.reports[0].why, key);
    assert.equal(attempts, 1);
    assert.equal(f.calls.length, readsAtPurchase);
    assert.equal(f.calls.includes("SaveNewQueue"), false);
  });
}

test("lost queue save reply and read failures verify the original submission without replay", async () => {
  const f = fixture(),
    original = f.run.fetch;
  let saved = false,
    lost = 0;
  (f.run as any).fetch = async (url: unknown, init: any) => {
    const method = init?.body && JSON.parse(init.body).method;
    if (method === "SaveNewQueue") {
      await original(url as string, init);
      saved = true;
      throw Error("The queue save reply was lost.");
    }
    if (String(url).endsWith("/api/bridge/skills") && saved && lost++ < 3) {
      throw Error("read unavailable");
    }
    return original(url as string, init);
  };
  const run = createTrainingRun({ reconcileDelayMs: 1 });
  await run.start(f.run);
  await finish(f.reports);
  assert.ok(lost >= 3);
  assert.equal(f.reports[0].phase, "Training queued");
  assert.equal(f.calls.filter((x) => x === "SaveNewQueue").length, 1);
});

test("a definite hosted queue refusal retains the native reason and performs no readback", async () => {
  const f = fixture();
  const original = f.run.fetch;
  const refusal = "QueueCannotPlaceSkillBeforeRequirements";
  let submissions = 0;
  let readsAfterSave = 0;
  (f.run as any).fetch = async (url: string, init: RequestInit) => {
    const method = init?.body && JSON.parse(String(init.body)).method;
    if (method === "SaveNewQueue") {
      submissions++;
      return Response.json({ ok: false, error: "CALL_REFUSED", message: refusal }, { status: 409 });
    }
    if (submissions && url.endsWith("/api/bridge/skills")) readsAfterSave++;
    return original(url, init);
  };
  await createTrainingRun({ reconcileDelayMs: 1 }).start(f.run);
  await finish(f.reports);
  assert.equal(submissions, 1);
  assert.equal(readsAfterSave, 0);
  assert.equal(f.reports[0].status, "error");
  assert.match(f.reports[0].why, new RegExp(refusal));
  assert.doesNotMatch(f.reports[0].why, /not verified/);
});
test("inspection reads the current corporation row and fitting and quotes missing books without writes", async (t) => {
  const reports: any[] = [],
    writes: string[] = [],
    reads: string[] = [],
    bridgeMethods: string[] = [];
  let libraryReads = 0;
  const sheet = {
    characterID: 7,
    skills: Array.from({ length: 420 }, (_, i) => ({
      typeID: 100000 + i,
      level: i % 6,
      skillPoints: 123456 + i,
    })),
    queue: {
      active: true,
      maxEntries: 150,
      endTimeMs: 1791551799996,
      entries: Array.from({ length: 150 }, (_, i) => ({
        typeID: 100000 + i,
        toLevel: 5,
        startTimeMs: 1791550000000 + i * 1000,
        endTimeMs: 1791550001000 + i * 1000,
      })),
    },
  };
  const planID = "AAAAAAAAAAAAAAAAAAAAAQ==";
  const largePlan = {
    name: "Large corporation plan",
    goals: Array.from({ length: 128 }, (_, i) => ({ typeID: 100000 + i, level: 5 })),
  };
  assert.ok(Buffer.byteLength(JSON.stringify(sheet)) > 16 * 1024);
  const fit = {
    type: "dict",
    entries: [
      [
        5,
        {
          type: "object",
          args: {
            type: "dict",
            entries: Object.entries({
              fittingID: 5,
              ownerID: 98,
              shipTypeID: 100,
              name: "Miner",
              fitData: { type: "list", items: [[20, 27, 1]] },
            }),
          },
        },
      ],
    ],
  };
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url)),
      body = init?.body ? JSON.parse(String(init.body)) : null;
    const ok = (data: any) => Response.json({ ok: true, ...data });
    reads.push(u.pathname + u.search);
    if (u.pathname === "/api/bridge/call") {
      bridgeMethods.push(body.method);
      if (body.confirm) writes.push(body.method);
      if (body.method === "GetCorporation")
        return ok({
          result: {
            type: "objectex2",
            header: [
              [{ type: "token", value: "carbon.common.script.sys.row.Row" }],
              [["corporationID"], [98]],
            ],
          },
        });
      if (body.method === "GetFittings") {
        libraryReads++;
        return ok({
          result: {
            ...fit,
            entries: [...fit.entries, ...Array.from({ length: 21 }, (_, i) => [6 + i, null])],
          },
        });
      }
      if (body.method === "GetMember")
        return ok({
          result: { type: "packedrow", fields: { characterID: 7, corporationID: 98, roles: 1 } },
        });
      if (body.method === "GetCashBalance") return ok({ result: body.args[0] === 1 ? 200 : 30 });
      if (body.method === "GetAttributes")
        return ok({ result: { type: "dict", entries: [[165, 24], [166, 20]] } });
      if (body.method === "GetCloneGrade") return ok({ result: 1 });
    }
    if (u.pathname === "/api/bridge/skills") return ok({ skills: sheet });
    if (u.pathname === "/api/public-gateway/request") {
      assert.deepEqual(body, {
        request: "eve_public.corporation.skill.plan.GetRequest",
        payload: { skill_plan: { uuid: planID } },
      });
      return ok({
        statusCode: 200,
        payload: { skill_plan: {
          name: largePlan.name,
          skill_requirements: largePlan.goals.map(goal => ({
            skill_type: { sequential: String(goal.typeID) }, level: goal.level,
          })),
        } },
      });
    }
    if (u.pathname === "/api/client-data/type-prices")
      return u.searchParams.get("typeIDs") === "10"
        ? ok({ available: true, basePrice: { 10: 100 }, published: { 10: true } })
        : ok({ available: true, categoryID: { 100: 6, 20: 7 }, published: { 100: true } });
    if (u.pathname === "/api/client-data/required-skills")
      return ok({ available: true, required: { 100: { 10: 1 }, 20: {}, 10: {} } });
    if (u.pathname === "/api/types/type-lists") return ok({ lists: { 10: [93] } });
    if (u.pathname === "/api/names")
      return ok({
        names: Object.fromEntries(
          body.items.map(({ id }: { id: number }) => [
            `type:${id}`, id === 10 ? "Mining skill" : `Test skill ${id}`,
          ]),
        ),
      });
    if (u.pathname === "/api/types/dogma")
      return ok({ attributes: { 10: { 275: 1, 180: 165, 181: 166 } } });
    throw Error(`Unexpected ${u.pathname}`);
  };
  const run = {
    botID: "inspection",
    characterID: 7,
    held: { characterID: 7 },
    resumed: false,
    setup: {},
    baseUrl: "http://local",
    fetch: fetcher,
    report: (x: unknown) => reports.push(x),
  } as unknown as PluginRunContext;
  await trainingInspectRun.start(run);
  await finish(reports);
  assert.equal(reports[0].phase, "Training inspected", reports[0].why);
  assert.deepEqual(reports[0].readout.choices, []);
  const baseReadout = reports[0].readout;
  assert.equal(libraryReads, 0);
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([100, [[20, 27, 1]]]))
    .digest("hex");
  reads.length = 0;
  bridgeMethods.length = 0;
  installTrainingAdapter({
    authenticatedJson: async (route, _options, body) =>
      (await fetcher(`http://local${route}`, { body: JSON.stringify(body) })).json(),
    runHosted: async (characterID, kind, setup) => {
      assert.equal(characterID, run.characterID);
      assert.equal(kind, "training-inspect");
      const checked = await trainingInspectRun.check(setup);
      assert.equal(checked.ok, true);
      if (!checked.ok) throw Error("Exact inspection refused.");
      reports.length = 0;
      await trainingInspectRun.start({ ...run, setup: checked.setup });
      await finish(reports);
      return { botID: run.botID, ...reports[0] };
    },
  });
  const { outcome } = await runTrainingGoal(
    {
      characterID: 7,
      goalTypeID: 100,
      goalFitting: { corporationID: 98, fittingID: 5, fingerprint },
      mode: "PREVIEW",
      planDepth: "FAST",
      fundingPolicy: "CORPORATION_WALLET_ONLY",
    },
    {},
  );
  assert.equal(outcome.totalISK, "130");
  assert.equal(outcome.requirements[0]?.name, "Mining skill");
  assert.equal(outcome.queue?.entries[0]?.name, "Test skill 100000");
  assert.equal(outcome.requirements[0]?.bookCostISK, 130);
  assert.deepEqual(outcome.fundingEstimate, {
    personalISK: 0,
    corporateISK: 130,
    shortfallISK: 0,
    reason: null,
  });
  assert.equal(reports[0].phase, "Training inspected", reports[0].why);
  assert.equal(reports[0].readout.choices.length, 1);
  assert.ok(Buffer.byteLength(JSON.stringify(reports[0].readout)) <= 16 * 1024);
  const expanded = expandTrainingInspection(reports[0].readout);
  assert.deepEqual(expanded.skills, sheet.skills);
  assert.deepEqual(expanded.queue.entries, sheet.queue.entries);
  assert.equal(reports[0].readout.choices[0].estimatedCostISK, 130);
  assert.equal(reports[0].readout.choices[0].name, "Miner");
  assert.deepEqual(reports[0].readout.choices[0].prerequisites, [{ typeID: 10, toLevel: 1 }]);
  assert.deepEqual(writes, []);
  assert.equal(libraryReads, 1);
  assert.deepEqual(
    {
      total: reads.length,
      bridge: bridgeMethods.length,
      corporation: bridgeMethods.filter((method) => method === "GetCorporation").length,
      bookPrices: reads.filter((route) => route === "/api/client-data/type-prices?typeIDs=10").length,
      bookAvailability: reads.filter((route) => route.startsWith("/api/types/type-lists?")).length,
    },
    { total: 15, bridge: 8, corporation: 2, bookPrices: 1, bookAvailability: 1 },
  );
  await t.test("a 128-goal plan that exceeds the hosted byte limit reports the corporation plan error", async (t) => {
    const sheetBytes = Buffer.byteLength(JSON.stringify(baseReadout));
    const planBytes = Buffer.byteLength(JSON.stringify({ ...baseReadout, corporationPlan: largePlan }));
    assert.ok(sheetBytes < 16 * 1024 && planBytes > 16 * 1024);
    t.diagnostic(`Hosted sheet ${sheetBytes} bytes, with corporation plan ${planBytes} bytes`);
    reports.length = 0;
    await trainingInspectRun.start({ ...run, setup: { corporationPlans: true, planID } });
    await finish(reports);
    assert.equal(reports[0].phase, "Inspection failed");
    assert.equal(reports[0].why, "The native skill sheet and corporation skill plan exceed the 16 KiB hosted inspection limit.");
    assert.deepEqual(writes, []);
  });
});

test("native corporation records reject unknown classes, missing cells and duplicate fields", () => {
  const row = { type: "token", value: "carbon.common.script.sys.row.Row" };
  for (const header of [
    [[{ ...row, value: "util.KeyVal" }], [["corporationID"], [98]]],
    [[row], [["corporationID", "ceoID"], [98]]],
    [
      [row],
      [
        ["corporationID", "corporationID"],
        [98, 99],
      ],
    ],
  ]) {
    assert.throws(() => fields({ type: "objectex2", header }), /Native identity is unreadable/);
  }
});

test("the hosted skills panel reads the held native queue without funding or fitting RPCs", async () => {
  const reports: any[] = [],
    setup = { skillSheetOnly: true };
  const checked = await trainingInspectRun.check(setup);
  assert.equal(checked.ok, true);
  const run = {
    botID: "skills",
    characterID: 7,
    held: { characterID: 7 },
    setup,
    baseUrl: "http://local",
    fetch: async (url: string) => {
      assert.equal(new URL(url).pathname, "/api/bridge/skills");
      return Response.json({
        skills: {
          characterID: 7,
          skills: [{ typeID: 10, level: 1 }],
          queue: { active: false, entries: [], maxEntries: 50 },
        },
      });
    },
    report: (r: any) => reports.push(r),
  } as unknown as PluginRunContext;
  await trainingInspectRun.start(run);
  await finish(reports);
  assert.equal(reports[0].phase, "Training skills read");
  assert.deepEqual(reports[0].readout.trained, [[10, 1]]);
});

test("independent Review reads the held queue, corporation and only the wallet needed for purchase", async () => {
  for (const skillReview of ["queue", "purchase"]) {
    const f = fixture(),
      setup = { skillSheetOnly: true, skillReview };
    assert.equal((await trainingInspectRun.check(setup)).ok, true);
    await trainingInspectRun.start({ ...f.run, setup });
    await finish(f.reports);
    assert.equal(f.reports[0].phase, "Training skills read");
    assert.equal(f.reports[0].readout.corporationID, 98);
    assert.equal(f.reports[0].readout.balanceISK, skillReview === "purchase" ? 200 : undefined);
    assert.deepEqual(
      f.calls,
      skillReview === "purchase"
        ? ["readSkills", "GetCorporation", "GetCashBalance"]
        : ["readSkills", "GetCorporation"],
    );
  }
});

function independentBookPrice(fetcher: typeof fetch, price = 100): typeof fetch {
  return (input, init) => {
    const url = new URL(String(input));
    return url.pathname.endsWith("/type-prices") && url.searchParams.get("typeIDs") === "10"
      ? Promise.resolve(
          Response.json({
            ok: true,
            available: true,
            categoryID: { 10: 16 },
            basePrice: { 10: price },
            published: { 10: true },
          }),
        )
      : fetcher(input, init);
  };
}

test("manual Confirm verifies purchase and appends the reviewed levels in one held session in all funding modes", async () => {
  const targets = [{ typeID: 10, toLevel: 1 }, { typeID: 10, toLevel: 2 }];
  const initial = {
    skills: [{ typeID: 20, level: 0 }],
    queue: { active: false, maxEntries: 50, entries: [{ typeID: 20, toLevel: 1 }] },
  };
  for (const [fundingPolicy, corporateISK, remainingPersonal] of [
    ["CHARACTER_WALLET_ONLY", 0, 70],
    ["CHARACTER_PLUS_CORPORATION_SHORTFALL", 100, 0],
    ["CORPORATION_WALLET_ONLY", 130, 200],
  ] as const) {
    const f = fixture(false, corporateISK === 100, undefined, initial);
    const setup = {
      goalTypeID: 10,
      maxSpendISK: 130,
      skillLevel: 2,
      skillAction: "purchase-and-queue",
      skillReviewKey: skillReviewKey(98, targets, initial, 13000, targets),
      reviewedCorporateCents: corporateISK * 100,
      corporationID: 98,
      fundingPolicy,
    } as const;
    const worker = f.worker();
    assert.equal((await worker.check(setup)).ok, true);
    await worker.start({ ...f.run, setup, fetch: independentBookPrice(f.run.fetch) });
    await finish(f.reports);
    assert.equal(f.reports[0].phase, "Training queued", f.reports[0].why);
    assert.equal(f.reports[0].readout.totalCents, 13000);
    const observed = trainingSheetFromProof(f.reports[0].readout, 7);
    assert.deepEqual(observed?.skills, [...initial.skills, { typeID: 10, level: 0 }]);
    assert.equal(observed?.queue.active, false);
    assert.deepEqual(
      observed?.queue.entries.map((entry) => [entry.typeID, entry.toLevel]),
      [[20, 1], [10, 1], [10, 2]],
    );
    assert.deepEqual(
      f.calls.filter((call) => ["GiveCashFromCorpAccount", "PurchaseSkills", "SaveNewQueue"].includes(call)),
      [...(corporateISK ? ["GiveCashFromCorpAccount"] : []), "PurchaseSkills", "SaveNewQueue"],
    );
    assert.deepEqual(f.balances(), { personal: remainingPersonal, corporate: 1000 - corporateISK });
  }
});

test("manual Confirm refuses a changed funding split or a full queue before any payment", async () => {
  const targets = [{ typeID: 10, toLevel: 1 }];
  for (const full of [false, true]) {
    const initial = {
      skills: [{ typeID: 20, level: 0 }],
      queue: { active: false, maxEntries: full ? 1 : 50, entries: [{ typeID: 20, toLevel: 1 }] },
    };
    const f = fixture(false, true, undefined, initial);
    const setup = {
      goalTypeID: 10,
      maxSpendISK: 130,
      skillLevel: 1,
      skillAction: "purchase-and-queue",
      skillReviewKey: skillReviewKey(98, targets, initial, 13000, targets),
      reviewedCorporateCents: 9000,
      fundingPolicy: "CHARACTER_PLUS_CORPORATION_SHORTFALL",
      corporationID: 98,
    } as const;
    await f.worker().start({ ...f.run, setup, fetch: independentBookPrice(f.run.fetch) });
    await finish(f.reports);
    assert.equal(f.reports[0].status, "error");
    assert.match(f.reports[0].why, full ? /insufficient capacity/ : /funding amounts changed/);
    assert.equal(
      f.calls.some((call) => ["GiveCashFromCorpAccount", "PurchaseSkills", "SaveNewQueue"].includes(call)),
      false,
    );
  }
});

test("manual Confirm queues a known skill without reading or charging a wallet", async () => {
  const initial = {
    skills: [{ typeID: 10, level: 1 }],
    queue: { active: false, maxEntries: 50, entries: [] },
  };
  const f = fixture(false, false, undefined, initial);
  const additions = [{ typeID: 10, toLevel: 2 }];
  const setup = {
    goalTypeID: 10,
    maxSpendISK: 0,
    skillLevel: 2,
    skillAction: "purchase-and-queue",
    skillReviewKey: skillReviewKey(
      98, [{ typeID: 10, toLevel: 1 }, ...additions], initial, 0, additions,
    ),
    reviewedCorporateCents: 0,
  };
  await f.worker().start({ ...f.run, setup, fetch: independentBookPrice(f.run.fetch) });
  await finish(f.reports);
  const observed = trainingSheetFromProof(f.reports[0].readout, 7);
  assert.equal(f.reports[0].phase, "Training queued", f.reports[0].why);
  assert.deepEqual(
    observed?.queue.entries.map((entry) => [entry.typeID, entry.toLevel]),
    [[10, 2]],
  );
  assert.equal(observed?.queue.active, true);
  assert.equal(f.calls.includes("PurchaseSkills"), false);
  assert.equal(f.calls.includes("GetCashBalance"), false);
  assert.equal(f.calls.includes("GiveCashFromCorpAccount"), false);
});

for (const [scenario, rows, expected] of [
  ["the first goal changes", [[20, 1], [10, 1]], "The corporation skill plan changed; review again."],
  ["a later goal changes", [[10, 1], [20, 2]], "The skill sheet, queue or quote changed; review again."],
  ["the native queue changes after review", [[10, 1], [20, 1]], "The skill sheet, queue or quote changed; review again."],
] as const) {
test(`corporation plan Confirm refuses when ${scenario} before funding, purchases or queue mutations`, async () => {
  const sheet: Pick<TrainingSheet, "skills" | "queue"> = {
    skills: [{ typeID: 20, level: 0 }], queue: { entries: [], active: false, maxEntries: 50 },
  };
  const currentSheet = scenario === "the native queue changes after review"
    ? { ...sheet, queue: { ...sheet.queue, entries: [{ typeID: 20, toLevel: 1 }] } }
    : sheet;
  const f = fixture(false, true, undefined, currentSheet);
  const id = "AAAAAAAAAAAAAAAAAAAAAQ==";
  const targets = [{ typeID: 10, toLevel: 1 }, { typeID: 20, toLevel: 1 }];
  const run: PluginRunContext = {
    ...f.run,
    setup: {
      goalTypeID: 10, skillLevel: 1, skillAction: "purchase-and-queue", maxSpendISK: 130,
      corporationID: 98, corporationPlanID: id, corporateFunding: true, reviewedCorporateCents: 10000,
      skillReviewKey: skillReviewKey(98, targets, sheet, 13000, targets),
    },
    fetch: async (input, init) => {
      const path = new URL(String(input)).pathname;
      if (path === "/api/public-gateway/request") {
        assert.deepEqual(JSON.parse(String(init?.body)), {
          request: "eve_public.corporation.skill.plan.GetRequest", payload: { skill_plan: { uuid: id } },
        });
        return Response.json({ statusCode: 200, payload: { skill_plan: { name: "Corporate plan",
          skill_requirements: rows.map(([typeID, level]) => ({ skill_type: { sequential: String(typeID) }, level })),
        } } });
      }
      if (path === "/api/client-data/required-skills")
        return Response.json({ available: true, required: { 10: {}, 20: {} } });
      if (path === "/api/client-data/type-prices")
        return Response.json({ available: true, categoryID: { 10: 16, 20: 16 },
          basePrice: { 10: 100 }, published: { 10: true, 20: true } });
      return f.run.fetch(input, init);
    },
  };
  const worker = f.worker();
  assert.equal((await worker.check(run.setup)).ok, true);
  await worker.start(run);
  await finish(f.reports);
  assert.equal(f.reports[0].status, "error");
  assert.equal(f.reports[0].why, expected);
  assert.ok(!f.calls.some(name => ["GiveCashFromCorpAccount", "PurchaseSkills", "SaveNewQueue"].includes(name)));
});
}

test("corporation plan keeps its order through natural queue progress before Confirm, before Save and after Save", async () => {
  const first = { typeID: 10, toLevel: 1 },
    second = { typeID: 30, toLevel: 1 },
    third = { typeID: 30, toLevel: 2 };
  const additions = [
    { typeID: 20, toLevel: 1 }, { typeID: 10, toLevel: 2 }, { typeID: 10, toLevel: 3 },
  ];
  const state = (levels: number[], entries: TrainingSheet["queue"]["entries"]) => ({
    skills: [10, 20, 30].map((typeID, i) => ({ typeID, level: levels[i]! })),
    queue: { active: true, maxEntries: 50, entries },
  });
  const review = state([0, 0, 0], [first, second, third]);
  const reads = [
    state([1, 0, 0], [second, third]),
    state([1, 0, 1], [third]),
    state([1, 0, 2], additions),
  ];
  const f = fixture();
  const submissions: any[] = [];
  const id = "AAAAAAAAAAAAAAAAAAAAAQ==";
  await f.worker().start({
    ...f.run,
    setup: {
      goalTypeID: 10, skillLevel: 1, skillAction: "purchase-and-queue", maxSpendISK: 0,
      corporationID: 98, corporationPlanID: id, reviewedCorporateCents: 0,
      skillReviewKey: skillReviewKey(98, [first, ...additions], review, 0, additions),
    },
    fetch: async (input, init) => {
      const { pathname } = new URL(String(input));
      if (pathname === "/api/bridge/skills") {
        const fresh = reads.shift();
        assert.ok(fresh, "one successful final readback is sufficient");
        return Response.json({ skills: { characterID: 7, ...fresh } });
      }
      if (pathname === "/api/public-gateway/request")
        return Response.json({ statusCode: 200, payload: { skill_plan: { name: "Ordered plan",
          skill_requirements: [[10, 1], [20, 1], [10, 3]].map(([typeID, level]) => ({
            skill_type: { sequential: String(typeID) }, level,
          })),
        } } });
      if (pathname === "/api/client-data/type-prices")
        return Response.json({ available: true, categoryID: { 10: 16, 20: 16 }, published: { 10: true, 20: true } });
      if (pathname === "/api/client-data/required-skills")
        return Response.json({ available: true, required: { 10: {}, 20: {} } });
      const call = init?.body && JSON.parse(String(init.body));
      if (call?.method === "SaveNewQueue") {
        submissions.push(call);
        return Response.json({ result: null });
      }
      return f.run.fetch(input, init);
    },
  });
  await finish(f.reports);
  assert.equal(f.reports[0].phase, "Training queued", f.reports[0].why);
  const verified = trainingSheetFromProof(f.reports[0].readout, 7)?.queue.entries;
  assert.deepEqual(verified?.map(({ typeID, toLevel }) => ({ typeID, toLevel })), additions);
  assert.equal(submissions.length, 1);
  assert.deepEqual(submissions[0].args[0].entries, [[0, [30, 2]], [1, [20, 1]], [2, [10, 2]], [3, [10, 3]]]);
  assert.deepEqual(submissions[0].kwargs, { activate: true });
  assert.deepEqual(reads, []);
  assert.deepEqual(f.calls, ["GetCorporation"]);
});

test("the held Apply compares the reviewed skill plan and returns the purchased sheet and verified queue", async () => {
  const f = fixture(),
    worker = createTrainingRun({ reconcileDelayMs: 1 }),
    fetch = independentBookPrice(f.run.fetch);
  const target = [{ typeID: 10, toLevel: 1 }],
    queue = { active: false, maxEntries: 50, entries: [] };
  const start = { ...f.run, fetch };
  const reviewed = skillReviewKey(98, target, { skills: [], queue }, 13000);
  await worker.start({
    ...start,
    setup: {
      goalTypeID: 10,
      maxSpendISK: 130,
      skillLevel: 1,
      skillAction: "purchase-only",
      skillReviewKey: reviewed,
    },
  });
  await finish(f.reports);
  assert.equal(f.reports[0].phase, "Skillbooks verified");
  const purchased = trainingSheetFromProof(f.reports[0].readout, 7);
  assert.deepEqual(purchased?.skills, [{ typeID: 10, level: 0 }]);
  assert.equal(f.calls.filter((call) => call === "readSkills").length, 2);
  assert.equal(f.calls.filter((call) => call === "PurchaseSkills").length, 1);
  assert.equal(f.calls.includes("SaveNewQueue"), false);

  f.calls.length = 0;
  f.reports.length = 0;
  const queueReview = skillReviewKey(98, target, purchased!, 0);
  await worker.start({
    ...start,
    setup: {
      goalTypeID: 10,
      maxSpendISK: 0,
      skillLevel: 1,
      skillAction: "queue-only",
      skillReviewKey: queueReview,
    },
  });
  await finish(f.reports);
  assert.equal(f.reports[0].phase, "Training queued");
  assert.deepEqual(
    f.reports[0].readout.queue.entries.map((e: any) => [e.typeID, e.toLevel]),
    [[10, 1]],
  );
  assert.equal(f.calls.filter((call) => call === "readSkills").length, 3);
  assert.equal(f.calls.filter((call) => call === "SaveNewQueue").length, 1);
  assert.equal(f.calls.includes("PurchaseSkills"), false);
});

test("a changed queue, quote or addition order blocks manual Confirm before any write", async () => {
  const targets = [{ typeID: 10, toLevel: 1 }, { typeID: 10, toLevel: 2 }];
  for (const [entries, price, reordered] of [
    [[{ typeID: 11, toLevel: 1 }], 100, false],
    [[], 90, false],
    [[], 100, true],
  ] as const) {
    const f = fixture();
    const skillKey = skillReviewKey(
      98,
      targets,
      { skills: [], queue: { active: false, maxEntries: 50, entries } },
      13000,
      reordered ? [...targets].reverse() : targets,
    );
    const setup = {
      goalTypeID: 10,
      maxSpendISK: 130,
      skillLevel: 2,
      skillAction: "purchase-and-queue",
      skillReviewKey: skillKey,
      reviewedCorporateCents: 0,
    };
    await createTrainingRun({ reconcileDelayMs: 1 }).start({
      ...f.run,
      setup,
      fetch: independentBookPrice(f.run.fetch, price),
    });
    await finish(f.reports);
    assert.equal(f.reports[0].status, "error");
    assert.match(f.reports[0].why, /changed; review again/);
    assert.equal(
      f.calls.some((method) =>
        ["PurchaseSkills", "SaveNewQueue", "GiveCashFromCorpAccount"].includes(method),
      ),
      false,
    );
  }
});

test("a proven pre-dispatch refusal is reported directly", async () => {
  const f = fixture(),
    original = f.run.fetch;
  (f.run as any).fetch = async (url: unknown, init: any) =>
    init?.body && JSON.parse(init.body).method === "PurchaseSkills"
      ? Response.json(
          { ok: false, error: "INVALID_REQUEST", message: "Invalid purchase arguments" },
          { status: 400 },
        )
      : original(url as string, init);
  await createTrainingRun({ reconcileDelayMs: 1 }).start(f.run);
  await finish(f.reports);
  assert.equal(f.reports[0].why, "Invalid purchase arguments");
});

test("independent skill purchase never queues and queue-only never purchases", async () => {
  const f = fixture(),
    orig = f.run.fetch;
  (f.run as any).setup = {
    goalTypeID: 10,
    maxSpendISK: 150,
    skillLevel: 1,
    skillAction: "purchase-only",
  };
  (f.run as any).fetch = async (url: any, init: any) => {
    const u = new URL(String(url));
    if (u.pathname === "/api/client-data/type-prices" && u.searchParams.get("typeIDs") === "10")
      return Response.json({
        ok: true,
        available: true,
        categoryID: { 10: 16 },
        basePrice: { 10: 100 },
        published: { 10: true },
      });
    return orig(url, init);
  };
  const run = createTrainingRun({ reconcileDelayMs: 1 });
  await run.start(f.run);
  await finish(f.reports);
  assert.equal(f.reports[0].phase, "Skillbooks verified");
  assert.equal(f.calls.filter((x) => x === "PurchaseSkills").length, 1);
  assert.equal(f.calls.includes("SaveNewQueue"), false);
  f.reports.length = 0;
  (f.run as any).setup = {
    goalTypeID: 10,
    maxSpendISK: 0,
    skillLevel: 1,
    skillAction: "queue-only",
  };
  await run.start(f.run);
  await finish(f.reports);
  assert.equal(f.reports[0].phase, "Training queued");
  assert.equal(f.calls.filter((x) => x === "PurchaseSkills").length, 1);
  assert.equal(f.calls.filter((x) => x === "SaveNewQueue").length, 1);
});

test("manual Confirm with an unverified purchase never sends another purchase or writes the queue", async () => {
  const f = fixture(true),
    orig = f.run.fetch;
  const targets = [{ typeID: 10, toLevel: 1 }];
  (f.run as any).setup = {
    goalTypeID: 10,
    maxSpendISK: 150,
    skillLevel: 1,
    skillAction: "purchase-and-queue",
    skillReviewKey: skillReviewKey(
      98,
      targets,
      { skills: [], queue: { active: false, maxEntries: 50, entries: [] } },
      13000,
      targets,
    ),
    reviewedCorporateCents: 0,
  };
  (f.run as any).fetch = async (url: any, init: any) => {
    const u = new URL(String(url));
    if (u.pathname === "/api/client-data/type-prices" && u.searchParams.get("typeIDs") === "10")
      return Response.json({
        ok: true,
        available: true,
        categoryID: { 10: 16 },
        basePrice: { 10: 100 },
        published: { 10: true },
      });
    return orig(url, init);
  };
  const run = createTrainingRun({ reconcileDelayMs: 1 });
  await run.start(f.run);
  await finish(f.reports);
  assert.match(f.reports[0].why, /not visible/);
  assert.equal(f.calls.filter((x) => x === "PurchaseSkills").length, 1);
  assert.equal(f.calls.includes("SaveNewQueue"), false);
});

test("FixtureMiner8 learns the selected skills with a foreign legacy Training record left intact", async () => {
  const directory = mkdtempSync(path.join(tmpdir(), "uoc-training-test-"));
  const file = path.join(directory, "training.sqlite");
  const { createDocumentStore } = createRequire(import.meta.url)("../documentStore.cjs");
  const archive = createDocumentStore(file);
  const oldDirectory = process.env.EVEJS_PLUGIN_DATA_DIR;
  process.env.EVEJS_PLUGIN_DATA_DIR = directory;
  try {
    const fixtureRun = fixture(),
      doc = archive.document("training:7");
    const prior = {
      version: 1,
      characterID: 71,
      phase: "PURCHASE_PENDING",
      setup: { goalTypeID: 200, maxSpendISK: 50 },
      ownerScope: { worldID: "old-world", owner: "another-account", characterID: 71 },
      missing: [20],
    };
    doc.write(prior);
    await trainingRun.start(fixtureRun.run);
    await finish(fixtureRun.reports);
    assert.equal(fixtureRun.reports[0].phase, "Training queued");
    assert.deepEqual(
      fixtureRun.reports[0].readout.queue.entries.map((e: any) => [e.typeID, e.toLevel]),
      [[10, 1]],
    );
    assert.equal(fixtureRun.calls.filter((call) => call === "PurchaseSkills").length, 1);
    assert.equal(fixtureRun.calls.filter((call) => call === "SaveNewQueue").length, 1);
    assert.deepEqual(doc.read(), prior);
  } finally {
    if (oldDirectory === undefined) delete process.env.EVEJS_PLUGIN_DATA_DIR;
    else process.env.EVEJS_PLUGIN_DATA_DIR = oldDirectory;
    archive.close();
    unlinkSync(file);
    rmdirSync(directory);
  }
});
