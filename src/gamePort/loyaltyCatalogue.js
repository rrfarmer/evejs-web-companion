"use strict";

// lpStoreSvc.GetConcordLPExchangeRate reads NPC corporation data. The local
// JSONL export uses _key/_value pairs, the installed table can be keyed by ID.
const CONCORD = 1000125;
const PARAGON = 1000419;
function filled(value) {
  return Array.isArray(value) ? value.length > 0 : value && typeof value === "object" ? Object.keys(value).length > 0 : Boolean(value);
}

function exchangeRates(value) {
  const pairs = Array.isArray(value)
    ? value.map(pair => Array.isArray(pair) ? pair : [pair?._key, pair?._value])
    : Object.entries(value ?? {});
  const rates = new Map();
  for (const [issuer, rate] of pairs) {
    // The reference table stores single precision. Preserve rounding at
    // boundaries where a one-point difference would change a quote.
    const id = Number(issuer);
    const fraction = typeof rate === "number" ? Math.fround(rate) : NaN;
    if (Number.isSafeInteger(id) && id > 0 && Number.isFinite(fraction) && fraction > 0) rates.set(id, fraction);
  }
  return [...rates].sort(([a], [b]) => a - b);
}

function loyaltyCatalogue(table, fallback) {
  const source = new Map(Object.entries(table ?? {}).map(([id, row]) => [Number(id), row]));
  let rates = exchangeRates(source.get(CONCORD)?.exchangeRates);
  if (!source.size || !rates.length) {
    const sde = fallback?.();
    if (sde?.size) {
      rates = exchangeRates(sde.get(CONCORD)?.exchangeRates);
      for (const [id, row] of sde) if (!source.has(id)) source.set(id, row);
    }
  }
  const corporationIDs = [];
  for (const [id, row] of source) {
    if (Number.isSafeInteger(id) && id > 0 && id !== PARAGON && (filled(row?.lpOfferTables) || filled(row?.exchangeRates))) {
      corporationIDs.push(id);
    }
  }
  return { available: source.size > 0, corporationIDs: corporationIDs.sort((a, b) => a - b), concordRates: rates };
}

module.exports = { loyaltyCatalogue };
