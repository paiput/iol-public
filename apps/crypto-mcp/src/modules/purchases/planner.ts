import { randomBytes, randomUUID } from "node:crypto";
import { Decimal } from "decimal.js";
import { z } from "zod";
import { ProviderError } from "../../shared/http.js";
import type { BrokerApi } from "../broker/index.js";
import { confirmResult, preparedPlan, type PreparedPlan, type PurchasesBackend } from "./schemas.js";

const planLifetime = 60_000;
const nothingSent = "No se envió nada a IOL. Prepará la compra de nuevo.";
const uncertain =
  "Resultado incierto. Revisá tus órdenes en IOL antes de volver a operar. No reintentes automáticamente.";

const money = z.object({ currency: z.string(), value: z.number().nonnegative() });
const estimatedCosts = z.object({
  amount: money,
  commission: money,
  regulatory_fees: z.object({ vat: money, market_fee: money }),
});
const placedOrder = z.object({
  successful_purchase: z.boolean(),
  order_id: z.union([z.string(), z.int().nonnegative().transform(String)]).nullish(),
});
const buenosAiresDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Argentina/Buenos_Aires",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

type Order = Readonly<{
  symbol: string;
  market_id: string;
  side: "buy";
  order_type: "limit";
  quantity: number;
  limit_price: number;
  due_date: string;
  settlement_term: "T1";
}>;
type Costs = Pick<PreparedPlan, "amount" | "commission" | "vat" | "marketFee">;
type Plan = { prepared: PreparedPlan; order: Order; expiresAt: number; generation: number };

const today = () => buenosAiresDay.format(Date.now());
// Plain decimal text of the value IOL reported, with no rounding and no exponent.
const exactText = (value: number) => (value === 0 ? "0" : new Decimal(value).toFixed());
const costKeys = ["amount", "commission", "vat", "marketFee"] as const;

// Each MCP session owns one planner, so a code is valid only in the session that prepared it.
export function createPurchasePlanner(api: BrokerApi): PurchasesBackend {
  let pending: Plan | undefined;
  let generation = 0;

  async function estimate(order: Order, currency: string): Promise<Costs> {
    const costs = estimatedCosts.safeParse(await api.preview("/orders/estimate", order));
    if (!costs.success) throw new ProviderError("IOL devolvió una estimación inválida.");
    const { amount, commission, regulatory_fees: fees } = costs.data;
    const items = [amount, commission, fees.vat, fees.market_fee];
    if (items.some((item) => item.currency !== currency))
      throw new ProviderError(
        "IOL estimó la compra en otra moneda. Revisá la moneda del instrumento.",
      );
    return {
      amount: exactText(amount.value),
      commission: exactText(commission.value),
      vat: exactText(fees.vat.value),
      marketFee: exactText(fees.market_fee.value),
    };
  }

  function assertStillValid(plan: Plan, signal: AbortSignal) {
    if (Date.now() >= plan.expiresAt)
      throw new ProviderError("La confirmación venció. " + nothingSent);
    if (signal.aborted) throw new ProviderError("El pedido se canceló. " + nothingSent);
    if (today() !== plan.prepared.dueDate)
      throw new ProviderError("Cambió la fecha de vencimiento de la orden. " + nothingSent);
    if (plan.generation !== generation)
      throw new ProviderError("Se preparó otra compra. " + nothingSent);
  }

  return {
    async prepare({ symbol, market, currency, quantity, limitPrice }) {
      // A new preparation invalidates the previous code even when it fails.
      pending = undefined;
      generation += 1;
      const current = generation;
      const dueDate = today();
      const order: Order = Object.freeze({
        symbol,
        market_id: market,
        side: "buy",
        order_type: "limit",
        quantity: Number(quantity),
        limit_price: Number(limitPrice),
        due_date: dueDate,
        // Omitting the term makes IOL return HTTP 422 instead of itemized costs.
        settlement_term: "T1",
      });
      const costs = await estimate(order, currency);
      if (current !== generation || today() !== dueDate)
        throw new ProviderError("La preparación quedó desactualizada. Prepará la compra de nuevo.");
      const prepared = preparedPlan.safeParse({
        token: randomBytes(32).toString("base64url"),
        symbol,
        market,
        currency,
        quantity,
        limitPrice,
        dueDate,
        settlementTerm: order.settlement_term,
        ...costs,
      });
      if (!prepared.success) throw new ProviderError("IOL devolvió una estimación inválida.");
      pending = {
        prepared: prepared.data,
        order,
        expiresAt: Date.now() + planLifetime,
        generation: current,
      };
      return prepared.data;
    },

    async confirm(token, signal) {
      const plan = pending;
      if (!plan || plan.prepared.token !== token)
        throw new ProviderError(
          "No hay una compra pendiente con ese código. Prepará la compra de nuevo.",
        );
      // Consume the code before any await so it can never be used twice.
      pending = undefined;
      assertStillValid(plan, signal);
      const costs = await estimate(plan.order, plan.prepared.currency).catch(() => {
        throw new ProviderError("No se pudieron verificar los costos actuales. " + nothingSent);
      });
      if (costKeys.some((key) => costs[key] !== plan.prepared[key]))
        throw new ProviderError("Los costos estimados cambiaron. " + nothingSent);
      assertStillValid(plan, signal);

      let data: unknown;
      try {
        data = await api.apply(
          { method: "POST", path: "/orders", body: plan.order, idempotencyKey: randomUUID() },
          signal,
        );
      } catch (error) {
        // Only a client error is a definite refusal. Anything else may have reached the market.
        const status = error instanceof ProviderError ? error.status : undefined;
        if (status !== undefined && status >= 400 && status < 500 && status !== 408)
          throw new ProviderError(
            "IOL rechazó la orden y no se registró la compra. No reintentes automáticamente.",
          );
        throw new ProviderError(uncertain);
      }
      const placed = placedOrder.safeParse(data);
      if (placed.success && !placed.data.successful_purchase)
        throw new ProviderError(
          "IOL informó que la compra no se completó. Revisá tus órdenes en IOL antes de volver a operar. No reintentes automáticamente.",
        );
      const result = confirmResult.safeParse({ orderId: placed.data?.order_id });
      if (!placed.success || !result.success) throw new ProviderError(uncertain);
      return result.data;
    },
  };
}
