import { describe, expect, it } from "vitest";
import { toDailyCandles } from "./history.js";
import type { HistoryRow } from "./types.js";

function row(localDateTime: string, close: number, volume: number): HistoryRow {
  return {
    localDateTime,
    date: localDateTime.slice(0, 10),
    open: 30280,
    high: 30280,
    low: 29760,
    close,
    volume,
  };
}

describe("toDailyCandles", () => {
  it("builds one candle per session from the closing snapshot of trade-by-trade rows", () => {
    const rows = [
      row("2026-12-11T18:00:01.643", 29880, 73187),
      row("2026-12-11T17:57:59", 29760, 14),
      row("2026-12-11T10:30:27", 30280, 8),
      row("2026-12-10T18:00:01.2", 30680, 81234),
      row("2026-12-10T11:02:10", 30500, 5),
    ];

    expect(toDailyCandles(rows)).toEqual([
      { date: "2026-12-10", open: 30280, high: 30280, low: 29760, close: 30680, volume: 81234 },
      { date: "2026-12-11", open: 30280, high: 30280, low: 29760, close: 29880, volume: 73187 },
    ]);
  });

  it("keeps daily rows from the adjusted series as they are", () => {
    const rows = [row("2026-12-11T18:00:01.73", 4932.5, 1798370), row("2026-12-10T18:00:02.66", 4887.5, 3416022)];

    expect(toDailyCandles(rows).map((candle) => [candle.date, candle.close])).toEqual([
      ["2026-12-10", 4887.5],
      ["2026-12-11", 4932.5],
    ]);
  });
});
