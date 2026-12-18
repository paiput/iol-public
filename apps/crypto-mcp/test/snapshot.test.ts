import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createSnapshotReader } from "../src/modules/crypto/snapshot.js";

test("public stdio exposes the read-only snapshot without account credentials", async (context) => {
  const client = new Client({ name: "test", version: "1" });
  context.after(() => client.close());
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL("../src/index.js", import.meta.url))],
    env: {},
  }));
  const { tools } = await client.listTools();
  assert.ok(tools.every((tool) => tool.annotations?.readOnlyHint));
  assert.ok(tools.some((tool) => tool.name === "get_mep_reference"));
  const snapshot = tools.find((tool) => tool.name === "get_crypto_market_snapshot");
  assert.equal(snapshot?.annotations?.readOnlyHint, true);
  assert.equal(snapshot?.inputSchema.additionalProperties, false);
});

test("CoinGecko shares batches, retries only the limited currency and expires old quotes", async (context) => {
  const now = Date.now();
  context.mock.timers.enable({ apis: ["Date"], now });
  const updatedAt = new Date(now).toISOString();
  const row = {
    id: "bitcoin",
    symbol: "btc",
    current_price: 10,
    last_updated: updatedAt,
    price_change_percentage_24h_in_currency: 0,
    price_change_percentage_7d_in_currency: -1.23,
    price_change_percentage_30d_in_currency: 1e-7,
  };
  let isLimited = true;
  const requests: string[] = [];
  context.mock.method(globalThis, "fetch", async (url: string) => {
    const currency = new URL(url).searchParams.get("vs_currency");
    requests.push(String(currency));
    if (currency === "ars" && isLimited) {
      return new Response(null, { status: 429, headers: { "Retry-After": "120" } });
    }
    return Response.json([
      { ...row, current_price: currency === "ars" ? 10000 : 10 },
      { ...row, id: "another-bitcoin" },
      { ...row, last_updated: new Date(now - 16 * 60_000).toISOString() },
    ]);
  });

  const read = createSnapshotReader();
  const [first, second] = await Promise.all([read(), read()]);
  assert.deepEqual(first, second);
  assert.deepEqual(first, {
    source: "CoinGecko",
    quotes: [{
      symbol: "BTC",
      currency: "USD",
      lastPrice: "10",
      changePercent24h: "0",
      changePercent7d: "-1.23",
      changePercent30d: "0.0000001",
      changePercent1y: null,
      updatedAt,
    }],
  });
  isLimited = false;
  context.mock.timers.tick(90_000);
  assert.deepEqual(await read(), first);
  assert.deepEqual(requests, ["usd", "ars"]);
  context.mock.timers.tick(30_000);
  assert.equal((await read()).quotes.find((quote) => quote.currency === "ARS")?.lastPrice, "10000");
  assert.deepEqual(requests, ["usd", "ars", "ars"]);
  isLimited = true;
  context.mock.timers.tick(4 * 60_000);
  assert.equal((await read()).quotes.length, 2);
  context.mock.timers.tick(10 * 60_000);
  assert.deepEqual((await read()).quotes, []);
});
