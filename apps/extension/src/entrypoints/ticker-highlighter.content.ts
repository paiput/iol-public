import { createTickerMentionFinder } from "@iol/tickers";
import { defineContentScript } from "wxt/utils/define-content-script";
import { mountInstrumentModal } from "~/modules/instrument-modal";
import { requestInstrumentCatalog } from "~/modules/market-data";
import { startTickerHighlighting } from "~/modules/ticker-highlighting";

// Registered at runtime only on the sites the user allowed (see the site-access module).
// An empty `matches` keeps WXT from turning it into a permission for every site.
export default defineContentScript({
  registration: "runtime",
  matches: [],
  cssInjectionMode: "ui",

  async main(context) {
    const catalog = await requestInstrumentCatalog();
    if (!catalog.ok) {
      return;
    }

    const instrumentsBySymbol = new Map(catalog.data.map((instrument) => [instrument.symbol, instrument]));
    const instrumentModal = await mountInstrumentModal(context);

    startTickerHighlighting(context, createTickerMentionFinder(catalog.data), (symbol) => {
      const instrument = instrumentsBySymbol.get(symbol);
      if (instrument) {
        instrumentModal.open(instrument);
      }
    });
  },
});
