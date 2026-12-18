import type { Instrument } from "./types.js";

// BYMA lists the same instrument in other currencies under extra symbols (AAPLD, AAPLC, BMA.D, TGN4D),
// so suffixes alone are not reliable: variants are detected as instruments sharing type and name.
const CURRENCY_VARIANT_SUFFIX_PATTERN = /(\.D|D|C)$/;

export function collapseCurrencyVariants(instruments: readonly Instrument[]): Instrument[] {
  const primaryByGroup = new Map<string, Instrument>();

  for (const instrument of instruments) {
    const groupKey = toGroupKey(instrument);
    const currentPrimary = primaryByGroup.get(groupKey);
    if (!currentPrimary || isMorePrimary(instrument, currentPrimary)) {
      primaryByGroup.set(groupKey, instrument);
    }
  }

  return [...primaryByGroup.values()];
}

function toGroupKey(instrument: Instrument): string {
  return `${instrument.type}:${instrument.name.trim().toLowerCase()}`;
}

function isMorePrimary(candidate: Instrument, current: Instrument): boolean {
  if (candidate.symbol.length !== current.symbol.length) {
    return candidate.symbol.length < current.symbol.length;
  }
  return hasCurrencySuffix(current.symbol) && !hasCurrencySuffix(candidate.symbol);
}

function hasCurrencySuffix(symbol: string): boolean {
  return CURRENCY_VARIANT_SUFFIX_PATTERN.test(symbol);
}
