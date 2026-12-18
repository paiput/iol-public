import { readFile } from 'node:fs/promises';
import { createServer, type RequestListener } from 'node:http';
import { createConnection } from './modules/connection/index.js';
import { allocationScript, createWorkspace } from './modules/folders/index.js';
import { toriDownloadPath, toriDownloadUrl } from './shared/links.js';
import { Database } from './shared/database.js';

const assets = new Map([
  ['/assets/allocation.js', { url: allocationScript, type: 'text/javascript' }],
  ['/assets/decimal.js', { url: new URL(import.meta.resolve('decimal.js')), type: 'text/javascript' }],
  ['/assets/forms.css', { url: new URL('../public/forms.css', import.meta.url), type: 'text/css' }],
  ['/assets/auth.css', { url: new URL('../public/auth.css', import.meta.url), type: 'text/css' }],
  ['/assets/dashboard.css', { url: new URL('../public/dashboard.css', import.meta.url), type: 'text/css' }],
  ['/assets/account-overview.css', { url: new URL('../public/account-overview.css', import.meta.url), type: 'text/css' }],
  ['/assets/folder-detail.css', { url: new URL('../public/folder-detail.css', import.meta.url), type: 'text/css' }],
  ['/assets/growth-chart.css', { url: new URL('../public/growth-chart.css', import.meta.url), type: 'text/css' }],
  ['/assets/growth-chart.js', { url: new URL('../public/growth-chart.js', import.meta.url), type: 'text/javascript' }],
  ['/assets/folder-growth.js', { url: new URL('../public/folder-growth.js', import.meta.url), type: 'text/javascript' }],
  ['/assets/portfolio-charts.js', { url: new URL('../public/portfolio-charts.js', import.meta.url), type: 'text/javascript' }],
  ['/assets/passkeys.js', { url: new URL('../public/passkeys.js', import.meta.url), type: 'text/javascript' }],
  ['/assets/chat.js', { url: new URL('../public/chat.js', import.meta.url), type: 'text/javascript' }],
  ['/assets/chat.css', { url: new URL('../public/chat.css', import.meta.url), type: 'text/css' }],
  ['/assets/folders.css', { url: new URL('../public/folders.css', import.meta.url), type: 'text/css' }],
  ['/assets/folders.js', { url: new URL('../public/folders.js', import.meta.url), type: 'text/javascript' }],
  ['/assets/style.css', { url: new URL('../public/style.css', import.meta.url), type: 'text/css' }],
  ['/assets/page.js', { url: new URL('../public/page.js', import.meta.url), type: 'text/javascript' }],
]);
for (const weight of [400, 500, 600, 700]) {
  const file = import.meta.resolve(`@fontsource/barlow/files/barlow-latin-${weight}-normal.woff2`);
  assets.set(`/assets/barlow-${weight}.woff2`, { url: new URL(file), type: 'font/woff2' });
}
for (const [type, files] of [
  ['text/css', ['story.css', 'examples.css']],
  ['text/javascript', ['story.js']],
  ['image/svg+xml', ['brand.svg']],
  ['image/webp', ['tori.webp', 'happy.webp', 'coin.webp', 'rise.webp', 'bell.webp', 'star.webp', 'microphone.webp', 'thumb.webp']],
] as const) {
  for (const file of files) {
    assets.set(`/assets/landing/${file}`, { url: new URL(`../public/landing/${file}`, import.meta.url), type });
  }
}

export function createWebHandler(origin: string, db: Database, clientId?: string, request = fetch): RequestListener {
  const connection = createConnection(db,origin, clientId, request);
  const workspace = createWorkspace(db,origin, request, connection.portfolioReader,
    connection.priceHistoryReader, connection.takeConnectionConfirmation);
  return async (input, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', input.url?.startsWith('/oauth/callback') ? 'no-referrer' : 'same-origin');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' https://mcp.invertironline.com");
    try {
      const url = new URL(input.url ?? '/', origin);
      if (url.pathname === toriDownloadPath && (input.method === 'GET' || input.method === 'HEAD')) {
        response.writeHead(302, { Location: toriDownloadUrl() }).end();
        return;
      }
      const asset = assets.get(url.pathname);
      if (asset && input.method === 'GET') {
        const bytes = await readFile(asset.url);
        response.writeHead(200, { 'Content-Type': asset.type, 'Cache-Control': 'no-cache' }).end(bytes);
        return;
      }
      if (!await workspace.handle(input, response, url)) await connection.handle(input, response, url, await workspace.principal(input),workspace.openIolProfile);
    } catch {
      response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }).end('No pudimos completar la solicitud. Volvé a intentar.');
    }
  };
}

export function createWebServer(origin: string, clientId?: string, request = fetch, database?: Database) {
  const db = database ?? new Database();
  const server = createServer(createWebHandler(origin,db,clientId,request));
  if (!database) server.on('close', () => void db.close());
  return server;
}
