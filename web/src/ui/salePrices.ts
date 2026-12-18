// The Sell Items window's clipboard text: prices read from it (textImporting/importMultiSell.py) and its rows written to
// it (sellMulti.SellItems._GetExportLine).

/**
 * Each line is a type's name and then its price; the first line of a type counts. `typeOf` gives the type of a name
 * that the window has. The lines that could not be read come back in `failed`.
 */
export function readSalePrices(text: string, decimalMark: "." | ",", typeOf: (name: string) => number | null): {
  readonly prices: ReadonlyMap<number, number>; readonly failed: readonly string[];
} {
  const groupMark = decimalMark === "." ? "," : ".";
  const prices = new Map<number, number>();
  const failed: string[] = [];
  for (const line of text.split(/\r?\n/).filter((each) => each.trim() !== "")) {
    const words = line.trim().split(/\s+/);
    let found: readonly [number, number] | null = null;
    for (let length = words.length - 1; length > 0 && !found; length -= 1) {
      const typeID = typeOf(words.slice(0, length).join(" "));
      if (typeID === null) continue;
      const price = Number(words[length]!.replaceAll(groupMark, "").replace(decimalMark, "."));
      if (!Number.isFinite(price)) break;
      found = [typeID, price];
    }
    if (found && !prices.has(found[0]) && found[1] > 0) prices.set(...found);
    else failed.push(line);
  }
  return { prices, failed };
}

/** One line for each row: the type, its name, how many, the price of one and of them all. */
export function saleLines(rows: readonly { readonly typeID: number; readonly name: string; readonly quantity: number; readonly price: number }[]): string {
  return rows.map(({ typeID, name, quantity, price }) => [typeID, name, quantity, price > 0 ? price.toFixed(2) : "-", price > 0 ? (quantity * price).toFixed(2) : "-"].join("\t")).join("\r\n");
}
