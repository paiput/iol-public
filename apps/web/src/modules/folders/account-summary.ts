import { z } from 'zod';

const decimal = z.union([z.number(), z.string().regex(/^-?\d+(?:\.\d+)?$/)]);
const optionalAmount = decimal.nullish();
const settlements = z.object({ t0: optionalAmount, t1: optionalAmount, t2: optionalAmount, t3: optionalAmount });
const balance = z.object({
  totals: settlements.nullish(),
  available: settlements.nullish(),
  committed: settlements.nullish(),
  available_for_withdrawal: optionalAmount,
}).nullish().catch(undefined);

export const balancesSchema = z.object({ arg_ars: balance, arg_usd: balance, eeuu_usd: balance });
export const restBalancesSchema = z.object({ ars: balance, usd: balance });

// Keep an explicit allowlist: the provider can add private fields unrelated to valuation.
export const accountSummarySchema = z.object({
  country: z.enum(['ARG','USA']),
  currency: z.enum(['ARS', 'USD', 'MEP', 'CCL', 'USD_MEP', 'USD_CCL']),
  portfolio_valuation: decimal.nullable(),
  total_valuation: optionalAmount,
  available_balance: optionalAmount,
  pending_operations: optionalAmount,
  accredited_in_balance: optionalAmount,
  exchange_rate: optionalAmount,
  portfolio_gain_amount: optionalAmount,
  portfolio_gain_pct: optionalAmount,
  balances: balancesSchema.nullish().catch(undefined),
});
export type AccountSummary = z.infer<typeof accountSummarySchema>;
