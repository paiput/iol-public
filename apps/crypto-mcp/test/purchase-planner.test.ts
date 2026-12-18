import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { createBrokerApi } from "../src/modules/broker/index.js";
import { createPurchasePlanner, registerPurchases } from "../src/modules/purchases/index.js";
import { prepareInput } from "../src/modules/purchases/schemas.js";

const accessToken = "secret-access-token";
const noon = Date.UTC(2026, 11, 12, 15, 0);
const purchase = {
  symbol: "GGAL",
  market: "BCBA",
  currency: "ARS",
  quantity: "10",
  limitPrice: "1234.55",
} as const;
const wireOrder = {
  symbol: "GGAL",
  market_id: "BCBA",
  side: "buy",
  order_type: "limit",
  quantity: 10,
  limit_price: 1234.55,
  due_date: "2026-12-12",
  settlement_term: "T1",
};
type Sent = { request: string; body: unknown; text: string; idempotencyKey: string | null };

const ok = (data: unknown) => Response.json({ data, error: null });

function fakeBroker(context: TestContext, now = noon) {
  context.mock.timers.enable({ apis: ["Date"], now });
  const broker = {
    sent: [] as Sent[],
    costs: { amount: 12345.5, commission: 61.7275, vat: 12.962775, marketFee: 9.8764 },
    currencies: { amount: "ARS", commission: "ARS", vat: "ARS", marketFee: "ARS" },
    beforeEstimate: undefined as undefined | ((count: number) => void | Promise<void>),
    estimate: undefined as undefined | (() => Response),
    order: (): Response | Promise<Response> =>
      ok({ successful_purchase: true, messages: [], order_id: "ord-1" }),
    orders: () => broker.sent.filter((item) => item.request === "POST /orders"),
    estimates: () => broker.sent.filter((item) => item.request === "POST /orders/estimate"),
  };
  context.mock.method(
    globalThis,
    "fetch",
    async (input: Parameters<typeof fetch>[0], init: RequestInit = {}) => {
      const url = new URL(input instanceof Request ? input.url : input);
      assert.equal(url.origin, "https://api.iolinversiones.com");
      const headers = new Headers(init.headers);
      assert.equal(headers.get("authorization"), "Bearer " + accessToken);
      const text = String(init.body);
      const request = (init.method ?? "GET") + " " + url.pathname.replace("/broker", "");
      broker.sent.push({
        request,
        body: JSON.parse(text),
        text,
        idempotencyKey: headers.get("x-idempotency-key"),
      });
      if (request === "POST /orders") return broker.order();
      assert.equal(request, "POST /orders/estimate");
      await broker.beforeEstimate?.(broker.estimates().length);
      if (broker.estimate) return broker.estimate();
      const { costs, currencies } = broker;
      const money = (key: keyof typeof costs) => ({ currency: currencies[key], value: costs[key] });
      return ok({
        amount: money("amount"),
        commission: money("commission"),
        regulatory_fees: { vat: money("vat"), market_fee: money("marketFee") },
      });
    },
  );
  return broker;
}

const createPlanner = () => createPurchasePlanner(createBrokerApi(accessToken));
const live = () => new AbortController().signal;
const failure = (pattern: RegExp) => (error: unknown) => {
  assert.ok(error instanceof Error);
  assert.match(error.message, pattern);
  return true;
};
const notPending = failure(/No hay una compra pendiente/);
const nothingSent = failure(/No se envió nada a IOL/);
const uncertain = failure(/Resultado incierto.*No reintentes automáticamente/);

test("prepares a limit purchase with a single estimate and no order", async (context) => {
  const broker = fakeBroker(context);
  broker.costs = { amount: 12345.5, commission: 1e-7, vat: 0.1 + 0.2, marketFee: 0 };
  const plan = await createPlanner().prepare(purchase);
  assert.match(plan.token, /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(plan, {
    token: plan.token,
    ...purchase,
    dueDate: "2026-12-12",
    settlementTerm: "T1",
    amount: "12345.5",
    commission: "0.0000001",
    vat: "0.30000000000000004",
    marketFee: "0",
  });
  assert.deepEqual(
    broker.sent.map((item) => item.request),
    ["POST /orders/estimate"],
  );
  assert.deepEqual(broker.sent[0]?.body, wireOrder);
  assert.equal(broker.sent[0]?.idempotencyKey, null);
});

test("the order expires today in Buenos Aires, not in UTC", async (context) => {
  fakeBroker(context, Date.UTC(2026, 11, 13, 1, 30));
  assert.equal((await createPlanner().prepare(purchase)).dueDate, "2026-12-12");
});

test("confirms with one identified order that repeats the prepared parameters", async (context) => {
  const broker = fakeBroker(context);
  const planner = createPlanner();
  const { token } = await planner.prepare(purchase);
  const result = await planner.confirm(token, live());
  assert.deepEqual(result, { orderId: "ord-1" });
  assert.deepEqual(
    broker.sent.map((item) => item.request),
    ["POST /orders/estimate", "POST /orders/estimate", "POST /orders"],
  );
  for (const item of broker.sent) assert.deepEqual(item.body, wireOrder);
  const [order] = broker.orders();
  assert.match(order?.text ?? "", /"quantity":10,"limit_price":1234\.55,/);
  assert.match(
    order?.idempotencyKey ?? "",
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
  await assert.rejects(planner.confirm(token, live()), notPending);
  assert.equal(broker.orders().length, 1);
});

test("the tools accept only exact limit purchases and reject everything else offline", async (context) => {
  const broker = fakeBroker(context);
  const server = new McpServer({ name: "test", version: "1" });
  registerPurchases(server, createPlanner());
  const [left, right] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await server.connect(right);
  await client.connect(left);
  context.after(() => client.close());
  const call = async (name: string, args: Record<string, unknown>) =>
    CallToolResultSchema.parse(await client.callTool({ name, arguments: args }));
  const names = (await client.listTools()).tools.map((tool) => tool.name).sort();
  assert.deepEqual(names, ["confirm_iol_purchase", "prepare_iol_purchase"]);

  const rejected: Record<string, unknown>[] = [
    { ...purchase, side: "sell" },
    { ...purchase, orderType: "market" },
    { ...purchase, notional: "1000" },
    { ...purchase, settlementTerm: "T0" },
    { ...purchase, dueDate: "2026-12-31" },
    { ...purchase, limitPrice: undefined },
    { ...purchase, market: "CRYPTO" },
    { ...purchase, symbol: "BTC/USDT" },
    { ...purchase, currency: "USDT" },
    { ...purchase, quantity: 10 },
    { ...purchase, limitPrice: 1234.55 },
    ...["0", "-1", "1.5", "1e3", "01", " 1", "", "9007199254740993", "99999999999999999999"].map(
      (quantity) => ({ ...purchase, quantity }),
    ),
    ...[
      "0",
      "0.0",
      "-1",
      "+1",
      "1,5",
      "1e3",
      ".5",
      "1.",
      "01.5",
      " 1.5",
      "NaN",
      "Infinity",
      "0.123456789",
      "123456789012.12345678",
      "9007199254740993",
    ].map((limitPrice) => ({ ...purchase, limitPrice })),
  ];
  for (const args of rejected) {
    assert.equal(prepareInput.safeParse(args).success, false, JSON.stringify(args));
    assert.equal((await call("prepare_iol_purchase", args)).isError, true, JSON.stringify(args));
  }
  for (const limitPrice of ["0.00000001", "1", "1234.50", "0.1", "99999999.12345678"])
    assert.equal(prepareInput.safeParse({ ...purchase, limitPrice }).success, true, limitPrice);

  const prepared = await call("prepare_iol_purchase", purchase);
  assert.equal(prepared.isError, undefined);
  const token = String(prepared.structuredContent?.token);
  for (const args of [{ token }, { token, confirm: false }, { token, confirm: true, force: true }])
    assert.equal((await call("confirm_iol_purchase", args)).isError, true);
  assert.equal(broker.orders().length, 0);
  assert.equal(broker.estimates().length, 1);

  const confirmed = await call("confirm_iol_purchase", { token, confirm: true });
  assert.deepEqual(confirmed.structuredContent, { orderId: "ord-1" });
  const visible = JSON.stringify([prepared, confirmed]);
  assert.ok(!visible.includes(accessToken));
  assert.ok(!visible.includes(broker.orders()[0]?.idempotencyKey ?? "missing"));
});

test("rejects estimates in another currency, negative or malformed", async (context) => {
  const broker = fakeBroker(context);
  const planner = createPlanner();
  broker.currencies.vat = "USD";
  await assert.rejects(planner.prepare(purchase), failure(/otra moneda/));
  broker.currencies.vat = "ARS";
  await assert.rejects(planner.prepare({ ...purchase, currency: "USD" }), failure(/otra moneda/));
  broker.costs.commission = -0.01;
  await assert.rejects(planner.prepare(purchase), failure(/estimación inválida/));
  broker.costs.commission = 1e30;
  await assert.rejects(planner.prepare(purchase), failure(/estimación inválida/));
  broker.estimate = () => ok({ amount: { currency: "ARS", value: "12345.5" } });
  await assert.rejects(planner.prepare(purchase), failure(/estimación inválida/));
  assert.equal(broker.orders().length, 0);
});

test("a code is single use even under concurrent confirmations", async (context) => {
  const broker = fakeBroker(context);
  const planner = createPlanner();
  const { token } = await planner.prepare(purchase);
  const outcomes = await Promise.allSettled([
    planner.confirm(token, live()),
    planner.confirm(token, live()),
  ]);
  assert.deepEqual(
    outcomes.map((outcome) => outcome.status),
    ["fulfilled", "rejected"],
  );
  assert.equal(broker.orders().length, 1);
});

test("a code works only in the session that prepared it", async (context) => {
  const broker = fakeBroker(context);
  const { token } = await createPlanner().prepare(purchase);
  const other = createPlanner();
  await assert.rejects(other.confirm(token, live()), notPending);
  await other.prepare(purchase);
  await assert.rejects(other.confirm(token, live()), notPending);
  assert.equal(broker.orders().length, 0);
});

test("a new preparation invalidates the previous code, even when it fails", async (context) => {
  const broker = fakeBroker(context);
  const planner = createPlanner();
  const first = await planner.prepare(purchase);
  const second = await planner.prepare({ ...purchase, quantity: "11" });
  assert.notEqual(first.token, second.token);
  await assert.rejects(planner.confirm(first.token, live()), notPending);
  assert.equal(broker.estimates().length, 2);

  broker.estimate = () => new Response(null, { status: 503 });
  await assert.rejects(planner.prepare(purchase));
  broker.estimate = undefined;
  await assert.rejects(planner.confirm(second.token, live()), notPending);
  assert.equal(broker.orders().length, 0);
});

test("overlapping preparations leave only the latest code", async (context) => {
  const broker = fakeBroker(context);
  const planner = createPlanner();
  let release = () => {};
  broker.beforeEstimate = (count) => {
    if (count !== 1) return;
    return new Promise<void>((resolve) => {
      release = resolve;
    });
  };
  const slow = planner.prepare(purchase);
  const latest = await planner.prepare({ ...purchase, quantity: "11" });
  release();
  await assert.rejects(slow, failure(/desactualizada/));
  assert.deepEqual(await planner.confirm(latest.token, live()), { orderId: "ord-1" });
  assert.equal(broker.orders()[0]?.text.includes('"quantity":11'), true);
});

test("a preparation during the confirmation stops the order", async (context) => {
  const broker = fakeBroker(context);
  const planner = createPlanner();
  const { token } = await planner.prepare(purchase);
  let next: ReturnType<typeof planner.prepare> | undefined;
  broker.beforeEstimate = (count) => {
    if (count === 2) next = planner.prepare({ ...purchase, quantity: "11" });
  };
  await assert.rejects(planner.confirm(token, live()), nothingSent);
  assert.ok(next);
  await next;
  assert.equal(broker.orders().length, 0);
});

test("an expired code sends nothing and cannot be reused", async (context) => {
  const broker = fakeBroker(context);
  const planner = createPlanner();
  const { token } = await planner.prepare(purchase);
  context.mock.timers.setTime(noon + 60_000);
  await assert.rejects(planner.confirm(token, live()), nothingSent);
  assert.equal(broker.estimates().length, 1);
  context.mock.timers.setTime(noon);
  await assert.rejects(planner.confirm(token, live()), notPending);

  const late = await planner.prepare(purchase);
  broker.beforeEstimate = () => context.mock.timers.setTime(noon + 60_000);
  await assert.rejects(planner.confirm(late.token, live()), nothingSent);
  assert.equal(broker.orders().length, 0);
});

test("a cancelled request sends nothing", async (context) => {
  const broker = fakeBroker(context);
  const planner = createPlanner();
  const early = await planner.prepare(purchase);
  await assert.rejects(planner.confirm(early.token, AbortSignal.abort()), nothingSent);
  assert.equal(broker.estimates().length, 1);
  await assert.rejects(planner.confirm(early.token, live()), notPending);

  const late = await planner.prepare(purchase);
  const controller = new AbortController();
  broker.beforeEstimate = () => controller.abort();
  await assert.rejects(planner.confirm(late.token, controller.signal), nothingSent);
  assert.equal(broker.orders().length, 0);
});

test("a change of day in Buenos Aires sends nothing", async (context) => {
  const beforeMidnight = Date.UTC(2026, 11, 13, 2, 59, 30);
  const broker = fakeBroker(context, beforeMidnight);
  const planner = createPlanner();
  const early = await planner.prepare(purchase);
  assert.equal(early.dueDate, "2026-12-12");
  context.mock.timers.setTime(beforeMidnight + 40_000);
  await assert.rejects(planner.confirm(early.token, live()), nothingSent);
  assert.equal(broker.estimates().length, 1);

  context.mock.timers.setTime(beforeMidnight);
  const late = await planner.prepare(purchase);
  broker.beforeEstimate = () => context.mock.timers.setTime(beforeMidnight + 40_000);
  await assert.rejects(planner.confirm(late.token, live()), nothingSent);
  assert.equal(broker.orders().length, 0);
});

test("any change in the estimate sends nothing and burns the code", async (context) => {
  const broker = fakeBroker(context);
  const planner = createPlanner();
  const original = { ...broker.costs };
  const changes: (() => void)[] = [
    () => (broker.costs.amount += 0.01),
    () => (broker.costs.commission = 61.72750000001),
    () => (broker.costs.vat = 0),
    () => (broker.costs.marketFee -= 0.0001),
    () => (broker.currencies.amount = "USD"),
    () => (broker.estimate = () => new Response(null, { status: 500 })),
    () => (broker.estimate = () => ok([])),
  ];
  for (const change of changes) {
    const { token } = await planner.prepare(purchase);
    change();
    await assert.rejects(planner.confirm(token, live()), nothingSent);
    broker.costs = { ...original };
    broker.currencies.amount = "ARS";
    broker.estimate = undefined;
    await assert.rejects(planner.confirm(token, live()), notPending);
  }
  assert.equal(broker.orders().length, 0);
});

test("the order is sent once and never retried when the outcome is unknown", async (context) => {
  const broker = fakeBroker(context);
  const planner = createPlanner();
  const unknown: (() => Response | Promise<Response>)[] = [
    () => new Response(null, { status: 500 }),
    () => new Response(null, { status: 408 }),
    () => Promise.reject(new TypeError("fetch failed")),
    () => Promise.reject(new DOMException("timed out", "TimeoutError")),
    () => new Response("not json", { status: 201 }),
    () => Response.json({ data: null, error: { message: "private detail" } }),
    () => ok([]),
    () => ok({ messages: [], order_id: "ord-1" }),
    () => ok({ successful_purchase: "true", messages: [], order_id: "ord-1" }),
    () => ok({ successful_purchase: true, messages: [] }),
    () => ok({ successful_purchase: true, messages: [], order_id: "" }),
    () => ok({ successful_purchase: true, messages: [], order_id: "ord 1; drop" }),
  ];
  for (const [index, order] of unknown.entries()) {
    const { token } = await planner.prepare(purchase);
    broker.order = order;
    await assert.rejects(planner.confirm(token, live()), uncertain, String(index));
    assert.equal(broker.orders().length, index + 1);
    await assert.rejects(planner.confirm(token, live()), notPending);
    assert.equal(broker.orders().length, index + 1);
  }
});

test("a refused or unsuccessful order is never reported as a purchase", async (context) => {
  const broker = fakeBroker(context);
  const planner = createPlanner();
  const refused = await planner.prepare(purchase);
  broker.order = () => new Response(null, { status: 422 });
  await assert.rejects(planner.confirm(refused.token, live()), failure(/IOL rechazó la orden/));

  const failed = await planner.prepare(purchase);
  broker.order = () =>
    ok({
      successful_purchase: false,
      messages: [{ code: "E1", message: "saldo insuficiente 123" }],
      order_id: "ord-2",
    });
  await assert.rejects(planner.confirm(failed.token, live()), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /no se completó/);
    assert.doesNotMatch(error.message, /saldo|ord-2/);
    return true;
  });

  const declined = await planner.prepare(purchase);
  broker.order = () => ok({ successful_purchase: false, messages: [], order_id: null });
  await assert.rejects(planner.confirm(declined.token, live()), failure(/no se completó/));
  assert.equal(broker.orders().length, 3);
});
