import { getInstrumentCatalog } from "./modules/instruments/index.js";
import { getNewsArchive, precomputeSummaries } from "./modules/news/index.js";

export async function ingestNews(warmSummaries = false) {
  const instruments = await getInstrumentCatalog();
  const archive = await getNewsArchive(instruments);
  if (!archive) throw new Error("News feeds unavailable");
  if (warmSummaries) await precomputeSummaries(archive.mentions);
  return { mentions: archive.mentions.length, isPartial: archive.isPartial };
}
