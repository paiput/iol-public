import type { ApiErrorResponse } from "@iol/api-contracts";
import { Hono } from "hono";
import { IolRequestError } from "./modules/iol/index.js";
import { instrumentsRoutes } from "./modules/instruments/index.js";
import { ingestNews } from "./news-ingestion.js";

const app = new Hono();

app.get("/health", (context) => context.json({ status: "ok" }));
app.route("/api/instruments", instrumentsRoutes);

app.get("/api/cron/news", async (context) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || context.req.header("Authorization") !== `Bearer ${secret}`) {
    return context.json({ error: "unauthorized" }, 401);
  }
  if (process.env.VERCEL && (!process.env.KV_REST_API_URL || !process.env.KV_REST_API_TOKEN)) {
    return context.json({ error: "storage_not_configured" }, 503);
  }
  return context.json(await ingestNews(true));
});

app.notFound((context) => context.json({ error: "not_found" } satisfies ApiErrorResponse, 404));

app.onError((error, context) => {
  console.error(error);
  if (error instanceof IolRequestError) {
    return context.json({ error: "upstream_error" } satisfies ApiErrorResponse, 502);
  }
  return context.json({ error: "internal_error" } satisfies ApiErrorResponse, 500);
});

export default app;
