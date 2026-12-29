type SlimItem = { kind: string; groupID: number | null; name: string | null };

// The location cache can return a placeholder even while the ballpark carries
// a real name. Keep explicit location names and the wreck's original hull hint.
export function locatedItemName(item: SlimItem, location: string | null, type: string | null, wreckOf: string | null): string {
  if (wreckOf) return `${wreckOf} Wreck`;
  const placeholder = location === "Unnamed item" || location === "Unknown location";
  if (placeholder && (item.kind === "fighter" || item.kind === "drone" || item.groupID === 479)) {
    return type ?? item.name ?? item.kind;
  }
  if (location && item.groupID === 10) return /^Stargate \((.+)\)$/.exec(location)?.[1] ?? location;
  if (location && !location.startsWith("@") && !(item.groupID === 186 && placeholder)) return location;
  return item.name || type || item.kind;
}
