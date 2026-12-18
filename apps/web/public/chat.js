const room = document.querySelector('.chat-room');
const form = room.querySelector('.chat-compose');
const input = form.elements.message;
const send = form.querySelector('button');
const log = room.querySelector('.chat-log');
const welcome = room.querySelector('[data-chat-welcome]');
const avatar = welcome.querySelector('.discover-tori');
const scroller = room.querySelector('[data-chat-scroll]');
const status = room.querySelector('.chat-status');
const errorMessage = room.querySelector('.chat-error');
const latest = room.querySelector('.chat-latest');
const desktop = matchMedia('(pointer:fine)');
const timestamp = new Intl.DateTimeFormat('es-AR',{
  timeZone:'America/Argentina/Buenos_Aires',dateStyle:'short',timeStyle:'short',hourCycle:'h23',
});
let thread;
let busy = true;

function updateComposer() {
  send.disabled = busy || !input.value.trim();
  if (!CSS.supports('field-sizing','content')) {
    input.rows = 1;
    input.rows = Math.max(1,Math.ceil((input.scrollHeight - 20) / 24));
  }
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function appendLine(parent, line) {
  const parts = /(\*\*|__)(.+?)\1|\*([^*]+)\*|`([^`]+)`|\b(?:ARS|USD) [+\-−]?\d+(?:[.,]\d+)*\b/g;
  let cursor = 0;
  for (const match of line.matchAll(parts)) {
    parent.append(line.slice(cursor,match.index));
    const [,,bold,italic,plain] = match;
    if (bold) parent.append(element('strong',bold));
    else if (italic) parent.append(element('em',italic));
    else if (plain) parent.append(plain);
    else parent.append(element('strong',match[0],'chat-amount'));
    cursor = match.index + match[0].length;
  }
  parent.append(line.slice(cursor));
}

function appendAnswer(turn, text) {
  let block;
  for (const line of text.trim().split(/\r?\n/)) {
    if (!line.trim() || /^\s*`{3}/.test(line)) {
      block = undefined;
      continue;
    }
    const marker = line.match(/^\s*(?:[-*•]|(\d+)[.)])\s+/);
    const tag = marker ? (marker[1] ? 'ol' : 'ul') : 'p';
    if (block?.localName !== tag) {
      block = element(tag);
      turn.append(block);
    }
    if (marker) {
      const item = element('li');
      if (marker[1]) item.value = Number(marker[1]);
      appendLine(item,line.slice(marker[0].length));
      block.append(item);
    } else {
      if (block.childNodes.length) block.append(element('br'));
      appendLine(block,line.replace(/^#{1,6}\s+|^>\s+/,''));
    }
  }
}

function messageTurn(role, text, cachedAt) {
  const user = role === 'user';
  const turn = element('section',null,user ? 'chat-turn chat-user' : 'chat-turn chat-assistant');
  turn.setAttribute('role','group');
  turn.setAttribute('aria-label',user ? 'Vos' : 'Tori');
  if (user) turn.append(element('p',text));
  else {
    const author = element('div','Tori','chat-author');
    author.setAttribute('aria-hidden','true');
    author.prepend(avatar.cloneNode(true));
    turn.append(author);
    appendAnswer(turn,text);
    if (cachedAt) {
      const date = new Date(cachedAt);
      const when = Number.isFinite(date.getTime()) ? ' · '+timestamp.format(date)+' h' : '';
      turn.append(element('small','Última consulta'+when,'chat-source'));
    }
  }
  return turn;
}

function nearEnd() {
  return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 56;
}
function updateLatest() {
  latest.hidden = !log.childElementCount || nearEnd();
}
function showTurn(turn) {
  const top = turn.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
  scroller.scrollTop += top - 12;
  updateLatest();
}
latest.addEventListener('click',() => {
  scroller.focus({preventScroll:true});
  scroller.scrollTo({top:scroller.scrollHeight,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
});
scroller.addEventListener('scroll',updateLatest);
new ResizeObserver(updateLatest).observe(scroller);

async function loadHistory() {
  try {
    const response = await fetch(room.dataset.history);
    if (!response.ok) throw new Error();
    const result = await response.json();
    thread = result.thread;
    log.replaceChildren(...result.messages.map(turn => messageTurn(turn.role,turn.content,turn.cachedAt)));
  } catch {
    errorMessage.textContent = 'No pudimos cargar el historial. Recargá la página.';
  } finally {
    welcome.hidden = Boolean(log.childElementCount);
    status.textContent = '';
    if (log.lastElementChild) showTurn(log.lastElementChild);
    log.setAttribute('aria-live','polite');
    busy = false;
    updateComposer();
  }
}

async function ask(message) {
  if (busy || !message) return;
  busy = true;
  updateComposer();
  welcome.hidden = true;
  errorMessage.textContent = '';
  const question = messageTurn('user',message);
  question.classList.add('chat-new');
  log.append(question);
  status.textContent = 'Consultando…';
  scroller.scrollTop = scroller.scrollHeight;
  if (desktop.matches) input.focus({preventScroll:true});
  try {
    const data = new URLSearchParams({message});
    if (thread) data.set('thread',thread);
    const response = await fetch(form.action,{method:'POST',body:data});
    const result = await response.json();
    if (!response.ok || !result.answer) {
      errorMessage.textContent = result.error || 'No pudimos completar la consulta. Volvé a intentar.';
      return;
    }
    const follow = nearEnd();
    thread = result.thread;
    const answer = messageTurn('assistant',result.answer,result.cachedAt);
    answer.classList.add('chat-new');
    status.textContent = '';
    log.append(answer);
    if (follow) showTurn(answer);
  } catch {
    errorMessage.textContent = 'No pudimos conectar. Volvé a enviar la pregunta.';
  } finally {
    if (errorMessage.textContent) {
      if (!input.value.trim()) {
        question.remove();
        welcome.hidden = Boolean(log.childElementCount);
        input.value = message;
      } else {
        question.append(element('small','No se pudo enviar','chat-failed'));
      }
    }
    status.textContent = '';
    busy = false;
    updateComposer();
    updateLatest();
  }
}

form.addEventListener('submit',event => {
  event.preventDefault();
  const message = input.value.trim();
  if (busy || !message) return;
  input.value = '';
  ask(message);
});
input.addEventListener('input',updateComposer);
input.addEventListener('keydown',event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && desktop.matches) {
    event.preventDefault();
    form.requestSubmit();
  }
});
for (const choice of welcome.querySelectorAll('button')) {
  choice.addEventListener('click',() => ask(choice.textContent));
}
loadHistory();
