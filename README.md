# IOL

## Servicios en producción

| Servicio | URL principal | Accesos directos |
| --- | --- | --- |
| IOLX web | [iolx.tech](https://iolx.tech/) | [Recorrido](https://iolx.tech/explorar) · [Ingresar](https://iolx.tech/login) · [Crear cuenta](https://iolx.tech/register) |
| IOL Insights para Chrome | [insights-extension.iolx.tech](https://insights-extension.iolx.tech/) | [Descargar el ZIP](https://insights-extension.iolx.tech/extension/iol-insights.zip) |
| API de IOL Insights | `https://api.iolx.tech` | [Estado](https://api.iolx.tech/health) · [Catálogo](https://api.iolx.tech/api/instruments) · [Cotización de GGAL](https://api.iolx.tech/api/instruments/GGAL/market) · [Noticias de GGAL](https://api.iolx.tech/api/instruments/GGAL/news) |

Para comprobar que la API funciona, abrí `/health`. Deberías ver `{"status":"ok"}`. La raíz `/` devuelve 404. El [cron de noticias](apps/api/vercel.json) corre todos los días a las 17:00, hora argentina.

### Otros dominios

- [www.iolx.tech](https://www.iolx.tech/) redirige a [iolx.tech](https://iolx.tech/).
- Vercel también publica la [web](https://iolx.vercel.app/), la [guía de instalación](https://iol-insights.vercel.app/) y la [API](https://iol-api.vercel.app/health). El ZIP de Chrome usa `https://iol-api.vercel.app` para consultar la API.
- Los alias de equipo de la [web](https://iolx-jeresrc.vercel.app/), la [guía](https://iol-insights-paiputs-projects.vercel.app/) y la [API](https://iol-api-paiputs-projects.vercel.app/health) requieren acceso a Vercel.

[Guía de despliegue de IOLX en Vercel con Supabase](docs/vercel-supabase.md)

## Instalar IOL Insights en Chrome

Abrí la [guía de instalación de IOL Insights](https://insights-extension.iolx.tech/). No necesitás acceso al repo ni levantar un servidor local.

1. [Bajá el ZIP](https://insights-extension.iolx.tech/extension/iol-insights.zip) y descomprimilo en una carpeta que vayas a conservar. Chrome lee la extensión desde ahí.
2. Abrí `chrome://extensions` y activá **Modo de desarrollador**.
3. Elegí **Cargar descomprimida** y seleccioná la carpeta que contiene `manifest.json`.

Probala en una nota que mencione **GGAL**. Abrí el menú de extensiones, elegí **IOL Insights** y dale acceso al sitio. Hacé clic en **GGAL** cuando aparezca resaltado para ver la cotización y las noticias.

Para [actualizarla](apps/extension/README.md#actualización), reemplazá los archivos de esa carpeta por los del ZIP nuevo y tocá **Recargar** en `chrome://extensions`. También publicamos el ZIP en [GitHub Releases](https://github.com/paiput/iol/releases/download/extension-latest/iol-insights-chrome.zip).

## Instalar Tori en tu escritorio

Tori es el torito violeta que te avisa cuando una acción llega al precio que elegiste. El [chat de Tori](apps/web/README.md#gráficos-y-tori) para consultar tus carpetas está en IOLX, la app web.

**Demo de gestos en Mac · 16 segundos**

La mano animada muestra cómo ajustar una compra simulada de SPY. Juntá el índice y el pulgar y subí o bajá la mano para cambiar la cantidad. Soltá la pinza y mantené el pulgar arriba un segundo para confirmar. La simulación usa precios de ejemplo y no envía órdenes a IOL.

https://github.com/user-attachments/assets/963561c1-0aef-4883-b4a7-7a6c90a48d8c

En una Mac con Apple Silicon y macOS 14 o posterior podés [descargar Tori](https://iolx.tech/descargas/tori-mac). Descomprimí el ZIP y mové Tori a Aplicaciones. Es una beta sin notarizar y macOS puede bloquear la apertura. El paquete incluye su propio cliente de mercado. Las funciones de cuenta requieren configurar el acceso a IOL.

### Compilar desde el repositorio

Para compilarlo necesitás acceso al repo, Git, Node.js 24.x, pnpm 12.21.0, `rustup` y un compilador de C.

- **macOS 14 o posterior:** Xcode con las herramientas de línea de comandos y una GPU con Metal.
- **Linux:** X11 con Shape, una GPU con Vulkan, Fontconfig, libxkbcommon, libxkbcommon-x11 y una sesión de D-Bus.

Si ya clonaste el repo, corré solo el último comando desde la raíz. Los `...` incluyen las dependencias de Tori sin instalar la web ni la extensión.

```sh
git clone https://github.com/paiput/iol.git
cd iol
pnpm install --frozen-lockfile --filter @iol/desktop-pet...
```

Para abrir Tori desde la terminal en macOS o Linux:

```sh
pnpm --filter @iol/desktop-pet dev
```

La primera vez tarda un poco porque compila la app. Tori inicia su propio servidor MCP. Para probarlo sin [conectar tu cuenta de IOL](apps/desktop-pet/README.md#cuenta-y-avisos), elegí [**Demo** en el menú de Tori](apps/desktop-pet/README.md#probar-alertas-de-compra-y-venta). Vas a ver una alerta de SPY con datos de ejemplo.

### Instalarlo en Aplicaciones (macOS)

Si preferís abrir Tori sin pasar por la terminal, en vez de `dev` corré:

```sh
pnpm --filter @iol/crypto-mcp build
./apps/desktop-pet/install-macos.sh
open "$HOME/Applications/IOL Pet.app"
```

Buscalo como **IOL Pet** en `~/Applications`. No borres el repo: la app usa el MCP que compilaste ahí. Si movés el repo o cambiás la ruta de Node, [volvé a instalarla](apps/desktop-pet/README.md#inicio).

Si instalaste `rustup` con Homebrew y la terminal no encuentra `cargo`, corré `export PATH="$(brew --prefix rustup)/bin:$PATH"` y volvé a probar.

## Desarrollo local

Con Node.js 24.x y pnpm 12.21.0, corré esto desde la raíz del repo. La instalación prepara la extensión con WXT, por eso va primero el `.env`. Si ya tenés uno, `cp -n` lo conserva.

```sh
cp -n apps/extension/.env.example apps/extension/.env
pnpm install --frozen-lockfile
```

Con `pnpm dev`, la web y la API se pisan en el puerto 3000. Levantalas por separado y, si necesitás las dos, [corré la web en el 3001](docs/local-development.md#web-en-el-puerto-3001).

| Proyecto | Cómo probarlo |
| --- | --- |
| [IOLX y el chat de Tori](apps/web/README.md#levantar-la-app) | [Configurá PostgreSQL 16+ y la clave de cifrado](docs/local-development.md#configurar-postgresql). Corré `pnpm --filter @iol/web db:migrate` y después `pnpm --filter @iol/web dev`. Abrí [localhost:3000/explorar](http://localhost:3000/explorar). [Ollama](docs/local-development.md#modelo-opcional-para-el-chat-web) es opcional. |
| [Extensión y API](docs/local-development.md#extensión-y-api-en-otra-terminal) | Corré `pnpm dev:extension` y cargá `apps/extension/.output/chrome-mv3-dev` en Chrome. Las credenciales de IOL para cotizaciones van solo en `apps/api/.env`. |
| API sola | Corré `pnpm turbo run dev --filter=@iol/api` y abrí [localhost:3000/health](http://localhost:3000/health). |
| [Servidor MCP](apps/crypto-mcp/README.md#conexión) | Compilalo con `pnpm --filter @iol/crypto-mcp build`. Por `stdio` lo inicia el cliente. Para HTTP, [configurá la clave](apps/crypto-mcp/README.md#por-la-tailnet-con-streamable-http) y corré `pnpm --filter @iol/crypto-mcp start:http`. |
| [Simulador de compra con gestos](apps/gesture-purchase/README.md#probar-desde-el-monorepo) | Corré `pnpm --filter @iol/gesture-purchase run dev --port 5173 --strictPort` y abrí [localhost:5173](http://localhost:5173). Usa datos ficticios y no envía órdenes. |

Para [usar el simulador en otra web](apps/gesture-purchase/README.md#probar-con-tu-mascota-desde-el-paquete), bajá el [paquete beta](https://github.com/paiput/iol/releases/download/gesture-purchase-v0.1.0-beta.1/iol-gesture-purchase-0.1.0-beta.1.tgz).

[Guía de desarrollo y pruebas](docs/local-development.md) · [API y MCP oficiales de IOL](docs/iol-api-mcp.md)
