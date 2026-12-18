import { TICKER_ALIASES } from "./aliases.js";
import { AMBIGUOUS_SYMBOLS } from "./ambiguous-symbols.js";
import type { Instrument } from "./types.js";

export interface TickerMention {
  readonly symbol: string;
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

export type TickerMentionFinder = (text: string) => TickerMention[];

type AliasesBySymbol = Readonly<Record<string, readonly string[]>>;

interface PhraseMatcher {
  readonly pattern: RegExp;
  readonly symbolByPhrase: ReadonlyMap<string, string>;
}

const CANDIDATE_TOKEN_PATTERN = /(?<![\p{L}\p{N}])(\$?)([A-Z][A-Z0-9]*(?:\.[A-Z])?)(?![\p{L}\p{N}])/gu;
const TOKEN_ALIAS_PATTERN = /^[A-Z][A-Z0-9]*$/;
const LETTER_PATTERN = /\p{L}/gu;
const SHORT_SYMBOL_MAX_LENGTH = 2;
// Headlines written in capitals turn every word into a ticker candidate, so in mostly
// uppercase text only cashtags count.
const SHOUTING_MIN_LETTERS = 16;
const SHOUTING_UPPERCASE_RATIO = 0.7;

export function createTickerMentionFinder(
  instruments: readonly Instrument[],
  aliasesBySymbol: AliasesBySymbol = TICKER_ALIASES,
): TickerMentionFinder {
  const listedSymbols = new Set(instruments.map((instrument) => instrument.symbol));
  const symbolByToken = buildTokenIndex(listedSymbols, aliasesBySymbol);
  const phraseMatcher = buildPhraseMatcher(listedSymbols, aliasesBySymbol);

  return (text) =>
    removeOverlaps([
      ...findTokenMentions(text, symbolByToken),
      ...findPhraseMentions(text, phraseMatcher),
    ]);
}

function buildTokenIndex(
  listedSymbols: ReadonlySet<string>,
  aliasesBySymbol: AliasesBySymbol,
): Map<string, string> {
  const symbolByToken = new Map([...listedSymbols].map((symbol) => [symbol, symbol]));

  for (const [symbol, aliases] of Object.entries(aliasesBySymbol)) {
    if (!listedSymbols.has(symbol)) continue;
    for (const alias of aliases) {
      if (TOKEN_ALIAS_PATTERN.test(alias) && !symbolByToken.has(alias)) {
        symbolByToken.set(alias, symbol);
      }
    }
  }

  return symbolByToken;
}

function buildPhraseMatcher(
  listedSymbols: ReadonlySet<string>,
  aliasesBySymbol: AliasesBySymbol,
): PhraseMatcher | null {
  const symbolByPhrase = new Map<string, string>();

  for (const [symbol, aliases] of Object.entries(aliasesBySymbol)) {
    if (!listedSymbols.has(symbol)) continue;
    for (const alias of aliases) {
      if (!TOKEN_ALIAS_PATTERN.test(alias)) {
        symbolByPhrase.set(alias, symbol);
      }
    }
  }

  if (symbolByPhrase.size === 0) {
    return null;
  }

  const alternatives = [...symbolByPhrase.keys()]
    .sort((first, second) => second.length - first.length)
    .map(escapeRegExp)
    .join("|");

  return {
    pattern: new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives})(?![\\p{L}\\p{N}])`, "gu"),
    symbolByPhrase,
  };
}

function findTokenMentions(text: string, symbolByToken: ReadonlyMap<string, string>): TickerMention[] {
  const isShouting = isMostlyUppercase(text, symbolByToken);
  const mentions: TickerMention[] = [];

  for (const match of text.matchAll(CANDIDATE_TOKEN_PATTERN)) {
    const [matchedText, cashtag, token] = match;
    if (!token) continue;

    const symbol = symbolByToken.get(token);
    if (!symbol) continue;

    const hasCashtag = cashtag === "$";
    if (!hasCashtag && (isShouting || requiresCashtag(token))) continue;

    mentions.push({ symbol, text: matchedText, start: match.index, end: match.index + matchedText.length });
  }

  return mentions;
}

function findPhraseMentions(text: string, phraseMatcher: PhraseMatcher | null): TickerMention[] {
  if (!phraseMatcher) {
    return [];
  }

  return [...text.matchAll(phraseMatcher.pattern)].flatMap((match) => {
    const [matchedText] = match;
    const symbol = phraseMatcher.symbolByPhrase.get(matchedText);
    return symbol ? [{ symbol, text: matchedText, start: match.index, end: match.index + matchedText.length }] : [];
  });
}

function requiresCashtag(token: string): boolean {
  return token.length <= SHORT_SYMBOL_MAX_LENGTH || AMBIGUOUS_SYMBOLS.has(token);
}

function isMostlyUppercase(text: string, symbolByToken: ReadonlyMap<string, string>): boolean {
  const textWithoutTickers = text.replace(CANDIDATE_TOKEN_PATTERN, (candidate, _cashtag, token: string) =>
    symbolByToken.has(token) ? "" : candidate,
  );
  const letters = textWithoutTickers.match(LETTER_PATTERN) ?? [];
  if (letters.length < SHOUTING_MIN_LETTERS) {
    return false;
  }

  const uppercaseLetters = letters.filter((letter) => letter !== letter.toLowerCase());
  return uppercaseLetters.length / letters.length >= SHOUTING_UPPERCASE_RATIO;
}

function removeOverlaps(mentions: readonly TickerMention[]): TickerMention[] {
  const sortedMentions = [...mentions].sort(
    (first, second) => first.start - second.start || second.end - first.end,
  );
  const result: TickerMention[] = [];

  for (const mention of sortedMentions) {
    const previous = result.at(-1);
    if (!previous || mention.start >= previous.end) {
      result.push(mention);
    }
  }

  return result;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
