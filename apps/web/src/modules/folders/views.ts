import { toriDownloadPath } from '../../shared/links.js';
import { Decimal } from 'decimal.js';
import type { Purchase } from '../../shared/purchases.js';
import { formatQuantity } from './allocation.js';
import { credentialLifetimeDays } from './store.js';
import { positionUnitValue, sharedContributions, type Folder, type Person, type Portfolio, type Position, type Summary } from './model.js';
import { escape, memberLabel, money, when } from './presentation.js';
import { growthPanel, growthResult, type FolderGrowth } from './growth-view.js';
import { discoverTools, huggingTori, tori } from './discover.js';

export { escape };
const button = (label: string) => `<button class="cta">${label}</button>`;
export const link = (url: string, label: string, primary = false) => `<a class="${primary ? 'cta' : 'secondary'}" href="${escape(url)}">${label}</a>`;
const field = (name: string, label: string, attributes: string) => `<label>${label}<input name="${name}" ${attributes}></label>`;
const form = (path: string, content: string) => `<form action="${escape(path)}" method="post">${content}</form>`;
const brand = '<a class="brand" href="/" aria-label="IOLX, inicio"><img src="/assets/landing/brand.svg" width="88" height="33" alt="IOLX"></a>';

function desktopPet() {
  const trigger = `<button type="button" class="pet-trigger" aria-haspopup="dialog" aria-controls="pet-dialog">
    ${huggingTori}
    <span class="pet-label">
    <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <path d="M12 3v12m-5-5 5 5 5-5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>
    </svg>Descargá Tori</span></button>`;
  const dialog = `<dialog class="pet-dialog" id="pet-dialog" aria-labelledby="pet-title">
    <form method="dialog"><button aria-label="Cerrar" autofocus>×</button></form>
    <div class="pet-preview">${tori}</div>
    <div class="pet-copy"><h2 id="pet-title">Tori en tu escritorio</h2>
      <p>Para Mac con Apple Silicon y macOS 14 o posterior. Descomprimí el ZIP y mové Tori a Aplicaciones.</p>
      ${link(toriDownloadPath,'Descargar para Mac',true)}
      <small class="pet-release">Beta sin notarizar. macOS puede bloquear la apertura.</small>
    </div></dialog>`;
  return { trigger, dialog };
}

function initials(name: string) {
  if (name === 'Perfil IOL') return '';
  return name.trim().split(/\s+/).slice(0,2).map(word => Array.from(word)[0]).join('').toLocaleUpperCase('es-AR');
}

function icon(path: string) {
  return `<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
}

function workspaceNavigation(user: Person, chatFolderId?: string) {
  const pet = desktopPet();
  const name = user.name === 'Perfil IOL' ? '' : user.name.trim();
  const avatar = initials(name);
  return `<header class="workspace-rail">
    <div class="rail-brand">${brand}</div>
    <nav class="rail-links" aria-label="Navegación principal">
      <a href="/chat${chatFolderId ? '?folder='+encodeURIComponent(chatFolderId) : ''}" data-destination="chat">
        ${icon('M6 10C2 9 1 6 2 2q1 4 6 4a9 9 0 0 1 8 0q5 0 6-4c1 4 0 7-4 8v3q0 2-1 3M6 10v3q0 2 1 3M9 10v1m6-1v1M9 15h6a3.5 3.5 0 0 1 0 7H9a3.5 3.5 0 0 1 0-7M10 18.5h.1m3.9 0h.1')}Tori</a>
      <a href="/" data-destination="home">${icon('M3 10 12 3l9 7v9a2 2 0 0 1-2 2h-5v-7h-4v7H5a2 2 0 0 1-2-2z')}Inicio</a>
      <a href="/folders" data-destination="folders">${icon('M2 6a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z M2 10h20')}Carpetas</a>
      ${pet.trigger}
      <a href="/account" data-destination="account" class="rail-account">
        <span class="account-avatar${avatar ? '' : ' profile-icon'}" aria-hidden="true">${escape(avatar)}</span>
        <span class="account-name">${name ? '<b>'+escape(name)+'</b>' : ''}<span>Mi cuenta</span></span>
      </a>
    </nav>${pet.dialog}
  </header>`;
}

export function layout(title: string, content: string, user?: Person, screen?: 'dashboard' | 'folders' | 'folder-detail' | 'account-overview' | 'forms' | 'chat' | 'auth', chatFolderId?: string) {
  const styles = screen === 'dashboard' ? ['dashboard','account-overview']
    : screen === 'folders' ? ['dashboard']
    : screen === 'folder-detail' ? ['folder-detail','growth-chart'] : screen ? [screen] : [];
  return `<!doctype html><html lang="es-AR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>IOLX · ${escape(title)}</title><link rel="stylesheet" href="/assets/style.css"><link rel="stylesheet" href="/assets/folders.css">${styles.map(name => `<link rel="stylesheet" href="/assets/${name}.css">`).join('')}<script defer src="/assets/folders.js"></script></head>
  <body class="workspace${user ? ' signed-in' : ''}"><a href="#contenido" class="skip-link">Saltar al contenido</a>
  ${user ? workspaceNavigation(user,chatFolderId) : `<header><div class="bar">${brand}${screen === 'auth' ? '' : '<span class="section-name">Inversiones</span>'}</div></header>`}
  <main id="contenido" tabindex="-1" class="workspace-main">${content}<p class="feedback" role="status"></p></main></body></html>`;
}
export function renderChat(user: Person, folder?: Folder) {
  const scope = folder ? '?folder='+encodeURIComponent(folder.id) : '';
  const back = folder ? `<a href="/folders/${encodeURIComponent(folder.id)}"><span aria-hidden="true">←</span> Volver a la carpeta</a>` : '';
  const chart = 'M3 19V5 M3 19h18 M7 15l5-6 3 3 6-8 M16 4h5v5';
  const target = 'M21 12a9 9 0 1 1-9-9 M17 12a5 5 0 1 1-5-5 M12 12l8-8 M20 4v4 M20 4h-4';
  const allocation = 'M10 3a9 9 0 1 0 11 11H10Z M14 3v7h7a8 8 0 0 0-7-7Z';
  const holdings = 'M4 9h16v11H4z M6 5h12 M8 2h8 M10 13h4';
  const prompts: [string,string][] = folder
    ? [[chart,'¿Cuánto creció mi capital?'], [target,'¿Cuánto falta para la meta?'],
      [holdings,'¿Qué inversiones compartimos?'], [allocation,'¿Cómo se reparte la carpeta?']]
    : [['M3 7h18v13H3V7l14-4v4 M21 11h-6v5h6','¿Qué saldo tengo disponible?'], [allocation,'¿Qué posiciones tengo?'],
      ['M12 3v12 M7 10l5 5 5-5 M4 15v5h16v-5','¿Cuánto puedo retirar hoy?'], [target,'¿Cuánto falta para mis metas?']];
  return layout('Tori', `<section class="chat-room" aria-labelledby="chat-title" data-history="/chat/history${scope}">
    <header class="chat-heading">${back}<h1 id="chat-title">Tori${folder ? ' · '+escape(folder.name) : ''}</h1></header>
    <div class="chat-scroll" data-chat-scroll tabindex="0" role="region" aria-label="Mensajes y sugerencias">
      <section class="chat-welcome" data-chat-welcome hidden>
        ${tori}<h2>¿Qué querés consultar?</h2>
        <div class="chat-prompts">
          ${prompts.map(([path,prompt]) => `<button type="button">${icon(path)}${prompt}</button>`).join('')}
        </div>
      </section>
      <div class="chat-log" role="log" aria-label="Conversación" aria-live="off"></div>
      <p class="chat-status" role="status">Cargando conversación…</p>
    </div>
    <div class="chat-actions">
      <button class="chat-latest" type="button" hidden aria-label="Ir al último mensaje">${icon('M12 4v16 M5 13l7 7 7-7')}</button>
      <p class="chat-error" role="alert"></p>
    </div>
    <form class="chat-compose" action="/chat/questions${scope}" method="post">
      <label for="chat-message" class="sr-only">Tu pregunta</label>
      <textarea id="chat-message" name="message" rows="1" maxlength="1200" required placeholder="Preguntale a Tori…" autocomplete="off"></textarea>
      <button type="submit" aria-label="Enviar pregunta" disabled>${icon('M12 20V4 M5 11l7-7 7 7')}</button>
    </form>
    <script defer src="/assets/chat.js"></script></section>`, user, 'chat', folder?.id);
}
function deviceAccess(intent: 'register' | 'login', label: string, invite = '') {
  return `<form data-passkey="${intent}" data-invite="${escape(invite)}" hidden>
    <button type="submit" class="secondary">${escape(label)}</button><p role="status"></p></form>`;
}
const deviceScript = '<script defer src="/assets/passkeys.js"></script>';

function emailAccess(signup: boolean, invite: string) {
  const suffix = invite ? '?invite='+encodeURIComponent(invite) : '';
  return `<form id="email-access" method="post" action="${signup ? '/register' : '/login'}${escape(suffix)}">
    ${field('email','Correo electrónico','type="email" required autocomplete="email"')}
    ${field('password','Contraseña',`type="password" required ${signup ? 'minlength="8" autocomplete="new-password" aria-describedby="password-hint"' : 'autocomplete="current-password"'}`)}
    ${signup ? '<p id="password-hint">Usá al menos 8 caracteres.</p>' : ''}
    ${button(signup ? 'Crear cuenta' : 'Iniciar sesión')}</form>`;
}

function authLayout(title: string, content: string) {
  const art = `<div class="auth-art" aria-hidden="true">
    <i class="orbit"></i><i class="orbit"></i>
    <img class="auth-tori" src="/assets/landing/tori.webp" alt="">
    <img class="auth-coin" src="/assets/landing/coin.webp" alt="">
    <img class="auth-rise" src="/assets/landing/rise.webp" alt="">
    <img class="auth-star" src="/assets/landing/star.webp" alt="">
  </div>`;
  return layout(title, `<div class="auth-stage">${content}${art}</div>`, undefined, 'auth');
}

export function authView(signup: boolean, invite: string, message = '', showAlternatives = false) {
  const suffix = invite ? '?invite=' + encodeURIComponent(invite) : '';
  const alternatives = '/login?method=other' + (invite ? '&invite='+encodeURIComponent(invite) : '');
  const alert = message ? '<p role="alert">'+escape(message)+'</p>' : '';
  if (!signup && !showAlternatives) {
    return authLayout('Ingresá a IOLX', `<section class="auth auth-entry">
      <h1>Ingresá a <span>IOLX</span></h1>
      ${invite ? '<p>Al ingresar, volvés a la invitación. Ahí podés elegir «Unirme».</p>' : ''}
      ${alert}${form('/signin/iol'+suffix,button('Ingresar con IOL'+icon('M5 19 19 5M5 5h14v14')))}
      <a class="auth-text-link" href="${escape(alternatives)}">Ingresar sin conectar IOL</a></section>`);
  }
  const title = signup ? 'Creá tu cuenta' : 'Ingresá sin conectar IOL';
  return authLayout(title,`<section class="auth auth-methods"><a class="auth-text-link auth-back" href="${escape('/login'+suffix)}">← Volver al ingreso</a>
    <h1>${title}</h1>${invite ? '<p>Al ingresar, volvés a la invitación.</p>' : ''}
    ${alert}${deviceScript}
    ${signup ? field('name','Tu nombre','id="profile-name" form="email-access" required maxlength="60" autocomplete="name"') : ''}
    ${deviceAccess(signup ? 'register' : 'login',signup ? 'Crear perfil con mi dispositivo' : 'Entrar con mi dispositivo',invite)}
    <details open><summary>${signup ? 'Registrarme con correo' : 'Ingresar con correo'}</summary>${emailAccess(signup,invite)}</details>
    <a class="auth-text-link" href="${escape(signup ? alternatives : '/register'+suffix)}">${signup ? 'Ya tengo cuenta' : 'Crear una cuenta sin IOL'}</a></section>`);
}
function invitationSettings(folder: Folder) {
  const active = Boolean(folder.invitation);
  const description = active ? 'Los enlaces dejan de funcionar. Los integrantes mantienen el acceso.'
    : 'Los enlaces anteriores ya no funcionan.';
  return `<details class="folder-settings"><summary>Administrar invitaciones</summary>
    <p>${description}</p>
    ${form('/folders/'+folder.id+'/invitation', `<input type="hidden" name="state" value="${active ? 'disabled' : 'active'}"><button type="submit" class="secondary">${active ? 'Desactivar todos los enlaces' : 'Crear enlaces nuevos'}</button>`)}</details>`;
}
function inviteChannels(folder: Folder, viewer: string) {
  const sender = folder.members.find(member => member.id === viewer);
  const identity = sender?.name === 'Perfil IOL'
    ? '<a class="auth-text-link" href="/account#profile-name">Elegí qué nombre mostrar al invitar</a>' : '';
  return `<p class="invite-scope">Quien tenga el enlace puede sumarse y ver las inversiones de esta carpeta. Cualquier integrante puede invitar.</p>
    ${identity}
    <label class="invite-link-label">Enlace de invitación<input type="text" readonly data-invite-url spellcheck="false" autocomplete="off"></label>
    <div class="invite-channels"><button class="cta" type="button" data-copy-invite>Copiar enlace</button><a class="secondary" target="_blank" rel="noopener noreferrer" data-whatsapp>WhatsApp</a></div>
    <p class="invite-result" role="status"></p>
    ${folder.owner === viewer ? invitationSettings(folder) : ''}`;
}
function invitePath(folder: Folder, viewer: string) {
  return '/invite/' + (folder.memberInvites?.[viewer] ?? folder.invitation);
}
function folderCreated(folder: Folder, viewer: string) {
  if (!folder.invitation) return '';
  return `<section class="panel folder-created" data-invite-path="${escape(invitePath(folder,viewer))}" data-folder-name="${escape(folder.name)}">
    <p class="created-notice" role="status"><span aria-hidden="true">✓</span> Carpeta creada</p>
    <h2>Invitá a alguien</h2>${inviteChannels(folder,viewer)}</section>`;
}
function inviteButton(folder: Folder, viewer: string, label = 'Invitar') {
  if (!folder.invitation) return '<span class="invite-inactive">Invitaciones desactivadas</span>';
  const path = invitePath(folder,viewer);
  const dialog = 'share-' + folder.id;
  const name = escape(folder.name);
  return `<div class="invite-control" data-invite-path="${escape(path)}" data-folder-name="${name}">
    <button type="button" class="secondary share" data-open-invite aria-haspopup="dialog" aria-controls="${dialog}" aria-label="${label} · ${name}"><span class="invite-chain" aria-hidden="true"></span>${label}</button>
    <button type="button" class="secondary invite-options" data-quick-copy aria-label="Copiar enlace de ${name}" title="Copiar enlace"><span class="copy-icon" aria-hidden="true"></span></button>
    <dialog id="${dialog}" class="invite-dialog" aria-labelledby="${dialog}-title">
      <div class="invite-dialog-top"><i class="folder-icon" aria-hidden="true"></i><button class="secondary invite-close" type="button" data-close-invite aria-label="Cerrar invitación">×</button></div>
      <h2 id="${dialog}-title">Invitá a ${name}</h2>${inviteChannels(folder,viewer)}
    </dialog></div>`;
}
export function portfolioSnapshot(portfolio: Portfolio) {
  return {
    report: JSON.stringify({ currency: portfolio.currency ?? 'ARS', portfolio_valuation: portfolio.total, ...portfolio.accountSummary,
      usAccount: portfolio.usAccount, unavailableMarkets: portfolio.unavailableMarkets,
      positions: portfolio.positions.map(({ country, symbol, name, quantity, currency, price, value, valuation_currency, portfolio_weight_percent }) => ({ country, symbol, name, quantity, currency, price, value, valuation_currency, portfolio_weight_percent })) }),
    asOf: portfolio.asOf,
  };
}
function dashboardFolder(folder: Folder, summary: Summary, viewer: string) {
  const memberCount = folder.members.length;
  const share = money(summary.mine, folder.currency);
  const avatars = folder.members.slice(0,3).map(member =>
    `<b>${escape(initials(member.name)) || icon('M20 21v-2a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5v2 M16 7a4 4 0 1 0-8 0 4 4 0 1 0 8 0')}</b>`).join('');
  const memberLabel = memberCount === 1 ? '1 integrante' : memberCount + ' integrantes';
  const goalPercent = summary.goal ? Decimal.min(100, new Decimal(summary.total).times(100).div(summary.goal)).toDecimalPlaces(1) : null;
  const progressLabel = goalPercent?.toFixed().replace('.', ',');
  const goal = goalPercent && summary.goal ? `<div class="home-goal">
    <div><span>Meta · ${money(summary.goal, folder.currency)}</span><b>${progressLabel}%${summary.incomplete ? ' parcial' : ''}</b></div>
    <progress value="${goalPercent.toFixed()}" max="100" aria-label="Avance hacia la meta de ${escape(folder.name)}"></progress>
  </div>` : '';
  return `<section class="home-folder" aria-labelledby="folder-${folder.id}">
    <div class="home-folder-link">
      <div class="home-folder-top">
        <span class="home-folder-mark" aria-hidden="true"><i class="folder-icon"></i></span>
        <h3 id="folder-${folder.id}"><a class="home-folder-title" href="/folders/${folder.id}">${escape(folder.name)}</a></h3>
        ${icon('M5 19 19 5M5 5h14v14')}
      </div>
      <dl class="home-folder-values">
        <div><dt>${summary.incomplete ? 'Total compartido parcial' : 'Total compartido'}</dt><dd>${money(summary.total,folder.currency)}</dd></div>
        <div><dt>${summary.incomplete ? 'Mi parte (parcial)' : 'Mi parte'}</dt><dd>${share}</dd></div>
      </dl>
      ${goal}
    </div>
    <div class="home-folder-actions">
      <span class="home-members"><span aria-hidden="true">${avatars}</span>${memberLabel}</span>
      ${inviteButton(folder,viewer)}
    </div>
  </section>`;
}

type FolderGroup = { folder: Folder; summary: Summary };

function folderSection(user: Person, groups: FolderGroup[], context: 'connected' | 'disconnected' | 'folders') {
  const connected = context === 'connected';
  const create = link('/folders/new','Crear carpeta',true);
  const folderTitle = connected ? 'h2' : 'h1';
  const cards = groups.map(({folder,summary}) => dashboardFolder(folder,summary,user.id)).join('');
  const overlap = connected && groups.some(group => group.folder.investments.some(item => item.holder === user.id))
    ? '<p class="folder-overlap">Algunas inversiones pueden figurar en ambos totales. No los sumes.</p>' : '';
  return groups.length
    ? `<section class="home-folders" id="carpetas" aria-labelledby="folders-title"><div class="home-section-heading"><${folderTitle} id="folders-title">Mis carpetas</${folderTitle}>${create}</div>${overlap}<div class="home-folder-grid">${cards}</div></section>`
    : `<section class="home-empty" id="carpetas" aria-labelledby="folders-title">
       <div class="home-empty-content"><${folderTitle} id="folders-title">Mis carpetas</${folderTitle}>
       <div class="home-empty-actions">${create}${context === 'disconnected' ? '<span id="posiciones">'+link('/connection','Conectar IOL')+'</span>' : ''}</div></div>
       <img src="/assets/landing/${connected ? 'coin' : 'happy'}.webp" alt=""></section>`;
}

export function foldersPage(user: Person, groups: FolderGroup[]) {
  return layout('Mis carpetas',`<div class="dashboard-home">${folderSection(user,groups,'folders')}</div>`,user,'folders');
}

export function dashboard(user: Person, groups: FolderGroup[], portfolio?: Portfolio, canRefresh = false, showsConnectedNotice = false) {
  const connected = Boolean(portfolio || canRefresh);
  const connect = link('/connection','Conectar IOL');
  const snapshot = portfolio ? portfolioSnapshot(portfolio) : undefined;
  const connectedNotice = showsConnectedNotice ? '<span class="linked-notice" role="status"><span aria-hidden="true">✓</span>Cuenta conectada</span>' : '';
  const refresh = canRefresh
    ? `<p data-sync-status role="status">Actualizando saldos…</p>
       <form method="post" action="/account/refresh"><button type="submit" class="refresh-account" aria-label="Actualizar saldos" title="Actualizar saldos" disabled>${icon('M21 4v6h-6M3 20v-6h6M4 10a8.5 8.5 0 0 1 14-4l3 4M20 14a8.5 8.5 0 0 1-14 4l-3-4')}</button></form>`
    : link('/connection','Reconectar IOL');
  const broker = `<section id="posiciones" aria-labelledby="positions-title" class="broker home-broker" data-sync="${canRefresh}">
    <div class="home-broker-top">
      <div class="broker-heading"><h1 id="positions-title">Tus inversiones</h1>${connectedNotice}</div>
      <div class="home-sync"><span data-last-update></span>${refresh}</div>
    </div>
    <div data-broker-report hidden></div>${snapshot ? reportTemplate(snapshot) : ''}</section>`;
  const folders = folderSection(user,groups,connected ? 'connected' : 'disconnected');
  const connectRow = !connected && groups.length ? `<section id="posiciones" class="home-connect"><h2>Mi cuenta IOL</h2>${connect}</section>` : '';
  const instruments = connected ? '<section data-broker-instruments hidden aria-label="Tus instrumentos"></section>' : '';
  return layout('Inicio',`<div class="dashboard-home">${connected ? broker : ''}${folders}${connectRow}${instruments}${discoverTools()}</div>`,user,'dashboard');
}
function reportTemplate(result: { report: string; asOf: string }) {
  return `<template data-portfolio-payload>${escape(JSON.stringify(result))}</template>`;
}


export function creation(user: Person, values: {name?: string; currency?: string; goal?: string} = {}, message = '') {
  const currency = values.currency === 'USD' ? 'USD' : 'ARS';
  const choices = [['ARS','Pesos'],['USD','Dólares']].map(([code,name]) =>
    `<label class="currency-choice"><input type="radio" name="currency" value="${code}" ${code === currency ? 'checked' : ''}>
      <span><b>${name}</b><small>${code}</small></span></label>`).join('');
  return layout('Crear carpeta', `<div class="folder-creation">
    <a class="auth-text-link" href="/folders">← Mis carpetas</a><h1>Crear carpeta</h1>
    <form class="panel folder-form" action="/folders/new" method="post" data-create-folder>
      ${message ? '<p class="form-error" role="alert">'+escape(message)+'</p>' : ''}
      ${field('name','Nombre de la carpeta',`required maxlength="80" autocomplete="off" placeholder="Ej. Mudanza" value="${escape(values.name)}"`)}
      <fieldset class="currency-field"><legend>Moneda</legend><div class="currency-choices">${choices}</div></fieldset>
      <label class="goal-field"><span>Meta de ahorro <small>(opcional)</small></span>
        <span class="goal-amount"><span data-goal-currency aria-hidden="true">${currency}</span><input name="goal" type="text" inputmode="decimal" autocomplete="off" maxlength="24" placeholder="0,00" value="${escape(values.goal)}"></span></label>
      ${button('Crear carpeta')}</form></div>`,user);
}
export function invitation(folder: Folder, token: string, user?: Person) {
  const inviter = folder.members.find(member => folder.memberInvites?.[member.id] === token || (token === folder.invitation && member.id === folder.owner))?.name;
  const path = '/invite/' + token;
  const members = folder.members.length;
  return layout('Invitación', `<section class="panel auth invite-landing"><span class="invite-emblem" aria-hidden="true"><i class="folder-icon"></i></span>
  <p>${inviter && inviter !== 'Perfil IOL' ? '<b>'+escape(inviter)+'</b> te invita a la carpeta' : 'Te invitaron a la carpeta'}</p><h1>${escape(folder.name)}</h1>
  <p class="invite-meta">${members === 1 ? '1 integrante' : members+' integrantes'} <span aria-hidden="true">·</span> ${folder.currency === 'ARS' ? 'Pesos argentinos' : 'Dólares estadounidenses'}</p>
  ${user ? form(path,button('Unirme')) : link('/login?invite=' + token,'Ingresar para unirme',true)}</section>`, user);
}
function folderGoal(summary: Summary) {
  if (!summary.goal) return '';
  const reached = Decimal.min(100, new Decimal(summary.total).div(summary.goal).times(100));
  const percent = reached.toNumber().toLocaleString('es-AR', { maximumFractionDigits: 1 });
  const remaining = summary.remaining === null ? 'Hay inversiones pendientes de valuar'
    : new Decimal(summary.remaining).isZero() ? 'Meta alcanzada' : 'Faltan '+money(summary.remaining,summary.currency);
  return `<div class="folder-goal"><div><span>Meta de ahorro</span><b>${money(summary.goal,summary.currency)}</b></div>
    <progress aria-label="Avance de la meta" max="100" value="${reached.toFixed(2)}"></progress>
    <div><span>${remaining}</span><span>${percent} %${summary.incomplete ? ' parcial' : ''}</span></div></div>`;
}

function memberShare(metric: 'current' | 'contributed', value: string | undefined, total: Decimal, currency: string) {
  if (!total.gt(0) || value === undefined) return '';
  const percent = new Decimal(value).times(100).div(total);
  const label = percent.gt(0) && percent.lt('0.01') ? '&lt; 0,01'
    : percent.gt('99.99') && percent.lt(100) ? '&gt; 99,99'
    : percent.toDecimalPlaces(2).toFixed().replace('.', ',');
  return `<b class="member-${metric}">${money(value,currency)}</b>
    <div class="member-bar member-${metric}">
      <svg aria-hidden="true" width="100%" height="8"><rect width="${percent.toFixed(4)}%" height="8" rx="4"/></svg>
      <span>${label} %</span>
    </div>`;
}

function folderPerson(folder: Folder, memberIndex: number, viewer: string) {
  const member = folder.members[memberIndex];
  const label = memberLabel(folder,member.id,viewer);
  const avatar = initials(member.name) || initials(label);
  return `<span class="folder-person"><span class="folder-avatar tone-${memberIndex%3}" aria-hidden="true">${escape(avatar)}</span>${escape(label)}</span>`;
}

function memberChart(folder: Folder, summary: Summary, viewer: string, growth: FolderGrowth) {
  const total = new Decimal(summary.total);
  const contributions = sharedContributions(folder);
  const selector = contributions ? `<fieldset class="member-metric">
    <legend class="sr-only">Qué comparar por integrante</legend>
    <label><input type="radio" name="memberMetric" value="current" checked><span>Valor actual</span></label>
    <label><input type="radio" name="memberMetric" value="contributed"><span>Aportes</span></label>
    </fieldset>
    <p class="member-contributed">Compras compartidas · <b>${money(contributions.total.toFixed(),folder.currency)}</b></p>` : '';
  const caption = summary.incomplete ? 'Se incluyen solo las inversiones valuadas.' : '';
  const rows = summary.members.map((member,index) => {
    const memberId = folder.members[index].id;
    const label = memberLabel(folder,memberId,viewer);
    const series = growth.members.get(memberId);
    return `<li>
      ${folderPerson(folder,index,viewer)}
      ${memberShare('current',member.value,total,folder.currency)}
      ${series?.points.length ? `<div class="member-current growth-row">${growthResult(series,folder.currency)}
        <a href="?growth=member-${index}#evolution">Ver evolución<span class="sr-only"> de ${escape(label)}</span></a></div>` : ''}
      ${contributions ? memberShare('contributed',contributions.byMember.get(memberId)?.toFixed() ?? '0',contributions.total,folder.currency) : ''}
    </li>`;
  }).join('');
  return `${selector}${caption ? '<p class="member-current">'+caption+'</p>' : ''}<ul>${rows}</ul>`;
}

function purchaseLabel(trade: Purchase) {
  const date = trade.date?.match(/^\d{4}-(\d\d)-(\d\d)$/);
  return escape(trade.symbol) + ' · ' + money(trade.amount,trade.currency) + (date ? ' · '+date[2]+'/'+date[1] : '') +
    ' · ' + escape(formatQuantity(trade.quantity)) + ' un.';
}

export function detail(user: Person, folder: Folder, summary: Summary, growth: FolderGrowth,
  version: string, selection: string | null, created: boolean, portfolio?: Portfolio) {
  const base = '/folders/' + folder.id;
  const fmt = (value: string | null | undefined) => money(value,folder.currency);
  const investmentList = summary.investments.map((item,index) => {
    const lot = folder.investments[index];
    const editable = !lot.positionKey && lot.holder === user.id;
    const matches = lot.kind === 'shared' && !lot.operation && lot.holder === user.id
      ? portfolio?.purchases.filter(p => p.symbol === lot.symbol && p.currency === lot.currency && new Decimal(p.quantity).eq(lot.quantity)) ?? [] : [];
    const bind = matches.length ? form(base+'/link', `<input type="hidden" name="lot" value="${escape(lot.id)}"><label>Operación de IOL<select name="operation">${matches.map(p => `<option value="${escape(p.id)}">${purchaseLabel(p)}</option>`).join('')}</select></label>` + button('Vincular operación')) : '';
    const holder = lot.holder === user.id ? 'Tu cuenta' : 'Cuenta de '+escape(memberLabel(folder,lot.holder,user.id));
    const participants = folder.members.flatMap((member,memberIndex) => lot.contributions[member.id] ? [memberIndex] : []);
    const shares = item.shares.map((share,i) => `<li>
      ${folderPerson(folder,participants[i],user.id)}
      <span class="lot-percent">${new Decimal(share.percent).toFixed().replace('.',',')} %</span>
      <b>${fmt(share.value)}</b>
    </li>`).join('');
    const units = formatQuantity(new Decimal(item.quantity).toFixed());
    const description = item.kind === 'shared' ? 'Compra compartida' :
      lot.holder === user.id ? 'Inversión propia' : 'Compartida por ' + escape(memberLabel(folder,lot.holder,user.id));
    const symbol = escape(item.symbol);
    const result = growthResult(growth.investments.get(item.id),folder.currency);
    return `<details class="folder-lot"${summary.investments.length === 1 ? ' open' : ''}>
      <summary>
        <span class="lot-glyph" aria-hidden="true">${icon('M12 3 2 8l10 5 10-5z M2 12l10 5 10-5 M2 16l10 5 10-5')}</span>
        <span class="lot-caption"><b>${symbol}</b><small>${description}</small></span>
        <span class="lot-amount"><b>${fmt(item.value)}</b>${result}</span>
        <i class="lot-chevron" aria-hidden="true"></i>
      </summary>
      <div class="lot-body">
        <div class="lot-meta">
          <span>${icon('M3 4v16h18 M8 15v-4m5 4V5m5 10V8')}${units} ${new Decimal(item.quantity).eq(1) ? 'unidad' : 'unidades'}</span>
          <span>${icon('M3 8h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2l12-2v5 M21 12h-6v4h6')}${holder}</span>
        </div>
        <ul class="lot-shares" aria-label="Reparto de ${symbol}">${shares}</ul>
        <div class="lot-footer">
          <small>${item.pending ? escape(item.pending) : 'Valuación'} · <time datetime="${escape(item.asOf)}">${when(item.asOf)}</time></small>
          <a class="growth-lot-link" href="?growth=investment-${index}#evolution">${icon('M3 17 10 10l4 4 7-8 M15 6h6v6')}Ver evolución<span class="sr-only"> de ${symbol}, inversión ${index+1}</span></a>
        </div>
      ${lot.operation ? '<p>Operación vinculada a IOL</p>' : bind}
      ${editable ? `<details class="lot-edit"><summary>Actualizar cotización</summary>${form(base+'/price',`<input type="hidden" name="id" value="${escape(item.id)}">`+field('price','Precio por unidad en '+escape(lot.currency),'required inputmode="decimal"')+button('Guardar precio'))}</details>` : ''}</div></details>`;
  }).join('');
  const ownerControls = folder.owner === user.id && !created ? invitationSettings(folder) : '';
  return layout(folder.name, `<div class="folder-detail">
    <a class="folder-back" href="/folders"><span aria-hidden="true">←</span> Mis carpetas</a>
    <div class="folder-title"><div class="folder-title-inner"><span class="home-folder-mark" aria-hidden="true"><i class="folder-icon"></i></span><h1>${escape(folder.name)}</h1></div>${created ? '' : inviteButton(folder,user.id)}</div>
    ${created ? folderCreated(folder,user.id) : ''}
    <div data-folder-values="${version}">
    <section class="folder-overview" aria-label="Resumen de la carpeta">
      <div class="folder-totals"><div><span>${summary.incomplete ? 'Total valuado hasta ahora' : 'Total compartido'}</span><strong>${fmt(summary.total)}</strong></div><div><span>${summary.incomplete ? 'Mi parte (parcial)' : 'Mi parte'}</span><strong>${fmt(summary.mine)}</strong></div></div>
      ${folderGoal(summary)}
    </section>
    <div class="folder-columns"><section class="folder-holdings" aria-labelledby="folder-investments"><div class="folder-section-head"><h2 id="folder-investments">Inversiones</h2>${investmentList ? link(base+'/add','Agregar inversión',true) : ''}</div>
      ${investmentList || `<div class="folder-empty"><span class="empty-investment-icon" aria-hidden="true"></span><p>Podés compartir una posición tuya o cargar una compra entre varios.</p>${link(base+'/add','Agregar inversión',true)}</div>`}</section>
      <section class="folder-people" aria-labelledby="folder-members"><div class="folder-section-head"><h2 id="folder-members">Integrantes</h2><span>${folder.members.length}</span></div>
      ${memberChart(folder,summary,user.id,growth)}${ownerControls}</section></div>
    ${growthPanel(folder,user.id,growth,selection,Boolean(portfolio))}</div></div>
    ${investmentList ? '<script type="module" src="/assets/folder-growth.js"></script>' : ''}`,user,'folder-detail',folder.id);
}
function privateBalances(portfolio: Portfolio) {
  const balances = portfolio.accountSummary?.balances;
  const accounts = [['arg_ars','Pesos','ARS'],['arg_usd','Dólares','USD'],['eeuu_usd','Dólares en EE. UU.','USD']] as const;
  const rows = accounts.map(([id,name,currency]) => {
    const available = balances?.[id]?.available?.t0;
    if (available == null || !new Decimal(available).gt(0)) return '';
    return `<div><dt>${name}</dt><dd>${money(String(available),currency)}</dd></div>`;
  }).join('');
  return rows ? `<dl class="private-balances" aria-label="Efectivo disponible hoy">${rows}</dl>` : '';
}

function allocationFields(values: URLSearchParams) {
  const byAmount = values.get('allocationMode') === 'amount';
  return `<fieldset class="allocation">
    <legend>¿Cuánto querés compartir?</legend>
    <div class="allocation-mode" hidden>
      <label><input type="radio" name="allocationMode" value="units"${byAmount ? '' : ' checked'}>Unidades</label>
      <label><input type="radio" name="allocationMode" value="amount" disabled${byAmount ? ' checked' : ''}>Monto</label>
    </div>
    <div class="allocation-field">
      <span data-allocation-unit aria-hidden="true">Un.</span>
      <input name="quantity" aria-label="Unidades para esta carpeta" required inputmode="decimal" autocomplete="off" placeholder="0" value="${escape(values.get('quantity'))}" aria-describedby="allocation-preview">
      <input name="amount" aria-label="Monto para esta carpeta" hidden disabled required inputmode="decimal" autocomplete="off" placeholder="0,00" value="${escape(values.get('amount'))}" aria-describedby="allocation-preview">
      <button type="button" class="flow-text-button" data-use-all hidden>Usar todo</button>
    </div>
    <input type="hidden" name="quotedUnitValue" disabled>
    <output class="allocation-preview" id="allocation-preview" aria-live="polite" aria-atomic="true"></output>
    <p class="entry-hint">Los integrantes ven las unidades compartidas y su valor, que puede cambiar. Siguen en tu cuenta. No se mueve plata.</p>
  </fieldset>`;
}

function positionPicker(base: string, portfolio: Portfolio | undefined, connected: boolean,
  choices: (Position & {remaining: string})[], values: URLSearchParams, editType: string) {
  const refresh = `<a class="flow-text-link" data-refresh-positions href="${base}/add?mode=own" aria-label="Actualizar desde IOL">Actualizar</a>`;
  const empty = (title: string, detail: string, action: string) =>
    `<section class="entry-panel flow-empty"><h2>${title}</h2>${detail}${action}</section>${editType}`;
  if (!connected) return empty('Conectá tu cuenta para elegir una posición','',link('/connection','Conectar IOL',true));
  if (!portfolio) return empty('No pudimos consultar tus posiciones','<p>Volvé a intentar en un momento.</p>',refresh);
  const missing = portfolio.unavailableMarkets?.map(country => country === 'US' ? 'Estados Unidos' : 'Argentina').join(' y ');
  const partial = missing ? `<p role="status">Faltan datos de ${missing}.</p>` : '';
  const updated = `<div class="position-updated"><small>Consulta del <time datetime="${escape(portfolio.asOf)}">${when(portfolio.asOf)}</time></small>${refresh}</div>`;
  if (!choices.length) {
    if (missing) return empty('La consulta quedó incompleta',partial,updated);
    if (portfolio.positions.length) return empty('No quedan unidades para compartir',
      '<p>Revisá las cantidades que ya sumaste a tus carpetas.</p>',updated);
    const cash = privateBalances(portfolio);
    return cash
      ? empty('Tenés efectivo disponible',cash+'<p>Para compartir una posición, necesitás tener instrumentos en IOL.</p>',updated)
      : empty('IOL no informó instrumentos','',updated);
  }
  const options = choices.map(position => {
    const selected = values.get('position') === position.key || (!values.get('position') && choices.length === 1);
    const country = position.country === 'US' ? 'EE. UU.' : 'Argentina';
    const name = position.name && position.name !== position.symbol ? escape(position.name) + ' · ' : '';
    const price = positionUnitValue(position);
    const reference = price !== null
      ? 'Valor por unidad · ' + escape(position.currency) + ' ' + escape(formatQuantity(new Decimal(price).toDecimalPlaces(8).toFixed()))
      : 'Sin cotización';
    return `<label class="position-choice">
      <input type="radio" name="position" value="${escape(position.key)}" required${selected ? ' checked' : ''}
        data-remaining="${escape(position.remaining)}" data-currency="${escape(position.currency)}" data-unit-value="${escape(price)}">
      <span><b>${escape(position.symbol)}</b><small>${name}${country}</small></span>
      <span class="position-units">${escape(formatQuantity(position.remaining))} un.</span>
      <small class="position-price">${reference}</small></label>`;
  }).join('');
  return `<form action="${base}/add" method="post" class="investment-entry" data-position-sharing>
    <input type="hidden" name="kind" value="own"><section class="entry-panel">
    <fieldset class="position-list"><legend>Elegí un instrumento</legend>${options}</fieldset>${partial}${updated}
    ${allocationFields(values)}</section>
    <div class="flow-actions">${button('Compartir posición')}${editType}</div></form>`;
}

function purchasePicker(base: string, portfolio: Portfolio | undefined, selected: string | null) {
  const trades = portfolio?.purchases ?? [];
  const title = trades.length === 1 ? '1 operación de IOL' : trades.length + ' operaciones de IOL';
  const options = trades.map(trade => `<option value="${escape(trade.id)}" data-symbol="${escape(trade.symbol)}" data-country="${trade.country ?? 'AR'}"
    data-qty="${escape(trade.quantity)}" data-currency="${escape(trade.currency)}" data-amount="${escape(trade.amount)}"${selected === trade.id ? ' selected' : ''}>${purchaseLabel(trade)}</option>`).join('');
  const issue = !portfolio?.operationsAvailable ? 'No pudimos consultar tus compras de IOL.'
    : portfolio.operationsIncomplete ? 'Faltan datos de algunas operaciones de IOL.' : '';
  const status = issue ? `<p role="status">${issue} <a class="flow-text-link" data-refresh-positions href="${base}/add?mode=shared">Reintentar</a></p>`
    : !options ? '<p>No hay compras de IOL para vincular en los últimos 30 días.</p>' : '';
  return `<div class="trade-picker" data-trade-picker>
    ${options ? `<label>${title} · Últimos 30 días<select name="operation"><option value="">Cargar a mano</option>${options}</select></label>` : ''}
    ${status}</div>`;
}

export function investmentView(user: Person, folder: Folder, portfolio: Portfolio | undefined, mode: string,
  values = new URLSearchParams(), message = '', connected = false, choices: (Position & {remaining: string})[] = []) {
  const base = '/folders/' + folder.id;
  const own = mode === 'own';
  const shared = mode === 'shared';
  const title = own ? 'Compartir una posición' : shared ? 'Registrar una compra compartida' : 'Agregar inversión';
  const inputValue = (name: string) => escape(values.get(name));
  const back = `<a class="flow-back" href="${base}"><span aria-hidden="true">←</span> ${escape(folder.name)}</a>`;
  const editType = `<a class="flow-text-link" href="${base}/add">Cambiar tipo de inversión</a>`;
  const error = message ? `<p class="flow-error" role="alert">${escape(message)}</p>` : '';
  const currencies = ['ARS','USD'].map(code => `<option${(values.get('currency') || folder.currency) === code ? ' selected' : ''}>${code}</option>`).join('');
  const holder = values.get('holder') || user.id;
  const choice = (kind: string, label: string, description: string) => `<a class="investment-choice" href="${base}/add?mode=${kind}">
    <span class="choice-icon ${kind}" aria-hidden="true"></span><span><b>${label}</b><small>${description}</small></span><i class="flow-arrow" aria-hidden="true"></i></a>`;
  let content = `<div class="investment-choices">${choice('own','Es mía y la comparto','Elegí un monto o una cantidad de unidades.')}
    ${choice('shared','La compramos entre varios','Registrá una compra y el aporte de cada integrante.')}</div>`;
  if (own) content = positionPicker(base,portfolio,connected,choices,values,editType);
  if (shared && folder.members.length < 2) {
    content = `<div class="entry-panel flow-empty"><h2>Invitá a quien compró con vos</h2><p>Cuando se sume, podés registrar su aporte.</p>${inviteButton(folder,user.id)}</div>${editType}`;
  } else if (shared) {
    const limits = choices.map(({symbol,currency,country,remaining}) => ({symbol,currency,country,remaining}));
    const members = folder.members.map(m => `<option value="${escape(m.id)}"${m.id === holder ? ' selected' : ''}>${escape(memberLabel(folder,m.id,user.id))}</option>`).join('');
    const contributions = folder.members.map(m => {
      const name = memberLabel(folder,m.id,user.id);
      return field('share-'+m.id,escape(name),`inputmode="decimal" autocomplete="off" data-contribution data-member-name="${escape(name)}" placeholder="0,00" value="${inputValue('share-'+m.id)}"`);
    }).join('');
    content = `<form action="${base}/add" method="post" class="investment-entry">
      <input type="hidden" name="kind" value="shared"><section class="entry-panel"><h2>La compra</h2>
      <label>Cuenta donde está la inversión<select name="holder" data-self="${escape(user.id)}">${members}</select></label>
      ${connected ? purchasePicker(base,portfolio,values.get('operation')) : '<div class="trade-picker" data-trade-picker><a class="flow-text-link" href="/connection">Conectar IOL para traer tus compras</a></div>'}
      ${field('symbol','Símbolo del activo',`required maxlength="40" autocapitalize="characters" autocomplete="off" placeholder="Ej. AL30" value="${inputValue('symbol')}"`)}
      <div class="entry-pair">${field('quantity','Cantidad de unidades',`required inputmode="decimal" placeholder="0" value="${inputValue('quantity')}" aria-describedby="quantity-hint"`)}
      <label>Moneda del activo<select name="currency">${currencies}</select></label></div>
      <output id="quantity-hint" class="quantity-hint" aria-live="polite" data-limits="${escape(JSON.stringify(limits))}"></output>
      <details class="entry-extra"${values.get('price') ? ' open' : ''}><summary>Agregar cotización</summary>${field('price','Precio por unidad',`inputmode="decimal" placeholder="0,00" value="${inputValue('price')}"`)}</details>
      </section>
      <section class="entry-panel"><div class="section-heading"><h2>Aportes</h2><span data-contribution-currency>${escape(folder.currency)}</span></div>
      <div class="contributions-grid">${contributions}</div><output aria-live="polite" id="split" class="split-preview">Ingresá los aportes para ver el reparto de esta compra.</output>
      <p class="entry-hint">La inversión sigue en la cuenta que elegiste. No se mueve plata.</p></section>
      <div class="flow-actions">${button('Guardar compra')}${editType}</div></form>`;
  }
  return layout(title,`<div class="flow-page">${back}<h1>${title}</h1>${error}${content}</div>`,user,'forms');
}

type AccountViewOptions = {
  portfolio?: Portfolio;
  key?: string;
  message: string;
  showImport: boolean;
  hasPassword: boolean;
  hasDevice: boolean;
  hasImportToken: boolean;
  hasAuthorization: boolean;
};

export function accountView(user: Person, options: AccountViewOptions) {
  const { portfolio, key, message, showImport, hasPassword, hasDevice, hasImportToken, hasAuthorization } = options;
  const connected = hasImportToken || hasAuthorization;
  const status = hasImportToken ? 'Importación con token' : hasAuthorization ? 'Acceso autorizado en IOL'
    : portfolio ? 'Datos guardados' : 'Cuenta sin vincular';
  const action = connected ? link('/#posiciones','Ver mis inversiones',true) : link('/connection',portfolio ? 'Reconectar IOL' : 'Conectar IOL',true);
  const saved = portfolio ? `<p class="account-date">Última consulta · <time datetime="${escape(portfolio.asOf)}">${when(portfolio.asOf)}</time></p>` : '';
  return layout('Mi cuenta',`<div class="flow-page account-page"><a class="flow-back" href="/"><span aria-hidden="true">←</span> Inicio</a><h1>Mi cuenta</h1>
    ${message ? `<p class="flow-notice" role="status">${escape(message)}</p>` : ''}
    <section class="entry-panel account-broker"><div class="section-heading"><h2>IOL</h2><span class="broker-state" data-active="${connected}">${status}</span></div>
    ${saved}<div class="account-actions">${action}${hasAuthorization ? '<a class="flow-text-link" href="/connection">Administrar autorización de IOL</a>' : ''}
    ${connected ? form('/account/refresh','<button class="flow-text-button" type="submit">Actualizar posiciones</button>') : ''}</div></section>
    <section class="entry-panel account-access" id="acceso"><h2>Acceso a tu perfil</h2>
    ${!hasPassword && !hasDevice ? '<p>Antes de cerrar sesión, vinculá un dispositivo o agregá un correo y una contraseña para volver a tus carpetas.</p>' : ''}
    ${deviceScript}${deviceAccess('register','Agregar mi dispositivo')}
    <details class="entry-extra"><summary>Editar mi nombre</summary>${form('/account/name',field('name','Nombre para tus carpetas e invitaciones',`id="profile-name" required maxlength="60" autocomplete="name" value="${user.name === 'Perfil IOL' ? '' : escape(user.name)}"`)+button('Guardar nombre'))}</details>
    ${!hasPassword ? `<details class="entry-extra"><summary>Asociar correo y contraseña</summary>${form('/account/access',field('email','Correo electrónico','required type="email" autocomplete="email"')+field('password','Contraseña','required minlength="8" maxlength="256" type="password" autocomplete="new-password" placeholder="Al menos 8 caracteres"')+button('Guardar acceso'))}</details>` : ''}</section>
    <details class="entry-panel account-more"${key || showImport ? ' open' : ''}><summary>Integraciones</summary>
      <details class="entry-extra"${showImport ? ' open' : ''}><summary>Importar con un token de IOL</summary>${form('/account/connect',field('token','Token de acceso de la API de IOL','type="password" required autocomplete="off"')+button('Importar posiciones'))}</details>
      <details class="entry-extra"${key ? ' open' : ''}><summary>Conectar un asistente externo</summary><p>Quien tenga esta clave puede consultar tus carpetas durante ${credentialLifetimeDays} días. Si generás otra, la anterior deja de funcionar.</p>
      ${form('/account/key',button('Generar clave de consulta'))}${key ? `<label>Copiá tu clave ahora<input readonly value="${escape(key)}"></label>` : ''}</details></details>
    ${form('/logout','<button type="submit" class="flow-text-button sign-out">Cerrar sesión</button>')}</div>`,user,'forms');
}
