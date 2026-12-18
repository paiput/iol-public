import { Decimal } from "decimal.js";
import { z } from "zod";
import { instrument } from "../broker/index.js";

const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const currency = z.enum(["ARS", "USD"]);
const wholeUnits = z
  .string()
  .regex(/^[1-9]\d{0,15}$/)
  .refine((text) => Number.isSafeInteger(Number(text)));
// The order travels as a JSON number, so the price must survive that conversion unchanged.
const exactPrice = z
  .string()
  // Zod runs every check by default, and the digits can only be parsed once the pattern holds.
  .regex(/^(?:0|[1-9]\d{0,14})(?:\.\d{1,8})?$/, { abort: true })
  .refine((text) => {
    const price = new Decimal(text);
    return price.greaterThan(0) && new Decimal(String(Number(text))).equals(price);
  });
// IOL may report costs with more decimals than a price accepts.
const cost = z.string().regex(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,20})?$/);

export const prepareInput = z.strictObject({
  symbol: instrument.symbol,
  market: instrument.market,
  currency,
  quantity: wholeUnits.describe("Cantidad entera de unidades, como texto. Por ejemplo «10»."),
  limitPrice: exactPrice.describe(
    "Precio límite por unidad como texto con punto decimal y hasta 8 decimales. Por ejemplo «1234.5».",
  ),
});
export const preparedPlan = z.object({
  token,
  symbol: instrument.symbol,
  market: instrument.market,
  currency,
  quantity: wholeUnits,
  limitPrice: exactPrice,
  dueDate: z.iso.date(),
  settlementTerm: z.literal("T1"),
  amount: cost,
  commission: cost,
  vat: cost,
  marketFee: cost,
});
export const confirmInput = z.strictObject({ token, confirm: z.literal(true) });
export const confirmResult = z.object({ orderId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/) });

export type PreparedPlan = z.infer<typeof preparedPlan>;
export type PurchasesBackend = {
  prepare(input: z.infer<typeof prepareInput>): Promise<PreparedPlan>;
  confirm(token: string, signal: AbortSignal): Promise<z.infer<typeof confirmResult>>;
};
