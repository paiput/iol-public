import type { Instrument, InstrumentType } from "@iol/tickers";
import { buenosAiresDateTimeToIso, extractIsoDate } from "../../shared/dates.js";
import {
  UnexpectedResponseError,
  expectArray,
  expectRecord,
  readNumber,
  readString,
} from "../../shared/json.js";
import type { Currency, HistoryRow, InstrumentDetails, IolSession, Quote } from "./types.js";

const INSTRUMENT_TYPE_BY_IOL_TYPE = new Map<string, InstrumentType>([
  ["ACCIONES", "stock"],
  ["CEDEARS", "cedear"],
]);

const CURRENCY_BY_IOL_CURRENCY = new Map<string, Currency>([
  ["peso_Argentino", "ARS"],
  ["dolar_Estadounidense", "USD"],
]);

const CEDEAR_NAME_PREFIX_PATTERN = /^cedear\s+/i;

export function parseSession(body: unknown, requestedAt: number): IolSession {
  const context = "IOL token response";
  const record = expectRecord(body, context);
  const expiresInMilliseconds = readNumber(record, "expires_in", context) * 1000;
  // IOL declares "expires_in" as 20 minutes while ".expires" is 15 minutes after issue: trust the earliest.
  const accessTokenExpiresAt = Math.min(
    requestedAt + expiresInMilliseconds,
    parseHttpDate(readString(record, ".expires", context)) ?? Number.POSITIVE_INFINITY,
  );

  return {
    accessToken: readString(record, "access_token", context),
    refreshToken: readString(record, "refresh_token", context),
    accessTokenExpiresAt,
    refreshTokenExpiresAt:
      parseHttpDate(readString(record, ".refreshexpires", context)) ?? accessTokenExpiresAt,
  };
}

export function parseInstrumentDetails(body: unknown): InstrumentDetails {
  const context = "IOL instrument details";
  const record = expectRecord(body, context);

  return {
    symbol: readString(record, "simbolo", context),
    name: cleanInstrumentName(readString(record, "descripcion", context)),
    type: INSTRUMENT_TYPE_BY_IOL_TYPE.get(readString(record, "tipo", context).toUpperCase()) ?? null,
    currency: parseCurrency(readString(record, "moneda", context), context),
  };
}

export function parseQuote(body: unknown): Quote {
  const context = "IOL quote";
  const record = expectRecord(body, context);
  const localDateTime = readString(record, "fechaHora", context);

  return {
    lastPrice: readNumber(record, "ultimoPrecio", context),
    open: readNumber(record, "apertura", context),
    high: readNumber(record, "maximo", context),
    low: readNumber(record, "minimo", context),
    tradedAmount: readNumber(record, "montoOperado", context),
    operationsCount: readNumber(record, "cantidadOperaciones", context),
    tradingDate: extractIsoDate(localDateTime),
    updatedAt: buenosAiresDateTimeToIso(localDateTime),
  };
}

export function parseHistoryRows(body: unknown): HistoryRow[] {
  const context = "IOL price history";

  return expectArray(body, context).map((item) => {
    const record = expectRecord(item, context);
    const localDateTime = readString(record, "fechaHora", context);
    return {
      localDateTime,
      date: extractIsoDate(localDateTime),
      open: readNumber(record, "apertura", context),
      high: readNumber(record, "maximo", context),
      low: readNumber(record, "minimo", context),
      close: readNumber(record, "ultimoPrecio", context),
      volume: readNumber(record, "volumenNominal", context),
    };
  });
}

export function parseListedInstruments(body: unknown, type: InstrumentType): Instrument[] {
  const context = "IOL quotes panel";
  const titles = expectArray(expectRecord(body, context)["titulos"], context);

  return titles.map((item) => {
    const record = expectRecord(item, context);
    return {
      symbol: readString(record, "simbolo", context),
      name: cleanInstrumentName(readString(record, "descripcion", context)),
      type,
    };
  });
}

function cleanInstrumentName(description: string): string {
  return description.replace(CEDEAR_NAME_PREFIX_PATTERN, "").trim();
}

function parseCurrency(iolCurrency: string, context: string): Currency {
  const currency = CURRENCY_BY_IOL_CURRENCY.get(iolCurrency);
  if (!currency) {
    throw new UnexpectedResponseError(`${context}: unknown currency "${iolCurrency}"`);
  }
  return currency;
}

function parseHttpDate(value: string): number | null {
  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp) ? null : timestamp;
}
