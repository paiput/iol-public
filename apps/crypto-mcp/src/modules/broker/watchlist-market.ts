import { z } from "zod";
import type { BrokerApi } from "./api.js";
import { currency, instrument, market, symbol } from "./inputs.js";
import { createWatchlistHistoryReader } from "./watchlist-history.js";

export const marketSymbol = z.templateLiteral([market, ":", symbol]);
const assetType = z.enum(["CEDEAR", "STOCK", "ETF", "ADR", "OTHER"]);
export const catalogKey = z.templateLiteral([marketSymbol, ":", currency, ":", assetType]);

const identity = z.object({ ...instrument, currency });
const security = identity.extend({ name: z.string().trim().min(1) });
const panelRow = z.object({ instrument: security });
const asset = security.extend({ asset_type: z.string() });
const price = identity.extend({
  settlement_term: z.literal("T1"),
  prices: z.object({ current: z.number().positive(), previous_close: z.number().nullish() }),
  change: z.object({ percent: z.number().nullish() }).nullish(),
  volume: z.object({ shares: z.number().nonnegative().nullish() }),
  last_updated: z.string().nullish(),
});

type Details = { name: string; assetType: z.infer<typeof assetType> };
type Price = z.infer<typeof price>;
type Catalog = Map<string, Details>;

// IOL's quote endpoint omits the instrument type. Keep the verified references
// available even when the much larger screener is slow or unavailable.
const references: Catalog = new Map([
  ["BCBA:SPY:ARS", { name: "Cedear Spdr S&P 500", assetType: "CEDEAR" }],
  ["NYSE:SPY:USD", { name: "Spdr Trust Series 1 Etf (Nyse)", assetType: "ETF" }],
  ["BCBA:AAPL:ARS", { name: "Cedear Apple Inc.", assetType: "CEDEAR" }],
  ["NASDAQ:AAPL:USD", { name: "Apple", assetType: "STOCK" }],
  ["BCBA:GGAL:ARS", { name: "Grupo Financiero Galicia S.A", assetType: "STOCK" }],
]);
const defaultSymbols = Array.from(references.keys(), (key) => key.slice(0, key.lastIndexOf(":")));
const panels = [
  ["AR", "cedears", "argcedearstodos", "CEDEAR"],
  ["AR", "acciones", "argaccionespanelgeneral", "STOCK"],
  ["US", "acciones", "todos", "STOCK"],
  ["US", "adrs", "todos", "ADR"],
] as const;

function keyOf({ market, symbol, currency }: z.infer<typeof identity>) {
  return `${market}:${symbol}:${currency}`;
}

function createCatalogReader(api: BrokerApi) {
  const entries: Catalog = new Map();
  const readers = panels.map(([country, asset_type, panel, assetType]) => {
    let nextRefresh = 0;
    let pending: Promise<void> | undefined;
    let previousKeys: string[] = [];

    async function refresh() {
      const rows = await api.query("/market-data/screener", { country, asset_type, panel, term: "T1" });
      if (!Array.isArray(rows)) return;
      const next: Catalog = new Map();
      for (const row of rows) {
        const parsed = panelRow.safeParse(row);
        if (!parsed.success) continue;
        const item = parsed.data.instrument;
        if ((country === "AR") !== (item.market === "BCBA")) continue;
        if (country === "US" && item.currency !== "USD") continue;
        next.set(keyOf(item), { name: item.name, assetType });
      }
      if (!next.size) return;
      for (const key of previousKeys) entries.delete(key);
      for (const [key, details] of next) entries.set(key, details);
      previousKeys = [...next.keys()];
      nextRefresh = Date.now() + 30 * 60_000;
    }

    return () => {
      if (Date.now() >= nextRefresh) {
        // Retain the last valid panel and retry a failed refresh on the next minute.
        nextRefresh = Date.now() + 60_000;
        pending = refresh();
      }
      return pending;
    };
  });
  return () => ({ entries, pending: Promise.allSettled(readers.map((read) => read())) });
}

const assetTypes = new Map<string, Details["assetType"]>([
  ["CEDEARS", "CEDEAR"],
  ["ACCIONES", "STOCK"],
  ["FONDOS COTIZ.", "ETF"],
  ["ADR", "ADR"],
]);

async function fetchPrice(api: BrokerApi, key: string, catalog: Catalog, signal: AbortSignal) {
  const [market, symbol] = key.split(":");
  const result = await api.query(`/market-data/${symbol}/quote`, { market, term: "T1" }, signal);
  const value = price.parse(result);
  if (
    value.market !== market ||
    value.symbol !== symbol ||
    (market !== "BCBA" && value.currency !== "USD")
  )
    return;
  const id = keyOf(value);
  let details = catalog.get(id) ?? references.get(id);
  if (!details) {
    const info = await api.query(`/assets/${symbol}`, { market }, signal).catch(() => undefined);
    const parsed = asset.safeParse(info);
    if (parsed.success && keyOf(parsed.data) === id) {
      details = { name: parsed.data.name, assetType: assetTypes.get(parsed.data.asset_type) ?? "OTHER" };
    }
  }
  return { ...value, ...(details ?? { name: symbol, assetType: "OTHER" as const }) };
}

type MarketPrice = Price & Details;

export function createWatchlistMarketReader(api: BrokerApi) {
  const readCatalog = createCatalogReader(api);
  const readHistory = createWatchlistHistoryReader(api);
  const cache = new Map<string, { expiresAt: number; pending: Promise<MarketPrice | undefined> }>();

  function readPrice(key: string, catalog: Catalog, signal: AbortSignal) {
    const cached = cache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.pending;
    cache.delete(key);
    if (cache.size >= 256) {
      const oldest = cache.keys().next().value;
      if (oldest) cache.delete(oldest);
    }
    const pending = fetchPrice(api, key, catalog, signal).catch(() => undefined);
    cache.set(key, { expiresAt: Date.now() + 15_000, pending });
    return pending;
  }

  return async (symbols: string[]) => {
    const keys = [...new Set([...defaultSymbols, ...symbols])];
    const { entries, pending } = readCatalog();
    const signal = AbortSignal.timeout(4_000);
    const prices = new Map<string, MarketPrice>();
    const history = new Map<string, Awaited<ReturnType<typeof readHistory>>>();
    const pendingHistory: string[] = [];
    const queue = keys.values();
    async function worker() {
      for (const key of queue) {
        if (signal.aborted) return;
        const value = await readPrice(key, entries, signal);
        if (!value) continue;
        prices.set(key, value);
        pendingHistory.push(key);
      }
      // Share the existing five workers and deadline. Prices take priority.
      while (!signal.aborted) {
        const key = pendingHistory.shift();
        if (!key) return;
        const value = prices.get(key);
        if (value) history.set(key, await readHistory(value, signal));
      }
    }

    // Panel requests retain their own timeout so a late catalog can warm the next poll.
    await Promise.race([
      Promise.all([pending, ...Array.from({ length: 5 }, worker)]),
      new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true })),
    ]);

    const catalog = new Set(Array.from(entries, ([key, item]) => `${key}:${item.assetType}`));
    const marketQuotes = keys.flatMap((key) => {
      const value = prices.get(key);
      if (!value) return [];
      const details = entries.get(keyOf(value)) ?? value;
      const row = { ...value, name: details.name, assetType: details.assetType, history: history.get(key) };
      catalog.add(`${keyOf(row)}:${row.assetType}`);
      return [row];
    });
    return { marketQuotes, catalog: [...catalog].sort() };
  };
}
