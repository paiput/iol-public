import { describe, expect, it } from "vitest";
import { collapseCurrencyVariants } from "./catalog.js";
import type { Instrument } from "./types.js";

function symbolsOf(instruments: readonly Instrument[]): string[] {
  return instruments.map((instrument) => instrument.symbol).sort();
}

describe("collapseCurrencyVariants", () => {
  it("keeps the peso symbol of a CEDEAR listed in MEP and cable dollars", () => {
    const instruments: Instrument[] = [
      { symbol: "AAPLD", name: "Apple Inc.", type: "cedear" },
      { symbol: "AAPL", name: "Apple Inc.", type: "cedear" },
      { symbol: "AAPLC", name: "Apple Inc.", type: "cedear" },
    ];

    expect(symbolsOf(collapseCurrencyVariants(instruments))).toEqual(["AAPL"]);
  });

  it("keeps primary symbols that themselves end in a currency suffix", () => {
    const instruments: Instrument[] = [
      { symbol: "YPFD", name: "YPF", type: "stock" },
      { symbol: "YPFDD", name: "YPF", type: "stock" },
      { symbol: "BMA", name: "Banco Macro", type: "stock" },
      { symbol: "BMA.D", name: "Banco Macro", type: "stock" },
    ];

    expect(symbolsOf(collapseCurrencyVariants(instruments))).toEqual(["BMA", "YPFD"]);
  });

  it("prefers the symbol without currency suffix when lengths tie", () => {
    const instruments: Instrument[] = [
      { symbol: "TGN4D", name: "Transportadora Gas del Norte", type: "stock" },
      { symbol: "TGNO4", name: "Transportadora Gas del Norte", type: "stock" },
    ];

    expect(symbolsOf(collapseCurrencyVariants(instruments))).toEqual(["TGNO4"]);
  });

  it("does not merge different companies whose symbols look like variants", () => {
    const instruments: Instrument[] = [
      { symbol: "BA", name: "Boeing Co.", type: "cedear" },
      { symbol: "BAC", name: "Bank of America Corp.", type: "cedear" },
    ];

    expect(symbolsOf(collapseCurrencyVariants(instruments))).toEqual(["BA", "BAC"]);
  });
});
