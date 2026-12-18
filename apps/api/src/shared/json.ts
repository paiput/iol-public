export class UnexpectedResponseError extends Error {
  override name = "UnexpectedResponseError";
}

export type JsonRecord = Record<string, unknown>;

export function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function expectRecord(value: unknown, context: string): JsonRecord {
  if (!isRecord(value)) {
    throw new UnexpectedResponseError(`${context}: expected an object`);
  }
  return value;
}

export function expectArray(value: unknown, context: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new UnexpectedResponseError(`${context}: expected an array`);
  }
  return value;
}

export function readString(record: JsonRecord, key: string, context: string): string {
  const value = record[key];
  if (typeof value !== "string") {
    throw new UnexpectedResponseError(`${context}: expected "${key}" to be a string`);
  }
  return value;
}

export function readNumber(record: JsonRecord, key: string, context: string): number {
  const value = record[key];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new UnexpectedResponseError(`${context}: expected "${key}" to be a number`);
  }
  return value;
}
