import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { CallToolResultSchema, ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { createServerFactory } from "../src/server.js";

const login = { username: "test", password: "example" };
const order = {
  symbol: "GGAL",
  market_id: "BCBA",
  side: "buy",
  order_type: "limit",
  quantity: 1,
  limit_price: 1500,
  due_date: "2030-12-03",
};
const money = { currency: "ARS", value: 1500 };
const estimate = {
  amount: money,
  commission: money,
  regulatory_fees: { market_fee: money, vat: money },
};
const ok = (data: unknown) => Response.json({ data, error: null });

async function connect(
  context: TestContext,
  approval?: (message: string) => boolean,
  allowWrites = true,
) {
  const [left, right] = InMemoryTransport.createLinkedPair();
  const client = new Client(
    { name: "test", version: "1" },
    { capabilities: approval ? { elicitation: { form: {} } } : {} },
  );
  if (approval)
    client.setRequestHandler(ElicitRequestSchema, ({ params }) => ({
      action: "accept",
      content: { confirm: approval(params.message) },
    }));
  const server = createServerFactory(login, allowWrites ? "confirm" : "read")();
  await server.connect(right);
  await client.connect(left);
  context.after(() => client.close());
  return client;
}
function stub(context: TestContext, respond: (url: URL, init: RequestInit) => Response) {
  const requests: string[] = [];
  context.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const endpoint = new URL(url);
    assert.equal(endpoint.origin, "https://api.iolinversiones.com");
    assert.equal(init.redirect, "error");
    requests.push(init.method + " " + endpoint.pathname);
    if (endpoint.pathname === "/auth/token")
      return ok({ access_token: "one", refresh_token: "refresh", expires_in: 900 });
    return respond(endpoint, init);
  });
  return requests;
}

test("concurrent reads share login and rotate a rejected token once without sending credentials to tools", async (context) => {
  const client = await connect(context, undefined, false);
  let grants = 0;
  context.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("/auth/token")) {
      grants++;
      assert.deepEqual(
        JSON.parse(String(init.body)),
        grants === 1
          ? { grant_type: "password", ...login }
          : { grant_type: "refresh_token", refresh_token: "first-refresh" },
      );
      return ok({
        access_token: grants === 1 ? "first" : "second",
        refresh_token: "first-refresh",
        expires_in: 900,
      });
    }
    return new Headers(init.headers).get("Authorization") === "Bearer first"
      ? new Response(null, { status: 401 })
      : ok([]);
  });
  const read = () => client.callTool({ name: "iol_get_asset_types", arguments: { country: "AR" } });
  const results = await Promise.all([read(), read()]);
  assert.equal(grants, 2);
  for (const result of results) assert.deepEqual(result.structuredContent, { data: [] });
  assert.ok((await client.listTools()).tools.every((t) => t.annotations?.readOnlyHint));
});

test("rejects ambiguous orders, failed fund validations and unconfirmed changes before dispatch", async (context) => {
  const prompts: string[] = [];
  const client = await connect(context, (message) => {
    prompts.push(message);
    return false;
  });
  const requests = stub(context, (url) =>
    url.pathname.endsWith("/validate") ? ok({ valid: false }) : ok(estimate),
  );
  for (const [name, args] of [
    ["iol_place_order", { ...order, notional: 1 }],
    ["iol_place_order", { ...order, confirm: true }],
    ["iol_redeem_fund", { symbol: "F", redeem_all: true, quantity: 1 }],
    ["iol_cancel_order", { order_id: "../repos" }],
    ["iol_place_repo", { price_type: "limit", currency: "ARS", amount: 100, term_id: 1 }],
    ["iol_subscribe_fund", { symbol: "F", amount: 1000 }],
    ["iol_place_order", order],
    ["iol_delete_watchlist", { watchlist_id: "1" }],
  ] as const) {
    assert.equal((await client.callTool({ name, arguments: args })).isError, true, name);
  }
  assert.equal(prompts.length, 2);
  assert.deepEqual(requests, [
    "POST /auth/token",
    "POST /broker/mutual-funds/subscriptions/validate",
    "POST /broker/orders/estimate",
  ]);
});

test("an unsupported client cannot execute a change", async (context) => {
  const client = await connect(context);
  const requests = stub(context, () => ok({}));
  const result = await client.callTool({ name: "iol_cancel_order", arguments: { order_id: "12" } });
  assert.equal(result.isError, true);
  assert.deepEqual(requests, []);
});

test("confirmed trades use the exact validated payload and a fresh idempotency key, with no ambiguous retries", async (context) => {
  const messages: string[] = [];
  const client = await connect(context, (message) => {
    messages.push(message);
    return true;
  });
  const keys = new Set<string>();
  let validatedBody: unknown;
  const requests = stub(context, (url, init) => {
    if (url.pathname.endsWith("/terms"))
      return ok([{ term_id: 1, term_days: 7, due_date: "2030-01-01" }]);
    if (url.pathname.endsWith("/estimate") || url.pathname.endsWith("/validate")) {
      validatedBody = init.body;
      if (url.pathname.includes("orders")) return ok(estimate);
      if (url.pathname.includes("repos")) return ok([]);
      return ok({ valid: true });
    }
    assert.equal(init.body, validatedBody);
    const key = new Headers(init.headers).get("X-Idempotency-Key");
    assert.ok(key && /^[a-f0-9-]{14}4[a-f0-9-]{21}$/.test(key));
    keys.add(key);
    if (url.pathname.endsWith("/orders")) return new Response(null, { status: 502 });
    return ok({ successful: true });
  });
  const result = await client.callTool({ name: "iol_place_order", arguments: order });
  assert.equal(result.isError, true);
  assert.match(JSON.stringify(result.content), /incierto/);
  assert.match(messages[0], /GGAL.*1\.500.*ARS/);
  assert.equal(requests.filter((r) => r === "POST /broker/orders").length, 1);
  for (const [name, args] of [
    ["iol_place_repo", { price_type: "limit", currency: "ARS", amount: 100, term_id: 1, rate: 20 }],
    ["iol_subscribe_fund", { symbol: "F", amount: 100 }],
    ["iol_redeem_fund", { symbol: "F", redeem_all: true }],
  ] as const) {
    const response = await client.callTool({ name, arguments: args });
    assert.ok(!response.isError, JSON.stringify(response.content));
  }
  assert.equal(keys.size, 4);
  assert.equal(messages.length, 4);
});

test("cancellations and watchlist updates require their own confirmations and never use an arbitrary route", async (context) => {
  const messages: string[] = [];
  const client = await connect(context, (message) => {
    messages.push(message);
    return true;
  });
  const requests = stub(context, () => ok({}));
  for (const [name, args] of [
    ["iol_cancel_order", { order_id: "12" }],
    ["iol_cancel_repo", { order_id: "42" }],
    ["iol_cancel_fund_transaction", { transaction_id: "tx1" }],
    ["iol_create_watchlist", { name: "Lista" }],
    ["iol_rename_watchlist", { watchlist_id: "27", name: "Lista" }],
    ["iol_add_watchlist_item", { watchlist_id: "27", market: "BCBA", symbol: "GGAL" }],
    ["iol_remove_watchlist_item", { watchlist_id: "27", market: "BCBA", symbol: "GGAL" }],
    ["iol_delete_watchlist", { watchlist_id: "27" }],
  ] as const) {
    const result = await client.callTool({ name, arguments: args });
    assert.ok(!result.isError, JSON.stringify(result.content));
  }
  assert.equal(messages.length, 8);
  assert.deepEqual(requests, [
    "POST /auth/token",
    "DELETE /broker/orders/12",
    "DELETE /broker/repos/42",
    "DELETE /broker/mutual-funds/tx1",
    "POST /broker/watchlists",
    "PUT /broker/watchlists/27",
    "POST /broker/watchlists/27/items",
    "DELETE /broker/watchlists/27/items/GGAL",
    "DELETE /broker/watchlists/27",
  ]);
});

test("a late confirmation expires without dispatching even if the client accepts", async (context) => {
  const start = Date.now();
  const client = await connect(context, () => {
    context.mock.method(Date, "now", () => start + 65_000);
    return true;
  });
  const requests = stub(context, () => ok({}));
  const result = await client.callTool({ name: "iol_cancel_order", arguments: { order_id: "123" } });
  assert.equal(result.isError, true);
  assert.deepEqual(requests, []);
});

test("watchlist matches market, symbol, currency and type, and never publishes account amounts", async (context) => {
  const client = await connect(context, undefined, false);
  const requests = stub(context, (url) => {
    if (url.pathname.endsWith("/watchlists")) {
      const item = {
        symbol: "ABC",
        market: "BCBA",
        asset_type: "CEDEAR",
        quote: { currency: "ARS", last_price: 19 },
      };
      return ok([
        {
          items: [
            item,
            { ...item, quote: { currency: "USD", last_price: 2 } },
            { ...item, asset_type: "stock" },
          ],
        },
      ]);
    }
    if (url.pathname.includes("/US/")) return new Response(null, { status: 403 });
    const position = {
      instrument: { exchange: "BCBA", symbol: "ABC", currency: "ARS", type: "CEDEAR" },
      quantity: 9876,
      portfolio_weight_percent: 55,
      market_value: { current_price: 19, price_change_percent: 10 },
      profit_loss: { unrealized_pl_percent: 25 },
    };
    return ok({
      account: "AR",
      positions: [
        position,
        {
          ...position,
          instrument: { ...position.instrument, symbol: "XYZ" },
          portfolio_weight_percent: 45,
          market_value: { current_price: 90, price_change_percent: -10 },
        },
      ],
    });
  });
  const result = await client.callTool({ name: "get_iol_watchlist", arguments: {} });
  assert.ok(!result.isError);
  const data = CallToolResultSchema.parse(result).structuredContent;
  assert.ok(data && Array.isArray(data.quotes));
  assert.deepEqual(
    data.quotes.map(({ returnPercent }) => returnPercent),
    ["25", null, null, "25"],
  );
  assert.equal(data.portfolioReturnPercent, "0.00");
  assert.deepEqual(data.unavailable, ["US"]);
  assert.doesNotMatch(JSON.stringify(data), /9876|quantity|portfolio_weight/);
  assert.ok(requests.slice(1).every((request) => request.startsWith("GET ")));
});
