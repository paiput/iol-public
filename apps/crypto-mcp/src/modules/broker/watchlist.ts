import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Decimal } from "decimal.js";
import { z } from "zod";
import { readOnly, respond } from "../../shared/tools.js";
import { ProviderError } from "../../shared/http.js";
import type { BrokerApi } from "./api.js";
import { symbol } from "./inputs.js";
import { catalogKey, createWatchlistMarketReader, marketSymbol } from "./watchlist-market.js";
import { priceChange } from "./watchlist-history.js";

const text = z
  .string()
  .trim()
  .nullish()
  .transform((value) => value ?? "");
const number = z.number().nullish();
const list = z.array(
  z.object({
    items: z.array(
      z.object({
        symbol,
        market: text,
        name: text,
        asset_type: text,
        quote: z
          .object({
            last_price: number,
            change_percent: number,
            traded_quantity: number,
            volume: number,
            best_ask: number,
            best_bid: number,
            currency: text,
            last_updated: text,
          })
          .nullish(),
      }),
    ),
  }),
);

const portfolio = z.object({
  account: z.enum(["AR", "US"]),
  positions_count: z.int().nonnegative().optional(),
  positions: z.array(
    z.object({
      instrument: z.object({ symbol, name: text, type: text, exchange: text, currency: text }),
      market_value: z.object({ current_price: number, price_change_percent: number }),
      profit_loss: z.object({ unrealized_pl_percent: number }).nullish(),
      portfolio_weight_percent: number,
    }),
  ),
});

const decimal = z
  .string()
  .regex(/^-?\d+(\.\d+)?$/)
  .nullable();
const quote = z.object({
  symbol,
  market: z.string(),
  currency: z.string(),
  assetType: z.string(),
  name: z.string(),
  lastPrice: decimal,
  changePercent: decimal,
  buyPrice: decimal,
  sellPrice: decimal,
  volume: decimal,
  updatedAt: z.iso.datetime().nullable(),
  returnPercent: decimal,
});
const watchlistSnapshot = z.object({
  quotes: z.array(quote),
  marketQuotes: z.array(quote.extend({
    returnPercent: z.null(),
    changePercent7d: decimal.optional(),
    changePercent30d: decimal.optional(),
    changePercent1y: decimal.optional(),
  })).default([]),
  catalog: z.array(catalogKey).default([]),
  portfolioReturnPercent: decimal,
  unavailable: z.array(z.enum(["watchlists", "AR", "US"])),
});

type Portfolio = z.infer<typeof portfolio>;
type Quote = z.infer<typeof quote>;

function decimalString(value?: number | null) {
  return value == null ? null : new Decimal(value).toFixed();
}

function positive(value?: number | null) {
  return value && value > 0 ? decimalString(value) : null;
}

function timestamp(value?: string) {
  if (!value || !z.iso.datetime({ offset: true }).safeParse(value).success) return null;
  return new Date(value).toISOString();
}

// Weights reflect current values. Reconstruct the previous value of the same basket,
// excluding cash and trading flows. This is an estimate, not a broker-reported return.
function basketChange(snapshot: Portfolio) {
  let current = new Decimal(0);
  let previous = new Decimal(0);
  for (const item of snapshot.positions) {
    const weight = item.portfolio_weight_percent;
    const change = item.market_value.price_change_percent;
    if (weight == null || weight < 0 || change == null || change <= -100) return null;
    current = current.plus(weight);
    previous = previous.plus(new Decimal(weight).div(new Decimal(change).div(100).plus(1)));
  }
  if (current.minus(100).abs().gt(0.1) || previous.isZero()) return null;
  return current.div(previous).minus(1).times(100).toFixed(2);
}

async function fetchAccountQuotes(api: BrokerApi) {
  const quotes = new Map<string, Quote>();
  const unavailable: z.infer<typeof watchlistSnapshot>["unavailable"] = [];
  let portfolioReturnPercent: string | null = null;
  const [favorites, argentina, usa] = await Promise.allSettled([
    api.query("/watchlists").then((data) => list.parse(data)),
    api
      .query("/accounts/AR/positions", { valuation_currency: "ARS" })
      .then((data) => portfolio.parse(data)),
    api.query("/accounts/US/positions").then((data) => portfolio.parse(data)),
  ]);
  if (favorites.status === "fulfilled") {
    for (const { items } of favorites.value)
      for (const item of items) {
        const value = item.quote;
        const key = JSON.stringify([item.market, item.symbol, value?.currency ?? "", item.asset_type]);
        const updatedAt = timestamp(value?.last_updated);
        const prior = quotes.get(key);
        if (prior && (prior.updatedAt ?? "") >= (updatedAt ?? "")) continue;
        quotes.set(key, {
          symbol: item.symbol,
          market: item.market,
          name: item.name,
          assetType: item.asset_type,
          currency: value?.currency ?? "",
          lastPrice: positive(value?.last_price),
          changePercent: decimalString(value?.change_percent),
          volume: decimalString(value?.traded_quantity ?? value?.volume),
          buyPrice: positive(value?.best_ask),
          sellPrice: positive(value?.best_bid),
          updatedAt,
          returnPercent: null,
        });
      }
  } else unavailable.push("watchlists");
  for (const [country, result] of [
    ["AR", argentina],
    ["US", usa],
  ] as const) {
    if (
      result.status !== "fulfilled" ||
      result.value.account !== country ||
      (result.value.positions_count !== undefined &&
        result.value.positions_count !== result.value.positions.length)
    ) {
      unavailable.push(country);
      continue;
    }
    if (country === "AR") portfolioReturnPercent = basketChange(result.value);
    for (const { instrument, market_value, profit_loss } of result.value.positions) {
      const key = JSON.stringify([
        instrument.exchange,
        instrument.symbol,
        instrument.currency,
        instrument.type,
      ]);
      const favorite = quotes.get(key);
      const returnPercent = decimalString(profit_loss?.unrealized_pl_percent);
      if (favorite) {
        quotes.set(key, { ...favorite, returnPercent });
        continue;
      }
      quotes.set(key, {
        symbol: instrument.symbol,
        market: instrument.exchange,
        name: instrument.name,
        assetType: instrument.type,
        currency: instrument.currency,
        lastPrice: positive(market_value.current_price),
        changePercent: decimalString(market_value.price_change_percent),
        volume: null,
        buyPrice: null,
        sellPrice: null,
        updatedAt: null,
        returnPercent,
      });
    }
  }
  return { quotes: [...quotes.values()], portfolioReturnPercent, unavailable };
}

export function createWatchlistReader(api: BrokerApi) {
  const readMarket = createWatchlistMarketReader(api);
  return async (symbols: string[] = []) => {
    const [account, market] = await Promise.all([fetchAccountQuotes(api), readMarket(symbols)]);
    if (account.unavailable.length === 3 && !market.marketQuotes.length)
      throw new ProviderError("No se pudo consultar la lista de IOL.");
    const marketQuotes = market.marketQuotes.map((item) => ({
      symbol: item.symbol,
      market: item.market,
      name: item.name,
      assetType: item.assetType,
      currency: item.currency,
      lastPrice: positive(item.prices.current),
      changePercent: decimalString(item.change?.percent) ??
        priceChange(item.prices.current, item.prices.previous_close),
      ...item.history,
      volume: decimalString(item.volume.shares),
      buyPrice: null,
      sellPrice: null,
      updatedAt: timestamp(item.last_updated ?? undefined),
      returnPercent: null,
    }));
    return { ...account, marketQuotes, catalog: market.catalog };
  };
}

export function registerWatchlist(server: McpServer, read: (symbols?: string[]) => Promise<unknown>) {
  server.registerTool(
    "get_iol_watchlist",
    {
      description:
        "Consultá favoritos y posiciones de Argentina y EE. UU., sin importes de cartera. La variación diaria de la cartera argentina es estimada y excluye efectivo y flujos. Las cotizaciones de mercado incluyen SPY, AAPL y GGAL con variaciones diarias, de 7 días, 30 días y 1 año cuando están disponibles.",
      annotations: readOnly,
      inputSchema: z.strictObject({
        symbols: z.array(marketSymbol).max(30).optional().describe("Hasta 30 símbolos, como BCBA:SPY o NASDAQ:AAPL. No modifica tus favoritos."),
      }),
    },
    ({ symbols }) =>
      respond(async () => watchlistSnapshot.parse(await read(symbols?.map((key) => key.toUpperCase())))),
  );
}
