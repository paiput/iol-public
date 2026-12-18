import { browser } from "wxt/browser";
import { toSitePattern } from "./site-patterns";
import { injectTickerHighlighter, syncTickerHighlighterRegistration } from "./ticker-highlighter-registration";

// The extension installs without access to any website. Each site is enabled by the user, either
// by accepting the browser's site access request or by clicking the toolbar icon.
export function startSiteAccessManagement(): void {
  void syncTickerHighlighterRegistration();

  browser.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.status === "complete") {
      requestSiteAccess(tabId);
    }
  });

  browser.action.onClicked.addListener((tab) => {
    const sitePattern = toSitePattern(tab.url);
    if (!sitePattern) {
      return;
    }

    // Must run synchronously in the click handler: the browser only shows the permission
    // prompt in response to a user gesture.
    void browser.permissions.request({ origins: [sitePattern] }).then((isGranted) => {
      if (isGranted) {
        void injectTickerHighlighter([sitePattern]);
      }
    });
  });

  browser.permissions.onAdded.addListener(({ origins = [] }) => {
    void syncTickerHighlighterRegistration().then(() => injectTickerHighlighter(origins));
  });

  browser.permissions.onRemoved.addListener(() => {
    void syncTickerHighlighterRegistration();
  });
}

function requestSiteAccess(tabId: number): void {
  browser.permissions.addHostAccessRequest({ tabId }).catch(() => {
    // Rejected on pages the extension can never access, such as browser settings or the Web Store.
  });
}
