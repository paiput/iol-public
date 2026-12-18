import { confirmChange, type AccessMode } from "../../shared/confirmation.js";
import { randomUUID } from "node:crypto";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ProviderError } from "../../shared/http.js";
import { readOnly, respond } from "../../shared/tools.js";
import type { BrokerApi, Change } from "./api.js";
import {
  currency,
  identifier,
  instrument,
  market,
  symbol,
  watchlistId,
  watchlistName,
} from "./inputs.js";

const positive = z.number().min(1e-20).max(Number.MAX_SAFE_INTEGER);
const priceType = z.enum(["market", "limit"]);
const money = z.object({ currency: z.string().regex(/^[A-Z]{3}$/), value: z.number() });
const orderCosts = z.object({
  amount: money,
  commission: money,
  regulatory_fees: z.object({ vat: money, market_fee: money }),
});
const repoFees = z.array(
  z.object({
    amount: z.number(),
    vat_amount: z.number(),
    commission_currency: z.string().regex(/^[A-Z]{3}$/),
  }),
);
const fundValidation = z.object({ valid: z.boolean() });
const format = (value: number) => value.toLocaleString("es-AR", { maximumFractionDigits: 20 });
const formatMoney = (item: z.infer<typeof money>) => item.currency + " " + format(item.value);

type Plan = {
  change: Change;
  summary: string;
  extraDetails?: () => Promise<string>;
  preview?: { path: string; describe: (data: unknown) => string };
};

function describeOrder(data: unknown) {
  const costs = orderCosts.parse(data);
  return `Monto estimado ${formatMoney(costs.amount)}. Comisión ${formatMoney(costs.commission)}. IVA ${formatMoney(costs.regulatory_fees.vat)}. Derecho de mercado ${formatMoney(costs.regulatory_fees.market_fee)}.`;
}
function describeRepo(data: unknown) {
  return (
    repoFees
      .parse(data)
      .map(
        (fee) =>
          `Cargo ${fee.commission_currency} ${format(fee.amount)} e IVA ${fee.commission_currency} ${format(fee.vat_amount)}.`,
      )
      .join(" ") || "IOL no informó cargos."
  );
}
function describeFund(data: unknown) {
  if (!fundValidation.parse(data).valid)
    throw new ProviderError("IOL rechazó la validación del fondo. Consultá el detalle antes de operar.");
  return "IOL validó la solicitud del fondo.";
}
export function registerActions(server: McpServer, api: BrokerApi, mode: AccessMode) {
  function register<T extends z.ZodRawShape>(
    name: string,
    description: string,
    fields: T,
    plan: (args: z.output<z.ZodObject<T>>) => Plan,
    previewName?: string,
  ) {
    const schema = z.strictObject(fields);
    if (previewName) {
      server.registerTool<never, typeof schema>(
        "iol_" + previewName,
        {
          description: "Solo estimación o validación. No envía la operación. " + description,
          inputSchema: schema,
          annotations: readOnly,
        },
        (args) =>
          respond(async () => {
            const { change, preview } = plan(args);
            if (!preview || !change.body) throw new ProviderError("Falta la solicitud de validación.");
            return { data: await api.preview(preview.path, change.body), submitted: false };
          }),
      );
    }
    if (mode === "read") return;
    const requiresConfirmation = mode === "confirm" || !previewName;
    server.registerTool<never, typeof schema>(
      "iol_" + name,
      {
        description:
          description +
          (requiresConfirmation
            ? " Requiere confirmación del usuario."
            : " Se envía automáticamente al validar.") +
          " Modifica la cuenta real. No reintentes automáticamente.",
        inputSchema: schema,
        annotations: {
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: false,
          openWorldHint: true,
        },
      },
      (args, { signal, requestId }) =>
        respond(async () => {
          const { change, summary, preview, extraDetails } = plan(args);
          let details = summary;
          if (preview) {
            if (!change.body) throw new ProviderError("Faltan datos para validar la operación.");
            details += " " + preview.describe(await api.preview(preview.path, change.body));
            change.idempotencyKey = randomUUID();
          }
          if (extraDetails) details += " " + (await extraDetails());
          if (requiresConfirmation) await confirmChange(server, details, signal, requestId);
          const data = await api.apply(change, signal);
          const flags = [
            "successful_purchase",
            "successful",
            "cancelled",
            "renamed",
            "deleted",
            "added",
            "removed",
          ];
          if (!Array.isArray(data) && flags.some((key) => data[key] === false)) {
            throw new ProviderError(
              "IOL informó que el cambio no se completó. Revisá el estado en la plataforma.",
            );
          }
          return { data, idempotencyKey: change.idempotencyKey };
        }),
    );
  }

  register(
    "place_order",
    "Compra o venta de un instrumento del bróker. Indicá cantidad o monto, y precio solo para órdenes limitadas.",
    {
      symbol,
      market_id: market,
      side: z.enum(["buy", "sell"]),
      order_type: priceType,
      due_date: z.iso.date(),
      quantity: positive.optional(),
      notional: positive.optional(),
      limit_price: positive.optional(),
      settlement_term: z.enum(["T0", "T1", "T2"]).optional(),
    },
    (body) => {
      if ((body.quantity === undefined) === (body.notional === undefined))
        throw new ProviderError("Indicá solo uno de los campos quantity o notional.");
      if ((body.order_type === "limit") !== (body.limit_price !== undefined))
        throw new ProviderError("Ingresá el precio límite únicamente para órdenes limitadas.");
      const size = body.quantity
        ? format(body.quantity) + " unidades"
        : "monto " + format(body.notional ?? 0);
      const price = body.limit_price
        ? "precio límite " + format(body.limit_price)
        : "a mercado, sin límite de precio";
      return {
        summary: `${body.side === "buy" ? "Compra" : "Venta"} de ${body.symbol} en ${body.market_id}, ${size}, ${price}. Liquidación ${body.settlement_term ?? "predeterminada por IOL"}. Vencimiento ${body.due_date}.`,
        change: { method: "POST", path: "/orders", body },
        preview: { path: "/orders/estimate", describe: describeOrder },
      };
    },
    "estimate_order",
  );

  register(
    "place_repo",
    "Colocación de caución por monto, moneda y plazo. Usá la tasa solo para cauciones limitadas.",
    {
      term_id: z.int().positive(),
      amount: positive,
      currency,
      price_type: priceType,
      rate: positive.optional(),
    },
    (body) => {
      if ((body.price_type === "limit") !== (body.rate !== undefined))
        throw new ProviderError("Ingresá la tasa únicamente para cauciones limitadas.");
      return {
        summary: `Caución de ${body.currency} ${format(body.amount)}, identificador de plazo ${body.term_id}, ${body.rate ? "TNA límite " + format(body.rate) + "%" : "a mercado"}.`,
        extraDetails: async () => {
          const terms = z
            .array(
              z.object({ term_id: z.number(), term_days: z.number(), due_date: z.string().max(40) }),
            )
            .parse(await api.query("/market-data/repos/terms", { currency: body.currency }));
          const term = terms.find((item) => item.term_id === body.term_id);
          if (!term) throw new ProviderError("El plazo de caución ya no está disponible.");
          return `Plazo de ${term.term_days} días. Vencimiento ${term.due_date}.`;
        },
        change: { method: "POST", path: "/repos", body },
        preview: { path: "/repos/estimate", describe: describeRepo },
      };
    },
    "estimate_repo",
  );

  register(
    "subscribe_fund",
    "Suscripción a un FCI.",
    { symbol, amount: positive },
    (body) => ({
      summary: `Suscripción a ${body.symbol} por ${format(body.amount)} en la moneda del fondo.`,
      change: { method: "POST", path: "/mutual-funds/subscriptions", body },
      preview: { path: "/mutual-funds/subscriptions/validate", describe: describeFund },
    }),
    "validate_subscription",
  );
  register(
    "redeem_fund",
    "Rescate de cuotapartes de un FCI o de la posición completa.",
    { symbol, quantity: positive.optional(), redeem_all: z.boolean().optional() },
    (body) => {
      if ((body.redeem_all === true) === (body.quantity !== undefined))
        throw new ProviderError("Indicá la cantidad de cuotapartes o elegí rescatar todo.");
      return {
        summary: `Rescate de ${body.quantity ? format(body.quantity) + " cuotapartes" : "toda la posición"} de ${body.symbol}.`,
        change: { method: "POST", path: "/mutual-funds/redemptions", body },
        preview: { path: "/mutual-funds/redemptions/validate", describe: describeFund },
      };
    },
    "validate_redemption",
  );

  register("cancel_order", "Cancelación de una orden.", { order_id: identifier }, ({ order_id }) => ({
    summary: "Cancelar la orden " + order_id,
    change: { method: "DELETE", path: "/orders/" + order_id },
  }));
  register("cancel_repo", "Cancelación de una caución.", { order_id: identifier }, ({ order_id }) => ({
    summary: "Cancelar la caución " + order_id,
    change: { method: "DELETE", path: "/repos/" + order_id },
  }));
  register(
    "cancel_fund_transaction",
    "Cancelación de una suscripción o rescate.",
    { transaction_id: identifier },
    ({ transaction_id }) => ({
      summary: "Cancelar la operación de fondo " + transaction_id,
      change: { method: "DELETE", path: "/mutual-funds/" + transaction_id },
    }),
  );
  register(
    "create_watchlist",
    "Creación de una lista de favoritos.",
    { name: watchlistName, items: z.array(z.strictObject(instrument)).max(50).optional() },
    (body) => ({
      summary: `Crear la lista «${body.name}» con ${body.items?.map((item) => item.symbol + " (" + item.market + ")").join(", ") || "cero instrumentos"}.`,
      change: { method: "POST", path: "/watchlists", body },
    }),
  );
  register(
    "rename_watchlist",
    "Cambio de nombre de una lista de favoritos.",
    { watchlist_id: watchlistId, name: watchlistName },
    ({ watchlist_id, name }) => ({
      summary: `Renombrar la lista ${watchlist_id} a «${name}».`,
      change: { method: "PUT", path: "/watchlists/" + watchlist_id, body: { name } },
    }),
  );
  register(
    "delete_watchlist",
    "Eliminación de una lista de favoritos.",
    { watchlist_id: watchlistId },
    ({ watchlist_id }) => ({
      summary: "Eliminar la lista " + watchlist_id,
      change: { method: "DELETE", path: "/watchlists/" + watchlist_id },
    }),
  );
  register(
    "add_watchlist_item",
    "Agregar un instrumento a favoritos.",
    { watchlist_id: watchlistId, ...instrument },
    ({ watchlist_id, ...body }) => ({
      summary: `Agregar ${body.symbol} (${body.market}) a la lista ${watchlist_id}.`,
      change: { method: "POST", path: `/watchlists/${watchlist_id}/items`, body },
    }),
  );
  register(
    "remove_watchlist_item",
    "Quitar un instrumento de favoritos.",
    { watchlist_id: watchlistId, ...instrument },
    ({ watchlist_id, symbol, market }) => ({
      summary: `Quitar ${symbol} (${market}) de la lista ${watchlist_id}.`,
      change: {
        method: "DELETE",
        path: `/watchlists/${watchlist_id}/items/${symbol}`,
        params: { market },
      },
    }),
  );
}
