import assert from "node:assert/strict";
import { test } from "node:test";
import { createExchangeReader } from "../src/modules/exchange/index.js";

const quote = {
  moneda: "USD",
  casa: "bolsa",
  compra: 1650.8,
  venta: 1665.4,
  fechaActualizacion: "2026-12-08T12:05:00-03:00",
};
const now = Date.parse("2026-12-12T15:05:00Z");

test("MEP shares requests for five minutes and checks the four-day limit on cache hits", async (context) => {
  context.mock.timers.enable({ apis: ["Date"], now });
  const requests = context.mock.method(globalThis, "fetch", async () => Response.json(quote));
  const read = createExchangeReader();
  const [first, second] = await Promise.all([read(), read()]);
  assert.deepEqual(first, {
    sellPrice: "1665.4",
    updatedAt: "2026-12-08T15:05:00.000Z",
    source: "DolarAPI",
  });
  assert.deepEqual(first, second);
  context.mock.timers.tick(1);
  await assert.rejects(read(), /fuera del período/);
  assert.equal(requests.mock.callCount(), 1);
  context.mock.timers.tick(5 * 60_000 - 1);
  requests.mock.mockImplementation(async () =>
    Response.json({ ...quote, venta: 1700, fechaActualizacion: new Date().toISOString() }),
  );
  assert.equal((await read()).sellPrice, "1700");
  assert.equal(requests.mock.callCount(), 2);
});

test("MEP rejects mismatched markets, invalid prices and invalid or future timestamps", async (context) => {
  context.mock.timers.enable({ apis: ["Date"], now });
  const requests = context.mock.method(globalThis, "fetch");
  for (const invalid of [
    { moneda: "EUR" },
    { casa: "oficial" },
    { venta: 0 },
    { venta: -1 },
    { venta: "NaN" },
    { fechaActualizacion: "invalid" },
    { fechaActualizacion: new Date(now + 1).toISOString() },
  ]) {
    requests.mock.mockImplementation(async () => Response.json({ ...quote, ...invalid }));
    await assert.rejects(createExchangeReader()());
  }
});
