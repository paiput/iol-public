import { Decimal } from "decimal.js";
import { z } from "zod";
import type { BrokerApi } from "./api.js";
import { currency, instrument } from "./inputs.js";

const day = 86_400_000;
const maxGap = 5 * day;
const instant = z.iso.datetime({ offset: true });
const series = z.object({
  ...instrument,
  currency: currency.optional(),
  total_bars: z.int().nonnegative(),
  bars: z.array(z.unknown()),
});
const bar = z.object({ ...instrument, currency }).partial().extend({
  datetime: instant,
  close: z.number().positive(),
});
const buenosAires = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
const newYork = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });

type Quote = Pick<z.infer<typeof series>, "market" | "symbol"> & {
  currency: z.infer<typeof currency>;
  last_updated?: string | null;
  prices: { current: number };
};
type Close = { at: number; price: number };
type Baselines = { week?: Decimal; month?: Decimal; year?: Decimal };

// Trading dates, not settlement dates. Only adjust when the raw series still
// shows the corresponding split, so an adjusted feed won't be corrected twice.
const splits = new Map([
  ["BCBA:SPY:ARS", { before: "2026-05-28", after: "2026-05-29", factor: 3 }],
  ["BCBA:YPFD:ARS", { before: "2026-07-31", after: "2026-08-03", factor: 10 }],
]);

function listing(quote: Quote) {
  return `${quote.market}:${quote.symbol}:${quote.currency}`;
}

function matches(quote: Quote, item: Partial<Pick<Quote, "market" | "symbol" | "currency">>) {
  return (
    (item.market === undefined || item.market === quote.market) &&
    (item.symbol === undefined || item.symbol === quote.symbol) &&
    (item.currency === undefined || item.currency === quote.currency)
  );
}

function previousYear(date: number) {
  const previous = new Date(date);
  const month = previous.getUTCMonth();
  previous.setUTCFullYear(previous.getUTCFullYear() - 1);
  if (previous.getUTCMonth() !== month) previous.setUTCDate(0);
  return previous.getTime();
}

function isoDate(date: number) {
  return new Date(date).toISOString().slice(0, 10);
}

function readCloses(result: unknown, quote: Quote) {
  const data = series.parse(result);
  if (!matches(quote, data) || data.total_bars !== data.bars.length) return;

  // IOL identifies each listing by market and symbol. Its bars usually omit
  // currency, so only attach them to that listing's validated T1 quote.
  const exchange = quote.market === "BCBA" ? buenosAires : newYork;
  const closes = new Map<number, Close>();
  for (const row of data.bars) {
    const parsed = bar.safeParse(row);
    if (!parsed.success || !matches(quote, parsed.data)) continue;
    const at = Date.parse(parsed.data.datetime);
    const session = Date.parse(exchange.format(at));
    const previous = closes.get(session);
    if (!previous || at > previous.at) closes.set(session, { at, price: parsed.data.close });
  }
  return closes.size ? closes : undefined;
}

async function fetchBaselines(api: BrokerApi, quote: Quote, date: number, signal: AbortSignal) {
  const week = date - 7 * day;
  const year = previousYear(date);
  // Some US sessions end after midnight UTC. Exclude the recent intraday feed.
  const result = await api.query(
    `/market-data/${quote.symbol}/bars`,
    {
      market: quote.market,
      from: isoDate(year - maxGap) + " 00:00:00",
      to: isoDate(week + day) + " 23:59:59",
    },
    signal,
  );
  const closes = readCloses(result, quote);
  if (!closes) return;
  const split = splits.get(listing(quote));
  const baseline = (target: number) => {
    for (let session = target; session >= target - maxGap; session -= day) {
      const close = closes.get(session);
      if (!close) continue;
      const price = new Decimal(close.price);
      if (split && session < Date.parse(split.after) && date >= Date.parse(split.after)) {
        const before = closes.get(Date.parse(split.before));
        const after = closes.get(Date.parse(split.after));
        if (!before || !after) return;
        const observedRatio = before.price / after.price;
        if (Math.abs(observedRatio - split.factor) < Math.abs(observedRatio - 1)) {
          return price.div(split.factor);
        }
      }
      return price;
    }
  };
  return { week: baseline(week), month: baseline(date - 30 * day), year: baseline(year) };
}

export function priceChange(current: number, previous?: number | Decimal | null) {
  if (previous == null || new Decimal(previous).lte(0)) return null;
  return new Decimal(current).minus(previous).times(100).div(previous).toDecimalPlaces(8).toFixed();
}

export function createWatchlistHistoryReader(api: BrokerApi) {
  const cache = new Map<string, { expiresAt: number; pending: Promise<Baselines | undefined> }>();
  return async (quote: Quote, signal: AbortSignal) => {
    const timestamp = instant.safeParse(quote.last_updated);
    if (!timestamp.success) return;
    const calendar = quote.market === "BCBA" ? buenosAires : newYork;
    const session = calendar.format(Date.parse(timestamp.data));
    const key = `${listing(quote)}:${session}`;
    let entry = cache.get(key);
    if (!entry || entry.expiresAt <= Date.now()) {
      cache.delete(key);
      if (cache.size >= 256) {
        const oldest = cache.keys().next().value;
        if (oldest) cache.delete(oldest);
      }
      const pending = fetchBaselines(api, quote, Date.parse(session), signal).catch(() => undefined);
      entry = { expiresAt: Date.now() + 6 * 60 * 60_000, pending };
      cache.set(key, entry);
    }
    const values = await entry.pending;
    if (!values) {
      entry.expiresAt = Math.min(entry.expiresAt, Date.now() + 60_000);
      return;
    }
    const price = quote.prices.current;
    return {
      changePercent7d: priceChange(price, values.week),
      changePercent30d: priceChange(price, values.month),
      changePercent1y: priceChange(price, values.year),
    };
  };
}
