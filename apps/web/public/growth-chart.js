const timeZone = 'America/Argentina/Buenos_Aires';
const shortDate = new Intl.DateTimeFormat('es-AR', { timeZone, dateStyle:'short' });
const shortTime = new Intl.DateTimeFormat('es-AR', { timeZone, hourCycle:'h23', timeStyle:'short' });
const preciseTime = new Intl.DateTimeFormat('es-AR', { timeZone, hourCycle:'h23', timeStyle:'medium' });
const timestamp = new Intl.DateTimeFormat('es-AR', { timeZone, hourCycle:'h23', dateStyle:'short', timeStyle:'medium' });
const money = new Intl.NumberFormat('es-AR', { useGrouping:'always', minimumFractionDigits:2, maximumFractionDigits:2 });
const compact = new Intl.NumberFormat('es-AR', { notation:'compact', maximumFractionDigits:2 });

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function svg(tag, attributes) {
  const node = document.createElementNS('http://www.w3.org/2000/svg',tag);
  for (const [name,value] of Object.entries(attributes)) node.setAttribute(name,value);
  return node;
}

function amountScale(points) {
  let low = Infinity;
  let high = -Infinity;
  for (const {value,basis} of points) {
    for (const amount of [value,basis]) {
      if (amount === null) continue;
      low = Math.min(low,Number(amount));
      high = Math.max(high,Number(amount));
    }
  }
  const range = high - low;
  const ticks = range === 0 ? [high] : [high, low + range / 2, low];
  const labels = ticks.map(value => compact.format(value));
  const detailed = ticks.map(value => money.format(value));
  const unique = new Set(labels).size === labels.length ? labels : detailed;
  return {
    labels: new Set(unique).size === unique.length ? unique : [detailed[0],detailed.at(-1)],
    y: amount => range === 0 ? 50 : (high - Number(amount)) / range * 100,
  };
}

function drawSeries(plot, points, field, x, y) {
  const commands = [];
  const markers = [];
  for (const [index,point] of points.entries()) {
    if (point[field] === null) continue;
    const start = points[index-1]?.[field] == null;
    const end = points[index+1]?.[field] == null;
    const left = x(index);
    const top = y(point[field]);
    if (start) commands.push('M'+left+' '+top);
    else if (field === 'basis') commands.push('H'+left+'V'+top);
    else commands.push('L'+left+' '+top);
    if ((start && end) || (field === 'value' && (start || end))) {
      markers.push(svg('circle',{cx:left+'%',cy:top+'%',r:field === 'basis' ? 3 : 4}));
    }
  }
  const group = svg('g',{class:'growth-'+field});
  const lines = svg('svg',{viewBox:'0 0 100 100',preserveAspectRatio:'none',overflow:'visible'});
  lines.append(svg('path',{d:commands.join(' '),'vector-effect':'non-scaling-stroke'}));
  group.append(lines,...markers);
  plot.append(group);
}

function enableInspection(frame, plot, points, currency, x, y) {
  const cursor = svg('g',{class:'growth-cursor',visibility:'hidden'});
  const rule = svg('line',{y1:0,y2:'100%'});
  const dot = svg('circle',{r:5});
  cursor.append(rule,dot);
  plot.append(cursor);
  const tooltip = element('div','growth-tooltip');
  tooltip.hidden = true;
  tooltip.setAttribute('aria-hidden','true');
  frame.append(tooltip);
  const last = points.length - 1;
  let selected = last;
  frame.setAttribute('role','slider');
  frame.setAttribute('aria-label','Evolución del capital por fecha');
  frame.setAttribute('aria-valuemin','1');
  frame.setAttribute('aria-valuemax',String(points.length));
  frame.tabIndex = 0;
  const format = amount => amount === null ? 'Sin dato' : currency+' '+money.format(amount);
  function select(index) {
    if (selected === index && !tooltip.hidden) return;
    selected = index;
    const point = points[index];
    const time = timestamp.format(new Date(point.recordedAt))+' h';
    const value = 'Valor · '+format(point.value);
    const basis = 'Base · '+format(point.basis);
    frame.setAttribute('aria-valuenow',String(index+1));
    frame.setAttribute('aria-valuetext',[time,value,basis].join('. '));
    const left = x(index)+'%';
    rule.setAttribute('x1',left);
    rule.setAttribute('x2',left);
    dot.setAttribute('cx',left);
    dot.setAttribute('cy',point.value === null ? '0' : y(point.value)+'%');
    dot.setAttribute('visibility',point.value === null ? 'hidden' : 'inherit');
    cursor.setAttribute('visibility','visible');
    tooltip.replaceChildren(element('span','growth-date',time),element('b','growth-price',value),element('span','growth-base',basis));
    tooltip.classList.toggle('growth-tooltip-bottom',point.value !== null && y(point.value) < 50);
    tooltip.classList.toggle('growth-tooltip-right',x(index) < 50);
    tooltip.hidden = false;
  }
  function hide() {
    tooltip.hidden = true;
    cursor.setAttribute('visibility','hidden');
  }
  function inspect(event) {
    const bounds = plot.getBoundingClientRect();
    const position = (event.clientX - bounds.left) / bounds.width * 100;
    let lower = 0;
    let upper = last;
    while (lower < upper) {
      const middle = Math.floor((lower + upper) / 2);
      if (position <= (x(middle) + x(middle+1)) / 2) upper = middle;
      else lower = middle + 1;
    }
    select(lower);
  }
  select(last);
  hide();
  frame.addEventListener('focus',() => select(selected));
  frame.addEventListener('blur',hide);
  frame.addEventListener('pointerdown',event => {
    frame.focus({preventScroll:true});
    inspect(event);
  });
  frame.addEventListener('pointermove',inspect);
  frame.addEventListener('pointerleave',event => {
    if (event.pointerType === 'mouse' && !frame.matches(':focus-visible')) hide();
  });
  frame.addEventListener('keydown',event => {
    if (event.key === 'Escape') return hide();
    const actions = {ArrowLeft:selected-1, ArrowDown:selected-1, ArrowRight:selected+1, ArrowUp:selected+1, Home:0, End:last};
    if (!Object.hasOwn(actions,event.key)) return;
    event.preventDefault();
    select(Math.max(0,Math.min(last,actions[event.key])));
  });
}

export function renderGrowthChart(container, points, currency) {
  const legend = element('div','growth-legend');
  const keys = element('div','growth-keys');
  keys.append(element('span','growth-value','Valor'),element('span','growth-basis','Capital inicial y aportes'));
  legend.append(keys,element('b','growth-unit',currency));
  const times = points.map(point => Date.parse(point.recordedAt));
  const first = times[0];
  const last = times.at(-1);
  const x = index => last === first ? 50 : (times[index] - first) / (last - first) * 100;
  const {labels,y} = amountScale(points);
  const frame = element('div','growth-chart');
  const axis = element('div','growth-scale');
  const plot = svg('svg',{class:'growth-plot','aria-hidden':'true'});
  labels.forEach((label,index) => {
    axis.append(element('span','growth-tick',label));
    const at = labels.length === 1 ? '50%' : index * 100 / (labels.length - 1) + '%';
    plot.append(svg('line',{x1:'0%',x2:'100%',y1:at,y2:at}));
  });
  drawSeries(plot,points,'basis',x,y);
  drawSeries(plot,points,'value',x,y);
  const dates = element('div','growth-dates');
  const sameDay = shortDate.format(first) === shortDate.format(last);
  const format = !sameDay ? shortDate : shortTime.format(first) === shortTime.format(last) ? preciseTime : shortTime;
  dates.append(element('span','growth-tick',format.format(first)),element('span','growth-tick',format.format(last)));
  frame.append(axis,plot,dates);
  enableInspection(frame,plot,points,currency,x,y);
  container.replaceChildren(legend,frame);
}
