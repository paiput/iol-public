import { createTickerMentionFinder, type Instrument, type TickerMentionFinder } from "@iol/tickers";
import { isRecord } from "../../../shared/json.js";
import { readNewsValue, writeNewsValue } from "./news-store.js";
import { parseNewsFeed, type ArticleMention, type NewsFeed } from "./rss.js";

const feeds: readonly NewsFeed[] = [
  { publisher: "Ámbito", url: "https://www.ambito.com/rss/pages/finanzas.xml" },
  { publisher: "Infobae", url: "https://www.infobae.com/arc/outboundfeeds/rss/category/economia/" },
  { publisher: "Infobae", url: "https://www.infobae.com/arc/outboundfeeds/rss/category/tecno/", featuredOnly: true },
  { publisher: "La Nación", url: "https://www.lanacion.com.ar/arc/outboundfeeds/rss/category/economia/?outputType=xml" },
  { publisher: "iProfesional", url: "https://www.iprofesional.com/rss/finanzas" },
];
export const FEED_TTL = 10 * 60 * 1000;
export const NEWS_WINDOW = 7 * 24 * 60 * 60 * 1000;

interface Archive {
  readonly refreshedAt: number;
  readonly mentions: readonly ArticleMention[];
  readonly isPartial: boolean;
}

let latest: Archive | undefined;
let pending: Promise<Archive | null> | undefined;
const feedCache = new Map<string, { expiresAt: number; mentions: ArticleMention[] }>();

function isArticleMention(value: unknown): value is ArticleMention {
  return isRecord(value) && typeof value.symbol === "string" && typeof value.title === "string" &&
    typeof value.publisher === "string" && typeof value.excerpt === "string" && typeof value.isFeatured === "boolean" &&
    typeof value.url === "string" && URL.parse(value.url)?.protocol === "https:" &&
    typeof value.publishedAt === "string" && Number.isFinite(Date.parse(value.publishedAt));
}

async function readArchive(): Promise<Archive | undefined> {
  const stored = await readNewsValue("archive");
  if (!isRecord(stored) || typeof stored.refreshedAt !== "number" || typeof stored.isPartial !== "boolean" ||
    !Array.isArray(stored.mentions) || !stored.mentions.every(isArticleMention)) return undefined;
  return { refreshedAt: stored.refreshedAt, mentions: stored.mentions, isPartial: stored.isPartial };
}

export function getNewsArchive(instruments: readonly Instrument[]): Promise<Archive | null> {
  if (latest && !latest.isPartial && latest.refreshedAt + FEED_TTL > Date.now()) return Promise.resolve(latest);
  pending ??= refreshArchive(instruments).finally(() => { pending = undefined; });
  return pending;
}

async function refreshArchive(instruments: readonly Instrument[]): Promise<Archive | null> {
  const stored = await readArchive();
  if (stored && (!latest || stored.refreshedAt > latest.refreshedAt)) latest = stored;
  if (latest && !latest.isPartial && latest.refreshedAt + FEED_TTL > Date.now()) return latest;

  const findMentions = createNewsMentionFinder(instruments);
  const results = await Promise.allSettled(feeds.map((feed) => readFeed(feed, findMentions)));
  const available = results.filter((result) => result.status === "fulfilled");
  const refreshedAt = Date.now();
  const unique = new Map<string, ArticleMention>();
  const incoming = available.flatMap((result) => result.value);
  for (const mention of [...(latest?.mentions ?? []), ...incoming]) {
    const age = refreshedAt - Date.parse(mention.publishedAt);
    if (age >= 0 && age <= NEWS_WINDOW) unique.set(`${mention.symbol}:${mention.url}`, mention);
  }

  const mentions = [...unique.values()];
  if (!available.length) return mentions.length ? { refreshedAt, mentions, isPartial: true } : null;
  latest = { refreshedAt, mentions, isPartial: available.length < feeds.length };
  await writeNewsValue("archive", latest, NEWS_WINDOW);
  return latest;
}

export function createNewsMentionFinder(instruments: readonly Instrument[]): TickerMentionFinder {
  const findMentions = createTickerMentionFinder(instruments);
  if (!instruments.some((instrument) => instrument.symbol === "SPY")) return findMentions;
  return (text) => {
    const mentions = findMentions(text);
    const index = /\b(?:S\s*&\s*P|Standard\s*&\s*Poor[’']s)\s*500\b/iu.exec(text);
    if (index && !mentions.some((mention) => mention.symbol === "SPY")) {
      mentions.push({ symbol: "SPY", text: index[0], start: index.index, end: index.index + index[0].length });
    }
    return mentions;
  };
}

async function readFeed(feed: NewsFeed, findMentions: TickerMentionFinder): Promise<ArticleMention[]> {
  const cached = feedCache.get(feed.url);
  if (cached && cached.expiresAt > Date.now()) return cached.mentions;
  try {
    const response = await fetch(feed.url, {
      headers: { "User-Agent": "IOLInsights/1.0", Accept: "application/rss+xml, application/xml, text/xml" },
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) throw new Error(`RSS request failed with status ${response.status}`);
    const mentions = parseNewsFeed(await response.text(), feed, findMentions);
    feedCache.set(feed.url, { mentions, expiresAt: Date.now() + FEED_TTL });
    return mentions;
  } catch (error) {
    console.warn(`Could not load news from ${feed.publisher}`, error);
    throw error;
  }
}
