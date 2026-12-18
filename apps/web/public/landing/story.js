const scenes = [...document.querySelectorAll('.scene')];
const header = document.querySelector('.masthead');
const navigation = document.querySelector('#chapters');
const menu = document.querySelector('.menu-toggle');
const previous = document.querySelector('#previous');
const next = document.querySelector('#next');
const controls = document.querySelector('.story-controls');
const number = document.querySelector('#number');
const hint = document.querySelector('.scroll-hint');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const pointer = matchMedia('(hover: hover) and (pointer: fine)');
let current = -1;
let frame = 0;

function setMenu(open) {
  menu.setAttribute('aria-expanded', String(open));
  header.classList.toggle('menu-open', open);
}

function selectScene(index) {
  if (index === current) return;
  scenes[current]?.classList.remove('active');
  current = index;
  const scene = scenes[index];
  scene.classList.add('active');
  for (const element of [header, controls]) {
    element.classList.toggle('on-night', scene.classList.contains('night'));
  }
  navigation.querySelector('[aria-current]')?.removeAttribute('aria-current');
  navigation.querySelector(`[href="#${scene.id}"]`)?.setAttribute('aria-current', 'location');
  number.textContent = String(index + 1).padStart(2, '0');
  previous.disabled = index === 0;
  hint.hidden = index !== 0;
  const last = index === scenes.length - 1;
  next.classList.toggle('restart', last);
  next.setAttribute('aria-label', last ? 'Volver al inicio' : 'Sección siguiente');
}

function renderScroll() {
  frame = 0;
  const height = window.innerHeight;
  const bounds = scenes.map(scene => scene.getBoundingClientRect());
  const index = bounds.findIndex(rect => rect.bottom > height / 2);
  if (index < 0) return;
  selectScene(index);
  const position = (index + 1 - bounds[index].top / height) / scenes.length;
  controls.style.setProperty('--progress', Math.min(1, Math.max(0, position)));
  scenes.forEach((scene, sceneIndex) => {
    const { top, bottom, height: size } = bounds[sceneIndex];
    const moving = !reducedMotion.matches && Math.abs(size - height) < 2 && bottom > 0 && top < height && Math.abs(top) > .5;
    scene.classList.toggle('moving', moving);
    if (!moving) return;
    scene.style.setProperty('--pin', `${-top}px`);
    scene.style.setProperty('--enter', Math.max(0, top / height));
    scene.style.setProperty('--exit', Math.max(0, -top / height));
  });
}

function scheduleRender() {
  if (!frame) frame = requestAnimationFrame(renderScroll);
}

function navigate(index, focus = false) {
  const target = scenes[index];
  if (!target) return;
  const jump = Math.abs(current - index) > 1;
  const move = () => {
    target.scrollIntoView({ behavior: jump || reducedMotion.matches ? 'instant' : 'smooth' });
    if (focus) target.focus({ preventScroll: true });
    if (location.hash !== `#${target.id}`) history.replaceState(null, '', `#${target.id}`);
    scheduleRender();
  };
  if (jump && !reducedMotion.matches && document.startViewTransition) {
    document.startViewTransition(move);
  } else {
    move();
  }
}

for (const link of document.querySelectorAll('a[href^="#"]')) {
  link.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    setMenu(false);
    navigate(scenes.findIndex(scene => `#${scene.id}` === link.hash), true);
  });
}
previous.addEventListener('click', () => navigate(current - 1));
next.addEventListener('click', () => navigate((current + 1) % scenes.length));
menu.addEventListener('click', () => {
  const open = !header.classList.contains('menu-open');
  setMenu(open);
  if (open) navigation.querySelector('a').focus();
});
document.addEventListener('click', event => {
  if (!header.contains(event.target)) setMenu(false);
});
header.addEventListener('focusout', event => {
  if (!header.contains(event.relatedTarget)) setMenu(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && header.classList.contains('menu-open')) {
    setMenu(false);
    menu.focus();
    return;
  }
  if (event.altKey || event.ctrlKey || event.metaKey || header.classList.contains('menu-open')) return;
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  if (scenes[current].offsetHeight > window.innerHeight + 1) return;
  event.preventDefault();
  if (!event.repeat) navigate(current + (event.key === 'ArrowDown' ? 1 : -1));
});

let wheelDistance = 0;
let lastWheelTime = 0;
let stepped = false;
window.addEventListener('wheel', event => {
  if (event.ctrlKey || event.metaKey || event.shiftKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
  if (header.classList.contains('menu-open') || scenes[current].offsetHeight > window.innerHeight + 1) return;
  const now = performance.now();
  if (now - lastWheelTime > 160 || wheelDistance * event.deltaY < 0) {
    wheelDistance = 0;
    stepped = false;
  }
  lastWheelTime = now;
  const units = [1, 16, window.innerHeight];
  wheelDistance += event.deltaY * units[event.deltaMode];
  const target = current + Math.sign(wheelDistance);
  if (!scenes[target]) return;
  event.preventDefault();
  if (stepped || Math.abs(wheelDistance) < 36) return;
  stepped = true;
  navigate(target);
}, { passive: false });

for (const demo of document.querySelectorAll('[data-demo]')) {
  const buttons = demo.querySelectorAll('.choices button');
  const panels = demo.querySelectorAll('[data-panel]');
  buttons.forEach((button, index) => {
    button.addEventListener('click', () => {
      buttons.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
      panels.forEach((panel, panelIndex) => { panel.hidden = panelIndex !== index; });
    });
  });
}

window.addEventListener('pointermove', event => {
  if (current !== 0 || !pointer.matches || reducedMotion.matches) return;
  scenes[0].style.setProperty('--look-x', event.clientX / window.innerWidth - .5);
  scenes[0].style.setProperty('--look-y', event.clientY / window.innerHeight - .5);
});
window.addEventListener('scroll', scheduleRender, { passive: true });
window.addEventListener('resize', scheduleRender);
reducedMotion.addEventListener('change', scheduleRender);
new ResizeObserver(scheduleRender).observe(document.querySelector('main'));
renderScroll();
