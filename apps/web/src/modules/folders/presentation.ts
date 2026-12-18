import { Decimal } from 'decimal.js';
import type { Folder } from './model.js';

export const escape = (value: unknown) => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
export const money = (value: string | null | undefined, currency: string) => value == null ? 'Pendiente' :
  escape(currency) + ' ' + new Decimal(value).toDecimalPlaces(2).toFixed(2).replace(/\.00$/, '').replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
export const when = (date: string) => escape(new Date(date).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' })) + ' h';

export function memberLabel(folder: Folder, memberId: string, viewer: string) {
  if (memberId === viewer) return 'Vos';
  const index = folder.members.findIndex(member => member.id === memberId);
  const name = folder.members[index]?.name;
  return name && name !== 'Perfil IOL' ? name : 'Integrante ' + (index + 1);
}
