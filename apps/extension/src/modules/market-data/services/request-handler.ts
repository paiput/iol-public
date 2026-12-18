import type { InstrumentNews } from "@iol/api-contracts";
import type { Instrument } from "@iol/tickers";
import type { ExtensionRequest, ExtensionResult } from "~/shared/messaging";
import { fetchInstrumentCatalog, fetchInstrumentNews, fetchMarketSnapshot } from "./api-client";
import { readCachedCatalog, writeCachedCatalog } from "./catalog-cache";

const newsCache = new Map<string, { data: InstrumentNews; expiresAt: number }>();
const NEWS_TTL = 60 * 1000;

export function handleExtensionRequest(request: ExtensionRequest): Promise<ExtensionResult<unknown>> {
  switch (request.type) {
    case "get-instrument-catalog":
      return getInstrumentCatalog();
    case "get-market-snapshot":
      return fetchMarketSnapshot(request.symbol);
    case "get-instrument-news":
      return getInstrumentNews(request.symbol, request.cachedSummaryOnly);
  }
}

async function getInstrumentNews(symbol: string, cachedSummaryOnly: boolean): Promise<ExtensionResult<InstrumentNews>> {
  const cached = newsCache.get(symbol);
  if (cached && cached.expiresAt > Date.now()) return { ok: true, data: cached.data };

  const result = await fetchInstrumentNews(symbol, cachedSummaryOnly);
  if (result.ok && result.data.summary && !result.data.isPartial) {
    newsCache.set(symbol, { data: result.data, expiresAt: Date.now() + NEWS_TTL });
  }
  return result;
}

async function getInstrumentCatalog(): Promise<ExtensionResult<Instrument[]>> {
  const cachedCatalog = await readCachedCatalog();
  if (cachedCatalog) {
    return { ok: true, data: cachedCatalog };
  }

  const result = await fetchInstrumentCatalog();
  if (result.ok) {
    await writeCachedCatalog(result.data);
  }
  return result;
}
