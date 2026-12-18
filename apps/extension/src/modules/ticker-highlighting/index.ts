import type { TickerMentionFinder } from "@iol/tickers";
import type { ContentScriptContext } from "wxt/utils/content-script-context";
import { highlightMentions } from "./services/highlight-mentions";
import { listenForMentionActivation } from "./services/mention-activation";
import { observeAddedContent } from "./services/observe-added-content";
import { injectPageStyles } from "./services/page-styles";

export function startTickerHighlighting(
  context: ContentScriptContext,
  findMentions: TickerMentionFinder,
  onMentionActivated: (symbol: string) => void,
): void {
  injectPageStyles(document);
  highlightMentions(document.body, findMentions);
  listenForMentionActivation(context, onMentionActivated);
  observeAddedContent(context, (nodes) => {
    for (const node of nodes) {
      highlightMentions(node, findMentions);
    }
  });
}
