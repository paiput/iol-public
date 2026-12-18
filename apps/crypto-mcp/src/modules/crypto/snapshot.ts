import { Decimal } from "decimal.js";
import { z } from "zod";

// Match Ripio Trade assets by provider ID as several unrelated tokens share a symbol.
const coinIds = new Map([
  ["BTC", "bitcoin"],
  ["ETH", "ethereum"],
  ["USDC", "usd-coin"],
  ["CELO", "celo"],
  ["DOT", "polkadot"],
  ["EURC", "euro-coin"],
  ["HYPE", "hyperliquid"],
  ["LINK", "chainlink"],
  ["LTC", "litecoin"],
  ["PAXG", "pax-gold"],
  ["POL", "polygon-ecosystem-token"],
  ["PYUSD", "paypal-usd"],
  ["RPC", "ripio-coin"],
  ["SOL", "solana"],
  ["TRX", "tron"],
  ["UNI", "uniswap"],
  ["USDT", "tether"],
  ["WBRL", "brazilian-real"],
  ["WLD", "worldcoin-wld"],
  ["ZK", "zksync"],
]);

const ids = Array.from(coinIds.values()).join(",");
const change = z.number().min(-100).transform((value) => new Decimal(value).toFixed()).nullable().catch(null);
const market = z.object({
  id: z.string(),
  symbol: z.string().toUpperCase(),
  current_price: z.number().positive(),
  last_updated: z.iso.datetime({ offset: true }),
  price_change_percentage_24h_in_currency: change,
  price_change_percentage_7d_in_currency: change,
  price_change_percentage_30d_in_currency: change,
  price_change_percentage_1y_in_currency: change,
});

type Currency = "ARS" | "USD";

function isRecent(updatedAt: string) {
  const age = Date.now() - Date.parse(updatedAt);
  return age >= -30_000 && age <= 15 * 60_000;
}

function parseQuotes(data: unknown, currency: Currency) {
  return z.array(z.unknown()).parse(data).flatMap((row) => {
    const result = market.safeParse(row);
    if (!result.success) return [];
    const item = result.data;
    if (coinIds.get(item.symbol) !== item.id || !isRecent(item.last_updated)) return [];
    return [{
      symbol: item.symbol,
      currency,
      lastPrice: new Decimal(item.current_price).toFixed(),
      changePercent24h: item.price_change_percentage_24h_in_currency,
      changePercent7d: item.price_change_percentage_7d_in_currency,
      changePercent30d: item.price_change_percentage_30d_in_currency,
      changePercent1y: item.price_change_percentage_1y_in_currency,
      updatedAt: item.last_updated,
    }];
  });
}

function retryDelay(header: string | null) {
  if (!header) return 0;
  const delay = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
  return Number.isFinite(delay) ? delay : 0;
}

function createCurrencyReader(currency: Currency) {
  const url = `https://api.coingecko.com/api/v3/coins/markets?vs_currency=${currency.toLowerCase()}&ids=${ids}&price_change_percentage=24h,7d,30d,1y`;
  let quotes: ReturnType<typeof parseQuotes> = [];
  let nextAttempt = 0;
  let backoff = 60_000;
  let pending: Promise<void> | undefined;

  async function refresh() {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(8_000), redirect: "error" });
      if (response.ok) {
        const batch = parseQuotes(await response.json(), currency);
        if (batch.length) {
          quotes = batch;
          nextAttempt = Date.now() + 4 * 60_000;
          backoff = 60_000;
          return;
        }
      } else if (response.status === 429) {
        nextAttempt = Date.now() + retryDelay(response.headers.get("retry-after"));
      }
    } catch {
      // Keep recent prices during outages and retry on demand, independently per currency.
    }
    nextAttempt = Math.max(nextAttempt, Date.now() + backoff);
    backoff = Math.min(backoff * 2, 5 * 60_000);
  }

  return async () => {
    if (Date.now() >= nextAttempt) {
      pending ??= refresh().finally(() => {
        pending = undefined;
      });
      await pending;
    }
    return quotes.filter((quote) => isRecent(quote.updatedAt));
  };
}

export function createSnapshotReader() {
  const readUsd = createCurrencyReader("USD");
  const readArs = createCurrencyReader("ARS");
  return async () => {
    const [usd, ars] = await Promise.all([readUsd(), readArs()]);
    return { quotes: [...usd, ...ars], source: "CoinGecko" };
  };
}
