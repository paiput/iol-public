const formatNumber = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 4 });
const formatPercent = new Intl.NumberFormat('es-AR', { style: 'percent', maximumFractionDigits: 1 });
const formatDay = new Intl.DateTimeFormat('es-AR', { dateStyle: 'short', timeZone: 'UTC' });
const formatTime = new Intl.DateTimeFormat('es-AR', { dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires' });

function participation(fraction) {
  if (fraction > 0 && fraction < 0.001) return 'Menos de 0,1 %';
  if (fraction > 0.999 && fraction < 1) return 'Más de 99,9 %';
  return formatPercent.format(fraction);
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function amount(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^-?\d+(?:\.\d+)?$/.test(value))) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function currencyCode(value) {
  if (typeof value !== 'string') return '';
  const code = value.trim().toUpperCase();
  if (code === 'PESO' || code === 'PESOS') return 'ARS';
  if (code === 'DÓLAR' || code === 'DÓLARES' || code === 'DOLAR' || code === 'DOLARES') return 'USD';
  return /^[A-Z]{3}$/.test(code) ? code : '';
}

function money(value, currency) {
  return [currency, formatNumber.format(value)].filter(Boolean).join(' ');
}

function chartCard(title) {
  const card = element('section', null, 'account-chart');
  const header = element('header', null, 'account-chart-header');
  header.append(element('h3', title));
  card.append(header);
  return { card, header };
}

function selectField(label, choices) {
  const field = element('label', null, 'chart-select');
  const select = element('select');
  for (const [value, name] of choices) select.add(new Option(name, value));
  field.append(element('span', label), select);
  return { field, select };
}

function bar(label, value, maximum, description) {
  const row = element('li');
  const heading = element('div', null, 'chart-bar-label');
  heading.append(element('strong', label), element('span', description));
  const track = element('meter');
  track.min = 0;
  track.max = maximum || 1;
  track.value = Math.abs(value);
  track.setAttribute('aria-hidden', 'true');
  row.append(heading, track);
  return row;
}

function readPositions(data) {
  const items = Array.isArray(data) ? data : data.positions ?? data.activos;
  if (!Array.isArray(items)) return [];
  return items.flatMap(item => {
    if (!item || typeof item !== 'object') return [];
    const instrument = item.asset ?? item.instrument ?? item.titulo ?? item;
    const symbol = instrument.symbol ?? instrument.ticker ?? instrument.simbolo;
    if (typeof symbol !== 'string' || !symbol.trim()) return [];
    const market = item.market_value;
    return [{
      symbol: symbol.trim(),
      country: item.country,
      currency: currencyCode(item.valuation_currency ?? market?.currency ?? item.currency ?? instrument.currency ?? instrument.moneda),
      value: amount(item.value ?? item.valuation ?? item.total_value ?? item.valorizado ?? market?.total ?? market),
      weight: amount(item.portfolio_weight_percent ?? market?.portfolio_weight_percent),
    }];
  });
}

function composition(positions) {
  const groups = new Map();
  for (const position of positions) {
    if (!position.currency || position.value === null || position.value < 0) continue;
    if (!groups.has(position.currency)) groups.set(position.currency, new Map());
    const group = groups.get(position.currency);
    group.set(position.symbol, (group.get(position.symbol) ?? 0) + position.value);
  }
  const currencies = [...groups.keys()].filter(code => groups.get(code).size > 1);
  const title = currencies.length === 1 && groups.size > 1 ? 'Composición en ' + currencies[0] : 'Composición de tus inversiones';
  const { card, header } = chartCard(title);
  const hasWeight = position => position.weight !== null && position.weight >= 0 && position.weight <= 100;
  if (!groups.size && positions.every(position => position.country === positions[0].country) && positions.filter(hasWeight).length > 1) {
    const list = element('ul', null, 'chart-bars');
    for (const position of [...positions].sort((a, b) => (b.weight ?? -1) - (a.weight ?? -1))) {
      if (hasWeight(position)) {
        list.append(bar(position.symbol, position.weight, 100, participation(position.weight / 100)));
      } else {
        const row = element('li', null, 'chart-unreported');
        row.append(element('strong', position.symbol), element('span', 'Sin informar'));
        list.append(row);
      }
    }
    card.append(element('p', 'Participación en tu cartera según IOL.', 'portfolio-note'), list);
    return card;
  }
  if (!currencies.length) return null;
  const { field, select } = selectField('Moneda', currencies.map(code => [code, code]));
  const list = element('ul', null, 'chart-bars');
  function update() {
    const entries = [...groups.get(select.value)].sort((a, b) => b[1] - a[1]);
    const total = entries.reduce((sum, [, value]) => sum + value, 0);
    list.replaceChildren(...entries.map(([symbol, value]) => bar(symbol, value, total,
      money(value, select.value) + (total > 0 ? ' · ' + participation(value / total) : ''))));
  }
  if (currencies.length > 1) header.append(field);
  card.append(list);
  select.addEventListener('change', update);
  update();
  const missing = positions.filter(position => !position.currency || position.value === null || position.value < 0);
  if (missing.length) {
    const names = [...new Set(missing.map(position => position.symbol))].join(', ');
    card.append(element('p', 'Sin valuación comparable para ' + names + '.', 'portfolio-note'));
  }
  return card;
}

function readCloses(points) {
  if (!Array.isArray(points)) return [];
  const byDate = new Map();
  for (const point of points) {
    if (typeof point?.date !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(point.date)) continue;
    const time = Date.parse(point.date.slice(0, 10) + 'T00:00:00Z');
    const close = amount(point.close);
    if (Number.isFinite(time) && close !== null) byDate.set(time, { time, close });
  }
  return [...byDate.values()].sort((a, b) => a.time - b.time);
}

function pricePlot(points) {
  const figure = element('figure', null, 'chart-series');
  const canvas = element('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  const first = points[0], last = points[points.length - 1];
  const caption = element('figcaption');
  caption.append(element('span', formatDay.format(first.time)), element('span', formatDay.format(last.time)));
  figure.append(canvas, caption);
  const low = Math.min(...points.map(point => point.close));
  const high = Math.max(...points.map(point => point.close));
  function draw() {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!width || !height) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const context = canvas.getContext('2d');
    if (!context) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const styles = getComputedStyle(canvas);
    context.font = '12px Barlow, sans-serif';
    const ticks = high === low ? [high] : [high, (low + high) / 2, low];
    const axis = Math.max(...ticks.map(tick => context.measureText(formatNumber.format(tick)).width)) + 12;
    const right = Math.max(axis + 1, width - 5);
    const x = time => first.time === last.time ? (axis + right) / 2 : axis + (time - first.time) / (last.time - first.time) * (right - axis);
    const y = close => high === low ? height / 2 : 12 + (high - close) / (high - low) * (height - 24);
    context.textBaseline = 'middle';
    for (const tick of ticks) {
      context.fillStyle = styles.getPropertyValue('--muted');
      context.fillText(formatNumber.format(tick), 1, y(tick));
      context.beginPath();
      context.strokeStyle = styles.getPropertyValue('--border');
      context.moveTo(axis, y(tick));
      context.lineTo(right, y(tick));
      context.stroke();
    }
    context.beginPath();
    context.strokeStyle = styles.getPropertyValue('--primary');
    context.lineWidth = 2.5;
    context.lineJoin = 'round';
    for (const [i, point] of points.entries()) {
      if (i === 0) context.moveTo(x(point.time), y(point.close));
      else context.lineTo(x(point.time), y(point.close));
    }
    context.stroke();
    context.beginPath();
    context.arc(x(last.time), y(last.close), 4, 0, 2 * Math.PI);
    context.fillStyle = context.strokeStyle;
    context.fill();
  }
  const observer = new ResizeObserver(() => {
    if (canvas.isConnected) draw();
    else observer.disconnect();
  });
  observer.observe(canvas);
  return figure;
}

function closingPrices(points, currency) {
  const details = element('details', null, 'chart-closes');
  details.append(element('summary', 'Ver cierres por fecha'));
  const scroll = element('div');
  const table = element('table');
  const row = table.createTHead().insertRow();
  row.append(element('th', 'Fecha'), element('th', 'Cierre' + (currency ? ' en ' + currency : '')));
  const body = table.createTBody();
  for (const point of [...points].reverse()) {
    body.insertRow().append(element('td', formatDay.format(point.time)), element('td', formatNumber.format(point.close)));
  }
  scroll.append(table);
  details.append(scroll);
  return details;
}

function priceHistory(positions) {
  const { card } = chartCard('Histórico de cotizaciones');
  const symbols = [...new Set(positions.map(position => position.symbol))].sort();
  const instrument = selectField('Instrumento', symbols.map(symbol => [symbol, symbol]));
  const period = selectField('Período', [['30', '30 días'], ['90', '90 días'], ['365', '1 año']]);
  const controls = element('div', null, 'chart-controls');
  controls.append(instrument.field, period.field);
  const status = element('p', null, 'portfolio-note');
  status.setAttribute('role', 'status');
  const output = element('div', null, 'chart-output');
  card.append(controls, status, output);
  let activeRequest;
  async function update() {
    activeRequest?.abort();
    const request = new AbortController();
    activeRequest = request;
    const symbol = instrument.select.value;
    status.textContent = 'Consultando los cierres de ' + symbol + '…';
    output.replaceChildren();
    const query = new URLSearchParams({ symbol, days: period.select.value });
    try {
      const response = await fetch('/api/positions/history?' + query, { signal: request.signal, headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error('History unavailable');
      const data = await response.json();
      if (request.signal.aborted || !card.isConnected) return;
      const points = readCloses(data.points);
      const currency = currencyCode(data.currency);
      if (!points.length) {
        status.textContent = 'No hay cierres informados para ' + symbol + ' en este período.';
        return;
      }
      status.textContent = symbol + ' · ' + points.length + (points.length === 1 ? ' cierre informado' : ' cierres informados');
      const last = points[points.length - 1];
      const value = element('div', null, 'chart-last-close');
      value.append(element('span', 'Cierre del ' + formatDay.format(last.time)), element('strong', money(last.close, currency)));
      const source = typeof data.source === 'string' && data.source.trim() ? data.source + ' · ' : '';
      output.append(value, element('p', 'No se confirmó si el cierre es por unidad o por lote.', 'portfolio-note'),
        pricePlot(points), closingPrices(points, currency),
        element('p', source + 'Última consulta el ' + formatTime.format(Date.now()) + ' h', 'portfolio-note'));
    } catch {
      if (request.signal.aborted || !card.isConnected) return;
      status.textContent = 'No pudimos consultar el histórico de ' + symbol + '.';
      const retry = element('button', 'Volver a intentar', 'chart-retry');
      retry.type = 'button';
      retry.addEventListener('click', update, { once: true });
      output.append(retry);
    }
  }
  instrument.select.addEventListener('change', update);
  period.select.addEventListener('change', update);
  void update();
  return card;
}

export function renderPortfolioCharts(container, data) {
  if (!data || typeof data !== 'object') return;
  container.querySelector(':scope > .account-charts')?.remove();
  const positions = readPositions(data);
  if (!positions.length) return;
  const charts = element('div', null, 'account-charts');
  const comparison = positions.length > 1 && composition(positions);
  if (comparison) charts.append(comparison);
  charts.append(priceHistory(positions));
  container.append(charts);
}
