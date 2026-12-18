import type { Instrument } from "@iol/tickers";
import { browser } from "wxt/browser";
import { isInstrumentList, isRecord } from "~/shared/guards";

const CATALOG_STORAGE_KEY = "instrument-catalog";
const CATALOG_TTL_MILLISECONDS = 12 * 60 * 60 * 1000;

export async function readCachedCatalog(): Promise<Instrument[] | null> {
  const stored = await browser.storage.local.get(CATALOG_STORAGE_KEY);
  const entry: unknown = stored[CATALOG_STORAGE_KEY];

  if (!isRecord(entry) || typeof entry.savedAt !== "number" || !isInstrumentList(entry.instruments)) {
    return null;
  }
  return Date.now() - entry.savedAt < CATALOG_TTL_MILLISECONDS ? entry.instruments : null;
}

export async function writeCachedCatalog(instruments: readonly Instrument[]): Promise<void> {
  await browser.storage.local.set({
    [CATALOG_STORAGE_KEY]: { savedAt: Date.now(), instruments },
  });
}
