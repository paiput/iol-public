import { existsSync } from "node:fs";
import { serve } from "@hono/node-server";
import app from "./index.js";
import { FEED_TTL } from "./modules/news/index.js";
import { ingestNews } from "./news-ingestion.js";

const ENV_FILE_PATH = ".env";
const DEFAULT_PORT = 3000;

if (existsSync(ENV_FILE_PATH)) {
  process.loadEnvFile(ENV_FILE_PATH);
}

const port = Number(process.env.PORT ?? DEFAULT_PORT);

serve({ fetch: app.fetch, port }, (address) => {
  console.log(`API listening on http://localhost:${address.port}`);
  if (process.env.IOL_USERNAME && process.env.IOL_PASSWORD) {
    const refresh = () => void ingestNews().catch((error: unknown) => console.warn("News ingestion failed", error));
    refresh();
    setInterval(refresh, FEED_TTL).unref();
  }
});
