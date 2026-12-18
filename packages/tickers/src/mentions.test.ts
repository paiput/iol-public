import { describe, expect, it } from "vitest";
import { createTickerMentionFinder } from "./mentions.js";
import type { Instrument } from "./types.js";

const catalog: Instrument[] = [
  { symbol: "GGAL", name: "Grupo Financiero Galicia S.A", type: "stock" },
  { symbol: "YPFD", name: "YPF", type: "stock" },
  { symbol: "PAMP", name: "Pampa Energía", type: "stock" },
  { symbol: "BMA", name: "Banco Macro", type: "stock" },
  { symbol: "AAPL", name: "Apple Inc.", type: "cedear" },
  { symbol: "MELI", name: "Mercadolibre Inc.", type: "cedear" },
  { symbol: "PBI", name: "Pitney Bowes", type: "cedear" },
  { symbol: "T", name: "At & T Inc.", type: "cedear" },
];

const findMentions = createTickerMentionFinder(catalog);

function summarize(text: string): Array<[string, string]> {
  return findMentions(text).map((mention) => [mention.symbol, mention.text]);
}

describe("createTickerMentionFinder", () => {
  it("finds listed symbols written in capitals and reports their position", () => {
    const mentions = findMentions("Compré GGAL y AAPL ayer.");

    expect(mentions).toEqual([
      { symbol: "GGAL", text: "GGAL", start: 7, end: 11 },
      { symbol: "AAPL", text: "AAPL", start: 14, end: 18 },
    ]);
  });

  it("ignores symbols in lowercase, mixed case or inside other words", () => {
    expect(summarize("ggal, Ggal, GGALX y XGGAL")).toEqual([]);
  });

  it("requires a cashtag for short symbols and everyday words", () => {
    expect(summarize("El PBI creció y T es una letra")).toEqual([]);
    expect(summarize("Compré $T y $PBI")).toEqual([
      ["T", "$T"],
      ["PBI", "$PBI"],
    ]);
  });

  it("maps company names and ADR tickers to the local symbol", () => {
    expect(summarize("YPF y Mercado Libre suben; Pampa Energía también, igual que PAM")).toEqual([
      ["YPFD", "YPF"],
      ["MELI", "Mercado Libre"],
      ["PAMP", "Pampa Energía"],
      ["PAMP", "PAM"],
    ]);
  });

  it("matches names exactly and ignores aliases of instruments missing from the catalog", () => {
    expect(summarize("mercado libre y Tesla")).toEqual([]);
  });

  it("only accepts cashtags in headlines written in capitals", () => {
    expect(summarize("YPF SUBE FUERTE TRAS EL ANUNCIO DEL GOBIERNO")).toEqual([]);
    expect(summarize("$YPF SUBE FUERTE TRAS EL ANUNCIO DEL GOBIERNO")).toEqual([["YPFD", "$YPF"]]);
  });

  it("keeps lists made only of tickers", () => {
    expect(summarize("GGAL YPFD PAMP BMA AAPL MELI")).toEqual([
      ["GGAL", "GGAL"],
      ["YPFD", "YPFD"],
      ["PAMP", "PAMP"],
      ["BMA", "BMA"],
      ["AAPL", "AAPL"],
      ["MELI", "MELI"],
    ]);
  });
});
