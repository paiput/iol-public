import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { CallToolResultSchema, ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { createServerFactory } from "../src/server.js";
import type { OfficialConnection } from "../src/modules/official/index.js";
import type { AccessMode } from "../src/shared/confirmation.js";

async function connect(context: TestContext, mode: AccessMode, official?: OfficialConnection) {
  const [left, right] = InMemoryTransport.createLinkedPair();
  const client = new Client(
    { name: "test", version: "1" },
    { capabilities: { elicitation: { form: {} } } },
  );
  client.setRequestHandler(ElicitRequestSchema, () => ({ action: "decline" }));
  await createServerFactory("local-api-token", mode, official)().connect(right);
  await client.connect(left);
  context.after(() => client.close());
  return client;
}

test("official tools use their own schemas and permissions and never forward a declined change", async (context) => {
  const calls: unknown[] = [];
  const official: OfficialConnection = {
    tools: [
      "get_yield_curve",
      "get_ddjj",
      "accept_ddjj",
      "create_stop_loss_or_take_profit",
      "unexpected_tool",
    ].map((name) => ({
      name,
      inputSchema: {
        type: "object",
        properties: { id: { type: "integer" } },
        required: ["id"],
        additionalProperties: false,
      },
    })),
    client: {
      async callTool(params) {
        calls.push(params);
        return { content: [{ type: "text", text: "curve" }], structuredContent: { id: 1 } };
      },
    },
  };
  const client = await connect(context, "confirm", official);
  const names = (await client.listTools()).tools.map((item) => item.name);
  assert.ok(names.includes("get_yield_curve") && names.includes("create_stop_loss_or_take_profit"));
  assert.ok(!names.includes("unexpected_tool"));
  const call = (name: string, id: number | string) => client.callTool({ name, arguments: { id } });
  assert.equal((await call("get_yield_curve", "bad")).isError, true);
  assert.deepEqual((await call("get_yield_curve", 1)).structuredContent, { id: 1 });
  assert.equal((await call("create_stop_loss_or_take_profit", 1)).isError, true);
  const read = await connect(context, "read", official);
  assert.ok(!(await read.listTools()).tools.some((item) => item.name === "accept_ddjj"));
  const auto = await connect(context, "automatic", official);
  assert.equal((await auto.callTool({ name: "accept_ddjj", arguments: { id: 5 } })).isError, true);
  assert.deepEqual(calls, [{ name: "get_yield_curve", arguments: { id: 1 } }]);
});

test("automatic REST orders require validation and use the validated payload only once", async (context) => {
  const urls: string[] = [];
  const payloads: string[] = [];
  let valid = false;
  context.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    const path = new URL(url).pathname;
    urls.push(path);
    payloads.push(String(options.body));
    const data = path.endsWith("/validate") ? { valid, messages: [] } : { successful: true };
    return Response.json({ data, error: null });
  });
  const client = await connect(context, "automatic");
  const subscribe = () =>
    client.callTool({ name: "iol_subscribe_fund", arguments: { symbol: "TEST", amount: 100 } });
  assert.equal((await subscribe()).isError, true);
  valid = true;
  assert.ok(!(await subscribe()).isError);
  assert.deepEqual(urls, [
    "/broker/mutual-funds/subscriptions/validate",
    "/broker/mutual-funds/subscriptions/validate",
    "/broker/mutual-funds/subscriptions",
  ]);
  assert.equal(payloads[1], payloads[2]);
});

test("cash flow calculations use ACT/365, floor affordable nominal units and retain negative yields", async (context) => {
  const client = await connect(context, "read");
  const bond = {
    settlement: "2026-01-01",
    symbol: "TEST",
    price: 100,
    currency: "USD",
    cashflows: [{ date: "2027-01-01", payment: 110 }],
  };
  const simulation = await client.callTool({
    name: "iol_simulate_fixed_income_by_amount",
    arguments: { ...bond, amount: 123.9 },
  });
  const result = CallToolResultSchema.parse(simulation).structuredContent;
  assert.equal(result?.yieldPercent, 10);
  assert.equal(result?.macaulayYears, 1);
  assert.equal(result?.modifiedDuration, 0.909091);
  assert.equal(result?.nominals, "123");
  assert.equal(result?.cost, "123.00");
  assert.deepEqual(result?.cashflows, [{ date: "2027-01-01", payment: "135.30" }]);
  const premium = await client.callTool({
    name: "iol_get_fixed_income_analytics",
    arguments: { ...bond, price: 125 },
  });
  assert.equal(CallToolResultSchema.parse(premium).structuredContent?.yieldPercent, -12);
  const expired = await client.callTool({
    name: "iol_get_fixed_income_analytics",
    arguments: { ...bond, settlement: "2027-01-01" },
  });
  assert.equal(expired.isError, true);
});

test("order lookup never substitutes a ticket ID, and repo terms are selected by days", async (context) => {
  const client = await connect(context, "read");
  context.mock.method(globalThis, "fetch", async (url: string) => {
    const endpoint = new URL(url);
    let data: unknown;
    if (endpoint.pathname.endsWith("/operations"))
      data = [
        { order_id: "900", ticket_id: "1", status: "pending" },
        { order_id: "1", status: "cancelled" },
      ];
    else if (endpoint.pathname.endsWith("/terms"))
      data = [{ term_id: 35, term_days: 7, due_date: "2030-01-08" }];
    else {
      assert.equal(endpoint.searchParams.get("term_id"), "35");
      data = [{ position: 1, bid: { rate: 10, amount: 20 }, ask: { rate: 11, amount: 40 } }];
    }
    return Response.json({ data, error: null });
  });
  const order = await client.callTool({
    name: "iol_get_order_status",
    arguments: { order_id: "1", start_date: "2030-01-01", end_date: "2030-01-08", country: "AR" },
  });
  assert.deepEqual(CallToolResultSchema.parse(order).structuredContent?.operations, [
    { order_id: "1", status: "cancelled" },
  ]);
  const quote = await client.callTool({
    name: "iol_get_caucion_rate",
    arguments: { currency: "ARS", days: 7 },
  });
  assert.ok(!quote.isError);
});
