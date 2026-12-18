import type { InstrumentNews, NewsArticle } from "@iol/api-contracts";
import type { Instrument } from "@iol/tickers";
import { getNewsArchive, NEWS_WINDOW } from "./news-archive.js";
import { getNewsSummary } from "./news-summary.js";
import type { ArticleMention } from "./rss.js";

const MAX_ARTICLES = 4;

export async function precomputeSummaries(mentions: readonly ArticleMention[]): Promise<void> {
  await Promise.all(["AAPL", "SPY"].map((symbol) =>
    getNewsSummary(symbol, selectArticles(mentions, symbol, Date.now()), false),
  ));
}

export async function fetchInstrumentNews(
  symbol: string,
  instruments: readonly Instrument[],
  cachedSummaryOnly = false,
): Promise<InstrumentNews | null> {
  const archive = await getNewsArchive(instruments);
  if (!archive) return null;

  const articles = selectArticles(archive.mentions, symbol, Date.now());
  return {
    articles,
    isPartial: archive.isPartial,
    ...await getNewsSummary(symbol, articles, cachedSummaryOnly),
  };
}

export function selectArticles(mentions: readonly ArticleMention[], symbol: string, now: number): NewsArticle[] {
  const candidates = mentions
    .filter((mention) => {
      const age = now - Date.parse(mention.publishedAt);
      return mention.symbol === symbol && age >= 0 && age <= NEWS_WINDOW;
    })
    .sort((first, second) =>
      Number(second.isFeatured) - Number(first.isFeatured) || second.publishedAt.localeCompare(first.publishedAt),
    );

  const selected: NewsArticle[] = [];
  const additional: NewsArticle[] = [];
  const urls = new Set<string>();
  const excerpts = new Set<string>();
  for (const { symbol: _symbol, isFeatured: _isFeatured, ...article } of candidates) {
    if (urls.has(article.url) || excerpts.has(article.excerpt)) continue;
    urls.add(article.url);
    excerpts.add(article.excerpt);
    const hasPublisher = selected.some((other) => other.publisher === article.publisher);
    (hasPublisher ? additional : selected).push(article);
  }
  return [...selected, ...additional].slice(0, MAX_ARTICLES);
}
