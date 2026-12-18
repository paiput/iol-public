import { Decimal } from 'decimal.js';
import { randomUUID } from 'node:crypto';
import { allocateByAmount, formatQuantity } from './allocation.js';
import { amount, parseMoneyInput, positionUnitValue, requireInput, type Folder, type Investment, type Position, type Portfolio } from './model.js';
import type { Store } from './store.js';

function remainingQuantity(position: Position, lots: Investment[]) {
  const allocated = lots.filter(item => item.positionKey === position.key ||
    (!item.positionKey && item.symbol === position.symbol && item.currency === position.currency &&
      (item.country ?? 'AR') === (position.country ?? 'AR')))
    .reduce((sum,item) => sum.plus(item.quantity),new Decimal(0));
  return Decimal.max(0,new Decimal(position.quantity).minus(allocated));
}

function quantityForAmount(form: URLSearchParams, remaining: Decimal, price: string | null) {
  requireInput(price && new Decimal(price).gt(0), 'Falta la cotización. Compartí por unidades.');
  const quote = form.get('quotedUnitValue');
  requireInput(quote === null || quote === price, 'Cambió la cotización. Revisá el monto antes de compartir.');
  const requested = parseMoneyInput(form.get('amount') ?? '', 'Revisá el monto. Podés escribir, por ejemplo, 1.200,50.');
  const allocation = allocateByAmount(requested, remaining, price);
  requireInput(allocation.units, allocation.error ?? 'Revisá el monto.');
  return allocation.units.toFixed();
}

export function positionsWithRemainingUnits(positions: Position[], folders: Folder[], viewer: string) {
  const lots = folders.flatMap(group => group.investments).filter(lot => lot.holder === viewer);
  return positions.map(position => ({ ...position, remaining:remainingQuantity(position,lots).toFixed() }));
}

// MCP identifies the whole order. REST also identifies individual execution tickets.
function samePurchase(left: string, right: string) {
  if (left === right) return true;
  const wholeOrder = /^\["(\d+)",""\]$/;
  const order = wholeOrder.exec(left)?.[1] ?? wholeOrder.exec(right)?.[1];
  if (!order) return false;
  const prefix = '["'+order+'",';
  return left.startsWith(prefix) && right.startsWith(prefix);
}

export function unlinkedPurchases(portfolio: Portfolio, folders: Folder[], viewer: string) {
  const linked = folders.flatMap(folder => folder.investments).filter(item => item.holder === viewer && item.operation);
  return portfolio.purchases.filter(trade => !linked.some(item => item.operation && samePurchase(item.operation,trade.id)));
}

export async function linkPurchase(store: Store, folder: Folder, viewer: string, form: URLSearchParams) {
  const lot = folder.investments.find(item => item.id === form.get('lot') && item.holder === viewer && item.kind === 'shared' && !item.operation);
  const portfolio = await store.portfolio(viewer);
  const trade = portfolio?.purchases.find(item => item.id === form.get('operation'));
  requireInput(lot && trade && portfolio && trade.symbol === lot.symbol && trade.currency === lot.currency && new Decimal(lot.quantity).eq(trade.quantity),
    'Elegí una compra de tu cuenta con el mismo activo, moneda y cantidad.');
  requireInput(unlinkedPurchases(portfolio,await store.folders(),viewer).includes(trade), 'Esta compra ya está vinculada.');
  if (trade.currency === folder.currency) requireInput(Decimal.sum(...Object.values(lot.contributions)).eq(trade.amount), 'El importe de la compra no coincide con los aportes.');
  lot.operation = trade.id;
  const position = portfolio.positions.find(item => item.symbol === lot.symbol && item.currency === lot.currency && (item.country ?? 'AR') === (trade.country ?? 'AR'));
  if (position) {
    lot.positionKey = position.key;
    lot.country = position.country;
    lot.price = positionUnitValue(position);
    lot.asOf = portfolio.asOf;
  }
  await store.save(folder);
}

export async function recordInvestment(store: Store, folder: Folder, viewer: string, form: URLSearchParams) {
  const field = (name: string) => form.get(name)?.trim() ?? '';
  const own = field('kind') === 'own';
  const holder = own ? viewer : field('holder');
  requireInput(folder.members.some(member => member.id === holder), 'Elegí la cuenta de un integrante.');
  const portfolio = holder === viewer ? await store.portfolio(viewer) : undefined;
  const operation = field('operation') ? portfolio?.purchases.find(row => row.id === field('operation')) : undefined;
  requireInput(!field('operation') || (!own && operation), 'La compra elegida no está en tu cuenta.');
  const symbol = operation?.symbol ?? field('symbol').toUpperCase();
  const matches = portfolio?.positions.filter(row => row.symbol === symbol &&
    row.currency === (operation?.currency ?? field('currency')) && (!operation || (row.country ?? 'AR') === (operation.country ?? 'AR')));
  const position = own ? portfolio?.positions.find(row => row.key === field('position'))
    : matches?.length === 1 ? matches[0] : undefined;
  requireInput(!own || position, 'Elegí una posición de tu cuenta IOL.');
  const ticker = position?.symbol ?? symbol;
  requireInput(ticker && ticker.length <= 40, 'Ingresá el símbolo de la inversión.');
  const currency = position?.currency ?? operation?.currency ?? field('currency');
  requireInput(currency && currency.length <= 16, 'Elegí la moneda de cotización.');
  const lots = (await store.folders()).flatMap(group => group.investments).filter(item => item.holder === holder);
  requireInput(!operation || !lots.some(item => item.operation && samePurchase(item.operation,operation.id)), 'Esa operación ya está vinculada a una carpeta.');
  const mode = form.get('allocationMode') ?? 'units';
  requireInput(mode === 'units' || (own && mode === 'amount'), 'Elegí si querés compartir por monto o por unidades.');
  const price = position ? positionUnitValue(position) : field('price') ? amount(field('price'), 8) : null;
  const remaining = position && remainingQuantity(position,lots);
  const quantity = mode === 'amount' && remaining
    ? quantityForAmount(form, remaining, price)
    : operation?.quantity ?? amount(field('quantity'), 8);
  if (remaining) {
    requireInput(remaining.gte(quantity), 'La cantidad supera el máximo disponible de ' + formatQuantity(remaining.toFixed()) +
      (remaining.eq(1) ? ' unidad.' : ' unidades.'));
  }
  const contributions: Record<string, string> = {};
  if (own) contributions[viewer] = '1';
  else {
    for (const member of folder.members) {
      const input = field('share-' + member.id);
      if (!input) continue;
      const contribution = parseMoneyInput(input,'Revisá los aportes. Usá hasta dos decimales.');
      if (contribution.gt(0)) contributions[member.id] = contribution.toFixed();
    }
    requireInput(Object.keys(contributions).length >= 2, 'Ingresá los aportes de al menos dos integrantes.');
    if (operation?.currency === folder.currency) {
      requireInput(Decimal.sum(...Object.values(contributions)).eq(operation.amount), 'Los aportes deben sumar el importe ejecutado de la compra.');
    }
  }
  const investment: Investment = { id: randomUUID(), kind: own ? 'own' : 'shared', holder, symbol: ticker,
    quantity, price, currency, contributions, asOf: position && portfolio ? portfolio.asOf : new Date().toISOString(),
    positionKey: position?.key, country:position?.country ?? operation?.country, operation: operation?.id };
  folder.investments.push(investment);
  await store.save(folder);
}
