import type { TickerMention, TickerMentionFinder } from "@iol/tickers";
import { MENTION_CLASS_NAME, MENTION_SYMBOL_ATTRIBUTE } from "../constants";

const SKIPPED_ANCESTORS_SELECTOR = [
  "script",
  "style",
  "noscript",
  "template",
  "textarea",
  "input",
  "select",
  "option",
  "code",
  "pre",
  "svg",
  "canvas",
  '[contenteditable]:not([contenteditable="false"])',
  "[data-iol-ignore]",
  `.${MENTION_CLASS_NAME}`,
].join(", ");

// Every symbol and alias contains a capital letter, so other text nodes can be skipped cheaply.
const POSSIBLE_MENTION_PATTERN = /[A-Z]/;

export function highlightMentions(root: Node, findMentions: TickerMentionFinder): void {
  for (const textNode of collectCandidateTextNodes(root)) {
    const mentions = findMentions(textNode.data);
    if (mentions.length > 0) {
      textNode.replaceWith(buildHighlightedFragment(textNode, mentions));
    }
  }
}

function collectCandidateTextNodes(root: Node): Text[] {
  if (root instanceof Text) {
    return isCandidateTextNode(root) ? [root] : [];
  }

  const walker = root.ownerDocument?.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  for (let node = walker?.nextNode(); node; node = walker?.nextNode()) {
    if (node instanceof Text && isCandidateTextNode(node)) {
      textNodes.push(node);
    }
  }
  return textNodes;
}

function isCandidateTextNode(textNode: Text): boolean {
  const parent = textNode.parentElement;
  return (
    parent !== null &&
    POSSIBLE_MENTION_PATTERN.test(textNode.data) &&
    parent.closest(SKIPPED_ANCESTORS_SELECTOR) === null
  );
}

function buildHighlightedFragment(textNode: Text, mentions: readonly TickerMention[]): DocumentFragment {
  const document = textNode.ownerDocument;
  const text = textNode.data;
  const fragment = document.createDocumentFragment();
  let cursor = 0;

  for (const mention of mentions) {
    if (mention.start > cursor) {
      fragment.append(text.slice(cursor, mention.start));
    }
    fragment.append(createMentionElement(document, mention));
    cursor = mention.end;
  }
  if (cursor < text.length) {
    fragment.append(text.slice(cursor));
  }

  return fragment;
}

function createMentionElement(document: Document, mention: TickerMention): HTMLElement {
  const element = document.createElement("span");
  element.className = MENTION_CLASS_NAME;
  element.setAttribute(MENTION_SYMBOL_ATTRIBUTE, mention.symbol);
  element.setAttribute("role", "button");
  element.setAttribute("aria-haspopup", "dialog");
  element.tabIndex = 0;
  element.title = `Ver cotización de ${mention.symbol} en IOL`;
  element.textContent = mention.text;
  return element;
}
