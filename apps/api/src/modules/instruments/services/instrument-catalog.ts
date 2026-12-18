import { collapseCurrencyVariants, type Instrument } from "@iol/tickers";
import { fetchListedInstruments } from "../../iol/index.js";

const CATALOG_TTL_MILLISECONDS = 24 * 60 * 60 * 1000;

let cachedCatalog: { instruments: Instrument[]; expiresAt: number } | undefined;

export async function getInstrumentCatalog(): Promise<Instrument[]> {
  if (cachedCatalog && cachedCatalog.expiresAt > Date.now()) {
    return cachedCatalog.instruments;
  }

  const instruments = collapseCurrencyVariants(await fetchListedInstruments());
  cachedCatalog = { instruments, expiresAt: Date.now() + CATALOG_TTL_MILLISECONDS };
  return instruments;
}
