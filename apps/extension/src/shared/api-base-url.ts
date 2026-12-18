const DEVELOPMENT_API_BASE_URL = "http://localhost:3000";

export function resolveApiBaseUrl(configuredUrl: string | undefined): string {
  return (configuredUrl || DEVELOPMENT_API_BASE_URL).replace(/\/+$/, "");
}
