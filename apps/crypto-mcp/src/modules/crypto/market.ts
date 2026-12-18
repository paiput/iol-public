import { Decimal as DecimalNumber } from "decimal.js";
import { z } from "zod";
import { ProviderError, request } from "../../shared/http.js";

const tickersUrl = "https://api.ripio.com/trade/public/tickers";
const Decimal = DecimalNumber.clone({ precision: 48 });
const maxAgeMs = 15 * 60_000;
const decimalText = z
  .union([z.string().regex(/^[+-]?\d+(?:\.\d+)?$/), z.number()])
  .transform((value) => new Decimal(value));
const ticker = z.object({
  volume: decimalText
    .refine((value) => value.gte(0))
    .optional()
    .catch(undefined),
  last: decimalText
    .refine((value) => value.gt(0))
    .optional()
    .catch(undefined),
  price_change_percent_24h: decimalText
    .refine((value) => value.gt(-100))
    .optional()
    .catch(undefined),
  pair: z.string(),
  bid: z.number().positive(),
  ask: z.number().positive(),
  date: z.iso.datetime({ offset: true }),
  is_frozen: z.literal(false),
});

type Ticker = z.infer<typeof ticker>;
type Holding = { symbol: string; quantity: string };

async function fetchMarket() {
  const response = await request(tickersUrl);
  const { data } = z.object({ data: z.array(z.unknown()) }).parse(await response.json());
  const prices = new Map<string, Ticker>();
  for (const row of data) {
    const parsed = ticker.safeParse(row);
    if (!parsed.success) continue;
    const item = parsed.data;
    if (item.ask >= item.bid) {
      prices.set(item.pair, item);
    }
  }
  return prices;
}

// Ripio rate-limits back-to-back requests, including calls from the same conversation.
export function createMarketReader() {
  let pending: Promise<Map<string, Ticker>> | undefined;
  let expiresAt = 0;
  return () => {
    if (!pending || Date.now() >= expiresAt) {
      expiresAt = Date.now() + 15_000;
      pending = fetchMarket().catch((error: unknown) => {
        pending = undefined;
        throw error;
      });
    }
    return pending;
  };
}

function recentPrice(prices: Map<string, Ticker>, pair: string) {
  const price = prices.get(pair);
  if (!price) return;
  const age = Date.now() - Date.parse(price.date);
  return age >= -30_000 && age <= maxAgeMs ? price : undefined;
}

// Compound the 24-hour returns of both legs when the ARS price is synthetic.
function marketStats(legs: Ticker[]) {
  let last: DecimalNumber | undefined = new Decimal(1);
  let growth: DecimalNumber | undefined = new Decimal(1);
  for (const leg of legs) {
    last = leg.last ? last?.times(leg.last) : undefined;
    const change = leg.price_change_percent_24h;
    growth = change ? growth?.times(change.div(100).plus(1)) : undefined;
  }
  return {
    volume24h: legs[0].volume?.toFixed() ?? null,
    lastPrice: last?.toFixed() ?? null,
    changePercent24h: growth?.minus(1).times(100).toFixed(2) ?? null,
  };
}

function availableQuote(prices: Map<string, Ticker>, symbol: string) {
  const direct = recentPrice(prices, `${symbol}_ARS`);
  const base = recentPrice(prices, `${symbol}_USDC`);
  const bridge = recentPrice(prices, "USDC_ARS");
  const legs = direct ? [direct] : base && bridge ? [base, bridge] : [];
  if (!legs.length) return undefined;
  const price = (side: "ask" | "bid") =>
    legs.reduce((total, leg) => total.times(leg[side]), new Decimal(1)).toFixed();

  return {
    symbol,
    currency: "ARS",
    ...marketStats(legs),
    buyPrice: price("ask"),
    sellPrice: price("bid"),
    legs: legs.map(({ pair, date }) => ({ pair, updatedAt: date })),
  };
}

export function quoteInPesos(prices: Map<string, Ticker>, symbol: string) {
  const quote = availableQuote(prices, symbol);
  if (!quote) {
    throw new ProviderError(
      `Ripio Trade no tiene una referencia reciente y válida de ${symbol} en ARS.`,
    );
  }
  return quote;
}

export function watchlist(prices: Map<string, Ticker>) {
  const candidates = new Set<string>();
  for (const pair of prices.keys()) {
    const match = /^([A-Z0-9]{1,16})_(ARS|USDC)$/.exec(pair);
    if (!match || match[1] === "ARS") continue;
    if (match[2] === "ARS" || prices.has("USDC_ARS")) candidates.add(match[1]);
  }
  const symbols = Array.from(candidates).sort();
  const quotes = symbols.flatMap((symbol) => availableQuote(prices, symbol) ?? []);
  return { ...reference, symbols, quotes };
}

export const reference = {
  source: tickersUrl,
  notice:
    "Referencia de Ripio Trade, sin comisiones, impuestos ni profundidad de mercado. No es un precio operable de IOL cripto.",
};

export function simulateTrade(
  prices: Map<string, Ticker>,
  symbol: string,
  side: "buy" | "sell",
  amount: string,
) {
  const quote = quoteInPesos(prices, symbol);
  const isBuy = side === "buy";
  const estimated = isBuy
    ? new Decimal(amount).div(quote.buyPrice).toFixed(8, Decimal.ROUND_DOWN)
    : new Decimal(amount).times(quote.sellPrice).toFixed(2, Decimal.ROUND_DOWN);
  if (new Decimal(estimated).isZero()) {
    throw new ProviderError("El monto es demasiado chico para la precisión de esta simulación.");
  }
  return {
    ...reference,
    quote,
    side,
    amount,
    inputCurrency: isBuy ? "ARS" : symbol,
    estimated,
    outputCurrency: isBuy ? symbol : "ARS",
    executed: false,
  };
}

type BrokerPositions = { valueARS: number | string; source: string };

export function valueHoldings(
  prices: Map<string, Ticker>,
  holdings: Holding[],
  brokerPositions?: BrokerPositions,
) {
  const positions = holdings.map(({ symbol, quantity }) => {
    const quote = quoteInPesos(prices, symbol);
    return { ...quote, quantity, valueARS: new Decimal(quantity).times(quote.sellPrice).toFixed(2) };
  });
  const crypto = Decimal.sum(...positions.map(({ valueARS }) => valueARS));
  const result = { ...reference, positions, cryptoValueARS: crypto.toFixed(2) };
  if (!brokerPositions) return result;
  const broker = new Decimal(brokerPositions.valueARS).toDecimalPlaces(2);
  const total = crypto.plus(broker);
  return {
    ...result,
    brokerSource: brokerPositions.source,
    brokerPositionsARS: broker.toFixed(2),
    combinedValueARS: total.toFixed(2),
    cryptoPercent: total.isZero() ? null : crypto.div(total).times(100).toFixed(2),
  };
}
