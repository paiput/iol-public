import { Decimal } from 'decimal.js';
import { randomUUID } from 'node:crypto';
import { normalizeQuantity } from './allocation.js';
import type { AccountSummary } from './account-summary.js';
import type { Purchase } from '../../shared/purchases.js';

Decimal.set({ precision: 64 });

export type Currency = 'ARS' | 'USD';
export type Person = { id: string; name: string };
export type Position = {
  key: string; symbol: string; name?: string; quantity: string; currency: string; price: string | null;
  country?: 'AR' | 'US';
  value?: string; valuation_currency?: string; portfolio_weight_percent?: string;
};
export type Portfolio = {
  asOf: string;
  total: string | null;
  currency?: string;
  accountSummary?: AccountSummary;
  usAccount?: { total: string | null; accountSummary?: AccountSummary };
  unavailableMarkets?: ('AR' | 'US')[];
  positions: Position[];
  purchases: Purchase[];
  operationsAvailable: boolean;
  operationsIncomplete?: boolean;
};
export type Investment = {
  id: string; kind: 'own' | 'shared'; symbol: string; quantity: string; holder: string;
  contributions: Record<string, string>; positionKey?: string; operation?: string;
  country?: 'AR' | 'US';
  price: string | null; currency: string; asOf: string;
};
export type Folder = {
  id: string; name: string; currency: Currency; goal: string | null; owner: string;
  invitation: string | null; memberInvites?: Record<string,string>; members: Person[]; investments: Investment[];
};

export class InputError extends Error {}
export function requireInput(condition: unknown, message: string): asserts condition {
  if (!condition) throw new InputError(message);
}
export function amount(input: string, precision = 2) {
  const value = normalizeQuantity(input);
  requireInput(value, 'Ingresá un valor mayor que cero. Usá punto para los miles y coma para los decimales.');
  const decimal = new Decimal(value);
  requireInput(decimal.dp() <= precision, 'Revisá la cantidad y los decimales.');
  return decimal.toFixed();
}

export function parseMoneyInput(input: string, invalidMessage: string) {
  const value = input.trim();
  const hasThousands = /^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(value);
  const normalized = (hasThousands ? value.replaceAll('.', '') : value).replace(',', '.');
  requireInput(/^\d{1,13}(?:\.\d{1,2})?$/.test(normalized), invalidMessage);
  return new Decimal(normalized);
}

function savingsGoal(input: string): string | null {
  if (!input.trim()) return null;
  const goal = parseMoneyInput(input, 'Revisá la meta. Podés escribir, por ejemplo, 1.200,50.');
  requireInput(goal.gt(0), 'La meta tiene que ser mayor que cero.');
  return goal.toFixed();
}

export function makeFolder(owner: Person, name: string, currency: string, goal: string): Folder {
  requireInput(name.trim() && name.trim().length <= 80, 'Ingresá un nombre de hasta 80 caracteres.');
  requireInput(currency === 'ARS' || currency === 'USD', 'Elegí una moneda válida.');
  return { id: randomUUID(), owner: owner.id, name: name.trim(), currency, goal: savingsGoal(goal),
    members: [owner], invitation: randomUUID(), investments: [] };
}

// Largest remainders keep the sum of individual amounts equal to the rounded lot value.
export function distribute(total: Decimal, contributions: Record<string, string>) {
  const cents = total.times(100).round();
  const sum = Decimal.sum(...Object.values(contributions));
  const shares = Object.entries(contributions).map(([id, contribution]) => {
    const exact = cents.times(contribution).div(sum);
    return { id, floor: exact.floor(), remainder: exact.mod(1) };
  }).sort((a, b) => b.remainder.cmp(a.remainder) || a.id.localeCompare(b.id));
  const spare = cents.minus(Decimal.sum(...shares.map(row => row.floor))).toNumber();
  return Object.fromEntries(shares.map((row, index) => [row.id, row.floor.plus(index < spare ? 1 : 0).div(100)]));
}

export function summarize(folder: Folder, viewer: string) {
  requireInput(folder.members.some(member => member.id === viewer), 'No tenés acceso a esta carpeta.');
  const totals = new Map(folder.members.map(member => [member.id, new Decimal(0)]));
  let total = new Decimal(0);
  const investments = folder.investments.map(item => {
    const pending = !item.price ? 'Falta la cotización' : item.currency !== folder.currency ? 'Falta la conversión a ' + folder.currency : null;
    const value = pending ? null : new Decimal(item.price ?? 0).times(item.quantity).toDecimalPlaces(2);
    const portions = value ? distribute(value, item.contributions) : {};
    const contributions = Decimal.sum(...Object.values(item.contributions));
    const shares = folder.members.filter(member => item.contributions[member.id]).map(member => {
      const part = portions[member.id];
      if (part) totals.set(member.id, (totals.get(member.id) ?? new Decimal(0)).plus(part));
      return { name: member.name, percent: new Decimal(item.contributions[member.id]).times(100).div(contributions).toFixed(2), value: part?.toFixed(2) ?? null };
    });
    if (value) total = total.plus(value);
    return { id: item.id, kind: item.kind, symbol: item.symbol, quantity: item.quantity, holder: folder.members.find(m => m.id === item.holder)?.name,
      shares, value: value?.toFixed(2) ?? null, asOf: item.asOf, pending };
  });
  const incomplete = investments.some(item => item.pending);
  return { id: folder.id, name: folder.name, currency: folder.currency, total: total.toFixed(2),
    mine: totals.get(viewer)?.toFixed(2) ?? '0.00', goal: folder.goal, incomplete,
    remaining: folder.goal && !incomplete ? Decimal.max(0, new Decimal(folder.goal).minus(total)).toFixed(2) : null,
    members: folder.members.map(member => ({ name: member.name, value: totals.get(member.id)?.toFixed(2) })), investments };
}
export type Summary = ReturnType<typeof summarize>;

export function sharedContributions(folder: Folder) {
  const byMember = new Map<string, Decimal>();
  let total = new Decimal(0);
  for (const investment of folder.investments) {
    if (investment.kind !== 'shared') continue;
    for (const [memberId, contribution] of Object.entries(investment.contributions)) {
      const previous = byMember.get(memberId) ?? new Decimal(0);
      byMember.set(memberId, previous.plus(contribution));
      total = total.plus(contribution);
    }
  }
  return byMember.size ? { total, byMember } : null;
}

export function positionUnitValue(position: Position) {
  if (position.value == null || position.valuation_currency !== position.currency || new Decimal(position.quantity).isZero()) {
    return position.price;
  }
  // A broker valuation can use an average cost or a quote per lot. Allocate exactly the reported holding.
  return new Decimal(position.value).div(position.quantity).toFixed();
}
