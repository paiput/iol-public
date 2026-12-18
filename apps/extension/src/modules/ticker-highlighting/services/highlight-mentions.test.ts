// @vitest-environment happy-dom
import type { TickerMention } from "@iol/tickers";
import { beforeEach, describe, expect, it } from "vitest";
import { highlightMentions } from "./highlight-mentions";

function findGgal(text: string): TickerMention[] {
  const start = text.indexOf("GGAL");
  return start === -1 ? [] : [{ symbol: "GGAL", text: "GGAL", start, end: start + 4 }];
}

function highlightedSymbols(): Array<string | null> {
  return [...document.querySelectorAll(".iol-ticker-mention")].map((element) =>
    element.getAttribute("data-iol-symbol"),
  );
}

describe("highlightMentions", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("wraps mentions while keeping the surrounding text intact", () => {
    document.body.innerHTML = "<p>Hoy GGAL subió fuerte.</p>";

    highlightMentions(document.body, findGgal);

    expect(document.body.textContent).toBe("Hoy GGAL subió fuerte.");
    expect(highlightedSymbols()).toEqual(["GGAL"]);
    expect(document.querySelector("p")?.innerHTML).toBe(
      'Hoy <span class="iol-ticker-mention" data-iol-symbol="GGAL" role="button" aria-haspopup="dialog" tabindex="0" title="Ver cotización de GGAL en IOL">GGAL</span> subió fuerte.',
    );
  });

  it("leaves editable fields, code and existing highlights untouched", () => {
    document.body.innerHTML = [
      "<textarea>GGAL</textarea>",
      '<div contenteditable="true">GGAL</div>',
      "<code>GGAL</code>",
      '<span class="iol-ticker-mention" data-iol-symbol="GGAL">GGAL</span>',
    ].join("");

    highlightMentions(document.body, findGgal);

    expect(highlightedSymbols()).toEqual(["GGAL"]);
  });

  it("can process a single text node added after the first pass", () => {
    const paragraph = document.createElement("p");
    paragraph.append("Nueva nota sobre GGAL");
    document.body.append(paragraph);

    const [textNode] = paragraph.childNodes;
    if (!textNode) throw new Error("Missing text node");
    highlightMentions(textNode, findGgal);

    expect(highlightedSymbols()).toEqual(["GGAL"]);
  });
});
