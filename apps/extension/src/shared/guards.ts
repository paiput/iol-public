import type { DailyCandle, InstrumentNews, MarketSnapshot, NewsArticle } from "@iol/api-contracts";
import type { Instrument } from "@iol/tickers";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isInstrument(value: unknown): value is Instrument {
  return (
    isRecord(value) &&
    typeof value.symbol === "string" &&
    typeof value.name === "string" &&
    (value.type === "stock" || value.type === "cedear")
  );
}

export function isInstrumentList(value: unknown): value is Instrument[] {
  return Array.isArray(value) && value.every(isInstrument);
}

export function isInstrumentNews(value: unknown): value is InstrumentNews {
  return (
    isRecord(value) &&
    typeof value.isPartial === "boolean" &&
    typeof value.isSummaryPending === "boolean" &&
    (value.summary === null || typeof value.summary === "string") &&
    Array.isArray(value.articles) &&
    value.articles.every(isNewsArticle)
  );
}

function isNewsArticle(value: unknown): value is NewsArticle {
  return (
    isRecord(value) &&
    typeof value.publisher === "string" &&
    typeof value.title === "string" &&
    typeof value.excerpt === "string" &&
    typeof value.url === "string" &&
    URL.parse(value.url)?.protocol === "https:" &&
    typeof value.publishedAt === "string" &&
    Number.isFinite(Date.parse(value.publishedAt))
  );
}

export function isMarketSnapshot(value: unknown): value is MarketSnapshot {
  if (!isRecord(value) || !isRecord(value.quote) || !Array.isArray(value.dailyHistory)) {
    return false;
  }

  const { quote } = value;
  return (
    isInstrument(value.instrument) &&
    (value.currency === "ARS" || value.currency === "USD") &&
    hasFiniteNumbers(quote, ["lastPrice", "open", "high", "low", "tradedAmount", "operationsCount"]) &&
    isNullableFiniteNumber(quote.previousClose) &&
    isNullableFiniteNumber(quote.changePercent) &&
    typeof quote.updatedAt === "string" &&
    value.dailyHistory.every(isDailyCandle)
  );
}

function isDailyCandle(value: unknown): value is DailyCandle {
  return (
    isRecord(value) &&
    typeof value.date === "string" &&
    hasFiniteNumbers(value, ["open", "high", "low", "close", "volume"])
  );
}

function hasFiniteNumbers(record: Record<string, unknown>, keys: readonly string[]): boolean {
  return keys.every((key) => Number.isFinite(record[key]));
}

function isNullableFiniteNumber(value: unknown): boolean {
  return value === null || Number.isFinite(value);
}
