import { load } from "cheerio/slim";
import { ProviderError, request } from "../../shared/http.js";

const catalogUrl = "https://iolinversiones.com/todas-las-criptomonedas-de-iol-cripto";
const yieldsUrl = "https://iolinversiones.com/iol-cripto";

export function parseCatalog(html: string) {
  const $ = load(html);
  const cards = $("a.crypto-card");
  const assets = cards.toArray().map((card) => {
    const label = $(card).find(".card-info h4").text().trim();
    // IOL displays XRP before its name and labels the tokenized bond with the bond ticker.
    const symbol =
      label === "XRP (Ripple)"
        ? "XRP"
        : label === "wAL30rd (AL30)"
          ? "WAL30RD"
          : (label.match(/\(([A-Z0-9]+)\)$/)?.[1] ?? label.toUpperCase());
    const url = new URL($(card).attr("href") ?? "", catalogUrl);
    if (
      !/^[A-Z0-9]{1,16}$/.test(symbol) ||
      !/^https:\/\/iolinversiones\.com\/criptomonedas\/[a-z0-9-]+$/.test(url.href)
    ) {
      throw new ProviderError("Cambió el formato del catálogo de IOL cripto.");
    }
    return { symbol, label, url: url.href };
  });
  if (!assets.length || new Set(assets.map(({ symbol }) => symbol)).size !== assets.length) {
    throw new ProviderError("No se pudo validar el catálogo de IOL cripto.");
  }
  return assets;
}

export function parseYields(html: string) {
  const $ = load(html);
  const rates = $(".ioc-rates .ioc-rate")
    .toArray()
    .map((row) => {
      const symbol = $(row).find(".ioc-rate-coin").text().trim().toUpperCase();
      const rate = $(row).find(".ioc-rate-value").text().trim();
      if (!/^[A-Z0-9]{1,16}$/.test(symbol) || !/^\d{1,3}(,\d+)?%$/.test(rate)) {
        throw new ProviderError("Cambió el formato de las tasas de IOL cripto.");
      }
      return { symbol, annualNominalPercent: Number(rate.slice(0, -1).replace(",", ".")) };
    });
  if (!rates.length || new Set(rates.map(({ symbol }) => symbol)).size !== rates.length) {
    throw new ProviderError("No se pudieron validar las tasas de IOL cripto.");
  }
  return rates;
}

export async function fetchCatalog() {
  const response = await request(catalogUrl);
  const assets = parseCatalog(await response.text());
  return { source: catalogUrl, retrievedAt: new Date().toISOString(), assets };
}

export async function fetchYields() {
  const response = await request(yieldsUrl);
  const rates = parseYields(await response.text());
  return {
    source: yieldsUrl,
    retrievedAt: new Date().toISOString(),
    notice:
      "Tasas nominales anuales de referencia publicadas por IOL. Pueden variar. Verificá la tasa en la app.",
    rates,
  };
}
