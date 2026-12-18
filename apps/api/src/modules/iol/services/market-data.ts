import type { Instrument, InstrumentType } from "@iol/tickers";
import { toDailyCandles } from "../history.js";
import {
  parseHistoryRows,
  parseInstrumentDetails,
  parseListedInstruments,
  parseQuote,
} from "../parsers.js";
import type { DailyCandle, DateRange, HistoryRow, InstrumentDetails, Quote } from "../types.js";
import { getFromIol } from "./iol-http-client.js";

const BYMA_MARKET = "bCBA";
const COUNTRY = "argentina";

const LISTED_INSTRUMENT_PANELS: ReadonlyArray<{ iolInstrument: string; type: InstrumentType }> = [
  { iolInstrument: "acciones", type: "stock" },
  { iolInstrument: "cedears", type: "cedear" },
];

export async function fetchInstrumentDetails(symbol: string): Promise<InstrumentDetails> {
  return parseInstrumentDetails(await getFromIol(titlePath(symbol)));
}

export async function fetchQuote(symbol: string): Promise<Quote> {
  return parseQuote(await getFromIol(`${titlePath(symbol)}/Cotizacion`));
}

// IOL returns an empty adjusted series for CEDEARs; their unadjusted series is trade by trade.
export async function fetchDailyHistory(symbol: string, range: DateRange): Promise<DailyCandle[]> {
  const adjustedRows = await fetchHistoryRows(symbol, range, "ajustada");
  const rows =
    adjustedRows.length > 0 ? adjustedRows : await fetchHistoryRows(symbol, range, "sinAjustar");
  return toDailyCandles(rows);
}

// IOL excludes the end date from the series, hence the exclusive upper bound.
async function fetchHistoryRows(
  symbol: string,
  range: DateRange,
  adjustment: "ajustada" | "sinAjustar",
): Promise<HistoryRow[]> {
  const path = `${titlePath(symbol)}/Cotizacion/seriehistorica/${range.from}/${range.toExclusive}/${adjustment}`;
  return parseHistoryRows(await getFromIol(path));
}

export async function fetchListedInstruments(): Promise<Instrument[]> {
  const panels = await Promise.all(
    LISTED_INSTRUMENT_PANELS.map(async ({ iolInstrument, type }) => {
      const body = await getFromIol(`/api/v2/Cotizaciones/${iolInstrument}/${COUNTRY}/Todos`);
      return parseListedInstruments(body, type);
    }),
  );
  return panels.flat();
}

function titlePath(symbol: string): string {
  return `/api/v2/${BYMA_MARKET}/Titulos/${encodeURIComponent(symbol)}`;
}
