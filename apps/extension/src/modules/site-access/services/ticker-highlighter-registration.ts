import { browser } from "wxt/browser";
import { resolveApiBaseUrl } from "~/shared/api-base-url";
import { isWebsitePattern } from "./site-patterns";

const TICKER_HIGHLIGHTER_SCRIPT_ID = "ticker-highlighter";
// Same relative path WXT uses to find and update the registered script during development.
const TICKER_HIGHLIGHTER_BUNDLE_PATH = "content-scripts/ticker-highlighter.js";
const TICKER_HIGHLIGHTER_FILE = `/${TICKER_HIGHLIGHTER_BUNDLE_PATH}` as const;
const API_SITE_PATTERN = `${new URL(resolveApiBaseUrl(import.meta.env.WXT_API_BASE_URL)).origin}/*`;

let pendingSync: Promise<void> = Promise.resolve();

// Several permission events can arrive together; syncing one at a time avoids registering the
// same script id twice.
export function syncTickerHighlighterRegistration(): Promise<void> {
  pendingSync = pendingSync.then(registerForAllowedSites).catch((error: unknown) => {
    console.error("IOL Insights could not update the sites where it runs", error);
  });
  return pendingSync;
}

export async function injectTickerHighlighter(sitePatterns: readonly string[]): Promise<void> {
  const allowedSitePatterns = sitePatterns.filter(isHighlightableSite);
  if (allowedSitePatterns.length === 0) {
    return;
  }

  const tabs = await browser.tabs.query({ url: allowedSitePatterns });
  await Promise.allSettled(
    tabs.flatMap((tab) =>
      tab.id === undefined
        ? []
        : [browser.scripting.executeScript({ target: { tabId: tab.id }, files: [TICKER_HIGHLIGHTER_FILE] })],
    ),
  );
}

async function registerForAllowedSites(): Promise<void> {
  const { origins = [] } = await browser.permissions.getAll();
  const allowedSitePatterns = origins.filter(isHighlightableSite);
  const [registeredScript] = await browser.scripting.getRegisteredContentScripts({
    ids: [TICKER_HIGHLIGHTER_SCRIPT_ID],
  });

  if (allowedSitePatterns.length === 0) {
    if (registeredScript) {
      await browser.scripting.unregisterContentScripts({ ids: [TICKER_HIGHLIGHTER_SCRIPT_ID] });
    }
    return;
  }

  const script = {
    id: TICKER_HIGHLIGHTER_SCRIPT_ID,
    matches: allowedSitePatterns,
    js: [TICKER_HIGHLIGHTER_BUNDLE_PATH],
    runAt: "document_idle" as const,
    persistAcrossSessions: true,
  };

  if (registeredScript) {
    await browser.scripting.updateContentScripts([script]);
  } else {
    await browser.scripting.registerContentScripts([script]);
  }
}

function isHighlightableSite(pattern: string): boolean {
  return isWebsitePattern(pattern) && pattern !== API_SITE_PATTERN;
}
