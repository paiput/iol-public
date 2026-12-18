const SYMBOL_PATTERN = /^[A-Z0-9]{1,10}(\.[A-Z])?$/;

export function normalizeSymbol(rawSymbol: string): string | null {
  const symbol = rawSymbol.trim().toUpperCase();
  return SYMBOL_PATTERN.test(symbol) ? symbol : null;
}
