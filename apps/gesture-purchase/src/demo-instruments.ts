import type { PurchaseContext } from "./modules/purchase";

export const instruments = [
  { category: "CEDEAR", symbol: "AAPL", name: "Apple Inc.", priceMinor: 1545000, priceBasis: 1, minimum: 1, step: 1, maximum: 50 },
  { category: "Acción", symbol: "GGAL", name: "Grupo Financiero Galicia", priceMinor: 682050, priceBasis: 1, minimum: 1, step: 1, maximum: 100 },
  { category: "Bono", symbol: "AL30", name: "Bonar 2030", priceMinor: 8912000, priceBasis: 100, minimum: 100, step: 100, maximum: 5000 },
];

export function demoContext(instrument = instruments[0]): PurchaseContext {
  const { symbol, name, minimum, step, maximum, priceMinor, priceBasis } = instrument;
  return {
    sessionKey: "demo", instrumentId: symbol, symbol, name, minimum, step, maximum, currency: "ARS",
    estimate(quantity) {
      const amountMinor = priceMinor * quantity / priceBasis;
      const feesMinor = Math.round(amountMinor / 200);
      return { priceMinor, priceBasis, feesMinor, totalMinor: amountMinor + feesMinor };
    },
  };
}
