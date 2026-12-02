import { readRequiredSkills, readTypePrices } from "../shared/pilotTypeData.ts";
import { trainingPlanTargets } from "../shared/trainingTargets.ts";

type Read = (route: string, body?: any) => Promise<any>;
export type CorporationPlanChoice = { id: string; name: string };
export type CorporationPlan = { name: string; goals: { typeID: number; level: number }[] };

export function corporationPlanID(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9+/]{21}[AQgw]==$/.test(value);
}

export function corporationPlanInspection(input: unknown) {
  const row = input as { corporationPlans?: unknown; planID?: unknown } | null;
  if (row?.corporationPlans !== true || Object.keys(row).some(k => k !== "corporationPlans" && k !== "planID"))
    return null;
  if (!Object.hasOwn(row, "planID")) return { planID: null };
  return corporationPlanID(row.planID) ? { planID: row.planID } : null;
}

async function requestPlan(read: Read, method: "GetAll" | "Get", payload = {}) {
  const response = await read("/api/public-gateway/request", {
    request: `eve_public.corporation.skill.plan.${method}Request`, payload,
  });
  if (response?.statusCode !== 200 || !response.payload || typeof response.payload !== "object")
    throw Error("The corporation skill plan service could not verify this request.");
  return response.payload;
}

export async function listCorporationPlans(read: Read): Promise<CorporationPlanChoice[]> {
  const payload = await requestPlan(read, "GetAll");
  const rows = payload.skill_plans ?? [];
  if (!Array.isArray(rows)) throw Error("The corporation skill plan list is unreadable.");
  return rows.map(row => {
    const id = row?.identifier?.uuid, name = row?.skill_plan?.name;
    if (!corporationPlanID(id) || typeof name !== "string")
      throw Error("A corporation skill plan has an unreadable identity or name.");
    return { id, name };
  });
}

export async function readCorporationPlan(read: Read, id: string): Promise<CorporationPlan> {
  const { skill_plan: plan } = await requestPlan(read, "Get", { skill_plan: { uuid: id } });
  if (!plan || typeof plan.name !== "string" || !Array.isArray(plan.skill_requirements ?? []))
    throw Error("The selected corporation skill plan is unreadable.");
  const goals = new Map<number, number>();
  for (const row of plan.skill_requirements ?? []) {
    const typeID = Number(row?.skill_type?.sequential), level = Number(row?.level);
    if (!Number.isSafeInteger(typeID) || typeID <= 0 || !Number.isInteger(level) || level < 1 || level > 5)
      throw Error("The corporation skill plan has an invalid skill or level.");
    goals.set(typeID, Math.max(level, goals.get(typeID) ?? 0));
  }
  if (goals.size > 128) throw Error("The corporation skill plan exceeds the supported review size.");
  return { name: plan.name, goals: [...goals].map(([typeID, level]) => ({ typeID, level })) };
}

export async function corporationPlanTargets(read: Read, { goals }: CorporationPlan) {
  const required: Record<string, unknown> = {}, known = new Map<number, Record<number, number>>();
  for (let at = 0; at < goals.length; at += 50) {
    const ids = goals.slice(at, at + 50).map(g => g.typeID);
    const [types, graph] = await Promise.all([readTypePrices(read, ids), readRequiredSkills(read, ids, known)]);
    if (types?.available !== true || ids.some(id => types.categoryID?.[id] !== 16 || types.published?.[id] !== true))
      throw Error("The corporation plan includes an unavailable or unpublished skill.");
    if (graph?.available !== true) throw Error("Required skill data is unavailable.");
    Object.assign(required, graph.required);
  }
  return trainingPlanTargets([], required, goals);
}
