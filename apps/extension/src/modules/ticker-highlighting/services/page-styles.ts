import { browser } from "wxt/browser";
import { MENTION_CLASS_NAME } from "../constants";

const PAGE_STYLES_ELEMENT_ID = "iol-insights-page-styles";
const BRAND_FONT_FAMILY = "IOL Barlow";
const BRAND_FONT_FILES = [
  { weight: 400, path: "/fonts/barlow-400.woff2" },
  { weight: 500, path: "/fonts/barlow-500.woff2" },
  { weight: 600, path: "/fonts/barlow-600.woff2" },
] as const;

// Fonts declared inside a shadow root are ignored by Chrome, so the modal's font faces and the
// highlight styles (which live in the page itself) are injected into the document head.
export function injectPageStyles(document: Document): void {
  if (document.getElementById(PAGE_STYLES_ELEMENT_ID)) {
    return;
  }

  const styleElement = document.createElement("style");
  styleElement.id = PAGE_STYLES_ELEMENT_ID;
  styleElement.textContent = [...BRAND_FONT_FILES.map(buildFontFace), MENTION_STYLES].join("\n");
  document.head.append(styleElement);
}

function buildFontFace({ weight, path }: (typeof BRAND_FONT_FILES)[number]): string {
  return `@font-face {
  font-family: "${BRAND_FONT_FAMILY}";
  font-style: normal;
  font-weight: ${weight};
  font-display: swap;
  src: url("${browser.runtime.getURL(path)}") format("woff2");
}`;
}

const MENTION_STYLES = `
.${MENTION_CLASS_NAME} {
  cursor: pointer;
  color: inherit;
  background-color: rgba(93, 81, 252, 0.1);
  border-radius: 3px;
  text-decoration: underline 2px #5d51fc;
  text-underline-offset: 3px;
  transition: background-color 200ms cubic-bezier(0, 0, 0.2, 1);
}
.${MENTION_CLASS_NAME}:hover {
  background-color: rgba(93, 81, 252, 0.22);
}
.${MENTION_CLASS_NAME}:focus-visible {
  outline: 2px solid #2309d6;
  outline-offset: 2px;
}
@media (prefers-reduced-motion: reduce) {
  .${MENTION_CLASS_NAME} {
    transition: none;
  }
}`;
