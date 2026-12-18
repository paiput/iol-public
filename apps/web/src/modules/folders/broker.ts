import { z } from 'zod';
import { Decimal } from 'decimal.js';
import type { Portfolio, Position } from './model.js';
import { accountSummarySchema, balancesSchema, restBalancesSchema, type AccountSummary } from './account-summary.js';
import { readPriceHistory, type HistoryQuery } from '../../shared/price-history.js';
import { historySchema } from '../../shared/purchases.js';

type Market = 'AR' | 'US';
type MarketSnapshot = {
  country: Market;
  summary: AccountSummary;
  positions: Position[];
  incomplete: boolean;
};
const holdings = { positions:z.array(z.unknown()), positions_count:z.number().int().nonnegative().optional() };
const mcpPortfolio = accountSummarySchema.extend(holdings);
const restPortfolio = z.object({
  account: z.enum(['AR','US']), currency: accountSummarySchema.shape.currency, total_market_value: z.number(),
  ...holdings,
});
const operations = z.array(z.object({ order_id: z.string(), ticket_id: z.string(), symbol: z.string(),
  execution_date:z.string().optional(), status:z.string().optional(),
  currency: z.enum(['ARS','USD']), executed: z.object({ qty: z.number(), amount: z.number() }) }));

const classicPortfolio = z.object({
  pais: z.literal('Argentina'),
  activos: z.array(z.object({
    cantidad: z.number(), valorizado: z.number().nullable(), titulo: z.object({
      simbolo: z.string(), descripcion: z.string().optional(), moneda: z.string(), mercado: z.string(), tipo: z.string(),
    }),
  })),
});

export class PortfolioFormatError extends Error {}
export class ImportAccessError extends Error {}

const fields = z.record(z.string(),z.unknown());
function amountString(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value)) return value;
}
function positionKey(exchange: string, type: string, symbol: string, currency: string, country: Market) {
  const key = [exchange,type,symbol,currency];
  if (country === 'US') key.push(country);
  return JSON.stringify(key);
}

function positionPrice(row: Record<string,unknown>, instrument: Record<string,unknown>, valuation: Record<string,unknown>) {
  if (row.valuation_status === 'NotValued') return null;
  if (row.asset) {
    const unitPrice = amountString(row.unit_price);
    if (unitPrice && new Decimal(unitPrice).gt(0)) return unitPrice;
    const lotPrice = amountString(row.lot_price);
    const units = amountString(instrument.units_per_lot);
    if (lotPrice && units && new Decimal(units).gt(0) && new Decimal(lotPrice).gt(0)) {
      return new Decimal(lotPrice).div(units).toFixed();
    }
    return null;
  }
  const price = amountString(row.price ?? row.current_price ?? row.last_price ?? valuation.current_price ?? row.ultimoPrecio);
  return price && new Decimal(price).gt(0) ? price : null;
}

function nativePosition(item: unknown, country: Market, accountCurrency: string): Position {
  const parsed = fields.safeParse(item);
  if (!parsed.success) throw new PortfolioFormatError();
  const row = parsed.data;
  const instrument = fields.safeParse(row.asset ?? row.instrument ?? row.titulo ?? row);
  if (!instrument.success) throw new PortfolioFormatError();
  const title = instrument.data;
  const symbol = title.symbol ?? title.ticker ?? title.simbolo;
  // IOL quotes both unit_price and valuation in the requested portfolio currency.
  const currency = row.asset ? accountCurrency : title.currency ?? title.moneda ?? row.currency;
  const quantity = amountString(row.quantity ?? row.cantidad);
  if (typeof symbol !== 'string' || !symbol || typeof currency !== 'string' || !currency || !quantity) throw new PortfolioFormatError();
  const exchange = title.exchange ?? title.market ?? title.mercado ?? row.market;
  const type = title.type ?? title.tipo ?? row.instrument_type;
  const name = title.name ?? title.description ?? title.descripcion;
  const market = fields.safeParse(row.market_value);
  const valuation = market.success ? market.data : {};
  const value = row.valuation_status === 'NotValued' ? undefined
    : amountString(row.value ?? row.valuation ?? row.total_value ?? row.valorizado ?? valuation.total ?? row.market_value);
  const valuationCurrency = row.asset ? accountCurrency : row.valuation_currency ?? valuation.currency ?? currency;
  return {
    key:positionKey(typeof exchange === 'string' ? exchange : '',typeof type === 'string' ? type : '',symbol,currency,country),
    country,symbol,name:typeof name === 'string' ? name : undefined,quantity,currency,value,
    valuation_currency:value !== undefined && typeof valuationCurrency === 'string' ? valuationCurrency : undefined,
    price:positionPrice(row,title,valuation),
    portfolio_weight_percent:amountString(row.portfolio_weight_percent ?? row.weight_pct),
  };
}

function unwrap(payload: unknown) {
  return payload && typeof payload === 'object' && 'data' in payload ? payload.data : payload;
}

function readMarket(payload: unknown, expected?: Market): MarketSnapshot | undefined {
  const account = unwrap(payload);
  const native = mcpPortfolio.safeParse(account);
  if (native.success) {
    const { positions, positions_count, ...summary } = native.data;
    const country = summary.country === 'USA' ? 'US' : 'AR';
    if (expected && expected !== country) return;
    return normalizeMarket(country,summary,positions,positions_count);
  }
  const rest = restPortfolio.safeParse(account);
  if (rest.success) {
    const { account: country, currency, total_market_value, positions, positions_count } = rest.data;
    if (expected && expected !== country) return;
    const summary: AccountSummary = {
      country: country === 'AR' ? 'ARG' : 'USA', currency, portfolio_valuation: total_market_value,
    };
    return normalizeMarket(country,summary,positions,positions_count);
  }
  if (expected === 'US') return;
  const classic = classicPortfolio.safeParse(account);
  if (!classic.success) return;
  const currencies: Record<string, string> = { Peso_Argentino: 'ARS', Dolar_Estadounidense: 'USD', Dolar_Usa: 'USD' };
  const positions = classic.data.activos.filter(row => row.cantidad > 0).map(row => {
    const title = row.titulo;
    const currency = currencies[title.moneda] ?? title.moneda;
    return {
      key: positionKey(title.mercado,title.tipo,title.simbolo,currency,'AR'), country:'AR' as const,
      symbol: title.simbolo, name: title.descripcion, quantity: String(row.cantidad), currency,
      value: row.valorizado?.toString(), valuation_currency: currency,
      price: row.valorizado === null ? null : new Decimal(row.valorizado).div(row.cantidad).toFixed(),
    };
  });
  const currency = accountSummarySchema.shape.currency.safeParse(positions[0]?.currency).data ?? 'ARS';
  const comparable = positions.every(row => row.currency === currency && row.value !== undefined);
  const total = comparable ? positions.reduce((sum,row) => sum.plus(row.value ?? 0), new Decimal(0)).toFixed() : null;
  return { country:'AR', positions, summary:{country:'ARG', currency, portfolio_valuation:total}, incomplete:false };
}

function normalizeMarket(country: Market, summary: AccountSummary, rows: unknown[], count?: number): MarketSnapshot | undefined {
  const positions: Position[] = [];
  let incomplete = count !== undefined && count !== rows.length;
  for (const row of rows) {
    try {
      const position = nativePosition(row,country,summary.currency);
      if (!new Decimal(position.quantity).isZero()) positions.push(position);
    } catch (error) {
      if (!(error instanceof PortfolioFormatError)) throw error;
      incomplete = true;
    }
  }
  if (!positions.length && (incomplete || !new Decimal(summary.portfolio_valuation ?? 0).isZero())) return;
  return {country,summary,positions,incomplete};
}

function combineMarkets(argentina: MarketSnapshot | undefined, unitedStates: MarketSnapshot | undefined,
  balances: AccountSummary['balances'], bothRequested: boolean): Portfolio {
  if (!argentina && !unitedStates) throw new PortfolioFormatError();
  const accountSummary: AccountSummary = argentina?.summary ?? { country:'ARG', currency:'ARS', portfolio_valuation:null };
  const local = accountSummary.balances;
  const foreign = unitedStates?.summary.balances;
  if (balances || local || foreign) {
    accountSummary.balances = {
      arg_ars: balances?.arg_ars ?? local?.arg_ars ?? foreign?.arg_ars,
      arg_usd: balances?.arg_usd ?? local?.arg_usd ?? foreign?.arg_usd,
      eeuu_usd: balances?.eeuu_usd ?? foreign?.eeuu_usd ?? local?.eeuu_usd,
    };
  }
  const unavailableMarkets: Market[] = [];
  if ((bothRequested && !argentina) || argentina?.incomplete) unavailableMarkets.push('AR');
  if ((bothRequested && !unitedStates) || unitedStates?.incomplete) unavailableMarkets.push('US');
  return {
    asOf:new Date().toISOString(), total:accountSummary.portfolio_valuation?.toString() ?? null,
    currency:accountSummary.currency, accountSummary,
    usAccount: unitedStates ? {total:unitedStates.summary.portfolio_valuation?.toString() ?? null,accountSummary:unitedStates.summary} : undefined,
    positions:[...(argentina?.positions ?? []), ...(unitedStates?.positions ?? [])],
    unavailableMarkets: unavailableMarkets.length ? unavailableMarkets : undefined,
    purchases:[], operationsAvailable:false,
  };
}

export function readMcpPortfolio(payload: unknown): Portfolio {
  const snapshot = z.object({markets:fields, balances:z.unknown().optional(), history:z.unknown().optional()}).safeParse(payload);
  if (snapshot.success) {
    const {markets,balances} = snapshot.data;
    const portfolio = combineMarkets(readMarket(markets.AR,'AR'),readMarket(markets.US,'US'),
      balancesSchema.safeParse(unwrap(balances)).data,true);
    const history = historySchema.safeParse(snapshot.data.history);
    if (history.success) {
      portfolio.operationsAvailable = true;
      portfolio.operationsIncomplete = history.data.incomplete;
      portfolio.purchases = history.data.purchases;
    }
    return portfolio;
  }
  const account = readMarket(payload);
  return combineMarkets(account?.country === 'AR' ? account : undefined,account?.country === 'US' ? account : undefined,undefined,false);
}

export async function fetchPortfolio(token: string, request: typeof fetch): Promise<Portfolio> {
  async function read(path: string) {
    const result = await request('https://api.iolinversiones.com/broker/' + path, {
      headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(8000),
    });
    if (result.status === 401) throw new ImportAccessError();
    if (!result.ok) throw new Error('Broker request failed');
    return z.object({ data: z.unknown(), error: z.null() }).parse(await result.json()).data;
  }
  const localDate = new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Argentina/Buenos_Aires'});
  const date = (offset: number) => localDate.format(Date.now() - offset * 86400000);
  const orders = (type: 'purchase'|'subscription') => read('accounts/activities/operations?country=AR&transaction_type=' + type +
    '&state=completed&start_date=' + date(30) + '&end_date=' + date(0)).then(data => operations.parse(data));
  const [argentina, unitedStates, localBalances, foreignBalances, trades, subscriptions] = await Promise.allSettled([
    read('accounts/AR/positions?valuation_currency=ARS'),
    read('accounts/US/positions'),
    read('accounts/AR/balances').then(data => restBalancesSchema.parse(data)),
    read('accounts/US/balances').then(data => restBalancesSchema.parse(data)),
    orders('purchase'), orders('subscription'),
  ]);
  // A failure in just one market must not invalidate an otherwise usable import.
  if (argentina.status === 'rejected' && unitedStates.status === 'rejected' &&
      argentina.reason instanceof ImportAccessError && unitedStates.reason instanceof ImportAccessError) {
    throw argentina.reason;
  }
  const local = localBalances.status === 'fulfilled' ? localBalances.value : undefined;
  const foreign = foreignBalances.status === 'fulfilled' ? foreignBalances.value : undefined;
  const portfolio = combineMarkets(
    argentina.status === 'fulfilled' ? readMarket(argentina.value,'AR') : undefined,
    unitedStates.status === 'fulfilled' ? readMarket(unitedStates.value,'US') : undefined,
    {arg_ars:local?.ars, arg_usd:local?.usd, eeuu_usd:foreign?.usd},true,
  );
  for (const history of [trades,subscriptions]) {
    if (history.status !== 'fulfilled') { portfolio.operationsIncomplete = true; continue; }
    portfolio.operationsAvailable = true;
    for (const row of history.value) {
      if (row.status && row.status.toLowerCase() !== 'completed') continue;
      if (row.executed.qty <= 0 || row.executed.amount <= 0) { portfolio.operationsIncomplete = true; continue; }
      portfolio.purchases.push({
        id: JSON.stringify([row.order_id, row.ticket_id]), symbol: row.symbol, currency: row.currency,
        country:'AR', date:row.execution_date?.slice(0,10),
        quantity: String(row.executed.qty), amount: new Decimal(row.executed.amount).toDecimalPlaces(2).toFixed(),
      });
    }
  }
  return portfolio;
}

export async function fetchPriceHistory(token: string, request: typeof fetch, query: HistoryQuery) {
  if (!['BCBA','NYSE','NASDAQ'].includes(query.market)) throw new Error('Unsupported history market');
  const url = new URL('https://api.iolinversiones.com/broker/market-data/'+encodeURIComponent(query.symbol)+'/bars');
  url.search = new URLSearchParams({ market:query.market, from:query.from+' 00:00:00', to:query.to+' 23:59:59' }).toString();
  const result = await request(url, {
    headers:{ Authorization:'Bearer '+token }, redirect:'error', signal:AbortSignal.timeout(8000),
  });
  if (!result.ok) throw new Error('History request failed');
  return readPriceHistory(await result.json(),query);
}

