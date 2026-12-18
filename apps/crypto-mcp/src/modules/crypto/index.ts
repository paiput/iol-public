import { createSnapshotReader } from "./snapshot.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerWatchlist, type BrokerApi } from "../broker/index.js";
import { z } from "zod";
import { readSharedAccount, readSharedWatchlist } from "./shared-account.js";
import { createBrokerClient } from "./broker.js";
import { respond, readOnly as annotations } from "../../shared/tools.js";
import { fetchCatalog, fetchYields } from "./iol.js";
import {
  createMarketReader,
  quoteInPesos,
  reference,
  simulateTrade,
  valueHoldings,
  watchlist,
} from "./market.js";

const symbol = z
  .string()
  .regex(/^[a-zA-Z0-9]{1,16}$/)
  .toUpperCase();
const amount = z
  .string()
  .regex(/^(?:0|[1-9]\d{0,14})(?:\.\d{1,8})?$/)
  .refine((value) => /[1-9]/.test(value), "Ingresá un monto positivo.")
  .describe("Decimal positivo con punto y hasta 8 decimales, sin separador de miles.");
const holdings = z
  .array(z.strictObject({ symbol, quantity: amount }))
  .min(1)
  .max(50)
  .refine(
    (items) => new Set(items.map((item) => item.symbol)).size === items.length,
    "Sumá las cantidades de cada cripto antes de consultar.",
  );

export function registerCryptoTools(server: McpServer, api?: BrokerApi, sharedKeyFile?: string) {
  const fetchMarket = createMarketReader();
  server.registerTool(
    "list_iol_crypto_assets",
    {
      description:
        "Consultá el catálogo público de IOL cripto. La disponibilidad en tu cuenta puede variar.",
      inputSchema: z.strictObject({}),
      annotations,
    },
    () => respond(fetchCatalog),
  );

  server.registerTool(
    "get_iol_crypto_yields",
    {
      description: "Consultá las tasas nominales anuales de referencia de IOL cripto.",
      inputSchema: z.strictObject({}),
      annotations,
    },
    () => respond(fetchYields),
  );

  server.registerTool(
    "get_crypto_reference_quote",
    {
      description:
        "Consultá último precio, variación de 24 h, compra y venta indicativas en ARS de Ripio Trade, directas o vía USDC.",
      inputSchema: z.strictObject({ symbol }),
      annotations,
    },
    ({ symbol }) =>
      respond(async () => ({ ...reference, ...quoteInPesos(await fetchMarket(), symbol) })),
  );

  server.registerTool(
    "get_crypto_watchlist",
    {
      description:
        "Listá los símbolos de Ripio Trade con referencia en pesos, último precio, compra, venta y variación de 24 h. Las cotizaciones vencidas se omiten.",
      inputSchema: z.strictObject({}),
      annotations,
    },
    () => respond(async () => watchlist(await fetchMarket())),
  );

  server.registerTool(
    "simulate_crypto_trade",
    {
      description:
        "Simulá una compra con ARS o una venta de cripto a precios de Ripio Trade. No envía órdenes.",
      inputSchema: z.strictObject({
        symbol,
        side: z.enum(["buy", "sell"]),
        amount: amount.describe(
          "Ingresá ARS para comprar o unidades de cripto para vender. Usá punto decimal.",
        ),
      }),
      annotations,
    },
    ({ symbol, side, amount }) =>
      respond(async () => simulateTrade(await fetchMarket(), symbol, side, amount)),
  );

  server.registerTool(
    "value_crypto_holdings",
    {
      description:
        "Valuá las criptos que indiques al precio de venta de Ripio Trade. Podés sumar las posiciones del MCP oficial de IOL. No consulta tu billetera.",
      inputSchema: z.strictObject({
        holdings,
        brokerPositionsARS: amount
          .optional()
          .describe(
            "Total en ARS de las posiciones de get_portfolio de IOL. Excluí efectivo y tenencias duplicadas. Omitilo si falta el total en ARS.",
          ),
      }),
      annotations,
    },
    ({ holdings, brokerPositionsARS }) =>
      respond(async () => {
        const brokerPositions = brokerPositionsARS
          ? { valueARS: brokerPositionsARS, source: "Importe ingresado por el cliente MCP" }
          : undefined;
        return valueHoldings(await fetchMarket(), holdings, brokerPositions);
      }),
  );

  if (sharedKeyFile) registerWatchlist(server, (symbols) => readSharedWatchlist(sharedKeyFile, symbols));
  const broker = api ? createBrokerClient(api) : undefined;
  const readActivity = sharedKeyFile
    ? () => readSharedAccount(sharedKeyFile)
    : broker?.fetchAccountActivity;
  if (!readActivity) return;
  server.registerTool(
    "get_iol_account_activity",
    {
      description:
        "Consultá movimientos y operaciones de tu cuenta argentina de los últimos siete días, incluido hoy. Devuelve estados, fechas y moneda sin importes.",
      inputSchema: z.strictObject({}),
      annotations,
    },
    () => respond(readActivity),
  );
  if (!broker) return;
  server.registerTool(
    "list_iol_crypto_panels",
    {
      description: "Consultá qué categorías y paneles cripto informa la API de IOL para Argentina.",
      inputSchema: z.strictObject({}),
      annotations,
    },
    () => respond(broker.fetchCryptoPanels),
  );

  server.registerTool(
    "get_iol_crypto_panel",
    {
      description:
        "Consultá el panel de mercado que devolvió list_iol_crypto_panels. Usá los identificadores exactos.",
      inputSchema: z.strictObject({
        assetType: z.string().min(1).max(100),
        panel: z.string().min(1).max(100),
        term: z.enum(["T0", "T1"]),
      }),
      annotations,
    },
    ({ assetType, panel, term }) => respond(() => broker.fetchCryptoPanel(assetType, panel, term)),
  );

  server.registerTool(
    "value_iol_and_crypto_positions",
    {
      description:
        "Sumá las posiciones de tu comitente argentina por API y las criptos que ingreses a valor de venta de Ripio Trade. Excluí tenencias ya incluidas en la comitente. No incluye efectivo.",
      inputSchema: z.strictObject({ holdings }),
      annotations,
    },
    ({ holdings }) =>
      respond(async () => {
        const [market, brokerValue] = await Promise.all([fetchMarket(), broker.fetchPortfolioValue()]);
        return valueHoldings(market, holdings, brokerValue);
      }),
  );
}

export function registerMarketSnapshot(server: McpServer) {
  const readSnapshot = createSnapshotReader();
  server.registerTool(
    "get_crypto_market_snapshot",
    {
      description:
        "Consultá precios recientes de CoinGecko en USD y ARS y sus variaciones de 24 h, 7 días, 30 días y un año. Puede haber datos parciales.",
      inputSchema: z.strictObject({}),
      annotations,
    },
    () => respond(readSnapshot),
  );
}
