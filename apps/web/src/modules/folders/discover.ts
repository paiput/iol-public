import { insightsInstallUrl } from '../../shared/links.js';

// The face is shared by both poses of the violet skin from desktop-pet/src/mascot.rs.
const face = `<g class="tori-face" fill="var(--hover)">
      <path fill="var(--lavender)" d="M2 3h1v2h1v1h2v2H3V7H2zm16 0h-1v2h-1v1h-2v2h3V7h1z"/>
      <path d="M6 6h8v1h2v2h3v1h-1v1h-1v3h-1v1h-2v1H6v-1H4v-1H3v-3H2v-1H1V9h3V7h2z"/>
      <path fill="var(--mint)" d="M9 5h2v1h1v1h-2v1H7V7h1V6h1zm3 0h1v1h-1z"/>
      <path fill="var(--canvas)" d="M7 12h6v1h1v1h-1v1H7v-1H6v-1h1z"/>
      <path fill="var(--ink)" d="M8 13h1v1H8zm3 0h1v1h-1z"/>
      <path class="tori-eyes" fill="var(--ink)" d="M5 9h2v2H5zm8 0h2v2h-2z"/>
      <g class="tori-happy" opacity="0">
        <path fill="var(--ink)" d="M6 9h1v1h1v1H7v-1H6v1H5v-1h1zm7 0h1v1h1v1h-1v-1h-1v1h-1v-1h1z"/>
        <path fill="#ff7474" d="M4 11h2v1H4zm10 0h2v1h-2z"/>
        <path class="tori-heart" fill="#ff7474" d="M7 0h2v1h2V0h2v2h-1v1h-1v1H9V3H8V2H7z"/>
      </g>
    </g>`;

export const tori = `<svg class="discover-tori" viewBox="0 -1 24 24" width="96" height="96" aria-hidden="true" shape-rendering="crispEdges">
  <g transform="translate(2 1)">
    <g class="tori-body" fill="var(--hover)">
      <path d="M6 13h8v1h1v5h-3v-1H8v1H5v-5h1z"/>
      <path fill="var(--lavender)" d="M5 19h3v1H5zm7 0h3v1h-3z"/>
      ${face}
    </g>
  </g>
</svg>`;

export const huggingTori = `<svg class="pet-hug" viewBox="-4 -2 28 21" width="84" height="63" aria-hidden="true" shape-rendering="crispEdges">
  <path fill="var(--hover)" d="M1 13h18v1h2v2H-1v-2h2z"/>
  ${face}
  <g fill="var(--hover)">
    <path d="M-2 15h5v3H2v1h-3v-1h-1zM17 15h5v3h-1v1h-3v-1h-1z"/>
    <path fill="var(--primary)" d="M-2 17h5v1H2v1h-3v-1h-1zM17 17h5v1h-1v1h-3v-1h-1z"/>
  </g>
</svg>`;

function icon(paths: string) {
  return `<span class="discover-icon" aria-hidden="true">
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>
  </span>`;
}

const tools = [
  {
    title: 'Alertas de Tori',
    summary: 'Tori te avisa cuando la inversión alcanza el precio que elegiste.',
    detail: 'En tu compu, elegí una inversión en <b>Mi lista</b> y tocá <b>Crear alerta</b>.',
    art: tori,
  },
  {
    title: 'Extensión para Chrome',
    summary: 'Cómo instalar IOL Insights',
    href: insightsInstallUrl,
    art: icon('<rect x="2" y="4" width="20" height="16" rx="3"/><path d="M2 9h20M6 6.5h.1M6 16l4-4 3 3 4-4"/>'),
  },
  {
    title: 'Compra con gestos',
    summary: 'Ajustá la cantidad con la mano.',
    detail: 'En Mac, juntá el pulgar y el índice frente a la cámara. Subí la mano para sumar unidades o bajala para restar. Los gestos no envían órdenes a IOL.',
    art: icon('<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11m0-6V3.5a1.5 1.5 0 0 1 3 0V11m0-5.5a1.5 1.5 0 0 1 3 0V12m0-4.5a1.5 1.5 0 0 1 3 0V14a8 8 0 0 1-14 5l-3.5-5a1.7 1.7 0 0 1 2.6-2.2L8 15"/>'),
  },
];

function toolView(tool: typeof tools[number]) {
  const label = `${tool.art}<span><strong>${tool.title}</strong><small>${tool.summary}</small></span>`;
  if (tool.href) {
    return `<a href="${tool.href}" target="_blank" rel="noopener noreferrer">${label}
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 15 15 5M5 5h10v10"/></svg>
    </a>`;
  }
  return `<details>
    <summary>${label}
      <svg class="discover-chevron" aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5 8 5 5 5-5"/></svg>
    </summary>
    <p>${tool.detail}</p>
  </details>`;
}

export function discoverTools() {
  return `<section class="home-discover" aria-labelledby="discover-title">
    <h2 id="discover-title">Herramientas de IOLX</h2>
    <div class="discover-tools">${tools.map(toolView).join('')}</div>
  </section>`;
}
