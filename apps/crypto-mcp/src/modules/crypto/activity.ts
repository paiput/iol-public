import { z } from "zod";

const argentinaDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Argentina/Buenos_Aires",
});

export function activityRange(now: number) {
  return {
    country: "AR",
    start_date: argentinaDate.format(now - 6 * 86_400_000),
    end_date: argentinaDate.format(now),
    state: "all",
    currency: "all",
  };
}

// IOL may give a trade date without a time or an offset. Interpret it in Argentina.
const timestamp = z
  .union([z.iso.date(), z.iso.datetime({ offset: true, local: true })])
  .transform((value) => {
    const datetime = value.length === 10 ? `${value}T00:00:00` : value;
    const zoned = /(?:Z|[+-]\d\d:\d\d)$/.test(datetime) ? datetime : `${datetime}-03:00`;
    return new Date(zoned).toISOString();
  });

const optionalText = z.string().trim().nullish().transform((value) => value ?? "");
const shared = {
  ticket_id: optionalText,
  status: optionalText.transform((value) => value.toLowerCase() || "unknown"),
  currency: z
    .enum(["ARS", "USD", "AR$", "US$"])
    .transform((value) => (value === "AR$" || value === "ARS" ? "ARS" : "USD")),
};

export const movements = z.array(
  z.object({
    ...shared,
    id: z.string().trim().min(1),
    trade_date: timestamp,
    activity_type: optionalText.transform((value) => value.toLowerCase()),
  }),
);

export const operations = z.array(
  z.object({
    ...shared,
    order_id: z.string().trim().min(1),
    order_date: timestamp,
    execution_date: z.union([z.literal(""), timestamp]).nullish(),
    type: optionalText.transform((value) => value.toLowerCase()),
    symbol: optionalText,
  }),
);

const labels = new Map([
  ["deposit", "Depósito"],
  ["withdrawal", "Extracción"],
  ["extraction", "Extracción"],
  ["currency buy", "Compra de moneda"],
  ["currency sell", "Venta de moneda"],
  ["debit", "Débito"],
  ["credit", "Crédito"],
  ["buy", "Compra"],
  ["purchase", "Compra"],
  ["sell", "Venta"],
  ["sale", "Venta"],
  ["subscription", "Suscripción"],
  ["redemption", "Rescate"],
  ["mutual fund (fci) subscription", "Suscripción de FCI"],
  ["mutual fund (fci) redemption", "Rescate de FCI"],
  ["collateral", "Caución"],
  ["repo", "Caución"],
  ["repo borrowing", "Caución tomadora"],
  ["dividend payment", "Pago de dividendos"],
  ["rent payment", "Pago de renta"],
  ["amortization payment", "Amortización"],
  ["balance remuneration", "Remuneración de saldo"],
]);

const states = new Map([
  ["unknown", "Sin estado"],
  ["pending", "Pendiente"],
  ["completed", "Completado"],
  ["cancelled", "Cancelado"],
  ["canceled", "Cancelado"],
  ["partially_filled", "Ejecución parcial"],
  ["filled", "Ejecutado"],
  ["expired", "Vencido"],
  ["finished", "Finalizado"],
  ["rejected", "Rechazado"],
]);

function detail({ status, currency }: { status: string; currency: string }) {
  return `${states.get(status) ?? "Estado actualizado"} · ${currency}`;
}

export function accountEvents(
  activities: z.infer<typeof movements>,
  orders: z.infer<typeof operations>,
) {
  // The movements endpoint includes operations too. Keep the more specific order record.
  const orderTickets = new Set(orders.map((order) => order.ticket_id));
  orderTickets.delete("");
  orderTickets.delete("0");
  const events = [
    ...activities
      .filter((movement) => !orderTickets.has(movement.ticket_id))
      .map((movement) => ({
        id: `activity:${movement.id}`,
        status: movement.status,
        title: labels.get(movement.activity_type.replaceAll("_", " ")) ?? "Movimiento de cuenta",
        detail: detail(movement),
        occurredAt: movement.trade_date,
      })),
    ...orders.map((order) => {
      const label = labels.get(order.type.replaceAll("_", " ")) ?? "Operación";
      const symbol = /^[A-Z0-9./-]{1,16}$/i.test(order.symbol) ? order.symbol : "";
      return {
        id: `order:${order.order_id}`,
        status: order.status,
        title: symbol ? `${label} · ${symbol}` : label,
        detail: detail(order),
        occurredAt: order.execution_date || order.order_date,
      };
    }),
  ];
  events.sort((left, right) => right.occurredAt.localeCompare(left.occurredAt));
  const latest = new Map<string, (typeof events)[number]>();
  for (const event of events) {
    if (!latest.has(event.id)) latest.set(event.id, event);
  }
  return { events: Array.from(latest.values()) };
}
