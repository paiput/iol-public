import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Decimal } from "decimal.js";
import { z } from "zod";
import { ProviderError } from "../../shared/http.js";
import { readOnly, respond } from "../../shared/tools.js";

const positive = z.number().min(1e-10).max(1e12);
const terms = {
  symbol: z.string().regex(/^[a-zA-Z0-9._-]{1,32}$/),
  price: positive.describe("Precio sucio por 100 nominales, con interés corrido incluido."),
  cashflows: z
    .array(z.strictObject({ date: z.iso.date(), payment: positive }))
    .min(1)
    .max(512)
    .describe(
      "Pagos futuros totales por 100 nominales, en la misma moneda del precio. No inventes flujos.",
    ),
};
const bond = z.strictObject({
  ...terms,
  settlement: z.iso.date(),
  currency: z.enum(["ARS", "USD"]),
  technicalValue: positive.optional().describe("Valor técnico por 100 nominales a la liquidación."),
  accruedInterest: z
    .number()
    .nonnegative()
    .optional()
    .describe("Interés corrido informado por 100 nominales."),
});
type Bond = z.infer<typeof bond>;
const notice =
  "Simulación local con flujos e importes ingresados, sin costos ni impuestos. TIR anual efectiva ACT/365. Verificá los datos del instrumento.";

function analyze(input: Bond) {
  const flows = input.cashflows.map(({ date, payment }) => ({
    years: (Date.parse(date) - Date.parse(input.settlement)) / 86_400_000 / 365,
    payment,
  }));
  if (flows.some((item) => item.years <= 0))
    throw new ProviderError("Los flujos deben ser posteriores a la liquidación.");
  const presentValue = (rate: number) =>
    flows.reduce((sum, item) => sum + item.payment / Math.pow(1 + rate, item.years), 0);
  // Positive future cash flows make present value strictly decreasing in the discount rate.
  let low = -0.999999;
  let high = 1;
  while (presentValue(high) > input.price && high < 1_000_000) high *= 2;
  if (presentValue(low) < input.price || presentValue(high) > input.price)
    throw new ProviderError("No se pudo determinar una TIR para esos datos.");
  for (let i = 0; i < 100; i++) {
    const mid = (low + high) / 2;
    if (presentValue(mid) > input.price) low = mid;
    else high = mid;
  }
  const rate = (low + high) / 2;
  if (Math.abs(presentValue(rate) - input.price) > input.price * 1e-7)
    throw new ProviderError("La TIR calculada no reproduce el precio ingresado.");
  const duration =
    flows.reduce((sum, item) => sum + (item.years * item.payment) / Math.pow(1 + rate, item.years), 0) /
    input.price;
  return {
    symbol: input.symbol,
    currency: input.currency,
    price: input.price,
    settlement: input.settlement,
    yieldPercent: Number((rate * 100).toFixed(6)),
    macaulayYears: Number(duration.toFixed(6)),
    modifiedDuration: Number((duration / (1 + rate)).toFixed(6)),
    parityPercent: input.technicalValue
      ? Number(((100 * input.price) / input.technicalValue).toFixed(6))
      : null,
    cleanPrice:
      input.accruedInterest !== undefined
        ? new Decimal(input.price).minus(input.accruedInterest).toFixed()
        : null,
  };
}

function simulate(input: Bond, nominals: Decimal) {
  if (nominals.isZero()) throw new ProviderError("El monto no alcanza para un nominal entero.");
  const scale = (value: number) => nominals.times(value).div(100).toFixed(2);
  return {
    notice,
    ...analyze(input),
    nominals: nominals.toFixed(),
    cost: scale(input.price),
    cashflows: input.cashflows
      .map(({ date, payment }) => ({ date, payment: scale(payment) }))
      .sort((a, b) => a.date.localeCompare(b.date)),
  };
}

export function registerFixedIncome(server: McpServer) {
  const annotations = { ...readOnly, openWorldHint: false };
  server.registerTool(
    "iol_get_fixed_income_analytics",
    {
      description:
        "Calculá TIR, duration y paridad con un precio y flujos conocidos. Usá datos verificados. Sin consulta a IOL.",
      inputSchema: bond,
      annotations,
    },
    (input) => respond(async () => ({ notice, ...analyze(input), cashflows: input.cashflows })),
  );
  server.registerTool(
    "iol_simulate_fixed_income_by_amount",
    {
      description:
        "Calculá nominales enteros y cobros de una inversión con flujos ingresados por 100 nominales.",
      inputSchema: bond.extend({ amount: positive }),
      annotations,
    },
    (input) =>
      respond(async () => simulate(input, new Decimal(input.amount).times(100).divToInt(input.price))),
  );
  server.registerTool(
    "iol_simulate_fixed_income_by_nominals",
    {
      description: "Calculá el costo y los pagos por cantidad de nominales con flujos ingresados.",
      inputSchema: bond.extend({ nominals: positive }),
      annotations,
    },
    (input) => respond(async () => simulate(input, new Decimal(input.nominals))),
  );
  server.registerTool(
    "iol_simulate_yield_curve",
    {
      description:
        "Compará los puntos de una curva de TIR por duration con precios alternativos. Requiere flujos ingresados y bonos comparables. Sin ajuste oficial.",
      inputSchema: z.strictObject({
        currency: bond.shape.currency,
        settlement: z.iso.date(),
        instruments: z
          .array(z.strictObject({ ...terms, scenarioPrice: positive.optional() }))
          .min(2)
          .max(30),
      }),
      annotations,
    },
    ({ currency, settlement, instruments }) =>
      respond(async () => {
        if (new Set(instruments.map((i) => i.symbol.toUpperCase())).size !== instruments.length)
          throw new ProviderError("Ingresá cada bono una sola vez.");
        const points = instruments
          .map((item) => {
            const original = analyze({ ...item, settlement, currency });
            const scenario = analyze({
              ...item,
              settlement,
              currency,
              price: item.scenarioPrice ?? item.price,
            });
            return {
              original,
              scenario,
              changeBps: Number(((scenario.yieldPercent - original.yieldPercent) * 100).toFixed(4)),
            };
          })
          .sort((a, b) => a.original.macaulayYears - b.original.macaulayYears);
        return { notice, points };
      }),
  );
}
