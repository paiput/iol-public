import type { InstrumentNews, MarketSnapshot } from "@iol/api-contracts";
import type { Instrument } from "@iol/tickers";
import { resolveApiBaseUrl } from "~/shared/api-base-url";
import { isInstrumentList, isInstrumentNews, isMarketSnapshot, isRecord } from "~/shared/guards";
import type { ExtensionResult } from "~/shared/messaging";

const apiBaseUrl = resolveApiBaseUrl(import.meta.env.WXT_API_BASE_URL);

export function fetchInstrumentCatalog(): Promise<ExtensionResult<Instrument[]>> {
  return requestApi("/api/instruments", (body) =>
    isRecord(body) && isInstrumentList(body.instruments) ? body.instruments : null,
  );
}

export function fetchMarketSnapshot(symbol: string): Promise<ExtensionResult<MarketSnapshot>> {
  return requestApi(`/api/instruments/${encodeURIComponent(symbol)}/market`, (body) =>
    isMarketSnapshot(body) ? body : null,
  );
}

export function fetchInstrumentNews(symbol: string, cachedSummaryOnly: boolean): Promise<ExtensionResult<InstrumentNews>> {
  const query = cachedSummaryOnly ? "?summary=cached" : "";
  return requestApi(`/api/instruments/${encodeURIComponent(symbol)}/news${query}`, (body) =>
    isInstrumentNews(body) ? body : null,
  );
}

async function requestApi<Data>(
  path: string,
  parseBody: (body: unknown) => Data | null,
): Promise<ExtensionResult<Data>> {
  try {
    const response = await fetch(`${apiBaseUrl}${path}`);
    if (response.status === 404) {
      return { ok: false, reason: "not_found" };
    }
    if (!response.ok) {
      return { ok: false, reason: "unavailable" };
    }

    const data = parseBody(await response.json());
    return data === null ? { ok: false, reason: "unavailable" } : { ok: true, data };
  } catch (error) {
    console.warn(`IOL API request to ${path} failed`, error);
    return { ok: false, reason: "unavailable" };
  }
}
