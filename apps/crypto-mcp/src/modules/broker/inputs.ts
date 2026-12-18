import { z } from "zod";

export const symbol = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,39}$/);
export const market = z.enum(["BCBA", "NYSE", "NASDAQ"]);
export const currency = z.enum(["ARS", "USD"]);
export const watchlistId = z.string().regex(/^\d{1,20}$/);
export const identifier = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
export const instrument = { symbol, market };
export const watchlistName = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[\p{L}\p{N} ._-]+$/u);
