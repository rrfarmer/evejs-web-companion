// The Industry Manager's own routes, answered by its backend (backend.ts) in the
// plugin's own process: saved plans.

import { pluginGetJson, pluginPostJson, type ApiOptions, type JsonValue } from "../../../web/src/plugin-api/index.ts";

const PLUGIN = "industry-manager";

// ─── Saved industry plans ─────────────────────────────────────────────────────
// Handed back RAW: industryPlans.ts decodes them, so a stored row and a fresh
// one go through the same door.

/** The player's choices for a plan, as the backend stores them. */
export interface IndustryPlanChoices {
  readonly buy: readonly number[];
  /** productTypeID -> number of jobs. */
  readonly jobs: Readonly<Record<string, number>>;
  /** blueprintTypeID -> assumed efficiencies. */
  readonly blueprints: Readonly<Record<string, { readonly materialEfficiency: number; readonly timeEfficiency: number }>>;
  /** blueprintTypeID -> the decryptor its copies are invented with (R109 slice 6). */
  readonly decryptors?: Readonly<Record<string, number>>;
  /** Where jobs without an owned copy are built, per activity; absent when none is chosen. */
  readonly facilities?: Readonly<{ manufacturing?: number; reaction?: number }>;
}

/** The fields an industry plan may carry on create or update. */
export interface IndustryPlanFields {
  readonly productTypeID?: number;
  readonly runs?: number;
  readonly choices?: IndustryPlanChoices;
  readonly note?: string;
  readonly status?: "active" | "done";
}

export async function listIndustryPlans(options: ApiOptions = {}): Promise<JsonValue> {
  return (await pluginGetJson(PLUGIN, "/plans", options)).plans ?? null;
}

export async function createIndustryPlan(fields: IndustryPlanFields, options: ApiOptions = {}): Promise<JsonValue> {
  return (await pluginPostJson(PLUGIN, "/plans", fields, options)).plan ?? null;
}

export async function updateIndustryPlan(
  planID: string,
  fields: IndustryPlanFields,
  baseRev: number,
  options: ApiOptions = {},
): Promise<JsonValue> {
  const data = await pluginPostJson(PLUGIN, `/plans/${encodeURIComponent(planID)}`, { ...fields, baseRev }, options);
  return data.plan ?? null;
}

export async function deleteIndustryPlan(planID: string, options: ApiOptions = {}): Promise<void> {
  await pluginPostJson(PLUGIN, `/plans/${encodeURIComponent(planID)}/delete`, {}, options);
}
