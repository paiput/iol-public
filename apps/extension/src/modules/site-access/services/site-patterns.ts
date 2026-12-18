const WEBSITE_PROTOCOLS = new Set(["http:", "https:"]);

export function toSitePattern(url: string | undefined): string | null {
  if (!url) {
    return null;
  }

  try {
    const { protocol, hostname } = new URL(url);
    return WEBSITE_PROTOCOLS.has(protocol) ? `${protocol}//${hostname}/*` : null;
  } catch {
    return null;
  }
}

export function isWebsitePattern(pattern: string): boolean {
  return pattern.startsWith("https://") || pattern.startsWith("http://");
}
