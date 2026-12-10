export function parsePreviewUrl(url: string): number | null {
  const match = /^preview:\s*\+?(\d+)\s*$/i.exec(url);
  const typeID = match ? Number(match[1]) : 0;
  return Number.isSafeInteger(typeID) && typeID > 0 ? typeID : null;
}
