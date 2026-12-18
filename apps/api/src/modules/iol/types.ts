import type { Currency, DailyCandle } from "@iol/api-contracts";
import type { InstrumentType } from "@iol/tickers";

export type { Currency, DailyCandle };

export interface InstrumentDetails {
  readonly symbol: string;
  readonly name: string;
  readonly type: InstrumentType | null;
  readonly currency: Currency;
}

export interface Quote {
  readonly lastPrice: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly tradedAmount: number;
  readonly operationsCount: number;
  readonly tradingDate: string;
  readonly updatedAt: string;
}

export interface HistoryRow extends DailyCandle {
  readonly localDateTime: string;
}

export interface DateRange {
  readonly from: string;
  readonly toExclusive: string;
}

export interface IolSession {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly accessTokenExpiresAt: number;
  readonly refreshTokenExpiresAt: number;
}
