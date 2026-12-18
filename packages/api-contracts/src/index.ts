import type { Instrument } from "@iol/tickers";

export type Currency = "ARS" | "USD";

export interface DailyCandle {
  readonly date: string;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
  readonly volume: number;
}

export interface MarketQuote {
  readonly lastPrice: number;
  readonly previousClose: number | null;
  readonly changePercent: number | null;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly tradedAmount: number;
  readonly operationsCount: number;
  readonly updatedAt: string;
}

export interface MarketSnapshot {
  readonly instrument: Instrument;
  readonly currency: Currency;
  readonly quote: MarketQuote;
  readonly dailyHistory: readonly DailyCandle[];
}

export interface InstrumentCatalogResponse {
  readonly instruments: readonly Instrument[];
}

export interface NewsArticle {
  readonly publisher: string;
  readonly title: string;
  readonly url: string;
  readonly publishedAt: string;
  readonly excerpt: string;
}

export interface InstrumentNews {
  readonly articles: readonly NewsArticle[];
  readonly isPartial: boolean;
  readonly summary: string | null;
  readonly isSummaryPending: boolean;
}

export type ApiErrorCode =
  | "invalid_symbol"
  | "instrument_not_found"
  | "not_found"
  | "upstream_error"
  | "internal_error";

export interface ApiErrorResponse {
  readonly error: ApiErrorCode;
}
