import { renderGrowthChart } from './growth-chart.js';

const page = document.querySelector('.folder-detail');
const panel = () => page.querySelector('.folder-growth');
const values = () => page.querySelector('[data-folder-values]');
const picker = () => panel().querySelector('select[name="growth"]');
const refresh = () => panel().querySelector('[data-growth-refresh]');
const status = message => { panel().querySelector('[data-growth-status]').textContent = message; };
const cadence = 60_000;
let checking = false;
let switching;
let lastCheck = 0;

function activate() {
  const container = panel().querySelector('.growth-visual');
  if (container) {
    const points = JSON.parse(container.querySelector('template').content.textContent);
    renderGrowthChart(container,points,container.dataset.currency);
  }
  panel().querySelector('form button').hidden = true;
  refresh().hidden = false;
  status(panel().dataset.sync === 'true' ? 'Consultamos tus posiciones cada minuto.' : 'Revisamos los cambios cada minuto.');
}

async function loadValues(url, options) {
  const response = await fetch(url,options);
  if (response.status === 204) return null;
  if (response.redirected || response.status === 401 || response.status === 404) {
    throw new Error('Volvé a ingresar para ver la carpeta.');
  }
  if (!response.ok) throw new Error();
  const result = new DOMParser().parseFromString(await response.text(),'text/html');
  const next = result.querySelector('[data-folder-values]');
  if (!next?.querySelector('.folder-growth')) throw new Error();
  return next;
}

async function showSeries(url, fromList) {
  switching?.abort();
  const controller = new AbortController();
  switching = controller;
  panel().setAttribute('aria-busy','true');
  status('Cargando evolución…');
  try {
    const next = await loadValues(url,{signal:controller.signal});
    if (controller.signal.aborted) return;
    panel().replaceWith(next.querySelector('.folder-growth'));
    activate();
    history.replaceState(null,'',url);
    if (fromList) {
      panel().focus({preventScroll:true});
      panel().scrollIntoView({block:'start'});
    } else {
      picker().focus({preventScroll:true});
    }
  } catch {
    if (controller.signal.aborted) return;
    picker().form.reset();
    status('No pudimos mostrar esa evolución. Volvé a elegirla.');
  } finally {
    if (!controller.signal.aborted) {
      switching = undefined;
      panel().removeAttribute('aria-busy');
    }
  }
}

function editing() {
  return page.querySelector('dialog[open], .lot-edit[open], .lot-body form:focus-within, .folder-settings[open]') ||
    [...page.querySelectorAll('.lot-body input[name="price"],.lot-body select')].some(input => input.value);
}

async function checkValues(manual = false) {
  if (checking || switching || document.hidden || (!manual && (editing() || Date.now() - lastCheck < cadence))) return;
  checking = true;
  lastCheck = Date.now();
  const current = panel();
  const button = refresh();
  const clock = new Intl.DateTimeFormat('es-AR',{timeZone:'America/Argentina/Buenos_Aires',timeStyle:'short',hourCycle:'h23'});
  button.setAttribute('aria-busy','true');
  if (manual) status('Consultando valores…');
  let warning;
  try {
    if (current.dataset.sync === 'true') {
      const sync = await fetch('/account/sync',{method:'POST'});
      if (!sync.ok) warning = sync.status === 401 ? 'Tu sesión venció.' : (await sync.json()).message;
    }
    const next = await loadValues(location.href,{headers:{'X-Folder-Version':values().dataset.folderValues}});
    if (switching || current !== panel()) return;
    if (next) {
      if (editing() || (!manual && values().contains(document.activeElement) && document.activeElement !== button)) {
        status('Hay valores nuevos. Al terminar, tocá Actualizar.');
        return;
      }
      for (const selector of ['.growth-method','.growth-records','.folder-lot']) {
        const updated = next.querySelectorAll(selector);
        values().querySelectorAll(selector).forEach((item,index) => {
          if (updated[index]) updated[index].open = item.open;
        });
      }
      const metric = values().querySelector('[name="memberMetric"]:checked')?.value;
      if (metric === 'contributed') next.querySelector('[value="contributed"]').checked = true;
      const focused = document.activeElement === button;
      values().replaceWith(next);
      activate();
      if (focused) refresh().focus({preventScroll:true});
    }
    if (manual || warning || next) {
      status(warning || (next ? 'Valores actualizados' : 'Sin cambios')+' · '+clock.format(new Date())+' h');
    }
  } catch {
    if (current === panel()) status('No pudimos actualizar. Conservamos los últimos valores.');
  } finally {
    button.removeAttribute('aria-busy');
    checking = false;
  }
}

page.addEventListener('change',event => {
  if (event.target !== picker()) return;
  const url = new URL(location.pathname,location.origin);
  url.searchParams.set('growth',picker().value);
  url.hash = 'evolution';
  showSeries(url,false);
});
page.addEventListener('click',event => {
  if (event.target.closest('[data-growth-refresh]')) return checkValues(true);
  const link = event.target.closest('a[href$="#evolution"]');
  if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  showSeries(link.href,true);
});
activate();
checkValues();
setInterval(() => checkValues(),cadence);
document.addEventListener('visibilitychange',() => checkValues());
