import { isRecord } from "./guards";

export type ExtensionRequest =
  | { readonly type: "get-instrument-catalog" }
  | { readonly type: "get-instrument-news"; readonly symbol: string; readonly cachedSummaryOnly: boolean }
  | { readonly type: "get-market-snapshot"; readonly symbol: string };

export type ExtensionFailureReason = "not_found" | "unavailable";

export type ExtensionResult<Data> =
  | { readonly ok: true; readonly data: Data }
  | { readonly ok: false; readonly reason: ExtensionFailureReason };

export function isExtensionRequest(value: unknown): value is ExtensionRequest {
  if (!isRecord(value)) {
    return false;
  }
  return (
    value.type === "get-instrument-catalog" ||
    (value.type === "get-market-snapshot" && typeof value.symbol === "string") ||
    (value.type === "get-instrument-news" && typeof value.symbol === "string" && typeof value.cachedSummaryOnly === "boolean")
  );
}

export function parseExtensionResult<Data>(
  value: unknown,
  isData: (data: unknown) => data is Data,
): ExtensionResult<Data> {
  if (isRecord(value) && value.ok === true && isData(value.data)) {
    return { ok: true, data: value.data };
  }
  if (isRecord(value) && value.ok === false && value.reason === "not_found") {
    return { ok: false, reason: "not_found" };
  }
  return { ok: false, reason: "unavailable" };
}
