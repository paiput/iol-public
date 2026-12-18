import type { ContentScriptContext } from "wxt/utils/content-script-context";
import { MENTION_CLASS_NAME } from "../constants";

const RESCAN_DELAY_MILLISECONDS = 400;

export function observeAddedContent(
  context: ContentScriptContext,
  onContentAdded: (nodes: readonly Node[]) => void,
): void {
  let pendingNodes: Node[] = [];
  let isRescanScheduled = false;

  const flushPendingNodes = (): void => {
    const connectedNodes = pendingNodes.filter((node) => node.isConnected);
    pendingNodes = [];
    isRescanScheduled = false;
    onContentAdded(connectedNodes);
  };

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      pendingNodes.push(...[...mutation.addedNodes].filter((node) => !isOwnHighlight(node)));
    }
    if (pendingNodes.length > 0 && !isRescanScheduled) {
      isRescanScheduled = true;
      context.setTimeout(flushPendingNodes, RESCAN_DELAY_MILLISECONDS);
    }
  });

  observer.observe(document.body, { childList: true, subtree: true });
  context.onInvalidated(() => observer.disconnect());
}

function isOwnHighlight(node: Node): boolean {
  return node instanceof Element && node.classList.contains(MENTION_CLASS_NAME);
}
