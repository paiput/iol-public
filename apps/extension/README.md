# IOL Insights — Extensión de Chrome

Detecta acciones y CEDEARs en las páginas que visitás, los resalta y, al hacer clic (o con Enter), abre un modal con la cotización de IOL y una pestaña de noticias.

## Instalación en Chrome

1. [Descargá IOL Insights (.zip)](https://iol-insights.vercel.app/extension/iol-insights.zip) desde la [página de instalación](https://iol-insights.vercel.app/). Si tenés acceso al repo, también podés [descargar la última versión de GitHub Releases](https://github.com/paiput/iol/releases/download/extension-latest/iol-insights-chrome.zip).
2. Descomprimí el ZIP en una carpeta que vayas a conservar. Chrome necesita esos archivos para usar la extensión.
3. Abrí `chrome://extensions`, activá **Modo de desarrollador** y elegí **Cargar descomprimida**.
4. Seleccioná la carpeta que contiene `manifest.json`.

Para probarla, abrí una nota que mencione **GGAL**, hacé clic en **IOL Insights** desde el menú de extensiones de Chrome y permití el acceso al sitio. Hacé clic en **GGAL** cuando aparezca resaltado.

### Actualización

Chrome no actualiza automáticamente las extensiones descomprimidas. Volvé a descargar el ZIP, reemplazá el contenido de la misma carpeta y hacé clic en **Recargar** en la tarjeta de IOL Insights en `chrome://extensions`. Después, recargá las pestañas donde la usás.

## Uso

Desde **Cotización** o **Noticias**, hacé clic en **Comprar [símbolo] en IOL** para abrir la compra de ese instrumento en otra pestaña. La extensión no envía órdenes: revisá y confirmá la operación en IOL.

En **Noticias** vas a encontrar un resumen de hasta cuatro notas de los últimos siete días. Si todavía no está listo o la IA no está disponible, vas a ver los extractos. Desplegá **Fuentes** para ver los medios, las fechas y los enlaces a las notas originales. El número de fuentes cuenta medios distintos, no notas.

## Permisos por sitio

La extensión se instala sin acceso a ningún sitio. Para activarla en uno, tenés dos opciones:

- Aceptá el pedido de acceso que aparece en el menú de extensiones del navegador al entrar al sitio.
- Hacé clic en el ícono de IOL en la barra de herramientas.

El permiso queda guardado y la extensión vuelve a funcionar en ese sitio en las próximas visitas. Para quitarlo, entrá a los detalles de la extensión en `chrome://extensions` → **Acceso al sitio**.

## Configuración

[Prepará el repositorio e instalá las dependencias](../../docs/local-development.md#preparar-el-repositorio). En `apps/extension/.env`, elegí una sola URL para la API (`apps/api`):

```sh
WXT_API_BASE_URL=http://localhost:3000            # desarrollo
WXT_API_BASE_URL=https://iol-api.vercel.app       # API publicada
```

La URL se incluye en el build, así que después de cambiarla hay que volver a compilar.

La API usa `IOL_USERNAME` e `IOL_PASSWORD` para cargar el catálogo. Para activar los resúmenes con IA, configurá `ANTHROPIC_API_KEY` en `apps/api/.env`, nunca en la extensión. En desarrollo, la API guarda el historial y los resúmenes en disco si no configuraste Redis.

## Desarrollo

1. Desde la raíz del repo, corré `pnpm dev:extension`. Levanta solo la API en `http://localhost:3000` y la extensión en modo watch. No requiere Rust ni Cargo.
2. En Chrome, abrí `chrome://extensions`, activá **Modo de desarrollador** y elegí **Cargar descomprimida**.
3. Seleccioná `apps/extension/.output/chrome-mv3-dev`.

Los cambios se compilan solos. Para ver cambios del content script, recargá la página. Si reiniciás `pnpm dev:extension`, recargá la extensión con `Option + R`.

## Build para la demo

Al integrar cambios de la extensión o sus dependencias en `main`, [GitHub Actions](../../.github/workflows/extension-release.yml) ejecuta los controles y publica el ZIP en GitHub Releases. Cada ejecución usa `0.1.<número de ejecución>` sin modificar el repositorio. El enlace `extension-latest` apunta al último ZIP publicado. Para publicar manualmente, elegí **Actions → Release IOL Insights → Run workflow** sobre `main`.

Después de cada release exitoso, [Deploy IOL Insights](../../.github/workflows/extension-install.yml) verifica el SHA-256 del ZIP de `extension-latest`, lee la versión del manifiesto y publica la guía y el ZIP juntos en Vercel. También se ejecuta cuando cambia la guía en `main`. Para reintentar sin generar otra versión, elegí **Actions → Deploy IOL Insights → Run workflow** sobre `main`.

El deploy usa OIDC, limitado al proyecto `iol-insights` y a este workflow en `main`. Las variables de GitHub Actions son `INSIGHTS_VERCEL_ORG_ID` e `INSIGHTS_VERCEL_PROJECT_ID`. Para armar la página localmente, autenticá `gh` y ejecutá `sh apps/extension-install/build.sh` desde la raíz. Los archivos públicos quedan en `apps/extension-install/dist`.

Para generar el ZIP localmente sin publicar:

```sh
pnpm --filter @iol/extension build   # genera .output/chrome-mv3
pnpm --filter @iol/extension zip     # genera un .zip para compartir
```

Para instalarla, cargá `.output/chrome-mv3` como extensión descomprimida.
