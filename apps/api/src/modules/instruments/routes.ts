import type { ApiErrorResponse, InstrumentCatalogResponse } from "@iol/api-contracts";
import { normalizeSymbol } from "@iol/tickers";
import { Hono } from "hono";
import { IolNotFoundError } from "../iol/index.js";
import { fetchInstrumentNews } from "../news/index.js";
import { getInstrumentCatalog } from "./services/instrument-catalog.js";
import { UnsupportedInstrumentError, fetchMarketSnapshot } from "./services/market-snapshot.js";

export const instrumentsRoutes = new Hono();

instrumentsRoutes.get("/", async (context) => {
  const instruments = await getInstrumentCatalog();
  return context.json({ instruments } satisfies InstrumentCatalogResponse);
});

instrumentsRoutes.get("/:symbol/news", async (context) => {
  const symbol = normalizeSymbol(context.req.param("symbol"));
  if (!symbol) {
    return context.json({ error: "invalid_symbol" } satisfies ApiErrorResponse, 400);
  }

  const instruments = await getInstrumentCatalog();
  if (!instruments.some((instrument) => instrument.symbol === symbol)) {
    return context.json({ error: "instrument_not_found" } satisfies ApiErrorResponse, 404);
  }

  const news = await fetchInstrumentNews(symbol, instruments, context.req.query("summary") === "cached");
  if (!news) return context.json({ error: "upstream_error" } satisfies ApiErrorResponse, 502);
  return context.json(news);
});

instrumentsRoutes.get("/:symbol/market", async (context) => {
  const symbol = normalizeSymbol(context.req.param("symbol"));
  if (!symbol) {
    return context.json({ error: "invalid_symbol" } satisfies ApiErrorResponse, 400);
  }

  try {
    return context.json(await fetchMarketSnapshot(symbol));
  } catch (error) {
    if (error instanceof IolNotFoundError || error instanceof UnsupportedInstrumentError) {
      return context.json({ error: "instrument_not_found" } satisfies ApiErrorResponse, 404);
    }
    throw error;
  }
});
