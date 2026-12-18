import { Decimal } from 'decimal.js';
import { formatQuantity } from './allocation.js';
import type { calculateGrowth, GrowthPoint, GrowthSeries } from './growth.js';
import type { Folder } from './model.js';
import { escape, memberLabel, money } from './presentation.js';

export type FolderGrowth = ReturnType<typeof calculateGrowth>;
const timestamp = new Intl.DateTimeFormat('es-AR', {
  timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'short', timeStyle: 'medium', hourCycle: 'h23',
});

function signedChange(point: GrowthPoint, currency: string) {
  if (point.gain === null) return '<span class="growth-pending">Pendiente</span>';
  const gain = new Decimal(point.gain);
  const sign = gain.isZero() ? '' : gain.isNegative() ? '−' : '+';
  const direction = gain.isZero() ? 'flat' : gain.isNegative() ? 'down' : 'up';
  const rate = point.percent === null ? null : new Decimal(point.percent).abs();
  const percent = rate && !gain.isZero() && rate.isZero() ? '&lt; 0,01' : rate?.toFixed().replace('.',',');
  return `<span class="growth-result growth-${direction}"><span>${sign}${money(gain.abs().toFixed(),currency)}</span>${percent ? ' <span>('+(rate?.isZero() ? '' : sign)+percent+' %)</span>' : ''}</span>`;
}

export function growthResult(series: GrowthSeries | undefined, currency: string) {
  const point = series?.points.at(-1);
  if (!point) return '';
  return '<span class="sr-only">Resultado </span>' + signedChange(point,currency);
}

function historyTable(points: GrowthPoint[], currency: string) {
  const rows = points.slice().reverse().map(point => `<tr>
    <th scope="row"><time datetime="${escape(point.recordedAt)}">${timestamp.format(new Date(point.recordedAt))}</time></th>
    <td data-label="Base">${money(point.basis,currency)}</td><td data-label="Valor">${money(point.value,currency)}</td>
    <td data-label="Resultado">${signedChange(point,currency)}</td>
  </tr>`).join('');
  return `<details class="growth-records"><summary>Ver historial (${points.length})</summary>
    <div tabindex="0" role="region" aria-label="Historial de valuaciones"><table>
      <caption class="sr-only">Valuaciones de la más reciente a la más antigua, en hora argentina</caption>
      <thead><tr><th scope="col">Fecha y hora</th><th scope="col">Base</th><th scope="col">Valor</th><th scope="col">Resultado</th></tr></thead>
      <tbody>${rows}</tbody></table></div></details>`;
}

function graph(series: GrowthSeries, currency: string, name: string) {
  const { points } = series;
  const last = points.at(-1);
  if (!last) return '<p>Todavía no hay inversiones para mostrar.</p>';
  const hasTrend = points.filter(point => point.value !== null).length >= 2;
  const chart = hasTrend ? `<div class="growth-visual" data-currency="${currency}">
      <template>${escape(JSON.stringify(points))}</template></div>`
    : '<p class="growth-wait">'+(last.value === null
      ? 'Falta una cotización o una conversión. Los valores pendientes no se cuentan como cero.'
      : 'El gráfico aparece con la segunda valuación.')+'</p>';
  const pending = last.value === null && hasTrend ? '<p>Falta una cotización o una conversión para calcular el resultado actual.</p>' : '';
  return `<div class="growth-body">
    <div class="growth-stats" aria-live="polite" aria-atomic="true"><span class="sr-only">${escape(name)}.</span>
      <span>Resultado acumulado</span><strong>${signedChange(last,currency)}</strong>
      <dl><div><dt>Base</dt><dd>${money(last.basis,currency)}</dd></div>
        <div><dt>Valor actual</dt><dd>${money(last.value,currency)}</dd></div></dl>
      <small>Último registro · <time datetime="${escape(last.recordedAt)}">${timestamp.format(new Date(last.recordedAt))}</time></small>
    </div>${chart}</div>${pending}${historyTable(points,currency)}`;
}

export function growthPanel(folder: Folder, viewer: string, growth: FolderGrowth, selection: string | null, connected: boolean) {
  if (!folder.investments.length) return '';
  const total = { key:'total', name:'Toda la carpeta', series:growth.total };
  const investments = folder.investments.map((lot,index) => ({
    key:'investment-'+index, name:lot.symbol+' · '+formatQuantity(lot.quantity)+' un. · '+(lot.kind === 'own' ? 'Individual' : 'Conjunta')+' #'+(index+1),
    series:growth.investments.get(lot.id),
  }));
  const members = folder.members.map((member,index) => ({
    key:'member-'+index, name:memberLabel(folder,member.id,viewer), series:growth.members.get(member.id),
  })).filter(item => item.series?.points.length);
  const selected = [...investments,...members].find(item => item.key === selection) ?? total;
  const option = (item: {key:string; name:string}) =>
    `<option value="${item.key}"${selected.key === item.key ? ' selected' : ''}>${escape(item.name)}</option>`;
  const sync = connected && folder.investments.some(lot => lot.holder === viewer && lot.positionKey);
  return `<section class="folder-growth" id="evolution" aria-labelledby="growth-title" data-sync="${sync}" tabindex="-1">
    <div class="folder-section-head"><h2 id="growth-title">Evolución del capital</h2>
      <form action="/folders/${folder.id}#evolution" method="get">
        <select name="growth" aria-label="Ver evolución de">
          ${option(total)}<optgroup label="Integrantes">${members.map(option).join('')}</optgroup>
          <optgroup label="Inversiones">${investments.map(option).join('')}</optgroup>
        </select><button class="secondary">Ver</button>
      </form>
    </div>
    ${graph(selected.series ?? growth.total,folder.currency,selected.name)}
    <details class="growth-method"><summary>Cómo se calcula</summary>
      <p>En una compra conjunta, la base es lo que aportó cada persona. En una posición propia, es el primer valor registrado en esta carpeta.</p>
      <p>Restamos la base al valor actual. El porcentaje compara ese resultado con la base, que aumenta con cada aporte.</p>
      <p>El historial empieza al registrar la inversión o al habilitar el seguimiento. Se guarda cada cambio de valor y la primera actualización de cada día. La hora es de Argentina.</p>
    </details>
    <div class="growth-update"><span role="status" data-growth-status></span><button type="button" class="secondary" data-growth-refresh hidden>Actualizar</button></div>
  </section>`;
}
