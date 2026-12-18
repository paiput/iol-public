import { insightsInstallUrl, toriDownloadPath } from '../../shared/links.js';
import { assistant, controls, crypto, desktop, folders, insights } from './examples.js';

const chapters = [
  {
    id: 'tori', name: 'Tori', label: 'Tori · macOS y Linux', theme: 'lavender',
    title: 'Tus alertas,', accent: 'en el escritorio.',
    copy: 'Tori es una mascota que sigue tus favoritos y tenencias. Creá alertas de precio, variación o volumen.',
    action: { label: 'Descargar para Mac', path: toriDownloadPath },
    detail: 'Apple Silicon · macOS 14 o posterior · Beta sin notarizar',
    example: desktop,
  },
  {
    id: 'voz-y-gestos', name: 'Voz y gestos', label: 'Voz y gestos · macOS', theme: 'night',
    title: 'Hablá con Tori.', accent: 'O usá las manos.',
    copy: 'Dictá o escribí una alerta. Para preparar una compra, ajustá la cantidad con gestos frente a la cámara.',
    detail: 'Las compras reales requieren tu confirmación con un clic.',
    example: controls,
  },
  {
    id: 'insights', name: 'Insights', label: 'IOL Insights · Chrome', theme: 'sky',
    title: 'De la noticia', accent: 'a la cotización.',
    copy: 'Hacé clic en una acción o un CEDEAR resaltado para ver el gráfico y leer noticias resumidas con IA.',
    action: { label: 'Cómo instalar IOL Insights', path: insightsInstallUrl },
    detail: 'Si querés comprar, Insights abre la operación en IOL.',
    example: insights,
  },
  {
    id: 'cartera', name: 'Cartera', label: 'Cartera y carpetas compartidas', theme: 'mint',
    title: 'Una meta,', accent: 'varios aportes.',
    copy: 'Consultá tu cartera de Argentina y EE. UU. Compartí una meta y seguí cómo evoluciona cada aporte.',
    action: { label: 'Crear una carpeta', path: '/folders/new' },
    example: folders,
  },
  {
    id: 'cripto', name: 'Cripto', label: 'Cripto y dólar MEP', theme: 'night',
    title: 'Bolsa y cripto,', accent: 'en una vista.',
    copy: 'Sumá tus criptos a tu cartera argentina. Consultá precios y rendimientos o calculá cuánto pagarías al comprar y cuánto recibirías al vender.',
    detail: 'Pasá de pesos a dólares con el MEP como referencia.',
    example: crypto,
  },
  {
    id: 'asistente', name: 'Asistente IA', label: 'Asistente IA', theme: 'sky',
    title: 'Preguntale', accent: 'a tu cartera.',
    copy: 'Consultá saldos y metas en el chat de Tori. Con un asistente conectado a IOL, compará bonos y operá acciones, cauciones y fondos con confirmación.',
    action: { label: 'Ingresar a IOLX', path: '/login' },
    detail: 'IOLX es un proyecto independiente de IOL.',
    example: assistant,
  },
];

function arrow(direction: 'up' | 'down' | 'out') {
  return `<svg class="arrow ${direction}" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v16m-7-7 7 7 7-7"/></svg>`;
}

function chapterView(chapter: typeof chapters[number]) {
  return `<section id="${chapter.id}" class="scene ${chapter.theme}" aria-labelledby="${chapter.id}-title" tabindex="-1">
    <div class="curtain">
      <div class="backdrop"></div>
      <div class="composition frame">
        <div class="copy">
          <p class="eyebrow">${chapter.label}</p>
          <h2 id="${chapter.id}-title">${chapter.title} <em>${chapter.accent}</em></h2>
          <p class="description">${chapter.copy}</p>
          ${chapter.action ? `<a class="primary" href="${chapter.action.path}">${chapter.action.label}${arrow(chapter.id === 'tori' ? 'down' : 'out')}</a>` : ''}
          ${chapter.detail ? `<p class="detail">${chapter.detail}</p>` : ''}
        </div>
        <div class="stage">${chapter.example}</div>
      </div>
    </div>
  </section>`;
}

const introduction = `<section id="inicio" class="scene intro" aria-labelledby="intro-title" tabindex="-1">
<div class="curtain">
  <div class="backdrop"></div>
  <div class="composition frame">
    <div class="copy">
      <h1 id="intro-title">El mercado, <em>a tu lado.</em></h1>
      <p class="description">Seguí tu cartera, recibí alertas y consultá precios sin cambiar de pantalla.</p>
      <a href="#tori" class="primary">Explorar IOLX ${arrow('down')}</a>
    </div>
    <div class="stage universe" aria-hidden="true">
      <div class="orbit outer"></div><div class="orbit inner"></div>
      <div class="shadow"></div>
      <div class="satellite mascot"><img alt="" fetchpriority="high" src="/assets/landing/tori.webp" width="1290" height="1313"></div>
      <div class="satellite trend"><img alt="" src="/assets/landing/rise.webp" width="476" height="258"></div>
      <div class="satellite coin"><img alt="" src="/assets/landing/coin.webp" width="480" height="523"></div>
      <div class="satellite bell"><img alt="" src="/assets/landing/bell.webp" width="320" height="356"></div>
      <div class="satellite glint"><img alt="" src="/assets/landing/star.webp" width="134" height="144"></div>
      <div class="satellite glint small"><img alt="" src="/assets/landing/star.webp" width="134" height="144"></div>
    </div>
  </div>
</div>
</section>`;

export const landingPage = `<!doctype html>
<html lang="es-AR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>IOLX · El mercado, a tu lado</title>
  <meta name="description" content="Conocé a Tori, consultá cotizaciones mientras leés, compartí metas de ahorro y seguí tu cartera de bolsa y cripto con IOLX.">
  <link rel="icon" href="/assets/landing/happy.webp">
  <link rel="preload" href="/assets/barlow-600.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/assets/landing/story.css">
  <link rel="stylesheet" href="/assets/landing/examples.css">
  <script src="/assets/landing/story.js" type="module"></script>
</head>
<body>
  <header class="masthead frame">
    <a class="brand" href="#inicio" aria-label="IOLX, inicio"><img src="/assets/landing/brand.svg" width="104" height="40" alt="IOLX"></a>
    <a class="skip" href="#inicio">Ir al contenido</a>
    <nav id="chapters" aria-label="Productos">
      ${chapters.map(chapter => `<a href="#${chapter.id}">${chapter.name}</a>`).join('')}
    </nav>
    <a class="sign-in" href="/login">Ingresar ${arrow('out')}</a>
    <button class="menu-toggle" type="button" aria-controls="chapters" aria-expanded="false" aria-label="Menú de productos"><span></span><span></span></button>
  </header>
  <main>${introduction}${chapters.map(chapterView).join('')}</main>
  <nav class="story-controls frame" aria-label="Recorrido">
    <div class="progress" aria-hidden="true"><span id="number">01</span><span class="track"></span>${String(chapters.length + 1).padStart(2, '0')}</div>
    <a class="scroll-hint" href="#tori"><span class="mouse"></span>Deslizá para explorar</a>
    <div class="arrows">
      <button type="button" aria-label="Sección anterior" id="previous" disabled>${arrow('up')}</button>
      <button type="button" aria-label="Sección siguiente" id="next">${arrow('down')}</button>
    </div>
  </nav>
</body>
</html>`;
