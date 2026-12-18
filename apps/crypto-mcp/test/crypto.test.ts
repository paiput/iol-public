import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { accountEvents, operations } from "../src/modules/crypto/activity.js";
import { createServerFactory } from "../src/server.js";
import { parseCatalog, parseYields } from "../src/modules/crypto/iol.js";

async function connect(context: TestContext, token?: string) {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await createServerFactory(token)().connect(serverTransport);
  await client.connect(clientTransport);
  context.after(() => client.close());
  return client;
}

function ticker(pair: string, bid: number, ask: number) {
  return { pair, bid, ask, date: new Date().toISOString(), is_frozen: false };
}

test("MCP applies each side of the USDC cross, truncates buys and shares one market snapshot", async (context) => {
  const client = await connect(context);
  const market = context.mock.method(globalThis, "fetch", async () =>
    Response.json({
      data: [ticker("BTC_USDC", 10, 12), ticker("USDC_ARS", 100, 110)],
    }),
  );
  const simulate = (side: string, amount: string) =>
    client.callTool({
      name: "simulate_crypto_trade",
      arguments: { symbol: "btc", side, amount },
    });
  const [buy, sell] = await Promise.all([simulate("buy", "100"), simulate("sell", "0.12345")]);
  assert.equal(CallToolResultSchema.parse(buy).structuredContent?.estimated, "0.07575757");
  assert.equal(CallToolResultSchema.parse(sell).structuredContent?.estimated, "123.45");
  const combined = await client.callTool({
    name: "value_crypto_holdings",
    arguments: { holdings: [{ symbol: "BTC", quantity: "0.2" }], brokerPositionsARS: "800" },
  });
  const totals = CallToolResultSchema.parse(combined).structuredContent;
  assert.equal(totals?.combinedValueARS, "1000.00");
  assert.equal(totals?.cryptoPercent, "20.00");
  assert.equal(market.mock.callCount(), 1);
  assert.equal((await simulate("sell", "0")).isError, true);
  assert.equal(
    (await client.listTools()).tools.some(({ name }) => name === "get_iol_crypto_panel"),
    false,
  );
});

test("quotes use the last trade and compound 24h returns in ARS without inventing missing data", async (context) => {
  const client = await connect(context);
  const market = context.mock.method(globalThis, "fetch", async () =>
    Response.json({
      data: [
        { ...ticker("BTC_USDC", 10, 12), last: "11", price_change_percent_24h: "10" },
        { ...ticker("USDC_ARS", 100, 110), last: "105", price_change_percent_24h: "-5" },
        { ...ticker("ETH_USDC", 20, 22), last: "21", price_change_percent_24h: "invalid" },
        { ...ticker("USDT_ARS", 110, 120), price_change_percent_24h: 0 },
      ],
    }),
  );
  async function quote(symbol: string) {
    const result = await client.callTool({ name: "get_crypto_reference_quote", arguments: { symbol } });
    return CallToolResultSchema.parse(result).structuredContent;
  }
  const [btc, usdc, eth, usdt] = await Promise.all(["BTC", "USDC", "ETH", "USDT"].map(quote));
  assert.equal(btc?.lastPrice, "1155");
  assert.equal(btc?.changePercent24h, "4.50");
  assert.equal(usdc?.changePercent24h, "-5.00");
  assert.equal(eth?.changePercent24h, null);
  assert.equal(eth?.buyPrice, "2420");
  assert.equal(usdt?.lastPrice, null);
  assert.equal(usdt?.changePercent24h, "0.00");
  assert.equal(market.mock.callCount(), 1);
});

test("rejects stale, crossed and frozen prices without returning a partial portfolio", async (context) => {
  const client = await connect(context);
  context.mock.method(globalThis, "fetch", async () =>
    Response.json({
      data: [
        { ...ticker("BTC_USDC", 10, 11), date: new Date(Date.now() - 16 * 60_000).toISOString() },
        { ...ticker("USDT_ARS", 10, 11), is_frozen: true },
        ticker("ETH_ARS", 12, 11),
        ticker("USDC_ARS", 100, 110),
      ],
    }),
  );
  for (const symbol of ["BTC", "USDT", "ETH"]) {
    const result = await client.callTool({
      name: "value_crypto_holdings",
      arguments: {
        holdings: [
          { symbol: "USDC", quantity: "10" },
          { symbol, quantity: "1" },
        ],
      },
    });
    assert.equal(result.isError, true);
    assert.equal(CallToolResultSchema.parse(result).structuredContent, undefined);
  }
});

test("combines ARS positions with local holdings without forwarding credentials or holdings to Ripio", async (context) => {
  const client = await connect(context, "test-token");
  const requests: string[] = [];
  context.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    const authorization = new Headers(options.headers).get("Authorization");
    requests.push(url);
    if (url === "https://api.ripio.com/trade/public/tickers") {
      assert.equal(authorization, null);
      return Response.json({ data: [ticker("USDC_ARS", 100, 110)] });
    }
    assert.equal(authorization, "Bearer test-token");
    assert.equal(options.redirect, "error");
    return Response.json({
      data: { account: "AR", currency: "ARS", total_market_value: 750 },
      error: null,
    });
  });
  const result = await client.callTool({
    name: "value_iol_and_crypto_positions",
    arguments: { holdings: [{ symbol: "USDC", quantity: "2.5" }] },
  });
  const totals = CallToolResultSchema.parse(result).structuredContent;
  assert.equal(totals?.combinedValueARS, "1000.00");
  assert.equal(totals?.cryptoPercent, "25.00");
  assert.deepEqual(requests, [
    "https://api.ripio.com/trade/public/tickers",
    "https://api.iolinversiones.com/broker/accounts/AR/positions?valuation_currency=ARS",
  ]);
});

test("only reads panels advertised by IOL and never substitutes an external quote", async (context) => {
  const client = await connect(context, "test-token");
  const calls: string[] = [];
  let hasCrypto = false;
  context.mock.method(globalThis, "fetch", async (url: string) => {
    const path = new URL(url).pathname;
    calls.push(path);
    if (path.endsWith("/types")) {
      const type = hasCrypto
        ? { id: "crypto", name: "Criptomonedas" }
        : { id: "stocks", name: "Acciones" };
      return Response.json({ data: [type], error: null });
    }
    if (path.endsWith("/panels")) {
      return Response.json({ data: [{ id: "general", name: "General" }], error: null });
    }
    return Response.json({ data: [], error: null });
  });
  const panel = (id: string) =>
    client.callTool({
      name: "get_iol_crypto_panel",
      arguments: { assetType: "crypto", panel: id, term: "T0" },
    });
  assert.equal((await panel("general")).isError, true);
  assert.deepEqual(calls, ["/broker/assets/types"]);
  hasCrypto = true;
  assert.equal((await panel("other")).isError, true);
  assert.deepEqual(
    CallToolResultSchema.parse(await panel("general")).structuredContent?.instruments,
    [],
  );
  assert.equal(calls.filter((path) => path.endsWith("/screener")).length, 1);
});

test("reads visible IOL cards, distinguishes tokenized assets and parses decimal commas", () => {
  const assets = parseCatalog(`
    <a class="crypto-card" href="/criptomonedas/wal30rd-token"><div class="card-info"><h4>wAL30rd (AL30)</h4></div></a>
    <a class="crypto-card" href="/criptomonedas/ripple"><div class="card-info"><h4>XRP (Ripple)</h4></div></a>
  `);
  assert.deepEqual(
    assets.map(({ symbol }) => symbol),
    ["WAL30RD", "XRP"],
  );
  const html = `<div class="ioc-rates"><div class="ioc-rate">
    <span class="ioc-rate-coin">USDT</span><div class="ioc-rate-value">3,10%</div>
  </div></div>`;
  assert.deepEqual(parseYields(html), [{ symbol: "USDT", annualNominalPercent: 3.1 }]);
  assert.throws(() => parseYields(html.replace("3,10%", "N/D")));
  assert.throws(() => parseCatalog("<h1>Unavailable</h1>"));
});

test("returns AR account events once per order, tracking its status across Argentina midnight", async (context) => {
  const method = "get_iol_account_activity";
  const publicClient = await connect(context);
  assert.equal(
    (await publicClient.listTools()).tools.some(({ name }) => name === method),
    false,
  );

  const client = await connect(context, "test-token");
  let completed = false;
  const requests: URL[] = [];
  context.mock.method(Date, "now", () =>
    Date.parse(completed ? "2026-01-01T03:01:00Z" : "2026-01-01T02:59:00Z"),
  );
  context.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    const endpoint = new URL(url);
    requests.push(endpoint);
    assert.equal(endpoint.origin, "https://api.iolinversiones.com");
    assert.equal(new Headers(options.headers).get("Authorization"), "Bearer test-token");
    assert.equal(options.redirect, "error");
    assert.equal(options.method ?? "GET", "GET");
    const deposit = {
      id: "1",
      ticket_id: null,
      activity_type: "Deposit",
      trade_date: "2025-12-30",
      status: "completed",
      net_amount: 23000,
      currency: "AR$",
    };
    const order = {
      order_id: "1",
      ticket_id: "ticket-1",
      order_date: "2025-12-31T23:58:00",
      execution_date: null,
      type: "purchase",
      symbol: "AL30D",
      status: "pending",
      currency: "US$",
    };
    if (endpoint.pathname === "/broker/accounts/activities") {
      const trade = { ...deposit, id: "2", ticket_id: "ticket-1", activity_type: "Buy" };
      return Response.json({ data: completed ? [deposit, trade] : [deposit], error: null });
    }
    assert.equal(endpoint.pathname, "/broker/accounts/activities/operations");
    const execution = { ...order, status: "completed", execution_date: "2026-01-01T00:01:00-03:00" };
    return Response.json({ data: completed ? [execution, order] : [order], error: null });
  });
  async function readEvents() {
    const result = await client.callTool({ name: method, arguments: {} });
    return CallToolResultSchema.parse(result).structuredContent?.events;
  }
  const purchase = {
    id: "order:1",
    status: "pending",
    title: "Compra · AL30D",
    detail: "Pendiente · USD",
    occurredAt: "2026-01-01T02:58:00.000Z",
  };
  const deposit = {
    id: "activity:1",
    status: "completed",
    title: "Depósito",
    detail: "Completado · ARS",
    occurredAt: "2025-12-30T03:00:00.000Z",
  };
  assert.deepEqual(await readEvents(), [purchase, deposit]);
  completed = true;
  assert.deepEqual(await readEvents(), [
    {
      ...purchase,
      status: "completed",
      detail: "Completado · USD",
      occurredAt: "2026-01-01T03:01:00.000Z",
    },
    deposit,
  ]);
  assert.equal(requests.length, 4);
  for (const [index, { searchParams }] of requests.entries()) {
    assert.equal(searchParams.get("country"), "AR");
    assert.equal(searchParams.get("start_date"), index < 2 ? "2025-12-25" : "2025-12-26");
    assert.equal(searchParams.get("end_date"), index < 2 ? "2025-12-31" : "2026-01-01");
  }
});

test("preserves new order states for alerts even when no ticker or execution was reported", () => {
  const order = {
    order_id: "3",
    order_date: "2026-01-02",
    execution_date: "",
    type: null,
    symbol: null,
    currency: "USD",
    status: "Awaiting_Review",
  };
  const { events } = accountEvents([], operations.parse([order]));
  assert.deepEqual(events, [
    {
      id: "order:3",
      status: "awaiting_review",
      title: "Operación",
      detail: "Estado actualizado · USD",
      occurredAt: "2026-01-02T03:00:00.000Z",
    },
  ]);
});

test("never returns partial account snapshots or upstream errors containing private data", async (context) => {
  const client = await connect(context, "test-token");
  let status = 200;
  context.mock.method(globalThis, "fetch", async (url: string) => {
    if (!url.includes("/operations")) return Response.json({ data: [], error: null });
    return status === 200
      ? Response.json({ data: [], error: null, meta: { total_count: 1 } })
      : Response.json({ error: { details: "private details" } }, { status });
  });
  for (status of [200, 401]) {
    const result = await client.callTool({ name: "get_iol_account_activity", arguments: {} });
    assert.equal(result.isError, true);
    assert.equal(CallToolResultSchema.parse(result).structuredContent, undefined);
    assert.doesNotMatch(JSON.stringify(result), /private details|test-token/);
    assert.match(JSON.stringify(result), status === 200 ? /incompleta/ : /HTTP 401/);
  }
});

test("one watchlist snapshot deduplicates pairs and keeps stale symbols without quoting them", async (context) => {
  const client = await connect(context);
  const market = context.mock.method(globalThis, "fetch", async () =>
    Response.json({
      data: [
        { ...ticker("BTC_USDC", 10, 11), volume: "12.34" },
        { ...ticker("USDC_ARS", 100, 101), volume: "9000" },
        ticker("ETH_ARS", 90, 100),
        ticker("ETH_USDC", 5, 6),
        ticker("OTHER_BRL", 2, 3),
        { ...ticker("LINK_USDC", 1, 2), date: "2020-01-01T00:00:00Z" },
      ],
    }),
  );
  const response = await client.callTool({ name: "get_crypto_watchlist", arguments: {} });
  const result = CallToolResultSchema.parse(response).structuredContent;
  assert.deepEqual(result?.symbols, ["BTC", "ETH", "LINK", "USDC"]);
  assert.ok(Array.isArray(result?.quotes));
  assert.equal(result.quotes[0].volume24h, "12.34");
  assert.deepEqual(
    result.quotes.map(({ symbol, buyPrice }) => [symbol, buyPrice]),
    [
      ["BTC", "1111"],
      ["ETH", "100"],
      ["USDC", "101"],
    ],
  );
  assert.equal(market.mock.callCount(), 1);
});
