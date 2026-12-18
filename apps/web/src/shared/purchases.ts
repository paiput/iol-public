import { Decimal } from 'decimal.js';
import { z } from 'zod';

const text = z.string().trim().min(1);
const currency = z.enum(['ARS','USD']);
const decimal = z.union([z.number(),z.string().regex(/^-?\d+(?:\.\d+)?$/)]).transform(value => new Decimal(value));
export const purchaseSchema = z.object({
  id:text, symbol:text, quantity:text, amount:text, currency,
  country:z.enum(['AR','US']), date:z.string().optional(),
});
export type Purchase = z.infer<typeof purchaseSchema>;
export const historySchema = z.object({ purchases:z.array(purchaseSchema), incomplete:z.boolean() });

const completed = (value: string) => ['terminada','terminado','ejecutada','ejecutado','completed','filled'].includes(value.toLowerCase());
const activity = z.object({
  transaction_id:z.int().positive(), symbol:text, quantity:decimal.nullish(), amount:decimal.nullish(),
  currency, market:z.string().optional(), order_date:z.string().optional(),
});
const execution = z.object({
  number:z.int(), symbol:text, currency, current_status:text,
  operation_amount:decimal.nullish(), amount:decimal.nullish(),
  executions:z.array(z.object({quantity:decimal.refine(value => value.gt(0))})).min(1),
});
const kind = z.object({type:text,status:text});
const purchases = new Set(['compra','purchase','buy','suscripcion','suscripcion fci','s fci','subscription']);

async function readPurchase(row: z.infer<typeof activity>, readOrder: (id: number) => Promise<unknown>): Promise<Purchase> {
  let quantity = row.quantity;
  let amount = row.amount;
  // Amount-based subscriptions report zero units in the activity feed, even after settlement.
  if (!quantity?.gt(0) || !amount?.gt(0)) {
    const order = execution.parse(await readOrder(row.transaction_id));
    if (order.number !== row.transaction_id || order.symbol !== row.symbol ||
        order.currency !== row.currency || !completed(order.current_status)) throw new Error('Unconfirmed execution');
    quantity = order.executions.reduce((sum,item) => sum.plus(item.quantity),new Decimal(0));
    amount = order.operation_amount ?? order.amount ?? amount;
  }
  if (!amount?.gt(0)) throw new Error('Missing executed amount');
  return {
    id:JSON.stringify([String(row.transaction_id),'']), symbol:row.symbol, currency:row.currency,
    quantity:quantity.toFixed(), amount:amount.toDecimalPlaces(2).toFixed(),
    country:['NYSE','NASDAQ','AMEX'].includes(row.market?.toUpperCase() ?? '') ? 'US' : 'AR',
    date:row.order_date?.slice(0,10),
  };
}

export async function readPurchases(payload: unknown, readOrder: (id: number) => Promise<unknown>) {
  const {operations} = z.object({operations:z.array(z.unknown())}).parse(payload);
  const orders = new Map<number,z.infer<typeof activity>>();
  let incomplete = false;
  for (const item of operations) {
    const category = kind.safeParse(item);
    if (!category.success) { incomplete = true; continue; }
    const type = category.data.type.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
    if (!completed(category.data.status) || !purchases.has(type)) continue;
    const parsed = activity.safeParse(item);
    if (!parsed.success) { incomplete = true; continue; }
    orders.set(parsed.data.transaction_id,parsed.data);
  }
  const rows = Array.from(orders.values());
  const result: Purchase[] = [];
  for (let index = 0; index < rows.length; index += 4) {
    const batch = await Promise.allSettled(rows.slice(index,index+4).map(row => readPurchase(row,readOrder)));
    for (const entry of batch) {
      if (entry.status === 'fulfilled') result.push(entry.value);
      else incomplete = true;
    }
  }
  return { purchases:result, incomplete };
}
