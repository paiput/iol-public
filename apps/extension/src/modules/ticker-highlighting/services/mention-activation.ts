import type { ContentScriptContext } from "wxt/utils/content-script-context";
import { MENTION_CLASS_NAME, MENTION_SYMBOL_ATTRIBUTE } from "../constants";

const ACTIVATION_KEYS = new Set(["Enter", " "]);

// Listeners run in the capture phase so a highlight inside a link opens the modal instead of
// navigating away.
export function listenForMentionActivation(
  context: ContentScriptContext,
  onActivate: (symbol: string) => void,
): void {
  const activateFromEvent = (event: Event): void => {
    const symbol = findMentionSymbol(event.target);
    if (!symbol) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    onActivate(symbol);
  };

  context.addEventListener(document, "click", activateFromEvent, { capture: true });
  context.addEventListener(
    document,
    "keydown",
    (event) => {
      if (ACTIVATION_KEYS.has(event.key)) {
        activateFromEvent(event);
      }
    },
    { capture: true },
  );
}

function findMentionSymbol(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) {
    return null;
  }
  return target.closest(`.${MENTION_CLASS_NAME}`)?.getAttribute(MENTION_SYMBOL_ATTRIBUTE) ?? null;
}
