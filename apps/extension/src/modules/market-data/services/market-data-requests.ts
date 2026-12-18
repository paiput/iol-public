import type { InstrumentNews, MarketSnapshot } from "@iol/api-contracts";
import type { Instrument } from "@iol/tickers";
import { browser } from "wxt/browser";
import { isInstrumentList, isInstrumentNews, isMarketSnapshot } from "~/shared/guards";
import {
  parseExtensionResult,
  type ExtensionRequest,
  type ExtensionResult,
} from "~/shared/messaging";

export async function requestInstrumentCatalog(): Promise<ExtensionResult<Instrument[]>> {
  return parseExtensionResult(await sendRequest({ type: "get-instrument-catalog" }), isInstrumentList);
}

export async function requestMarketSnapshot(symbol: string): Promise<ExtensionResult<MarketSnapshot>> {
  return parseExtensionResult(await sendRequest({ type: "get-market-snapshot", symbol }), isMarketSnapshot);
}

export async function requestInstrumentNews(
  symbol: string,
  onPreview: (data: InstrumentNews) => void,
): Promise<ExtensionResult<InstrumentNews>> {
  const load = async (cachedSummaryOnly: boolean) => parseExtensionResult(
    await sendRequest({ type: "get-instrument-news", symbol, cachedSummaryOnly }),
    isInstrumentNews,
  );
  const preview = await load(true);
  if (!preview.ok || !preview.data.isSummaryPending) return preview;

  onPreview(preview.data);
  const result = await load(false);
  return result.ok ? result : { ok: true, data: { ...preview.data, isSummaryPending: false } };
}

async function sendRequest(request: ExtensionRequest): Promise<unknown> {
  try {
    const response: unknown = await browser.runtime.sendMessage(request);
    return response;
  } catch (error) {
    // Happens when the extension was reloaded or updated while this page stayed open.
    console.warn("IOL Insights could not reach its background worker", error);
    return null;
  }
}
