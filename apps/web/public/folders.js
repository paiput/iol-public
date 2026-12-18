const feedback = document.querySelector('.feedback');
const section = location.pathname.split('/')[1];
const current = section === 'invite' ? 'folders' : section || 'home';
for (const link of document.querySelectorAll('.rail-links a')) {
  if (link.dataset.destination === current) {
    link.setAttribute('aria-current', link.pathname === location.pathname ? 'page' : 'location');
  }
}
const petDialog = document.querySelector('#pet-dialog');
if (petDialog) {
  document.querySelector('[aria-controls="pet-dialog"]').addEventListener('click', () => petDialog.showModal());
  matchMedia('(max-width: 767px)').addEventListener('change',event => {
    if (event.matches && petDialog.open) petDialog.close();
  });
}
for (const refreshPositions of document.querySelectorAll('[data-refresh-positions], .investment-choice')) {
  const label = refreshPositions.querySelector('small') ?? refreshPositions;
  const original = label.textContent;
  refreshPositions.addEventListener('click',event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (refreshPositions.hasAttribute('aria-busy')) { event.preventDefault(); return; }
    refreshPositions.setAttribute('aria-busy','true');
    label.setAttribute('role','status');
    label.textContent = 'Consultando IOL…';
  });
  window.addEventListener('pageshow',() => {
    refreshPositions.removeAttribute('aria-busy');
    label.textContent = original;
  });
}
const signIn = document.querySelector('form[action^="/signin/iol"]');
if (signIn) {
  const submit = signIn.querySelector('button');
  const signInLabel = [...submit.childNodes];
  signIn.addEventListener('submit', event => {
    if (submit.disabled) { event.preventDefault(); return; }
    submit.disabled = true;
    submit.textContent = 'Abriendo IOL…';
    feedback.textContent = 'Abriendo la autorización oficial de IOL.';
  });
  window.addEventListener('pageshow', () => {
    submit.disabled = false;
    submit.replaceChildren(...signInLabel);
    feedback.textContent = '';
  });
}
for (const control of document.querySelectorAll('[data-invite-path]')) {
  const url = new URL(control.dataset.invitePath, location.origin).href;
  const text = 'Te invito a compartir la carpeta ' + control.dataset.folderName + ' en IOLX.';
  const dialog = control.querySelector('dialog');
  const field = control.querySelector('[data-invite-url]');
  const status = control.querySelector('.invite-result');
  const localOnly = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const localHint = localOnly ? ' Este enlace local abre en este dispositivo.' : '';
  field.value = url;
  control.querySelector('[data-whatsapp]').href = 'https://wa.me/?text=' + encodeURIComponent(text + '\n' + url);
  function openOptions() {
    status.textContent = localHint.trim();
    if (dialog && !dialog.open) dialog.showModal();
  }
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      (dialog && !dialog.open ? feedback : status).textContent = 'Enlace copiado.' + localHint;
    } catch {
      openOptions();
      field.focus();
      field.select();
      status.textContent = 'Seleccionamos el enlace para que puedas copiarlo.' + localHint;
    }
  }
  control.querySelector('[data-open-invite]')?.addEventListener('click', openOptions);
  control.querySelector('[data-close-invite]')?.addEventListener('click', () => dialog.close());
  control.querySelector('[data-copy-invite]').addEventListener('click', copyLink);
  control.querySelector('[data-quick-copy]')?.addEventListener('click', copyLink);
}
const folderForm = document.querySelector('[data-create-folder]');
if (folderForm) {
  bindMoneyInput(folderForm.elements.namedItem('goal'));
  const currency = folderForm.elements.namedItem('currency');
  folderForm.addEventListener('change', () => {
    folderForm.querySelector('[data-goal-currency]').textContent = currency.value;
  });
}
function bindMoneyInput(input) {
  function normalizeDecimalPoint() {
    if (/^\d+\.\d{1,2}$/.test(input.value)) input.value = input.value.replace('.',',');
  }
  function format(finish) {
    if (!input.value) return;
    const parts = /^(\d*)(?:,(\d{0,2}))?$/.exec(input.value.replaceAll('.',''));
    if (!parts) return;
    const [,whole,fraction] = parts;
    const grouped = (whole || '0').replace(/\B(?=(\d{3})+(?!\d))/g,'.');
    const formatted = finish ? grouped+','+(fraction ?? '').padEnd(2,'0') : grouped+(fraction === undefined ? '' : ','+fraction);
    if (formatted === input.value) return;
    const before = input.value.slice(0,input.selectionStart).replaceAll('.','').length;
    let index = 0, kept = 0;
    while (index < formatted.length && kept < before) {
      if (formatted[index] !== '.') kept++;
      index++;
    }
    input.value = formatted;
    input.setSelectionRange(index,index);
  }
  normalizeDecimalPoint();
  format(false);
  input.addEventListener('input', event => {
    if (event.data === input.value) normalizeDecimalPoint();
    if (event.data === '.' && !input.value.includes(',')) {
      const caret = input.selectionStart;
      input.value = input.value.slice(0,caret-1)+','+input.value.slice(caret);
      input.setSelectionRange(caret,caret);
    }
    format(false);
  });
  input.addEventListener('blur', () => format(true));
  input.addEventListener('paste', event => {
    const text = event.clipboardData?.getData('text').trim();
    if (!text || !/^\d+\.\d{1,2}$/.test(text)) return;
    event.preventDefault();
    input.setRangeText(text.replace('.',','),input.selectionStart,input.selectionEnd,'end');
    input.dispatchEvent(new Event('input', {bubbles:true}));
  });
}
const fields = [...document.querySelectorAll('[data-contribution]')];
const tradePicker = document.querySelector('[data-trade-picker]');
const operation = tradePicker?.querySelector('[name="operation"]');
const contributionCurrency = document.querySelector('[data-contribution-currency]')?.textContent;
function updateSplit() {
  const output = document.querySelector('#split');
  if (!output) return;
  const amounts = fields.map(field => Math.round(Number((field.value || '0').replaceAll('.','').replace(',','.')) * 100));
  if (amounts.some(amount => !Number.isFinite(amount) || amount < 0)) {
    output.textContent = 'Usá solo números. Los aportes no pueden ser negativos.';
    return;
  }
  const total = amounts.reduce((sum,amount) => sum+amount,0);
  const trade = operation?.selectedOptions[0]?.dataset;
  const difference = trade?.currency === contributionCurrency && trade?.amount ? Math.round(Number(trade.amount)*100) - total : null;
  const balance = difference ? (difference > 0 ? 'Faltan ' : 'Sobran ') + contributionCurrency + ' ' +
    (Math.abs(difference)/100).toLocaleString('es-AR',{useGrouping:'always',minimumFractionDigits:2}) : '';
  if (!total) { output.textContent = balance || 'Ingresá los aportes para ver el reparto de esta compra.'; return; }
  const title = document.createElement('b');
  title.textContent = 'Reparto de esta compra';
  output.replaceChildren(title);
  if (balance) output.append(balance);
  fields.forEach((field,index) => {
    if (!amounts[index]) return;
    const fraction = amounts[index]/total;
    const row = document.createElement('span');
    row.className = 'split-person';
    const name = document.createElement('span');
    name.textContent = field.dataset.memberName ?? field.parentElement.textContent.trim();
    const bar = document.createElement('progress');
    bar.max = 1;
    bar.value = fraction;
    bar.setAttribute('aria-hidden','true');
    const percent = document.createElement('b');
    percent.textContent = fraction.toLocaleString('es-AR',{style:'percent',maximumFractionDigits:2});
    row.append(name,bar,percent);
    output.append(row);
  });
}
for (const field of fields) {
  bindMoneyInput(field);
  field.addEventListener('input',updateSplit);
}
if (tradePicker) {
  const form = tradePicker.closest('form');
  const {symbol,quantity,currency,holder,price} = form.elements;
  let manual = {symbol:'',quantity:'',currency:contributionCurrency};
  let linked = Boolean(operation?.value);
  function selectPurchase() {
    if (!operation) return;
    const choice = operation.selectedOptions[0];
    if (!linked && choice.value) manual = {symbol:symbol.value,quantity:quantity.value,currency:currency.value};
    if (choice.value) {
      symbol.value = choice.dataset.symbol;
      quantity.value = choice.dataset.qty.replace('.',',');
      currency.value = choice.dataset.currency;
    } else if (linked) {
      symbol.value = manual.symbol;
      quantity.value = manual.quantity;
      currency.value = manual.currency;
    }
    linked = Boolean(choice.value);
    symbol.readOnly = quantity.readOnly = linked;
    currency.disabled = price.disabled = linked;
    price.closest('details').hidden = linked;
    updateSplit();
  }
  operation?.addEventListener('change',selectPurchase);
  function updateHolder() {
    tradePicker.hidden = holder.value !== holder.dataset.self;
    if (!operation) return;
    operation.disabled = tradePicker.hidden;
    if (tradePicker.hidden) operation.value = '';
    selectPurchase();
  }
  holder.addEventListener('change',updateHolder);
  updateHolder();
}
if (fields.length) updateSplit();
function portfolioElement(tag, text, className) {
  const element = document.createElement(tag);
  if (text != null) element.textContent = text;
  if (className) element.className = className;
  return element;
}
const portfolioMoneyFormat = new Intl.NumberFormat('es-AR', {useGrouping:'always', minimumFractionDigits:2, maximumFractionDigits:2});
const portfolioUnitFormat = new Intl.NumberFormat('es-AR', {useGrouping:'always', maximumFractionDigits:8});
const portfolioDateFormat = new Intl.DateTimeFormat('es-AR', {timeZone:'America/Argentina/Buenos_Aires', day:'numeric', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit', hourCycle:'h23'});

function portfolioNumber(value, formatter = portfolioMoneyFormat) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^-?\d+(?:\.\d+)?$/.test(value))) return null;
  return Number.isFinite(Number(value)) ? formatter.format(value) : null;
}
function portfolioMoney(amount, currency, formatter) {
  const formatted = portfolioNumber(amount,formatter);
  return formatted === null ? null : [currency, formatted].filter(Boolean).join(' ');
}
const sharingForm = document.querySelector('[data-position-sharing]');
const quantityHint = document.querySelector('#quantity-hint');
if (sharingForm || quantityHint) {
  Promise.all([import('/assets/decimal.js'), import('/assets/allocation.js')])
    .then(([{Decimal}, {allocateByAmount, normalizeQuantity, formatQuantity}]) => {
      const form = sharingForm ?? quantityHint.closest('form');
      const quantity = form.elements.quantity;
      quantity.addEventListener('blur', () => {
        if (quantity.readOnly) return;
        const value = normalizeQuantity(quantity.value);
        if (value) quantity.value = formatQuantity(new Decimal(value).toFixed());
      });
      if (sharingForm) setupAllocation(form, Decimal.clone({precision:64}), allocateByAmount, normalizeQuantity, formatQuantity);
      else setupPurchaseLimit(form, quantityHint, Decimal, normalizeQuantity, formatQuantity);
    })
    .catch(() => {
      if (sharingForm) sharingForm.querySelector('.allocation-preview').textContent = 'Para compartir por monto, recargá la página.';
      else quantityHint.textContent = 'No pudimos verificar las unidades disponibles.';
    });
}
function setupPurchaseLimit(form, hint, Decimal, normalizeQuantity, formatQuantity) {
  const {holder, symbol, quantity, currency} = form.elements;
  const limits = JSON.parse(hint.dataset.limits);
  function updateLimit() {
    const selected = operation?.value ? operation.selectedOptions[0].dataset : undefined;
    const ticker = symbol.value.trim().toUpperCase();
    const matches = holder.value === holder.dataset.self ? limits.filter(position =>
      position.symbol === ticker && position.currency === currency.value &&
      (!selected || (position.country ?? 'AR') === selected.country)) : [];
    const remaining = matches.length === 1 ? new Decimal(matches[0].remaining) : null;
    const value = selected?.qty ?? normalizeQuantity(quantity.value);
    const maximum = remaining ? 'Máximo disponible · ' + formatQuantity(remaining.toFixed()) +
      (remaining.eq(1) ? ' unidad.' : ' unidades.') : '';
    let error = '';
    if (quantity.value && !value) error = 'Revisá las unidades. Usá coma para los decimales.';
    else if (remaining && value && remaining.lt(value)) error = 'Superás el máximo. ' + maximum;
    hint.textContent = error || maximum || (ticker ? 'Cantidad sin verificar.' : '');
    hint.classList.toggle('is-invalid', Boolean(error));
    quantity.setCustomValidity(error);
    quantity.setAttribute('aria-invalid', String(Boolean(error)));
    operation?.setCustomValidity(selected ? error : '');
  }
  quantity.addEventListener('input', updateLimit);
  symbol.addEventListener('input', updateLimit);
  form.addEventListener('change', updateLimit);
  updateLimit();
  if (!quantity.validity.valid && quantity.value) (quantity.readOnly ? operation : quantity).focus();
}
function setupAllocation(form, Decimal, allocateByAmount, normalizeQuantity, formatQuantity) {
  const {quantity, amount, quotedUnitValue} = form.elements;
  const amountMode = form.querySelector('[value="amount"]');
  const useAll = form.querySelector('[data-use-all]');
  const preview = form.querySelector('.allocation-preview');
  const unit = form.querySelector('[data-allocation-unit]');
  const unitsLabel = value => formatQuantity(value.toFixed()) + (value.eq(1) ? ' unidad' : ' unidades');
  bindMoneyInput(amount);
  form.querySelector('.allocation-mode').hidden = false;

  function updateAllocation(event) {
    const position = form.querySelector('[name="position"]:checked')?.dataset;
    if (event?.target.name === 'position') {
      quantity.value = '';
      amount.value = '';
    }
    const remaining = new Decimal(position?.remaining || 0);
    const price = position?.unitValue || '0';
    const available = remaining.times(price).toDecimalPlaces(2);
    amountMode.disabled = !available.gt(0);
    if (amountMode.disabled) form.elements.allocationMode.value = 'units';
    const byAmount = amountMode.checked;
    const active = byAmount ? amount : quantity;
    quantity.disabled = byAmount || !position;
    quantity.hidden = byAmount;
    amount.disabled = amount.hidden = !byAmount;
    quotedUnitValue.disabled = !byAmount;
    quotedUnitValue.value = price;
    unit.textContent = byAmount ? position.currency : 'Un.';
    if (byAmount) amount.setAttribute('aria-label','Monto en ' + position.currency);
    useAll.hidden = !position;
    if (event?.currentTarget === useAll) {
      active.value = byAmount ? portfolioMoneyFormat.format(available.toFixed()) : formatQuantity(remaining.toFixed());
    }
    const inactive = byAmount ? quantity : amount;
    if (event?.target === active || event?.currentTarget === useAll) inactive.value = '';
    function show(message, invalid = false) {
      active.setCustomValidity(invalid ? message : '');
      active.setAttribute('aria-invalid',String(invalid));
      preview.textContent = message;
      preview.classList.toggle('is-invalid',invalid);
    }
    if (!position) return show('Elegí un instrumento para ver el monto disponible.');
    const money = value => portfolioMoney(value.toFixed(),position.currency);
    if (!active.value) {
      if (byAmount && quantity.value && !quantity.validity.customError) {
        return show('El redondeo cambiaría la cantidad. Ingresá un monto o volvé a Unidades para conservarla.');
      }
      return show(amountMode.disabled ? 'Sin cotización. Podés compartir por unidades.' : 'Disponible · ' + money(available));
    }
    let units;
    if (byAmount) {
      const value = amount.value.replaceAll('.','').replace(',','.');
      if (!/^\d{1,13}(?:\.\d{0,2})?$/.test(value)) return show('Revisá el monto. Usá hasta dos decimales.',true);
      const result = allocateByAmount(new Decimal(value),remaining,price);
      if (result.error) return show(result.error,true);
      units = result.units;
      quantity.value = formatQuantity(units.toFixed());
    } else {
      const value = normalizeQuantity(quantity.value);
      if (!value) return show('Revisá la cantidad de unidades. Usá coma para los decimales.',true);
      units = new Decimal(value);
      if (units.gt(remaining)) return show('Podés compartir hasta ' + unitsLabel(remaining) + '.',true);
      // A cent can represent several unit quantities. Only prefill a reversible conversion.
      const rounded = units.times(price).toDecimalPlaces(2);
      const exact = !amountMode.disabled && allocateByAmount(rounded,remaining,price).units?.eq(units);
      amount.value = exact ? portfolioMoneyFormat.format(rounded.toFixed()) : '';
    }
    show('');
    const value = position.unitValue ? money(units.times(price).toDecimalPlaces(2)) : 'Sin cotización';
    preview.append(
      portfolioElement('strong','Compartís ' + unitsLabel(units)),
      portfolioElement('span','Valor actual · ' + value),
      portfolioElement('span','En privado · ' + unitsLabel(remaining.minus(units)))
    );
  }
  form.addEventListener('input',updateAllocation);
  useAll.addEventListener('click',updateAllocation);
  updateAllocation();
}
function portfolioTimestamp(asOf) {
  if (!asOf) return null;
  const date = new Date(asOf);
  if (!Number.isFinite(date.getTime())) return null;
  const time = portfolioElement('time','Actualizado el ' + portfolioDateFormat.format(date) + ' h','overview-updated');
  time.dateTime = date.toISOString();
  return time;
}
function accountBalance(data, hasInstruments, hasWallets, market) {
  const currency = typeof data?.currency === 'string' ? data.currency : '';
  const includesDollars = currency === 'ARS' && hasCash(data.balances?.arg_usd) && Number(data.exchange_rate) > 0;
  const accountTotal = [includesDollars ? 'Total equivalente en pesos' : 'Total según IOL', data?.total_valuation];
  const instruments = ['En instrumentos', data?.portfolio_valuation];
  const available = ['Saldo disponible', data?.available_balance];
  const choices = hasInstruments ? [accountTotal,instruments,available] : [accountTotal,available];
  if (!hasInstruments && !hasWallets) choices.push(instruments);
  const primary = choices.find(([,value]) => portfolioNumber(value) !== null);
  if (!primary) return null;
  const hero = portfolioElement('div',null,'overview-balance');
  const label = portfolioElement('div',market ? primary[0]+' · '+market : primary[0],'overview-label');
  const number = portfolioNumber(primary[1]);
  const total = portfolioElement('div',null,'overview-total');
  const digits = portfolioElement('span',number,'overview-figure');
  if (number.length > 11) digits.classList.add(number.length > 16 ? 'overview-extra-long' : 'overview-long');
  total.append(digits);
  total.append(portfolioElement('span',currency || 'Moneda sin informar','overview-unit'));
  hero.append(label,total);
  if (primary === accountTotal && includesDollars) {
    const conversion = portfolioElement('p','Cambio de IOL · USD 1 = '+portfolioMoney(data.exchange_rate,'ARS'),'overview-invested');
    hero.append(conversion);
  }
  if (primary === accountTotal && hasInstruments && portfolioNumber(data.portfolio_valuation) !== null && portfolioNumber(data.portfolio_valuation) !== number) {
    const invested = portfolioElement('p',null,'overview-invested');
    invested.append('En instrumentos ', portfolioElement('b',portfolioMoney(data.portfolio_valuation,currency)));
    hero.append(invested);
  }
  const liquid = portfolioNumber(data.available_balance);
  if (!hasWallets && liquid !== null) {
    const cash = portfolioElement('p',null,'overview-invested');
    if (primary !== available) cash.append('Disponible hoy ',portfolioElement('b',portfolioMoney(data.available_balance,currency)), ' · ');
    cash.append('Para retirar hoy · Sin informar');
    hero.append(cash);
  }
  return hero;
}
function hasAmount(value) {
  return portfolioNumber(value) !== null && Number(value) !== 0;
}
function hasCash(wallet) {
  return hasAmount(wallet?.available_for_withdrawal) ||
    [wallet?.available,wallet?.totals,wallet?.committed].some(periods => Object.values(periods ?? {}).some(hasAmount));
}
function balanceRow(label, value) {
  const row = portfolioElement('div');
  row.append(portfolioElement('dt',label),portfolioElement('dd',value ?? 'Sin informar'));
  return row;
}
function accountCash(balances) {
  if (!balances || typeof balances !== 'object') return null;
  const wallets = portfolioElement('section',null,'overview-wallets');
  const list = portfolioElement('div');
  const extra = portfolioElement('dl',null,'overview-settlements');
  const accounts = [['arg_ars','Argentina','ARS'],['arg_usd','Argentina','USD'],['eeuu_usd','EE. UU.','USD']];
  for (const [key,country,unit] of accounts) {
    const account = balances[key];
    if (!account || typeof account !== 'object') continue;
    const available = portfolioNumber(account.available?.t0);
    const withdrawal = portfolioNumber(account.available_for_withdrawal);
    const total = portfolioNumber(account.totals?.t0);
    const hasTotalOnly = available === null && total !== null;
    const future = ['t1','t2','t3'].flatMap((term,index) => {
      const value = account.available?.[term] ?? account.totals?.[term];
      const formatted = portfolioMoney(value,unit);
      if (formatted === null) return [];
      const period = index === 0 ? 'a 1 día' : 'a '+(index+1)+' días';
      const type = account.available?.[term] != null ? 'disponible ' : 'total ';
      return [balanceRow(country+' · '+type+period, formatted)];
    });
    if (available === null && withdrawal === null && total === null && !future.length) continue;
    const row = portfolioElement('section',null,'overview-wallet');
    const identity = portfolioElement('h4');
    identity.append(portfolioElement('b',unit),country);
    const amounts = portfolioElement('dl');
    amounts.append(balanceRow(hasTotalOnly ? 'Total hoy' : 'Disponible hoy',available ?? total),
      balanceRow('Para retirar hoy',withdrawal));
    row.append(identity,amounts);
    list.append(row);
    extra.append(...future);
  }
  if (!list.childElementCount) return null;
  wallets.append(portfolioElement('h3','Saldos por moneda'),list);
  if (extra.childElementCount) {
    const details = portfolioElement('details',null,'overview-terms');
    details.append(portfolioElement('summary','Ver disponibilidad por plazo'),extra);
    wallets.append(details);
  }
  return wallets;
}
function portfolioTable(caption, headings, rows) {
  const table = portfolioElement('table',null,'portfolio-table');
  table.createCaption().textContent = caption;
  const head = table.createTHead().insertRow();
  for (const name of headings) {
    const cell = portfolioElement('th',name);
    cell.scope = 'col';
    head.append(cell);
  }
  const body = table.createTBody();
  for (const [name, subtitle, values] of rows) {
    const row = body.insertRow();
    const label = portfolioElement('th',null,'portfolio-asset');
    label.scope = 'row';
    label.append(portfolioElement('b',name));
    if (subtitle && subtitle !== name) label.append(portfolioElement('small',subtitle));
    row.append(label);
    for (let i = 0; i < values.length; i++) {
      const cell = row.insertCell();
      cell.dataset.label = headings[i+1];
      cell.textContent = values[i] ?? 'Sin dato';
    }
  }
  return table;
}
function renderBrokerReport(container, report, asOf) {
  let data = report;
  for (let i = 0; i < 3 && typeof data === 'string'; i++) {
    try { data = JSON.parse(data.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i,'$1')); }
    catch { data = null; }
  }
  if (data?.data && !Array.isArray(data.positions)) data = data.data;
  const section = portfolioElement('div',null,'portfolio-view account-overview');
  const items = Array.isArray(data) ? data : data?.positions ?? data?.activos;
  const hasInstruments = Array.isArray(items) && items.length > 0;
  const time = portfolioTimestamp(asOf);
  const unavailable = data?.unavailableMarkets ?? [];
  const usAccount = data?.usAccount;
  const usSummary = usAccount?.accountSummary;
  const usPositions = hasInstruments && items.some(item => item?.country === 'US');
  const localPositions = hasInstruments && items.some(item => item?.country !== 'US');
  const usCash = data?.balances?.eeuu_usd;
  const showMarkets = usPositions || Boolean(usCash) || hasAmount(usAccount?.total) ||
    hasAmount(usSummary?.total_valuation) || hasAmount(usSummary?.available_balance) || unavailable.length > 0;
  const wallets = accountCash(data?.balances);
  const totals = portfolioElement('div',null,'overview-totals');
  const local = accountBalance(data,localPositions,Boolean(data?.balances?.arg_ars || data?.balances?.arg_usd),showMarkets ? 'Argentina' : '');
  if (local) totals.append(local);
  if (showMarkets && usAccount) {
    const us = accountBalance({currency:'USD',portfolio_valuation:usAccount.total,...usSummary},usPositions,Boolean(usCash),'EE. UU.');
    if (us) totals.append(us);
  }
  if (totals.childElementCount || wallets) {
    const summary = portfolioElement('div',null,'overview-summary');
    if (totals.childElementCount) summary.append(totals);
    if (wallets) summary.append(wallets);
    section.append(summary);
  }
  if (unavailable.length) {
    const missing = unavailable.map(code => code === 'US' ? 'Estados Unidos' : 'Argentina').join(' y ');
    const notice = portfolioElement('p','No pudimos consultar todas las posiciones de '+missing+'.','overview-empty');
    notice.setAttribute('role','status');
    section.append(notice);
  } else if (Array.isArray(items) && items.length === 0) {
    const hasValuation = hasAmount(data?.portfolio_valuation) || hasAmount(usAccount?.total);
    const empty = hasValuation ? 'IOL todavía no informó el detalle de tus instrumentos.' : 'Todavía no tenés instrumentos.';
    section.append(portfolioElement('p',empty,'overview-empty'));
  }
  const instrumentContainer = document.querySelector('[data-broker-instruments]');
  const instruments = portfolioElement('div',null,'portfolio-view account-overview');
  if (hasInstruments) {
    const rows = [];
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const instrument = item.asset ?? item.instrument ?? item.titulo ?? item;
      const symbol = instrument.symbol ?? instrument.ticker ?? instrument.simbolo;
      const name = instrument.name ?? instrument.description ?? instrument.descripcion;
      if (typeof (symbol ?? name) !== 'string') continue;
      const unit = item.asset ? data.currency : instrument.currency ?? instrument.moneda ?? item.currency;
      const price = item.unit_price ?? item.price ?? item.current_price ?? item.last_price ?? item.market_value?.current_price ?? item.ultimoPrecio;
      const value = item.valuation_status === 'NotValued' ? null
        : item.value ?? item.valuation ?? item.total_value ?? item.valorizado ?? item.market_value?.total ?? item.market_value;
      const country = item.country === 'US' ? 'EE. UU.' : 'Argentina';
      const description = typeof name === 'string' && name !== symbol ? name : '';
      const subtitle = showMarkets ? [country,description].filter(Boolean).join(' · ') : description;
      rows.push([symbol ?? name,subtitle,[portfolioNumber(item.quantity ?? item.cantidad,portfolioUnitFormat),
        portfolioMoney(price,unit,portfolioUnitFormat),portfolioMoney(value,item.valuation_currency ?? item.market_value?.currency ?? unit) ?? 'Pendiente']]);
    }
    if (rows.length) instruments.append(portfolioTable('Tus instrumentos',['Instrumento','Cantidad','Precio por unidad','Valor total'],rows));
    if (rows.length < items.length) instruments.append(portfolioElement('p','Hay instrumentos cuyo detalle todavía no pudimos interpretar.','portfolio-note'));
  }
  if (instrumentContainer) {
    instrumentContainer.replaceChildren(instruments);
    instrumentContainer.hidden = !hasInstruments;
  } else if (hasInstruments) section.append(instruments);
  if (!section.childElementCount && !hasInstruments) section.append(portfolioElement('p','IOL respondió, pero todavía no pudimos interpretar el detalle de esta cartera.','portfolio-note'));
  const lastUpdate = document.querySelector('[data-last-update]');
  if (lastUpdate) lastUpdate.replaceChildren(...(time ? [time] : []));
  else if (time) section.append(time);
  const status = document.querySelector('[data-sync-status]');
  if (status) status.hidden = true;
  container.replaceChildren(section);
  container.hidden = false;
  if (hasInstruments) {
    import('/assets/portfolio-charts.js').then(({renderPortfolioCharts}) => {
      if (instruments.isConnected) renderPortfolioCharts(instruments, data);
    }).catch(() => { /* The account summary remains usable while charts are unavailable. */ });
  }
}
const embeddedReport = document.querySelector('template[data-portfolio-payload]');
const reportContainer = document.querySelector('[data-broker-report]');
if (reportContainer && embeddedReport) {
  const snapshot = JSON.parse(embeddedReport.content.textContent);
  renderBrokerReport(reportContainer,snapshot.report,snapshot.asOf);
} else if (reportContainer?.querySelector('pre')) {
  renderBrokerReport(reportContainer,reportContainer.querySelector('pre').textContent,null);
}
if (document.querySelector('.broker[data-sync="true"]')) {
  function showSyncError(message, signedOut = false) {
    const summary = document.querySelector('.broker [data-sync-status]');
    if (!summary) return;
    const action = portfolioElement('a',signedOut ? 'Ingresar' : 'Ir a Mi cuenta');
    action.href = signedOut ? '/login' : '/account';
    summary.hidden = false;
    summary.replaceChildren(message + ' ',action);
  }
  const refreshButton = document.querySelector('.refresh-account');
  refreshButton.form.addEventListener('submit', () => {
    refreshButton.disabled = true;
    const status = document.querySelector('[data-sync-status]');
    status.textContent = 'Actualizando saldos…';
    status.hidden = false;
  });
  fetch('/account/sync',{ method:'POST' }).then(async response => {
    if (response.status === 200 && response.headers.get('content-type')?.includes('application/json')) {
      const {report,asOf} = await response.json();
      const container = document.querySelector('[data-broker-report]');
      renderBrokerReport(container,report,asOf);
    } else if (response.status === 200) location.reload();
    else if (response.status === 401) showSyncError('Tu sesión de IOLX venció.',true);
    else if (!response.ok) showSyncError((await response.json()).message);
  }).catch(() => showSyncError('No pudimos actualizar IOL. Tus carpetas siguen disponibles.'))
    .finally(() => { refreshButton.disabled = false; });
}
