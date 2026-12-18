import type { MarketSnapshot } from "@iol/api-contracts";
import { addDays, currentBuenosAiresDate } from "../../../shared/dates.js";
import {
  fetchDailyHistory,
  fetchInstrumentDetails,
  fetchQuote,
  type DailyCandle,
  type InstrumentDetails,
  type Quote,
} from "../../iol/index.js";

const HISTORY_LOOKBACK_DAYS = 180;

export class UnsupportedInstrumentError extends Error {
  override name = "UnsupportedInstrumentError";

  constructor(symbol: string) {
    super(`Instrument ${symbol} is neither a stock nor a CEDEAR`);
  }
}

interface MarketSnapshotSources {
  readonly details: InstrumentDetails;
  readonly quote: Quote;
  readonly dailyHistory: readonly DailyCandle[];
}

export async function fetchMarketSnapshot(symbol: string): Promise<MarketSnapshot> {
  const today = currentBuenosAiresDate();
  const [details, quote, dailyHistory] = await Promise.all([
    fetchInstrumentDetails(symbol),
    fetchQuote(symbol),
    fetchDailyHistory(symbol, {
      from: addDays(today, -HISTORY_LOOKBACK_DAYS),
      toExclusive: addDays(today, 1),
    }),
  ]);

  return buildMarketSnapshot({ details, quote, dailyHistory });
}

export function buildMarketSnapshot({
  details,
  quote,
  dailyHistory,
}: MarketSnapshotSources): MarketSnapshot {
  if (!details.type) {
    throw new UnsupportedInstrumentError(details.symbol);
  }

  const sortedHistory = [...dailyHistory].sort((first, second) => first.date.localeCompare(second.date));
  const previousClose = findPreviousClose(sortedHistory, quote.tradingDate);

  return {
    instrument: { symbol: details.symbol, name: details.name, type: details.type },
    currency: details.currency,
    quote: {
      lastPrice: quote.lastPrice,
      previousClose,
      changePercent: calculateChangePercent(quote.lastPrice, previousClose),
      open: quote.open,
      high: quote.high,
      low: quote.low,
      tradedAmount: quote.tradedAmount,
      operationsCount: quote.operationsCount,
      updatedAt: quote.updatedAt,
    },
    dailyHistory: sortedHistory,
  };
}

function findPreviousClose(sortedHistory: readonly DailyCandle[], tradingDate: string): number | null {
  const previousSessions = sortedHistory.filter((candle) => candle.date < tradingDate);
  return previousSessions.at(-1)?.close ?? null;
}

function calculateChangePercent(lastPrice: number, previousClose: number | null): number | null {
  if (!previousClose) {
    return null;
  }
  return ((lastPrice - previousClose) / previousClose) * 100;
}
