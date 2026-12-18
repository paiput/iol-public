import type { DailyCandle, HistoryRow } from "./types.js";

// The latest row of each session carries that session's open, high, low, close and total volume:
// in the unadjusted series it is the closing snapshot that follows the individual trades.
export function toDailyCandles(rows: readonly HistoryRow[]): DailyCandle[] {
  const latestRowByDate = new Map<string, HistoryRow>();

  for (const row of rows) {
    const currentLatest = latestRowByDate.get(row.date);
    if (!currentLatest || row.localDateTime > currentLatest.localDateTime) {
      latestRowByDate.set(row.date, row);
    }
  }

  return [...latestRowByDate.values()]
    .sort((first, second) => first.date.localeCompare(second.date))
    .map(({ date, open, high, low, close, volume }) => ({ date, open, high, low, close, volume }));
}
