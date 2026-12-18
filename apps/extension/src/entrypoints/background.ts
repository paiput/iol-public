import { browser } from "wxt/browser";
import { defineBackground } from "wxt/utils/define-background";
import { handleExtensionRequest } from "~/modules/market-data";
import { startSiteAccessManagement } from "~/modules/site-access";
import { isExtensionRequest } from "~/shared/messaging";

export default defineBackground(() => {
  startSiteAccessManagement();

  browser.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    if (!isExtensionRequest(message)) {
      return false;
    }

    void handleExtensionRequest(message).then(sendResponse);
    // Keeps the message channel open until the asynchronous response is sent.
    return true;
  });
});
