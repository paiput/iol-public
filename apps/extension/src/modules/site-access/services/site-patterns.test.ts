import { describe, expect, it } from "vitest";
import { toSitePattern } from "./site-patterns";

describe("toSitePattern", () => {
  it("covers the whole site the user is visiting", () => {
    expect(toSitePattern("https://www.ambito.com/finanzas/nota-123?utm=x#top")).toBe("https://www.ambito.com/*");
    expect(toSitePattern("http://localhost:4321/demo")).toBe("http://localhost/*");
  });

  it("ignores pages that are not websites", () => {
    expect(toSitePattern("chrome://extensions")).toBeNull();
    expect(toSitePattern("file:///Users/demo/nota.html")).toBeNull();
    expect(toSitePattern("not a url")).toBeNull();
    expect(toSitePattern(undefined)).toBeNull();
  });
});
