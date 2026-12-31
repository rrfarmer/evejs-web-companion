/** The guid of an OnSpecialFX, whichever way the wire decoded it. */
export function fxGuid(raw: unknown): string {
  if (typeof raw === "string") return raw;
  if (raw instanceof Uint8Array) return new TextDecoder().decode(raw);
  const data = (raw as { data?: number[] } | null)?.data;
  return Array.isArray(data) && data.length <= 4096 ? String.fromCharCode(...data) : String(raw);
}
/** One key of OnSpecialFX's graphicInfo (a util.KeyVal: {type: "object", name, args: {type: "dict", entries}}), raw. */
export function graphicInfoValue(raw: unknown, key: string): unknown {
  const o0 = raw as Record<string, unknown> | null;
  const dict = o0 && typeof o0 === "object" && o0.type === "object" && o0.args ? o0.args : raw;
  if (!dict || typeof dict !== "object") return undefined;
  if (dict instanceof Map) {
    for (const [k, v] of dict) if (fxGuid(k) === key) return v;
    return undefined;
  }
  const o = dict as Record<string, unknown>;
  if (Array.isArray(o.entries)) return (o.entries as unknown[][]).find((p) => fxGuid(p?.[0]) === key)?.[1];
  return o[key];
}
