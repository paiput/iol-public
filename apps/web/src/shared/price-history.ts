import { z } from 'zod';

export type HistoryQuery = { symbol: string; market: string; currency: string; days: number; from: string; to: string };
export type PriceHistory = { source: 'IOL'; currency: string; points: { date: string; close: number }[] };
const object = z.record(z.string(),z.unknown());
const marketNames: Record<string,string> = { BYMA:'BCBA', BCBA:'BCBA', NYSE:'NYSE', NASDAQ:'NASDAQ' };
export function historyMarket(exchange: string) { return marketNames[exchange.toUpperCase()] ?? exchange.toUpperCase(); }
export function historyWindow(days: number) {
  const today = new Date();
  const first = new Date(today);
  first.setUTCDate(today.getUTCDate() - days + 1);
  return { from:first.toISOString().slice(0,10), to:today.toISOString().slice(0,10) };
}

export function readPriceHistory(payload: unknown, query: HistoryQuery): PriceHistory {
  const wrapped = object.safeParse(payload);
  const value = wrapped.success ? wrapped.data.data ?? wrapped.data : payload;
  const result = object.safeParse(value);
  const fields = result.success ? result.data : {};
  const symbol = fields.symbol ?? fields.ticker;
  if (typeof symbol === 'string' && symbol.toUpperCase() !== query.symbol) throw new Error('Unexpected history symbol');
  if (typeof fields.market === 'string' && historyMarket(fields.market) !== query.market) throw new Error('Unexpected history market');
  const series: unknown = Array.isArray(value) ? value : fields.bars ?? fields.candles ?? fields.history ?? fields.prices ?? fields.points ?? fields.cotizaciones;
  if (!Array.isArray(series)) throw new Error('Missing price series');
  const closes = new Map<string,number>();
  for (const item of series) {
    const row = object.parse(item);
    const rawDate = row.datetime ?? row.date ?? row.fechaHora ?? row.fecha ?? row.timestamp;
    const date = typeof rawDate === 'string' ? rawDate.slice(0,10) : typeof rawDate === 'number' ? new Date(rawDate * 1000).toISOString().slice(0,10) : '';
    const rawClose = row.close ?? row.cierre;
    const close = typeof rawClose === 'number' ? rawClose : typeof rawClose === 'string' && /^\d+(\.\d+)?$/.test(rawClose) ? Number(rawClose) : NaN;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(close) || close < 0) throw new Error('Invalid daily bar');
    if (date >= query.from && date <= query.to) closes.set(date,close);
  }
  return { source:'IOL', currency:typeof fields.currency === 'string' ? fields.currency : query.currency,
    points:Array.from(closes).sort(([a],[b]) => a.localeCompare(b)).map(([date,close]) => ({ date,close })) };
}

export function historyArguments(schema: { properties?: Record<string,unknown>; required?: string[] }, query: HistoryQuery) {
  const args: Record<string,string | number> = {};
  const properties = schema.properties ?? {};
  let hasSymbol = false;
  for (const [name,description] of Object.entries(properties)) {
    const spec = object.safeParse(description);
    const field = spec.success ? spec.data : {};
    const values = Array.isArray(field.enum) ? field.enum : undefined;
    const key = name.toLowerCase().replace(/_/g,'');
    let value: string | number | undefined;
    if (['symbol','ticker','simbolo'].includes(key)) { value = query.symbol; hasSymbol = true; }
    if (['market','exchange','mercado'].includes(key)) value = query.market;
    if (['country','pais'].includes(key)) {
      const options = query.market === 'BCBA' ? ['ARG','AR','Argentina'] : ['USA','US','EEUU','Estados_Unidos'];
      value = options.find(option => values?.includes(option)) ?? options[0];
    }
    if (['days','lookbackdays'].includes(key)) value = query.days;
    if (['interval','resolution','frequency'].includes(key) && values) value = ['1d','D','day','daily'].find(option => values.includes(option));
    const isStart = ['from','datefrom','fromdate','start','startdate','fechadesde','startdatetime','fromdatetime'].includes(key);
    const isEnd = ['to','dateto','todate','end','enddate','fechahasta','enddatetime','todatetime'].includes(key);
    if (isStart || isEnd) {
      value = isStart ? query.from : query.to;
      if (field.format === 'date-time') value += isStart ? 'T00:00:00Z' : 'T23:59:59Z';
      else if (/hh:mm:ss/i.test(String(field.description ?? '')+' '+String(field.pattern ?? ''))) value += isStart ? ' 00:00:00' : ' 23:59:59';
    }
    if (value !== undefined && (!values || values.includes(value))) args[name] = value;
    else if (schema.required?.includes(name) && field.default === undefined) throw new Error('Unsupported history argument');
  }
  if (!hasSymbol) throw new Error('Missing symbol argument');
  return args;
}
