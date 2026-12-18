import { describe, expect, it } from "vitest";
import type { DailyCandle, InstrumentDetails, Quote } from "../../iol/index.js";
import { UnsupportedInstrumentError, buildMarketSnapshot } from "./market-snapshot.js";

const details: InstrumentDetails = {
  symbol: "GGAL",
  name: "Grupo Financiero Galicia S.A",
  type: "stock",
  currency: "ARS",
};

const quote: Quote = {
  lastPrice: 4932.5,
  open: 4890,
  high: 4997.5,
  low: 4850,
  tradedAmount: 8_849_044_920,
  operationsCount: 6991,
  tradingDate: "2026-12-11",
  updatedAt: "2026-12-11T21:00:01.730Z",
};

function candle(date: string, close: number): DailyCandle {
  return { date, open: close, high: close, low: close, close, volume: 0 };
}

describe("buildMarketSnapshot", () => {
  it("compares the last price against the previous session close", () => {
    const dailyHistory = [
      candle("2026-12-11", 4932.5),
      candle("2026-12-09", 4772.5),
      candle("2026-12-10", 4887.5),
    ];

    const snapshot = buildMarketSnapshot({ details, quote, dailyHistory });

    expect(snapshot.quote.previousClose).toBe(4887.5);
    expect(snapshot.quote.changePercent).toBeCloseTo(0.9207, 4);
    expect(snapshot.dailyHistory.map((item) => item.date)).toEqual([
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
    ]);
  });

  it("reports no change when there is no previous session", () => {
    const snapshot = buildMarketSnapshot({ details, quote, dailyHistory: [candle("2026-12-11", 4932.5)] });

    expect(snapshot.quote.previousClose).toBeNull();
    expect(snapshot.quote.changePercent).toBeNull();
  });

  it("rejects instruments outside stocks and CEDEARs", () => {
    const bond: InstrumentDetails = { ...details, symbol: "AL30", type: null };

    expect(() => buildMarketSnapshot({ details: bond, quote, dailyHistory: [] })).toThrow(
      UnsupportedInstrumentError,
    );
  });
});
