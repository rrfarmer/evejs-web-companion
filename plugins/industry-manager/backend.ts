// The Industry Manager's backend, run by the BFF in a process of its own
// (src/pluginHost.js): the saved plans, in the plugin's own database.
//
// Its routes are /api/plugins/industry-manager/..., the same shapes the BFF
// answered at /api/industry/plans before the Industry Manager was a plugin. The
// static-data routes it reads (/api/industry/blueprints, recipe-closure,
// invention-terms) stay the BFF's.

import { createRequire } from "node:module";
import { pluginDataDir, startBackend, type BackendResponse, type BackendRoute } from "../../web/src/plugin-api/backend.ts";
import manifest from "./plugin.ts";

const require = createRequire(import.meta.url);
const { lazyIndustryDb } = require("./backend/industryDb.cjs");
const { createIndustryPlanStore } = require("./backend/industryPlanStore.cjs");

interface Store {
  list(): unknown[];
  create(fields: unknown): unknown;
  update(planID: string, fields: unknown, baseRev: number): unknown;
  remove(planID: string): boolean;
}

interface DbHandle {
  get(): { prepare(sql: string): { run(...values: unknown[]): unknown; all(): unknown[] }; transaction(fn: () => void): () => void; exec(sql: string): void };
  close(): void;
}

// A store refusal's code, as the status the BFF used to answer it with.
const STATUS: Readonly<Record<string, number>> = {
  INDUSTRY_PLAN_INVALID: 400,
  INDUSTRY_PLAN_LIMIT_REACHED: 409,
  INDUSTRY_PLAN_REV_CONFLICT: 409,
  INDUSTRY_PLAN_NOT_FOUND: 404,
};

function answer(work: () => BackendResponse): BackendResponse {
  try {
    return work();
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    const status = typeof code === "string" ? STATUS[code] : undefined;
    if (status === undefined) throw error;
    return { status, body: { ok: false, error: code, message: (error as Error).message } };
  }
}

function fieldsAndRev(body: unknown): { fields: Record<string, unknown>; baseRev: number } {
  const { baseRev, ...fields } = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  return { fields, baseRev: Number(baseRev) };
}

/** The backend's routes over a database handle; tests hand in one in memory. */
export function industryRoutes(db: DbHandle): Record<string, BackendRoute> {
  const store = createIndustryPlanStore({ db }) as Store;
  return {
    "GET /plans": () => answer(() => ({ body: { ok: true, plans: store.list() } })),
    "POST /plans": (request) => answer(() => ({ body: { ok: true, plan: store.create(request.body ?? {}) } })),
    "POST /plans/:planID": (request) => answer(() => {
      const { fields, baseRev } = fieldsAndRev(request.body);
      return { body: { ok: true, plan: store.update(request.params.planID!, fields, baseRev) } };
    }),
    "POST /plans/:planID/delete": (request) => answer(() => ({ body: { ok: true, removed: store.remove(request.params.planID!) } })),
  };
}

const PLAN_COLUMNS = ["id", "product_type_id", "runs", "choices", "note", "status", "rev", "created_at", "updated_at"];

/**
 * Take over the plans the companion's database kept before the Industry Manager
 * was a plugin, row for row, once. The database records that it did, in the same
 * transaction, so a second handover changes nothing: a plan edited here stays as
 * it is, and one deleted here stays gone, whatever became of the BFF's marker file.
 */
export function adoptRows(db: DbHandle, records: unknown): void {
  const { plans = [] } = (records && typeof records === "object" ? records : {}) as {
    plans?: Record<string, unknown>[];
  };
  const conn = db.get();
  conn.transaction(() => {
    if (conn.prepare("SELECT id FROM industry_handover").all().length > 0) return;
    conn.prepare("INSERT INTO industry_handover (id, taken_at) VALUES (1, ?)").run(new Date().toISOString());
    const statement = conn.prepare(
      `INSERT OR IGNORE INTO industry_plans (${PLAN_COLUMNS.join(", ")}) VALUES (${PLAN_COLUMNS.map(() => "?").join(", ")})`,
    );
    for (const row of plans) statement.run(...PLAN_COLUMNS.map((column) => row[column]));
  })();
}

// Started by the BFF's plugin host only; a test imports the functions above.
if (typeof process.send === "function") {
  const db = lazyIndustryDb({ dataDir: pluginDataDir() }) as DbHandle;
  startBackend({
    manifest,
    routes: industryRoutes(db),
    adopt: (records) => adoptRows(db, records),
    // Everything it keeps is the database in its data directory, which the BFF
    // deletes after this: close it, so nothing is writing when it goes.
    cleanup: () => db.close(),
  });
}
