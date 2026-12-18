import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { readOnly, respond } from "../../shared/tools.js";
import type { BrokerApi, Params } from "./api.js";
import { currency, identifier, instrument, symbol, watchlistId } from "./inputs.js";

const country = z.enum(["AR", "US"]);
const term = z.enum(["T0", "T1"]);
const dateRange = { start_date: z.iso.date(), end_date: z.iso.date() };
const historyFilters = {
  ...dateRange,
  country: z.enum(["AR", "US", "all"]).optional(),
  currency: z.enum(["ARS", "USD", "all"]).optional(),
};
const timestamp = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
  .describe("AAAA-MM-DD HH:mm:ss");

export function registerQueries(server: McpServer, api: BrokerApi, activityOnly = false) {
  function query<T extends z.ZodRawShape>(
    name: string,
    description: string,
    fields: T,
    route: (args: z.output<z.ZodObject<T>>) => [string, Params?],
  ) {
    if (activityOnly && name !== "get_activities" && name !== "get_operations") return;
    const schema = z.strictObject(fields);
    server.registerTool<never, typeof schema>(
      "iol_" + name,
      { description, inputSchema: schema, annotations: readOnly },
      (args) =>
        respond(async () => {
          const [path, params] = route(args);
          return { data: await api.query(path, params) };
        }),
    );
  }
  query("get_balance", "Consultá saldos por país.", { country }, ({ country }) => [
    `/accounts/${country}/balances`,
  ]);
  query(
    "get_portfolio",
    "Consultá posiciones. La moneda de valuación solo aplica a Argentina.",
    { country, valuation_currency: z.enum(["ARS", "USD", "MEP", "CCL"]).optional() },
    ({ country, ...params }) => [`/accounts/${country}/positions`, params],
  );
  query(
    "get_portfolio_history",
    "Consultá la evolución de la cartera.",
    { country, ...dateRange },
    ({ country, ...params }) => [`/accounts/${country}/portfolio/history`, params],
  );
  query(
    "get_activities",
    "Consultá los movimientos de la cuenta.",
    {
      ...historyFilters,
      movement_type: z
        .enum([
          "all",
          "deposit",
          "extraction",
          "debit",
          "credit",
          "operation",
          "currency_buy",
          "currency_sell",
        ])
        .optional(),
      state: z.enum(["all", "completed", "pending", "cancelled"]).optional(),
    },
    (args) => ["/accounts/activities", args],
  );
  query(
    "get_operations",
    "Consultá operaciones y su estado antes de reintentar un envío.",
    {
      ...historyFilters,
      state: z.enum(["all", "completed", "pending", "cancelled", "finished"]).optional(),
      transaction_id: identifier.optional(),
      specific_operations: z.iso.date().optional(),
      transaction_type: z
        .enum([
          "purchase",
          "sale",
          "subscription",
          "redemption",
          "repo",
          "repo_borrowing",
          "capital_increase",
          "dividend_payment",
          "rent_payment",
          "amortization_payment",
        ])
        .optional(),
      symbol: symbol.optional(),
      specie: z.enum(["c", "d", "ars"]).optional(),
      term: z.enum(["T0", "T1", "T2", "T3", "T4"]).optional(),
      asset_id: identifier.optional(),
      asset_type: z
        .enum([
          "cedears",
          "stocks",
          "ons",
          "government_bonds",
          "letters",
          "options",
          "adrs",
          "deferred_payment_check",
          "collateral",
          "collateral_usd",
          "fci",
        ])
        .optional(),
    },
    (args) => ["/accounts/activities/operations", args],
  );
  query("get_asset", "Consultá los datos de un instrumento.", instrument, ({ symbol, ...params }) => [
    `/assets/${symbol}`,
    params,
  ]);
  query("get_asset_types", "Consultá los tipos de activo habilitados.", { country }, (args) => [
    "/assets/types",
    args,
  ]);
  query(
    "get_panels",
    "Listá los paneles para un tipo de activo.",
    { country, asset_type: identifier },
    (args) => ["/assets/panels", args],
  );
  query(
    "get_screener",
    "Consultá los instrumentos de un panel.",
    { country, asset_type: identifier, panel: identifier, term },
    (args) => ["/market-data/screener", args],
  );
  query(
    "get_quote",
    "Consultá la cotización de un instrumento.",
    { ...instrument, term },
    ({ symbol, ...params }) => [`/market-data/${symbol}/quote`, params],
  );
  query(
    "get_depth",
    "Consultá la profundidad del mercado.",
    { ...instrument, term },
    ({ symbol, ...params }) => [`/market-data/${symbol}/depth`, params],
  );
  query("get_options", "Consultá la cadena de opciones.", instrument, ({ symbol, ...params }) => [
    `/market-data/${symbol}/options`,
    params,
  ]);
  query(
    "get_bars",
    "Consultá precios y volúmenes históricos.",
    { ...instrument, from: timestamp, to: timestamp },
    ({ symbol, ...params }) => [`/market-data/${symbol}/bars`, params],
  );
  query("get_repo_terms", "Consultá plazos de caución.", { currency }, (args) => [
    "/market-data/repos/terms",
    args,
  ]);
  query(
    "get_repo_quotes",
    "Consultá puntas de caución para un plazo.",
    { currency, term_id: z.int().positive() },
    (args) => ["/market-data/repos/quotes", args],
  );
  query("get_watchlists", "Consultá tus listas de favoritos.", {}, () => ["/watchlists"]);
  query(
    "get_watchlist",
    "Consultá una lista de favoritos.",
    { watchlist_id: watchlistId, term: z.enum(["T0", "T1", "T2"]).optional() },
    ({ watchlist_id, ...params }) => [`/watchlists/${watchlist_id}`, params],
  );
}
