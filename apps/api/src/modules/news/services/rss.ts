import type { NewsArticle } from "@iol/api-contracts";
import type { TickerMentionFinder } from "@iol/tickers";
import { load } from "cheerio/slim";

export interface NewsFeed {
  readonly publisher: string;
  readonly url: string;
  readonly featuredOnly?: boolean;
}

export interface ArticleMention extends NewsArticle {
  readonly symbol: string;
  readonly isFeatured: boolean;
}

const sentenceSegmenter = new Intl.Segmenter("es-AR", { granularity: "sentence" });
const MAX_EXCERPT_LENGTH = 240;

export function parseNewsFeed(xml: string, feed: NewsFeed, findMentions: TickerMentionFinder): ArticleMention[] {
  const document = load(xml, { xml: true });
  const channel = document("rss > channel");
  if (!channel.length) throw new Error(`Invalid RSS feed from ${feed.publisher}`);

  const mentions: ArticleMention[] = [];
  for (const item of channel.children("item")) {
    const fields = document(item);
    const url = normalizeArticleUrl(fields.children("link").text().trim(), feed.url);
    const publishedAt = Date.parse(fields.children("pubDate").text());
    const title = plainText(fields.children("title").text());
    if (!url || !title || !Number.isFinite(publishedAt)) continue;

    const description = plainText(fields.children("description").text());
    if (feed.featuredOnly && /^(cómo |qué es |paso a paso)/iu.test(title)) continue;
    const body = feed.featuredOnly ? "" : plainText(fields.children("content\\:encoded").text());
    const excerpts = findExcerpts(`${description}\n${title}`, body, findMentions);
    for (const [symbol, excerpt] of excerpts) {
      mentions.push({
        symbol,
        ...excerpt,
        title,
        url,
        publisher: feed.publisher,
        publishedAt: new Date(publishedAt).toISOString(),
      });
    }
  }
  return mentions;
}

function findExcerpts(lead: string, body: string, findMentions: TickerMentionFinder) {
  const excerpts = new Map<string, Pick<ArticleMention, "isFeatured" | "excerpt">>();
  for (const { segment, index } of sentenceSegmenter.segment(`${lead}\n${body}`)) {
    for (const mention of findMentions(segment)) {
      if (excerpts.has(mention.symbol)) continue;
      excerpts.set(mention.symbol, {
        isFeatured: index < lead.length,
        excerpt: shortExcerpt(segment.trimEnd(), mention.start),
      });
    }
  }
  return excerpts;
}

function plainText(html: string): string {
  const document = load(html, {}, false);
  document("script, style, iframe, noscript, figure, aside").remove();
  document("br, p, li, h2, h3").after("\n");
  return document.root().text().replace(/[^\S\n]+/gu, " ").trim();
}

function shortExcerpt(sentence: string, position: number): string {
  if (sentence.length <= MAX_EXCERPT_LENGTH) return sentence.trim();
  const start = Math.min(Math.max(0, position - 100), sentence.length - MAX_EXCERPT_LENGTH);
  const end = start + MAX_EXCERPT_LENGTH;
  const excerpt = sentence.slice(start, end);
  const beginning = start ? `…${excerpt.replace(/^\S*\s+/u, "")}` : excerpt;
  return end < sentence.length ? `${beginning.replace(/\s+\S*$/u, "")}…` : beginning;
}

function normalizeArticleUrl(link: string, feedUrl: string): string | null {
  const url = URL.parse(link);
  if (!url || url.protocol !== "https:" || url.username || url.password) return null;
  const domain = new URL(feedUrl).hostname.replace(/^www\./, "");
  if (url.hostname !== domain && !url.hostname.endsWith(`.${domain}`)) return null;
  url.hash = "";
  url.pathname = url.pathname.replace(/\/+$/, "");
  for (const key of new URLSearchParams(url.search).keys()) {
    if (/^(utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
  }
  return url.href;
}
