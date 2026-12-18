import type { Currency } from "@iol/api-contracts";

const LOCALE = "es-AR";
const BUENOS_AIRES_TIME_ZONE = "America/Argentina/Buenos_Aires";

export type VariationTrend = "up" | "down" | "flat";

const priceFormatterByCurrency: Record<Currency, Intl.NumberFormat> = {
  ARS: createCurrencyFormatter("ARS", 2),
  USD: createCurrencyFormatter("USD", 2),
};

const amountFormatterByCurrency: Record<Currency, Intl.NumberFormat> = {
  ARS: createCurrencyFormatter("ARS", 0),
  USD: createCurrencyFormatter("USD", 0),
};

const variationFormatter = new Intl.NumberFormat(LOCALE, {
  style: "percent",
  signDisplay: "exceptZero",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const integerFormatter = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 });

const dateTimeFormatter = new Intl.DateTimeFormat(LOCALE, {
  dateStyle: "short",
  timeStyle: "short",
  hour12: false,
  timeZone: BUENOS_AIRES_TIME_ZONE,
});

const dateFormatter = new Intl.DateTimeFormat(LOCALE, {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: BUENOS_AIRES_TIME_ZONE,
});

export function formatPrice(value: number, currency: Currency): string {
  return priceFormatterByCurrency[currency].format(value);
}

export function formatAmount(value: number, currency: Currency): string {
  return amountFormatterByCurrency[currency].format(value);
}

export function formatVariation(changePercent: number): string {
  return variationFormatter.format(changePercent / 100);
}

export function getVariationTrend(changePercent: number): VariationTrend {
  if (changePercent > 0) return "up";
  if (changePercent < 0) return "down";
  return "flat";
}

export function formatInteger(value: number): string {
  return integerFormatter.format(value);
}

export function formatDateTime(isoDateTime: string): string {
  return dateTimeFormatter.format(new Date(isoDateTime));
}

// Noon avoids the date shifting when the ISO date is interpreted in another time zone.
export function formatDate(isoDate: string): string {
  return dateFormatter.format(new Date(`${isoDate}T12:00:00-03:00`));
}

function createCurrencyFormatter(currency: Currency, fractionDigits: number): Intl.NumberFormat {
  return new Intl.NumberFormat(LOCALE, {
    style: "currency",
    currency,
    currencyDisplay: "code",
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
}
