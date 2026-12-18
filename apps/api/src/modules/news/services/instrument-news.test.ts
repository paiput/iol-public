import { createTickerMentionFinder, type Instrument } from "@iol/tickers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchInstrumentNews, selectArticles } from "./instrument-news.js";
import { createNewsMentionFinder, FEED_TTL, NEWS_WINDOW } from "./news-archive.js";
import { parseNewsFeed } from "./rss.js";

const stored = vi.hoisted(() => new Map<string, unknown>());
vi.mock("./news-store.js", () => ({
  readNewsValue: async (key: string) => stored.get(key),
  writeNewsValue: async (key: string, value: unknown) => stored.set(key, structuredClone(value)),
}));

const instruments: Instrument[] = [
  { symbol: "YPFD", name: "YPF", type: "stock" },
  { symbol: "MELI", name: "Mercado Libre", type: "cedear" },
  { symbol: "SPY", name: "SPDR S&P 500", type: "cedear" },
  { symbol: "AAPL", name: "Apple", type: "cedear" },
];
const findMentions = createTickerMentionFinder(instruments);
const feed = { publisher: "Ámbito", url: "https://www.ambito.com/rss/pages/finanzas.xml" };
const now = Date.parse("2026-12-12T16:00:00Z");

function item(path: string, title: string, date = "2026-12-12T12:00:00Z") {
  return `<item><title>${title}</title><link>https://www.ambito.com/${path}</link><pubDate>${date}</pubDate></item>`;
}

function rss(items: string) {
  return `<rss><channel>${items}</channel></rss>`;
}

describe("instrument news", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    stored.clear();
    vi.useRealTimers();
  });

  it("covers the SPY benchmark without matching other indexes and excludes incidental tech mentions", () => {
    const findNews = createNewsMentionFinder(instruments);
    expect(findNews("El S&P 500 subió un 1%.").map((mention) => mention.symbol)).toEqual(["SPY"]);
    expect(findNews("El S&P500 cerró en alza.").map((mention) => mention.symbol)).toEqual(["SPY"]);
    expect(findNews("El S&P Merval cerró en baja.")).toEqual([]);
    const tech = rss(item("empresa", "Apple publica su balance") + item("ayuda", "Cómo configurar tu cuenta de Apple"));
    expect(parseNewsFeed(tech, { ...feed, featuredOnly: true }, findNews)).toMatchObject([
      { symbol: "AAPL", title: "Apple publica su balance" },
    ]);
  });

  it("extracts just the matching sentence per instrument, excluding HTML and embedded scripts", () => {
    const xml = rss(`<item>
      <title>Resultados del trimestre</title>
      <link>https://www.ambito.com/nota/?utm_source=rss#top</link>
      <pubDate>Fri, 11 Dec 2026 12:00:00 -0300</pubDate>
      <description><![CDATA[<iframe><script>YPF</script></iframe>Mercado Libre creci&#243; un 5%.]]></description>
      <content:encoded><![CDATA[<p>Otros resultados. <b>YPF</b> aumentó su producción.</p><p>Más datos de YPF.</p>]]></content:encoded>
    </item>`);

    expect(parseNewsFeed(xml, feed, findMentions)).toMatchObject([
      { symbol: "MELI", excerpt: "Mercado Libre creció un 5%.", isFeatured: true },
      {
        symbol: "YPFD", excerpt: "YPF aumentó su producción.", isFeatured: false,
        url: "https://www.ambito.com/nota", publishedAt: "2026-12-11T15:00:00.000Z",
      },
    ]);
  });

  it("drops unsafe links, duplicate stories, unrelated mentions and dates outside the last week", () => {
    const xml = rss([
      item("nota", "YPF amplía su planta"),
      item("nota?utm_medium=feed", "YPF anuncia inversiones"),
      item("otra", "YPF amplía su planta"),
      item("anterior", "YPF cierra el mes", "2026-12-05T15:59:00Z"),
      item("futura", "YPF proyecta subas", "2026-12-13T15:59:00Z"),
      item("mercado", "MELI subió un 3%"),
      item("externa", "YPF sube").replace("ambito.com", "ambito.com.example.org"),
    ].join(""));

    const articles = selectArticles(parseNewsFeed(xml, feed, findMentions), "YPFD", now);
    expect(articles.map((article) => article.title)).toEqual(["YPF amplía su planta"]);
  });

  it("shares feeds and keeps articles after feed rotation and cold starts until they expire", async () => {
    vi.useFakeTimers({ now });
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const request = vi.fn(async (_url: string) => new Response("", { status: 503 }));
    vi.stubGlobal("fetch", request);

    expect(await fetchInstrumentNews("YPFD", instruments)).toBeNull();
    request.mockImplementation(async (url) => new Response(
      url === feed.url ? rss(item("nota", "YPF presentó su balance")) : "<html>Error</html>",
    ));
    const [energy, commerce] = await Promise.all([
      fetchInstrumentNews("YPFD", instruments),
      fetchInstrumentNews("MELI", instruments),
    ]);
    expect(energy).toMatchObject({ isPartial: true, articles: [{ publisher: "Ámbito" }] });
    expect(commerce).toMatchObject({ isPartial: true, articles: [] });
    expect(request).toHaveBeenCalledTimes(10);

    request.mockImplementation(async () => new Response(rss("")));
    expect(await fetchInstrumentNews("YPFD", instruments)).toMatchObject({ isPartial: false, articles: [{}] });
    expect(request).toHaveBeenCalledTimes(14);
    vi.resetModules();
    const restarted = await import("./instrument-news.js");
    expect((await restarted.fetchInstrumentNews("YPFD", instruments))?.articles).toHaveLength(1);
    expect(request).toHaveBeenCalledTimes(14);
    vi.advanceTimersByTime(FEED_TTL);
    expect((await restarted.fetchInstrumentNews("YPFD", instruments))?.articles).toHaveLength(1);
    expect(request).toHaveBeenCalledTimes(19);
    vi.advanceTimersByTime(NEWS_WINDOW);
    expect(await restarted.fetchInstrumentNews("YPFD", instruments)).toMatchObject({ isPartial: false, articles: [] });
  });
});
