import type { Decimal } from 'decimal.js';

// A complete group of three is a thousands separator in es-AR. Keep decimal
// points from keyboards without a comma when unambiguous, including 0.001.
export function normalizeQuantity(input: string): string | null {
  const value = input.trim();
  const grouped = /^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d{1,8})?$/.test(value);
  const decimal = (grouped ? value.replaceAll('.', '') : value).replace(',', '.');
  return /^\d{1,13}(?:\.\d{1,8})?$/.test(decimal) && /[1-9]/.test(decimal) ? decimal : null;
}

export function formatQuantity(value: string) {
  const [whole, fraction] = value.split('.');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (fraction ? ',' + fraction : '');
}

// The browser preview and the saved allocation must agree even for fractional holdings.
export function allocateByAmount(requested: Decimal, remaining: Decimal, price: string) {
  if (!requested.gt(0)) return { error: 'El monto tiene que ser mayor que cero.' };
  const available = remaining.times(price).toDecimalPlaces(2);
  if (requested.gt(available)) return { error: 'El monto supera lo que te queda por compartir.' };
  // The displayed maximum includes any fraction worth less than a cent.
  if (requested.eq(available)) return { units: remaining };
  const roundDown: Decimal.Rounding = 1;
  const units = requested.div(price).toDecimalPlaces(8, roundDown);
  if (!units.times(price).toDecimalPlaces(2).eq(requested)) {
    return { error: 'Probá otro monto o compartí por unidades. No podemos representar ese importe exacto.' };
  }
  return { units };
}
