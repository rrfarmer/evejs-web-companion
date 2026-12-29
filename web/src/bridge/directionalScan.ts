import { readRowField, readRowSequence, readRowsetRows } from "./wire.ts";

export interface DScanRow { id: number; typeID: number; groupID: number }

function field(row: unknown, key: string): number {
  if (!row || typeof row !== "object") return 0;
  const record = row as Record<string, unknown>;
  let cell = readRowField(row, key) ?? record[key];
  if (cell === undefined) {
    // Also accept the older list of records and bare dictionaries.
    for (const holder of [record.args, record.fields, record.entries, record.dict, record.value]) {
      if (Array.isArray(holder)) {
        cell = holder.find(entry => Array.isArray(entry) && entry[0] === key)?.[1];
        if (cell !== undefined) break;
      } else if (holder && typeof holder === "object") {
        const nested = field(holder, key);
        if (nested) return nested;
      }
    }
  }
  if (cell && typeof cell === "object" && "value" in cell) cell = cell.value;
  const n = typeof cell === "string" || typeof cell === "number" ? Number(cell) : 0;
  return Number.isSafeInteger(n) ? n : 0;
}

/** ConeScan sends a Rowset with header [id, groupID, typeID] and tuple lines.
 * Use its column names before applying any overview or map filters. */
export function dscanRows(result: unknown): DScanRow[] {
  const rows = Array.isArray(result) ? result : readRowSequence(result) ?? readRowsetRows(result);
  return rows.map(row => ({ id: field(row, "id"), typeID: field(row, "typeID"), groupID: field(row, "groupID") }))
    .filter(row => row.typeID > 0 && row.id !== 0);
}
