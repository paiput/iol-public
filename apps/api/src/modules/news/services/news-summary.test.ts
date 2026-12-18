import { afterEach, expect, it, vi } from "vitest";
import { getNewsSummary } from "./news-summary.js";

const articles = [{
  publisher: "Infobae",
  url: "https://www.infobae.com/nota",
  title: "Resultados de Apple",
  excerpt: "Apple presentó su balance trimestral.",
  publishedAt: "2026-12-12T12:00:00Z",
}];

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("previews without inference, coalesces generation and reuses Redis until the inputs change", async () => {
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
  vi.stubEnv("KV_REST_API_URL", "https://cache.test");
  vi.stubEnv("KV_REST_API_TOKEN", "test-token");
  let stored: string | null = null;
  const generate = vi.fn(() => Response.json({
    stop_reason: "end_turn", content: [{ type: "text", text: "Resumen del balance." }],
  }));
  vi.stubGlobal("fetch", async (url: string, options: RequestInit) => {
    if (url !== "https://cache.test") return generate();
    const [command, , value] = JSON.parse(String(options.body));
    if (command === "SET") stored = value;
    return Response.json({ result: stored });
  });

  expect(await getNewsSummary("AAPL", articles, true)).toEqual({ summary: null, isSummaryPending: true });
  expect(generate).not.toHaveBeenCalled();
  const results = await Promise.all([getNewsSummary("AAPL", articles, false), getNewsSummary("AAPL", articles, false)]);
  expect(results.map((result) => result.summary)).toEqual(["Resumen del balance.", "Resumen del balance."]);
  expect(generate).toHaveBeenCalledTimes(1);

  vi.resetModules();
  const restarted = await import("./news-summary.js");
  expect((await restarted.getNewsSummary("AAPL", articles, true)).summary).toBe("Resumen del balance.");
  const updated = [{ ...articles[0], excerpt: "Apple publicó una corrección." }];
  expect((await restarted.getNewsSummary("AAPL", updated, true)).isSummaryPending).toBe(true);
  vi.stubEnv("ANTHROPIC_NEWS_MODEL", "other-model");
  expect((await restarted.getNewsSummary("AAPL", articles, true)).isSummaryPending).toBe(true);
});

it("keeps excerpts available and backs off when the model is unavailable", async () => {
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
  vi.stubEnv("KV_REST_API_URL", "");
  vi.stubEnv("VERCEL", "1");
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const generate = vi.fn(async () => new Response("", { status: 429 }));
  vi.stubGlobal("fetch", generate);
  const fallback = { summary: null, isSummaryPending: false };
  expect(await getNewsSummary("SPY", articles, false)).toEqual(fallback);
  expect(await getNewsSummary("SPY", articles, false)).toEqual(fallback);
  expect(generate).toHaveBeenCalledTimes(1);
});
