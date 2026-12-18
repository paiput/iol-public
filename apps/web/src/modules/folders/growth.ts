import { Decimal } from 'decimal.js';
import { distribute, type Folder } from './model.js';
import type { ValuationSample } from './store.js';

export type GrowthPoint = {
  recordedAt: string;
  value: string | null;
  basis: string | null;
  gain: string | null;
  percent: string | null;
};
export type GrowthSeries = { points: GrowthPoint[] };

type Amount = Decimal | null;

function append(series: GrowthSeries, recordedAt: string, value: Amount, basis: Amount) {
  const gain = value && basis ? value.minus(basis) : null;
  const percent = gain && basis?.gt(0) ? gain.times(100).div(basis) : null;
  // A single refresh can revalue several lots. Keep only the completed snapshot.
  if (series.points.at(-1)?.recordedAt === recordedAt) series.points.pop();
  series.points.push({
    recordedAt,
    value: value?.toFixed(2) ?? null,
    basis: basis?.toFixed(2) ?? null,
    gain: gain?.toFixed(2) ?? null,
    percent: percent?.toFixed(2) ?? null,
  });
}

// Replace just the changed lot, without dropping pending lots from the denominator.
function runningSum() {
  const amounts = new Map<string,Amount>();
  let known = new Decimal(0);
  let pending = 0;
  return (id: string, amount: Amount) => {
    const previous = amounts.get(id);
    if (previous === null) pending--;
    if (amount === null) pending++;
    known = known.minus(previous ?? 0).plus(amount ?? 0);
    amounts.set(id, amount);
    return pending ? null : known;
  };
}

function trackSeries(series: GrowthSeries) {
  const totalValue = runningSum();
  const totalBasis = runningSum();
  return (id: string, recordedAt: string, value: Amount, basis: Amount) => {
    append(series, recordedAt, totalValue(id, value), totalBasis(id, basis));
  };
}

export function calculateGrowth(folder: Folder, samples: ValuationSample[]) {
  const total: GrowthSeries = { points: [] };
  const recordTotal = trackSeries(total);
  const members = new Map<string,GrowthSeries>(folder.members.map(member => [member.id, { points: [] }]));
  const recordMember = new Map(Array.from(members, ([id, series]) => [id, trackSeries(series)]));
  const investments = new Map<string,GrowthSeries>();
  const lots = new Map(folder.investments.map(lot => {
    const series: GrowthSeries = { points: [] };
    investments.set(lot.id, series);
    const basis = lot.kind === 'shared' ? Decimal.sum(...Object.values(lot.contributions)) : null;
    return [lot.id, { lot, series, basis }];
  }));

  for (const {investmentId, recordedAt, value} of samples) {
    const entry = lots.get(investmentId);
    if (!entry) continue;
    const current = value === null ? null : new Decimal(value);
    // For personal holdings the contribution is only a weight, not a purchase cost.
    entry.basis ??= current;
    append(entry.series, recordedAt, current, entry.basis);
    recordTotal(investmentId, recordedAt, current, entry.basis);

    const {kind, contributions} = entry.lot;
    const shares = current ? distribute(current, contributions) : null;
    for (const [memberId, contribution] of Object.entries(contributions)) {
      const basis = kind === 'own' ? entry.basis : new Decimal(contribution);
      recordMember.get(memberId)?.(investmentId, recordedAt, shares?.[memberId] ?? null, basis);
    }
  }
  return { investments, members, total };
}
