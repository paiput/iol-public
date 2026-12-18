import type { ServerResponse } from 'node:http';
import { z } from 'zod';
import { historyMarket, historyWindow, type PriceHistory, type HistoryQuery } from '../../shared/price-history.js';
import type { Portfolio } from './model.js';

export type HistoryReader = (query: HistoryQuery) => Promise<PriceHistory>;

export async function servePriceHistory(res: ServerResponse, url: URL, method: string | undefined,
  authenticated: boolean, portfolio: Portfolio | undefined, mcp?: HistoryReader, rest?: HistoryReader) {
  const send = (code: number, body: PriceHistory | { error: string }) => {
    res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'}).end(JSON.stringify(body));
  };
  if (method !== 'GET') return send(405,{error:'Usá GET para consultar el historial.'});
  if (!authenticated) return send(401,{error:'Iniciá sesión para ver tus posiciones.'});
  const symbol = url.searchParams.get('symbol')?.trim().toUpperCase();
  const period = url.searchParams.get('days') ?? '90';
  if (!symbol || !/^[A-Z0-9][A-Z0-9._/-]{0,39}$/.test(symbol) || !['30','90','365'].includes(period)) {
    return send(400,{error:'Elegí una posición y un período de 30, 90 o 365 días.'});
  }
  const positions = portfolio?.positions.filter(position => position.symbol.toUpperCase() === symbol) ?? [];
  if (!positions.length) return send(404,{error:'Esta posición no figura en tu cartera.'});
  const position = positions[0];
  if (!position || positions.some(item => item.key !== position.key)) {
    return send(409,{error:'Hay más de un instrumento con ese símbolo en tu cartera.'});
  }
  let exchange: string | undefined;
  try { exchange = z.array(z.string()).parse(JSON.parse(position.key))[0]; } catch { /* Older snapshots can lack a market identifier. */ }
  const market = exchange ? historyMarket(exchange) : '';
  if (!market) return send(422,{error:'IOL todavía no informó el mercado de esta posición.'});
  if (!mcp && !rest) return send(409,{error:'Reconectá IOL para consultar las cotizaciones.'});
  const days = Number(period);
  const query = { symbol, currency:position.currency, market, days, ...historyWindow(days) };
  for (const read of [mcp,rest]) {
    if (!read) continue;
    try { return send(200,await read(query)); } catch { /* An independently authorized source can still serve the same closing prices. */ }
  }
  return send(503,{error:'IOL no pudo devolver el historial de esta posición. Volvé a intentar.'});
}
