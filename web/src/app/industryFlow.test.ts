// The R15 Industry controller against a faked BFF: loadIndustry decodes the
// five reads into the store, asks for the NAMES of everything it will render,
// and follows up with the STATIC recipes for the blueprint types it saw.
//
// The properties that matter here are the ones that keep the panel honest when
// something goes wrong: an independent read failing must not blank the rest, a
// failed recipe fetch must not blank the panel at all (it is static data), and
// a lost session must unwind to character select.

import test from "node:test";
import assert from "node:assert/strict";

import { createAppFlow } from "./flow.ts";
import { createClientStore } from "../store/clientStore.ts";

const STATION_ID = 60003760;
const SOLAR_SYSTEM_ID = 30000142;
const BLUEPRINT_TYPE_ID = 681;
const BLUEPRINT_ITEM_ID = 7_100_000_001;
const PRODUCT_TYPE_ID = 165;
const JOB_ID = 4_200_001;
// The job's own solar system: its facility's, and not where the pilot is.
const JOB_SOLAR_SYSTEM_ID = 30000144;

function keyVal(fields: Record<string, unknown>): unknown {
  return {
    type: "object",
    name: "util.KeyVal",
    args: { type: "dict", entries: Object.entries(fields) },
  };
}

function list(items: readonly unknown[]): unknown {
  return { type: "list", items };
}

function dict(entries: readonly (readonly [unknown, unknown])[]): unknown {
  return { type: "dict", entries };
}

function industryPanel(overrides: Record<string, unknown> = {}) {
  return {
    ok: true,
    ownerID: 7,
    stationID: STATION_ID,
    solarSystemID: SOLAR_SYSTEM_ID,
    blueprints: {
      // ⚠ A 2-TUPLE: [rows, facilityID -> count].
      result: [
        list([
          keyVal({
            typeID: BLUEPRINT_TYPE_ID,
            itemID: BLUEPRINT_ITEM_ID,
            timeEfficiency: 20,
            materialEfficiency: 10,
            runs: 40,
            locationID: STATION_ID,
            facilityID: null,
            ownerID: 7,
            jobID: null,
            original: false,
          }),
        ]),
        dict([[STATION_ID, 1]]),
      ],
      error: null,
    },
    jobs: {
      result: list([
        keyVal({
          activityID: 1,
          jobID: 4_200_001,
          blueprintID: BLUEPRINT_ITEM_ID,
          blueprintTypeID: BLUEPRINT_TYPE_ID,
          facilityID: STATION_ID,
          solarSystemID: JOB_SOLAR_SYSTEM_ID,
          status: 3,
          runs: 3,
          successfulRuns: 0,
          cost: 1250,
          timeInSeconds: 1800,
          productTypeID: PRODUCT_TYPE_ID,
          startDate: { type: "long", value: "133000000000000000" },
          endDate: { type: "long", value: "133000000018000000" },
        }),
      ]),
      error: null,
    },
    jobCounts: { result: dict([[1, 1]]), error: null },
    facilities: {
      result: list([
        keyVal({
          facilityID: STATION_ID,
          typeID: 52678,
          ownerID: 1000035,
          tax: 0.01,
          solarSystemID: SOLAR_SYSTEM_ID,
          online: true,
          activities: dict([
            [1, { type: "tuple", items: [] }],
            [5, { type: "tuple", items: [] }],
          ]),
        }),
      ]),
      error: null,
    },
    activityModifiers: { result: dict([[1, 1.0]]), error: null },
    ...overrides,
  };
}

const RAW_DEFINITIONS = {
  [String(BLUEPRINT_TYPE_ID)]: {
    blueprintTypeID: BLUEPRINT_TYPE_ID,
    blueprintName: "Clone Grade Beta Blueprint",
    productTypeID: PRODUCT_TYPE_ID,
    productName: "Clone Grade Beta",
    maxProductionLimit: 300,
    activities: {
      manufacturing: {
        materials: [{ typeID: 38, quantity: 86 }],
        products: [{ typeID: PRODUCT_TYPE_ID, quantity: 1 }],
        time: 600,
      },
      copying: { time: 480 },
    },
  },
};

interface Recorded {
  readonly path: string;
  readonly method: string;
  readonly body: Record<string, unknown>;
}

function makeFakeFetch(
  responder: (path: string, method: string, body: Record<string, unknown>) => {
    status: number;
    body: unknown;
  },
): { fetch: typeof fetch; requests: Recorded[] } {
  const requests: Recorded[] = [];
  const fakeFetch = (async (input: unknown, init?: { method?: string; body?: unknown }) => {
    const path = String(input);
    const method = (init && init.method) || "GET";
    const body = init && typeof init.body === "string" ? JSON.parse(init.body) : {};
    requests.push({ path, method, body });
    const outcome = responder(path, method, body);
    return {
      ok: outcome.status >= 200 && outcome.status < 300,
      status: outcome.status,
      async json() {
        return outcome.body;
      },
    };
  }) as unknown as typeof fetch;
  return { fetch: fakeFetch, requests };
}

function respondOk(
  extra: (path: string, method: string, body: Record<string, unknown>) => unknown = () => null,
) {
  return (path: string, method: string, body: Record<string, unknown>) => {
    const custom = extra(path, method, body);
    if (custom !== null && custom !== undefined) {
      return custom as { status: number; body: unknown };
    }
    if (path === "/api/bridge/industry") {
      return { status: 200, body: industryPanel() };
    }
    if (path === "/api/industry/blueprints") {
      return {
        status: 200,
        body: { ok: true, source: "static-data", definitions: RAW_DEFINITIONS },
      };
    }
    if (path === "/api/names") {
      return { status: 200, body: { ok: true, names: {} } };
    }
    return { status: 200, body: { ok: true } };
  };
}

/** The listed job as the server answers it after a delivery or a stop: its row, with the status it has now. */
function jobAnswered(status: number): unknown {
  return keyVal({ activityID: 1, jobID: JOB_ID, facilityID: STATION_ID, solarSystemID: JOB_SOLAR_SYSTEM_ID, status, runs: 3 });
}

/** The page's own call, answered: POST /api/bridge/call says the service and the method it was asked. */
function called(body: Record<string, unknown>, result: unknown): { status: number; body: unknown } {
  return { status: 200, body: { ok: true, service: body.service, method: body.method, result, notifications: [] } };
}

test("hypothetical manufacturing efficiency uses the job reckoner without monitoring or installing the job", async () => {
  const store = createClientStore();
  store.apply({
    type: "character/online",
    character: {
      characterID: 7,
      characterName: "Builder",
      stationID: STATION_ID,
      solarSystemID: SOLAR_SYSTEM_ID,
      structureID: null,
      corporationID: null,
    },
    station: null,
  });
  const { fetch, requests } = makeFakeFetch(respondOk((path, _method, body) => {
    if (path !== "/api/bridge/call") return null;
    if (body.method === "GetFacilities") return called(body, list([keyVal({ facilityID: STATION_ID })]));
    return called(body, null);
  }));
  const flow = createAppFlow(store, { fetch });
  const job = {
    blueprintItemID: BLUEPRINT_ITEM_ID,
    blueprintTypeID: BLUEPRINT_TYPE_ID,
    activity: "manufacturing" as const,
    facilityID: STATION_ID,
    runs: 1,
  };
  store.apply({ type: "dogma/loaded", allInfo: {
    character: { attributes: [{ attributeID: 219, value: 1 }] }, shipModifiedCharAttributes: null,
    ship: null, modules: [], charges: [],
  }, error: null } as never);
  assert.deepEqual(await flow.estimateIndustryJob({ ...job, materialEfficiency: 3, timeEfficiency: 6 }), {
    timeSeconds: 564,
    materials: { 38: 84 },
    timeSkills: [3380, 3388], requiredSkills: [], missingSkills: [],
    timeModifiers: [{ amount: 0.94, reference: 1 }, { amount: 1, reference: 6 }],
  });
  assert.deepEqual(await flow.estimateIndustryJob({ ...job, materialEfficiency: 10, timeEfficiency: 20 }), {
    timeSeconds: 480,
    materials: { 38: 78 },
    timeSkills: [3380, 3388], requiredSkills: [], missingSkills: [],
    timeModifiers: [{ amount: 0.8, reference: 1 }, { amount: 1, reference: 6 }],
  });
  assert.ok(requests.every(({ body }) => body.method !== "QueryAttributeValue"));
  assert.ok(requests.every(({ body }) => body.service !== "industryMonitor" && body.method !== "InstallJob"));
});

/** Let the microtask-batched name queue flush. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

// --- the read ---------------------------------------------------------------

test("loadIndustry decodes blueprints, jobs, slots and facilities into the store", async () => {
  const store = createClientStore();
  const { fetch } = makeFakeFetch(respondOk());
  const flow = createAppFlow(store, { fetch });

  await flow.loadIndustry();

  const industry = store.get().industry;
  assert.equal(industry.loaded, true);
  assert.equal(industry.ownerID, 7);
  assert.equal(industry.solarSystemID, SOLAR_SYSTEM_ID);

  assert.equal(industry.blueprints.length, 1);
  assert.equal(industry.blueprints[0]!.materialEfficiency, 10);
  assert.equal(industry.blueprints[0]!.timeEfficiency, 20);
  assert.equal(industry.blueprints[0]!.runs, 40);

  assert.equal(industry.jobs.length, 1);
  // The SERVER said ready; the browser did no clock arithmetic of its own.
  assert.equal(industry.jobs[0]!.status, "ready");
  assert.equal(industry.jobs[0]!.activity, "manufacturing");

  assert.deepEqual(industry.slotsUsed, { manufacturing: 1 });

  assert.equal(industry.facilities.length, 1);
  assert.deepEqual(industry.facilities[0]!.activities, ["manufacturing", "copying"]);
});

test("loadIndustry fetches the STATIC recipes for the blueprint types it saw", async () => {
  const store = createClientStore();
  const { fetch, requests } = makeFakeFetch(respondOk());
  const flow = createAppFlow(store, { fetch });

  await flow.loadIndustry();

  const recipeCall = requests.find((entry) => entry.path === "/api/industry/blueprints");
  assert.ok(recipeCall, "the recipes must be fetched");
  assert.deepEqual(recipeCall.body.blueprintTypeIDs, [BLUEPRINT_TYPE_ID]);

  const definition = store.get().industry.definitions[BLUEPRINT_TYPE_ID]!;
  assert.equal(definition.productName, "Clone Grade Beta");
  assert.deepEqual(
    definition.recipes.map((recipe) => recipe.activity),
    ["manufacturing", "copying"],
  );
});

test("a second load does not refetch recipes it already holds", async () => {
  const store = createClientStore();
  const { fetch, requests } = makeFakeFetch(respondOk());
  const flow = createAppFlow(store, { fetch });

  await flow.loadIndustry();
  await flow.loadIndustry();

  const recipeCalls = requests.filter((entry) => entry.path === "/api/industry/blueprints");
  assert.equal(recipeCalls.length, 1, "static recipes are fetched once and cached");
});

test("loadIndustry asks for the NAMES of every id the panel will render", async () => {
  const store = createClientStore();
  const { fetch, requests } = makeFakeFetch(respondOk());
  const flow = createAppFlow(store, { fetch });

  await flow.loadIndustry();
  await settle();

  const nameCall = requests.find((entry) => entry.path === "/api/names");
  assert.ok(nameCall, "names must be requested (R7d: nothing renders as a number)");
  const asked = (nameCall.body.items as { kind: string; id: number }[]).map(
    (ref) => `${ref.kind}:${ref.id}`,
  );
  // The blueprint, the product it makes, and the facility + system it runs in.
  assert.ok(asked.includes(`type:${BLUEPRINT_TYPE_ID}`));
  assert.ok(asked.includes(`type:${PRODUCT_TYPE_ID}`));
  assert.ok(asked.includes(`station:${STATION_ID}`));
  assert.ok(asked.includes(`system:${SOLAR_SYSTEM_ID}`));
});

test("the materials a recipe uses are named too, so the install preview never reads a dash", async () => {
  const store = createClientStore();
  const { fetch, requests } = makeFakeFetch(respondOk());
  const flow = createAppFlow(store, { fetch });

  await flow.loadIndustry();
  await settle();

  const asked = requests
    .filter((entry) => entry.path === "/api/names")
    .flatMap((entry) => (entry.body.items as { kind: string; id: number }[]).map((ref) => `${ref.kind}:${ref.id}`));
  // Tritanium (38) is only ever a material here: nothing else asks for it.
  assert.ok(asked.includes("type:38"), JSON.stringify(asked));
});

test("a failed facility read never blanks the blueprints or the jobs", async () => {
  const store = createClientStore();
  const { fetch } = makeFakeFetch(
    respondOk((path) =>
      path === "/api/bridge/industry"
        ? {
            status: 200,
            body: industryPanel({ facilities: { result: null, error: "CALL_FAILED" } }),
          }
        : null,
    ),
  );
  const flow = createAppFlow(store, { fetch });

  await flow.loadIndustry();

  const industry = store.get().industry;
  assert.equal(industry.facilitiesError, "CALL_FAILED");
  assert.deepEqual(industry.facilities, []);
  // The rest of the panel is intact.
  assert.equal(industry.blueprints.length, 1);
  assert.equal(industry.jobs.length, 1);
  assert.equal(industry.blueprintsError, null);
});

test("a failed job-slot read is reported as a jobs-side failure", async () => {
  const store = createClientStore();
  const { fetch } = makeFakeFetch(
    respondOk((path) =>
      path === "/api/bridge/industry"
        ? {
            status: 200,
            body: industryPanel({ jobCounts: { result: null, error: "CALL_FAILED" } }),
          }
        : null,
    ),
  );
  const flow = createAppFlow(store, { fetch });

  await flow.loadIndustry();
  assert.equal(store.get().industry.jobsError, "CALL_FAILED");
  // The jobs themselves still read fine, so they are still shown.
  assert.equal(store.get().industry.jobs.length, 1);
});

test("a failed recipe fetch leaves the panel fully populated", async () => {
  const store = createClientStore();
  const { fetch } = makeFakeFetch(
    respondOk((path) =>
      path === "/api/industry/blueprints"
        ? { status: 500, body: { ok: false, error: "BOOM" } }
        : null,
    ),
  );
  const flow = createAppFlow(store, { fetch });

  // Static reference data: its failure must not throw or blank anything.
  await flow.loadIndustry();

  const industry = store.get().industry;
  assert.equal(industry.loaded, true);
  assert.equal(industry.blueprints.length, 1);
  assert.equal(industry.jobs.length, 1);
  assert.deepEqual(industry.definitions, {});
});

test("a lost session during an industry read unwinds to character select", async () => {
  const store = createClientStore();
  const { fetch } = makeFakeFetch(() => ({
    status: 404,
    body: { ok: false, error: "SESSION_NOT_FOUND", message: "gone" },
  }));
  const flow = createAppFlow(store, { fetch });

  await assert.rejects(() => flow.loadIndustry());
  assert.equal(store.get().station.online, null, "the character is offline again");
  assert.equal(store.get().industry.loaded, false, "the industry slice is cleared");
});

// --- Slice B: install / deliver / cancel ------------------------------------

// A job is installed by the page's own call since 2026-10-14 (installIndustryJob: InstallJob(job.dump()), the job
// made as the preview makes it). The flow's five tests of the install route went then: the request passed through, a
// silent decline, a refusal in plain words, a lost session, and an invention's decryptor.

test("a PROSE refusal is passed through verbatim - the handler's own words", async () => {
  const store = createClientStore();
  const { fetch, requests } = makeFakeFetch(
    respondOk((path, _method, body) =>
      path === "/api/bridge/call" && body.method === "CompleteJob"
        ? {
            status: 409,
            body: {
              ok: false,
              error: "CALL_REFUSED",
              message: "That industry job is not ready yet.",
            },
          }
        : null,
    ),
  );
  const flow = createAppFlow(store, { fetch });

  await flow.loadIndustry();
  const reads = requests.filter((entry) => entry.path === "/api/bridge/industry").length;
  await flow.deliverIndustryJob(JOB_ID);
  assert.equal(store.get().industry.actionError, "That industry job is not ready yet.");
  // A refusal is told as it came: the panel is not read again over it.
  assert.equal(requests.filter((entry) => entry.path === "/api/bridge/industry").length, reads);
});

test("deliver and cancel are the page's own calls, with the job's own solar system; each reloads the panel and clears a stale error", async () => {
  const store = createClientStore();
  const { fetch, requests } = makeFakeFetch(
    respondOk((path, _method, body) =>
      path === "/api/bridge/call" ? called(body, jobAnswered(body.method === "CompleteJob" ? 101 : 102)) : null,
    ),
  );
  const flow = createAppFlow(store, { fetch });
  await flow.loadIndustry();
  const reads = () => requests.filter((entry) => entry.path === "/api/bridge/industry").length;
  const before = reads();

  store.apply({ type: "industry/action-error", message: "something old" });
  await flow.deliverIndustryJob(JOB_ID);
  assert.equal(store.get().industry.actionError, null);
  assert.equal(reads(), before + 1);

  store.apply({ type: "industry/action-error", message: "something old" });
  await flow.cancelIndustryJob(JOB_ID);
  assert.equal(store.get().industry.actionError, null);
  assert.equal(reads(), before + 2);

  // industrySvc.py 150 and 160: CompleteJob(int(jobID), solarSystemID), and CancelJob the same, as a pilot's
  // write the page means. The system is the job's own, as its row has it.
  assert.deepEqual(
    requests.filter((entry) => entry.path === "/api/bridge/call").map((entry) => entry.body),
    [
      { service: "industryManager", method: "CompleteJob", args: [JOB_ID, JOB_SOLAR_SYSTEM_ID], kwargs: null, pilot: true, confirm: true },
      { service: "industryManager", method: "CancelJob", args: [JOB_ID, JOB_SOLAR_SYSTEM_ID], kwargs: null, pilot: true, confirm: true },
    ],
  );
  // Neither route is asked.
  assert.deepEqual(requests.filter((entry) => entry.path.startsWith("/api/bridge/industry/")), []);
});

test("a successful void action refreshes the rowset without showing a refusal", async () => {
  for (const [method, expected, status] of [["CompleteJob", "delivered", 101], ["CancelJob", "cancelled", 102]] as const) {
    const store = createClientStore();
    let finished = false;
    let reads = 0;
    const { fetch } = makeFakeFetch(respondOk((path, _verb, body) => {
      if (path === "/api/bridge/call" && body.method === method) {
        assert.deepEqual(body.args, [JOB_ID, JOB_SOLAR_SYSTEM_ID]);
        finished = true;
        return called(body, null);
      }
      if (path !== "/api/bridge/industry") return null;
      reads++;
      const jobs = {
        type: "objectex2", header: [[{ type: "token", value: "carbon.common.script.sys.crowset.CRowset" }], dict([])],
        list: [{ type: "packedrow", fields: { jobID: JOB_ID, blueprintTypeID: 811, activityID: 1,
          status: finished ? status : method === "CompleteJob" ? 3 : 1, solarSystemID: JOB_SOLAR_SYSTEM_ID } }],
      };
      return { status: 200, body: industryPanel({ jobs: { result: jobs, error: null } }) };
    }));
    const flow = createAppFlow(store, { fetch });
    await flow.loadIndustry();
    if (method === "CompleteJob") await flow.deliverIndustryJob(JOB_ID);
    else await flow.cancelIndustryJob(JOB_ID);
    assert.equal(reads, 2);
    assert.equal(store.industry.get().jobs[0]?.status, expected);
    assert.equal(store.industry.get().actionError, null);
  }
});

test("a job the server answers as it was is told as a decline with no invented cause", async () => {
  for (const [act, status] of [["deliver", 3], ["cancel", 1]] as const) {
    const store = createClientStore();
    const { fetch, requests } = makeFakeFetch(
      respondOk((path, _method, body) => (path === "/api/bridge/call" ? called(body, jobAnswered(status)) : null)),
    );
    const flow = createAppFlow(store, { fetch });
    await flow.loadIndustry();
    await (act === "deliver" ? flow.deliverIndustryJob(JOB_ID) : flow.cancelIndustryJob(JOB_ID));
    const message = store.get().industry.actionError ?? "";
    assert.match(message, /gave no reason/i, act);
    assert.doesNotMatch(message, /material|fee|slot|skill|ready/i, act);
    // It is the call's own answer that was read so, and the panel read again after it.
    assert.deepEqual(
      requests.filter((entry) => entry.path !== "/api/names" && entry.path !== "/api/industry/blueprints").map((entry) => (entry.path === "/api/bridge/call" ? entry.body.method : entry.path)),
      ["/api/bridge/industry", act === "deliver" ? "CompleteJob" : "CancelJob", "/api/bridge/industry"],
      act,
    );
  }
});

test("a job that is not among those read is not asked for: its solar system is not known", async () => {
  const store = createClientStore();
  const { fetch, requests } = makeFakeFetch(respondOk());
  const flow = createAppFlow(store, { fetch });

  // Nothing read yet.
  await flow.deliverIndustryJob(JOB_ID);
  assert.equal(store.get().industry.actionError, "That job is not among your jobs as they were last read.");
  // Read, and another job asked for.
  await flow.loadIndustry();
  assert.equal(store.get().industry.actionError, null);
  await flow.cancelIndustryJob(JOB_ID + 1);
  assert.equal(store.get().industry.actionError, "That job is not among your jobs as they were last read.");
  await flow.deliverIndustryJob(JOB_ID + 1);
  assert.equal(store.get().industry.actionError, "That job is not among your jobs as they were last read.");
  assert.deepEqual(requests.filter((entry) => entry.path === "/api/bridge/call" || entry.path.startsWith("/api/bridge/industry/")), []);
});

// The flow's preview and the window's events are the page's own calls since 2026-10-14 (previewIndustryJob,
// industryWindowClosed; bridge/industryMonitor.ts): their two tests, of the preview route's answer and of the window's
// events route, went then.




// --- the corporation's ------------------------------------------------------

const CORPORATION_ID = 98_000_001;

function memberStore(corporationID: number, corpRole: string) {
  const store = createClientStore();
  store.apply({
    type: "character/online",
    character: {
      characterID: 7,
      characterName: "Builder",
      stationID: STATION_ID,
      solarSystemID: SOLAR_SYSTEM_ID,
      structureID: null,
      corporationID,
      corpRole,
    },
    station: null,
  } as Parameters<typeof store.apply>[0]);
  return store;
}

const corporationBlueprint = keyVal({
  typeID: BLUEPRINT_TYPE_ID, itemID: BLUEPRINT_ITEM_ID + 1, timeEfficiency: 0, materialEfficiency: 0, runs: -1, original: true,
  ownerID: CORPORATION_ID, facilityID: STATION_ID, locationID: 1_000_000_900, flagID: 116, locationFlagID: 116, jobID: null,
});

test("the corporation's blueprints and jobs are asked for by its own id, and kept apart from the pilot's", async () => {
  const store = memberStore(CORPORATION_ID, "1024");
  const { fetch, requests } = makeFakeFetch(respondOk((path, _method, body) => {
    if (path !== "/api/bridge/call") return null;
    if (body.method === "GetBlueprintDataByOwner") return called(body, [list([corporationBlueprint]), dict([[STATION_ID, 1]])]);
    if (body.method === "GetJobsByOwner") {
      return called(body, list([keyVal({ activityID: 1, jobID: JOB_ID + 1, blueprintTypeID: BLUEPRINT_TYPE_ID, facilityID: STATION_ID, solarSystemID: SOLAR_SYSTEM_ID, status: 1, runs: 1, ownerID: CORPORATION_ID, installerID: 90000001 })]));
    }
    return called(body, null);
  }));
  const flow = createAppFlow(store, { fetch });
  await flow.loadIndustry();
  assert.equal(store.get().industry.corporation ?? null, null, "nothing is read before the pilot chooses it");
  await flow.loadCorporationIndustry();

  // blueprintSvc.GetCorporationBlueprints and industrySvc.GetCorporationJobs: (ownerID, facilityID None), (ownerID, includeCompleted)
  const asked = (method: string) => requests.filter((entry) => entry.body.method === method).map((entry) => [entry.body.service, entry.body.args]);
  assert.deepEqual(asked("GetBlueprintDataByOwner"), [["blueprintManager", [CORPORATION_ID, null]]]);
  assert.deepEqual(asked("GetJobsByOwner"), [["industryManager", [CORPORATION_ID, false]]]);

  const { corporation, blueprints } = store.get().industry;
  assert.deepEqual(corporation?.blueprints.map((row) => [row.itemID, row.ownerID, row.flagID]), [[BLUEPRINT_ITEM_ID + 1, CORPORATION_ID, 116]]);
  assert.deepEqual(corporation?.jobs.map((row) => [row.jobID, row.ownerID, row.installerID]), [[JOB_ID + 1, CORPORATION_ID, 90000001]]);
  assert.equal(corporation?.divisionNames.length, 7);
  assert.deepEqual(blueprints.map((row) => row.itemID), [BLUEPRINT_ITEM_ID]);

  // Read again with the pilot's own from then on.
  await flow.loadIndustry();
  assert.equal(asked("GetBlueprintDataByOwner").length, 2);
});

const corporationJob = (jobID: number, status: number) => keyVal({
  activityID: 1, jobID, blueprintTypeID: BLUEPRINT_TYPE_ID, facilityID: STATION_ID, solarSystemID: SOLAR_SYSTEM_ID, status, runs: 1,
  ownerID: CORPORATION_ID, installerID: 90000001,
});

/** A corporation's jobs as the server has them: those not finished, or all of them, and a ready one delivered. */
function corporationJobs(statusByJob: Map<number, number>, refused: number | null = null) {
  return makeFakeFetch(respondOk((path, _method, body) => {
    if (path !== "/api/bridge/call") return null;
    const args = body.args as readonly number[];
    if (body.method === "GetBlueprintDataByOwner") return called(body, [list([]), dict([])]);
    if (body.method === "GetJobsByOwner") {
      return called(body, list([...statusByJob].filter(([, status]) => args[1] || status < 100).map(([jobID, status]) => corporationJob(jobID, status))));
    }
    if (body.method === "CompleteManyJobs") {
      const [pairs] = body.args as [number[][]];
      for (const [job, system] of pairs) {
        assert.equal(system, SOLAR_SYSTEM_ID);
        if (job !== refused) statusByJob.set(job!, 101);
      }
      return refused ? { status: 409, body: { ok: false, error: "CALL_REFUSED", message: "That industry job is not ready yet." } }
        : called(body, null);
    }
    if (body.method === "CompleteJob") {
      if (args[0] === refused) return { status: 409, body: { ok: false, error: "CALL_REFUSED", message: "That industry job is not ready yet." } };
      statusByJob.set(args[0]!, 101);
      return called(body, corporationJob(args[0]!, 101));
    }
    return called(body, null);
  }));
}
const statuses = (store: ReturnType<typeof memberStore>) => store.get().industry.corporation?.jobs.map((job) => [job.jobID, job.status]);

test("the corporation's finished jobs are asked for with History alone, and stay listed after", async () => {
  const store = memberStore(CORPORATION_ID, "1024");
  const server = new Map([[11, 101], [12, 1], [13, 3]]);
  const flow = createAppFlow(store, { fetch: corporationJobs(server).fetch });

  await flow.loadCorporationIndustry();
  assert.deepEqual(statuses(store), [[12, "running"], [13, "ready"]]);
  assert.equal(store.get().industry.corporation?.finishedRead, false);

  await flow.loadCorporationIndustry(true);
  assert.deepEqual(statuses(store), [[11, "delivered"], [12, "running"], [13, "ready"]]);
  assert.equal(store.get().industry.corporation?.finishedRead, true);

  await flow.loadCorporationIndustry();
  assert.deepEqual(statuses(store), [[11, "delivered"], [12, "running"], [13, "ready"]]);
  assert.equal(store.get().industry.corporation?.finishedRead, true);

  // Finished by somebody else: not answered any more, so the history is to be read again.
  server.set(12, 101);
  await flow.loadCorporationIndustry();
  assert.deepEqual(statuses(store), [[11, "delivered"], [13, "ready"]]);
  assert.equal(store.get().industry.corporation?.finishedRead, false);
});

test("several jobs are delivered with one read of the jobs after the last, each shown as delivered", async () => {
  const store = memberStore(CORPORATION_ID, "1024");
  const { fetch, requests } = corporationJobs(new Map([[12, 3], [13, 3], [14, 1]]));
  const flow = createAppFlow(store, { fetch });
  await flow.loadIndustry();
  await flow.loadCorporationIndustry();
  const before = requests.length;
  await flow.deliverIndustryJobs([12, 13]);
  const asked = requests.slice(before).map((entry) => (entry.path === "/api/bridge/call" ? entry.body.method : entry.path));
  assert.equal(asked.filter((each) => each === "CompleteManyJobs").length, 1);
  assert.ok(!asked.includes("CompleteJob"));
  assert.deepEqual(requests.find(entry => entry.body?.method === "CompleteManyJobs")?.body.args,
    [[[12, SOLAR_SYSTEM_ID], [13, SOLAR_SYSTEM_ID]]]);
  assert.equal(asked.filter((each) => each === "/api/bridge/industry").length, 1);
  assert.equal(asked.filter((each) => each === "GetJobsByOwner").length, 1);
  assert.equal(store.get().industry.actionError, null);
  assert.deepEqual(statuses(store), [[12, "delivered"], [13, "delivered"], [14, "running"]]);
});

test("a partial refusal still refreshes the batch, including jobs after the refused row", async () => {
  const store = memberStore(CORPORATION_ID, "1024");
  const { fetch, requests } = corporationJobs(new Map([[12, 3], [13, 3], [14, 3]]), 13);
  const flow = createAppFlow(store, { fetch });
  await flow.loadCorporationIndustry();
  await flow.deliverIndustryJobs([12, 13, 14]);
  assert.equal(requests.filter((entry) => entry.body?.method === "CompleteManyJobs").length, 1);
  assert.equal(store.get().industry.actionError, "That industry job is not ready yet.");
  assert.deepEqual(statuses(store), [[12, "delivered"], [13, "ready"], [14, "delivered"]]);
});

test("a pilot without one of the three roles asks for nothing of the corporation's", async () => {
  const store = memberStore(CORPORATION_ID, "0");
  const { fetch, requests } = makeFakeFetch(respondOk());
  await createAppFlow(store, { fetch }).loadCorporationIndustry();
  assert.deepEqual(requests.filter((entry) => entry.path === "/api/bridge/call"), []);
  assert.equal(store.get().industry.corporation ?? null, null);
});

test("a refused read of the corporation's jobs leaves its blueprints listed", async () => {
  const store = memberStore(CORPORATION_ID, "1024");
  const { fetch } = makeFakeFetch(respondOk((path, _method, body) => {
    if (path !== "/api/bridge/call") return null;
    if (body.method === "GetBlueprintDataByOwner") return called(body, [list([corporationBlueprint]), dict([])]);
    if (body.method === "GetJobsByOwner") return { status: 502, body: { ok: false, errorCode: "CALL_FAILED", error: "No answer." } };
    return called(body, null);
  }));
  await createAppFlow(store, { fetch }).loadCorporationIndustry();
  const corporation = store.get().industry.corporation;
  assert.equal(corporation?.blueprints.length, 1);
  assert.equal(corporation?.blueprintsError, null);
  assert.ok(corporation?.jobsError);
});
