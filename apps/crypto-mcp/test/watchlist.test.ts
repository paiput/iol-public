import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { createServerFactory } from "../src/server.js";

const ok = (data: unknown) => Response.json({ data, error: null });

async function connect(context: TestContext, factory: ReturnType<typeof createServerFactory>) {
  const [left, right] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await factory("activity").connect(right);
  await client.connect(left);
  context.after(() => client.close());
  return (symbols?: string[]) =>
    client.callTool({ name: "get_iol_watchlist", arguments: symbols ? { symbols } : {} });
}

function quote(market: string, symbol: string) {
  return {
    market,
    symbol,
    settlement_term: "T1",
    currency: market === "BCBA" ? "ARS" : "USD",
    prices: { current: 100.25 },
    change: { percent: -1.5 },
    volume: { shares: 420, amount: 987654 },
    last_updated: "2026-12-10T15:00:00-03:00",
    private_field: "must-not-leak",
  };
}

test("activity reads distinct local and US quotes without favorites and only caches market data", async (context) => {
  const factory = createServerFactory("test");
  const read = await connect(context, factory);
  const requests: string[] = [];
  context.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const { pathname, search, searchParams } = new URL(url);
    requests.push(`${init.method} ${pathname}${search}`);
    if (pathname.endsWith("/watchlists")) return ok([]);
    if (pathname.endsWith("/positions"))
      return ok({ account: pathname.includes("/AR/") ? "AR" : "US", positions: [] });
    if (pathname.endsWith("/assets/QQQ"))
      return ok({
        market: "NASDAQ",
        symbol: "QQQ",
        currency: "USD",
        name: "QQQ",
        asset_type: "FONDOS COTIZ.",
      });
    if (pathname.endsWith("/screener")) {
      if (searchParams.get("panel") !== "argaccionespanelgeneral")
        return new Response(null, { status: 500 });
      const instrument = { market: "BCBA", currency: "ARS", symbol: "YPFD", name: "YPF" };
      return ok([
        { instrument },
        { instrument: { ...instrument, symbol: "PAMP" } },
        { instrument: { ...instrument, symbol: "../invalid" } },
        { instrument: { ...instrument, market: "NYSE" } },
        { instrument: { ...instrument, currency: "XXX" } },
      ]);
    }
    if (pathname.endsWith("/quote")) {
      const symbol = pathname.split("/")[3];
      if (symbol === "FAIL") return new Response(null, { status: 404 });
      return ok(quote(searchParams.get("market") ?? "", symbol === "WRONG" ? "AAPL" : symbol));
    }
    return new Response(null, { status: 404 });
  });

  for (const invalid of [["SPY"], ["LSE:SPY"], ["BCBA:../orders"], Array(31).fill("BCBA:GGAL")])
    assert.equal((await read(invalid)).isError, true);
  assert.equal(requests.length, 0);

  const result = await read([
    "BCBA:ypfd",
    "BCBA:YPFD",
    "BCBA:SPY",
    "BCBA:FAIL",
    "BCBA:WRONG",
    "NASDAQ:QQQ",
  ]);
  const data = CallToolResultSchema.parse(result).structuredContent;
  assert.ok(data && Array.isArray(data.marketQuotes));
  assert.deepEqual(data.quotes, []);
  assert.equal(data.portfolioReturnPercent, null);
  assert.deepEqual(data.unavailable, []);
  assert.deepEqual(data.catalog, [
    "BCBA:AAPL:ARS:CEDEAR",
    "BCBA:GGAL:ARS:STOCK",
    "BCBA:PAMP:ARS:STOCK",
    "BCBA:SPY:ARS:CEDEAR",
    "BCBA:YPFD:ARS:STOCK",
    "NASDAQ:AAPL:USD:STOCK",
    "NASDAQ:QQQ:USD:ETF",
    "NYSE:SPY:USD:ETF",
  ]);
  assert.equal(data.marketQuotes.length, 7);
  assert.deepEqual(
    data.marketQuotes.find((item) => item.symbol === "YPFD"),
    {
      market: "BCBA",
      symbol: "YPFD",
      currency: "ARS",
      assetType: "STOCK",
      name: "YPF",
      lastPrice: "100.25",
      changePercent: "-1.5",
      volume: "420",
      updatedAt: "2026-12-10T18:00:00.000Z",
      buyPrice: null,
      sellPrice: null,
      returnPercent: null,
    },
  );
  assert.doesNotMatch(JSON.stringify(result), /987654|must-not-leak/);
  const second = await connect(context, factory);
  const next = CallToolResultSchema.parse(await second()).structuredContent;
  assert.ok(next && Array.isArray(next.marketQuotes));
  assert.equal(next.marketQuotes.length, 5);
  assert.ok(!next.marketQuotes.some((item) => item.symbol === "YPFD"));
  assert.doesNotMatch(JSON.stringify(next), /QQQ/);
  assert.deepEqual(requests.filter((url) => url.includes("/SPY/quote")).sort(), [
    "GET /broker/market-data/SPY/quote?market=BCBA&term=T1",
    "GET /broker/market-data/SPY/quote?market=NYSE&term=T1",
  ]);
  assert.equal(requests.filter((url) => url.includes("/YPFD/quote")).length, 1);
  assert.equal(requests.filter((url) => url.endsWith("/watchlists")).length, 2);
  assert.ok(requests.every((request) => request.startsWith("GET ")));
});

test("a market timeout preserves account rows and already completed quotes", async (context) => {
  const read = await connect(context, createServerFactory("test"));
  const deadline = new AbortController();
  const timeout = AbortSignal.timeout;
  context.mock.method(AbortSignal, "timeout", (milliseconds: number) =>
    milliseconds < 8_000 ? deadline.signal : timeout(milliseconds),
  );
  context.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const { pathname } = new URL(url);
    if (pathname.endsWith("/watchlists"))
      return ok([{ items: [{ symbol: "SPY", market: "BCBA", quote: { last_price: 99 } }] }]);
    if (pathname.endsWith("/positions")) return new Response(null, { status: 403 });
    if (pathname.endsWith("/SPY/quote") && url.includes("market=BCBA")) return ok(quote("BCBA", "SPY"));
    if (pathname.endsWith("/screener")) return ok([]);
    setImmediate(() => deadline.abort());
    return new Promise<Response>((_, reject) => init.signal?.addEventListener("abort", () => reject()));
  });
  const data = CallToolResultSchema.parse(await read()).structuredContent;
  assert.ok(data && Array.isArray(data.quotes) && Array.isArray(data.marketQuotes));
  assert.deepEqual(data.unavailable, ["AR", "US"]);
  assert.deepEqual(
    data.quotes.map((item) => item.lastPrice),
    ["99"],
  );
  assert.deepEqual(
    data.marketQuotes.map((item) => item.lastPrice),
    ["100.25"],
  );
});

test("watchlist uses exchange dates, distinct SPY listings and cached closes with fresh prices", async (context) => {
  const read = await connect(context, createServerFactory("test"));
  context.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-12T18:00:00Z") });
  let current = 120;
  const history: string[] = [];
  context.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const { pathname, searchParams } = new URL(url);
    const market = searchParams.get("market") ?? "";
    if (pathname.endsWith("/SPY/quote")) return ok({
      ...quote(market, "SPY"),
      last_updated: "2026-12-12T15:00:00-03:00",
      prices: { current, previous_close: 100 },
      change: { percent: market === "BCBA" ? 0 : null },
    });
    if (!pathname.endsWith("/SPY/bars")) return ok([]);
    history.push([init.method, market, searchParams.get("from"), searchParams.get("to")].join(" "));
    const bars = [
      { datetime: "2026-12-06T17:00:00Z", close: 999 },
      { datetime: "2026-12-04T21:00:00Z", close: market === "BCBA" ? 80 : 100 },
      { datetime: "2026-12-04T19:00:00Z", close: 111 },
      { datetime: "2026-11-13T00:00:18Z", close: 150 },
      { datetime: "2026-05-29T20:00:00Z", close: 100 },
      { datetime: "2026-05-28T20:00:00Z", close: 300 },
      { datetime: "2025-12-12T21:00:00Z", close: 300 },
    ];
    return ok({ symbol: "SPY", market, bars, total_bars: bars.length });
  });
  const changes = async () => {
    const result = CallToolResultSchema.parse(await read(["NYSE:SPY", "BCBA:SPY"]));
    const rows = result.structuredContent?.marketQuotes;
    assert.ok(Array.isArray(rows));
    assert.doesNotMatch(JSON.stringify(result), /total_bars|datetime/);
    return rows.map((row) => [
      row.market, row.currency, row.changePercent,
      row.changePercent7d, row.changePercent30d, row.changePercent1y,
    ]);
  };
  assert.deepEqual(await changes(), [
    ["BCBA", "ARS", "0", "50", "-20", "20"],
    ["NYSE", "USD", "20", "20", "-20", "-60"],
  ]);
  context.mock.timers.tick(16_000);
  current = 150;
  assert.deepEqual(await changes(), [
    ["BCBA", "ARS", "0", "87.5", "0", "50"],
    ["NYSE", "USD", "50", "50", "0", "-50"],
  ]);
  assert.deepEqual(history.sort(), [
    "GET BCBA 2025-12-07 00:00:00 2026-12-06 23:59:59",
    "GET NYSE 2025-12-07 00:00:00 2026-12-06 23:59:59",
  ]);
});

test("bad identities, partial series and missing closes never substitute another market or period", async (context) => {
  const read = await connect(context, createServerFactory("test"));
  context.mock.method(globalThis, "fetch", async (url: string) => {
    const { pathname, searchParams } = new URL(url);
    const market = searchParams.get("market") ?? "";
    const symbol = pathname.split("/")[3];
    if (pathname.endsWith("/quote")) return ok({
      ...quote(market, symbol),
      last_updated: "2024-02-29T16:00:00-03:00",
      prices: { current: 100 },
    });
    if (!pathname.endsWith("/bars")) return ok([]);
    const bars = [
      { datetime: "2024-02-23T19:00:00Z", close: 200 },
      { datetime: "2024-02-22T19:00:00Z", close: 0 },
      { datetime: "2024-02-22T18:00:00Z", close: 200, currency: "USD" },
      { datetime: "2024-02-21T19:00:00Z", close: 200, market: "NASDAQ" },
      { datetime: "2024-02-15T19:00:00Z", close: 40 },
      { datetime: "2023-03-01T19:00:00Z", close: 100 },
      { datetime: "2023-02-28T19:00:00Z", close: 80 },
    ];
    const data = { market, symbol, bars, total_bars: bars.length };
    if (market === "NYSE") return ok({ ...data, market: "BCBA" });
    if (market === "NASDAQ") return ok({ ...data, currency: "ARS" });
    if (symbol === "AAPL") return ok({ ...data, symbol: "GGAL" });
    if (symbol === "SPY") return ok({ ...data, total_bars: 500 });
    return ok(data);
  });
  const rows = CallToolResultSchema.parse(await read()).structuredContent?.marketQuotes;
  assert.ok(Array.isArray(rows));
  assert.equal(rows.length, 5);
  for (const row of rows) {
    assert.equal(row.changePercent, "-1.5");
    assert.equal(row.changePercent7d ?? null, null);
    assert.equal(row.changePercent30d ?? null, null);
    assert.equal(row.changePercent1y ?? null, row.symbol === "GGAL" ? "25" : null);
  }
});
