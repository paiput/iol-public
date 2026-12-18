const screens = {
  initial: ['Conectá tu cuenta de IOL', 'En IOL, revisá los permisos y autorizá la conexión.', 'Conectar con IOL'],
  connected: ['Cuenta conectada', null, 'Desconectar IOL de IOLX'],
  cancelled: ['Cancelaste la conexión', null, 'Volver a intentar'],
  pending: ['La autorización quedó pendiente', 'Volvé a IOL para confirmar el acceso.', 'Volver a IOL'],
  expired: ['La autorización venció', null, 'Reconectar con IOL'],
  invalid: ['No pudimos confirmar la conexión', 'Iniciá la conexión de nuevo desde este navegador para vincular tu cuenta.', 'Volver a intentar'],
  registration: ['IOL no habilitó esta conexión', 'Avisale a quien administra IOLX para que pueda habilitar el ingreso.', 'Reintentar conexión'],
  unavailable: ['No pudimos conectar con IOL', 'Esperá un momento y volvé a intentar.', 'Reintentar conexión'],
  unverified: ['Falta verificar la conexión', 'IOL recibió tu autorización. Volvé a intentar para confirmar el acceso.', 'Volver a intentar'],
  disconnected: ['Desconectaste tu cuenta de IOL', 'Para volver a actualizar los datos del bróker, vinculá tu cuenta otra vez.', 'Conectar con IOL'],
} as const;

export type Screen = keyof typeof screens;

export function renderPage(screen: Screen, hasProfile = false) {
  const [heading, description, action] = screens[screen];
  const isConnected = screen === 'connected';
  const isRetry = screen === 'unverified';
  const target = isConnected ? '/disconnect' : isRetry ? '/connection' : '/connect';
  const status = isConnected || screen === 'disconnected' ? null : isRetry ? 'Sin verificar' : 'Sin vincular';
  const loading = isConnected ? 'Desconectando…' : isRetry ? 'Verificando…' : 'Abriendo IOL…';
  return `<!doctype html>
<html lang="es-AR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>IOLX · ${heading}</title>
  <link rel="stylesheet" href="/assets/style.css">
  <script src="/assets/page.js" defer></script>
</head>
<body>
  <header><div class="bar">
    <span class="brand"><i class="brand-mark" aria-hidden="true"></i>IOLX</span>
    <a class="section-name" href="/">Inicio</a>
  </div></header>
  <main>
    <article>
      <div class="diagram" aria-hidden="true">
        <div class="drawing"><i class="wire left"></i><i class="wire right"></i>
          <div class="plate base"></div><div class="plate top"><span class="chain"></span></div>
          <span class="node app">APP</span><span class="node iol">IOL</span>
        </div>
        <i class="corner first"></i><i class="corner last"></i>
      </div>
      <div class="content">
        ${status ? `<div class="status"><i aria-hidden="true"></i>${status}</div>` : ''}
        <h1>${heading}</h1>
        ${description ? `<p class="description">${description}</p>` : ''}
        ${hasProfile && isConnected ? '<a class="connection-home" href="/#posiciones">Ver mis posiciones <i class="arrow" aria-hidden="true"></i></a>' : ''}
        <form class="${hasProfile && isConnected ? 'secondary-disconnect' : ''}" method="${isRetry ? 'get' : 'post'}" action="${target}" data-loading="${loading}">
          <button type="submit"><span>${action}</span><i class="arrow" aria-hidden="true"></i></button>
        </form>
        <span class="sr-only" role="status" aria-live="polite" aria-atomic="true"></span>
        <p class="security"><i class="lock" aria-hidden="true"></i>${isConnected ? 'Podés revocar los permisos desde IOL.' : 'Ingresás tus credenciales solo en IOL.'}</p>
      </div>
    </article>
  </main>
  <footer><div class="bar"><span>Proyecto independiente</span>
    <a href="https://mcp.invertironline.com/documentacion-tecnica">Documentación de IOL <span aria-hidden="true">↗</span></a>
  </div></footer>
</body>
</html>`;
}
