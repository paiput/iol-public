# Desarrollo local de IOLX

Para probar carpetas, invitaciones y el chat de Tori, levantá **PostgreSQL y la web**. Podés empezar sin cuenta de IOL. La extensión, el simulador, el servidor MCP local y la mascota de escritorio se inician por separado.

## Preparar el repositorio

Necesitás Git, **Node.js 24.x** y **pnpm 12.21.0**. Solo la web requiere **PostgreSQL 16 o posterior** con la herramienta `createdb`. Usá la versión de pnpm que fija [package.json](../package.json). Si tenés Corepack, podés habilitar pnpm con `corepack enable pnpm`.

Cloná el repositorio con una cuenta que tenga acceso. Ejecutá todos los comandos desde la raíz, donde están `package.json` y `pnpm-workspace.yaml`.

```sh
node --version
pnpm --version
```

**Antes de instalar**, creá `apps/extension/.env` desde el ejemplo. La instalación prepara la extensión con WXT, incluso si solo vas a levantar la web. Este comando funciona en PowerShell, Bash y Zsh y conserva cualquier archivo existente.

```sh
node -e "const fs = require('node:fs'), file = 'apps/extension/.env'; fs.existsSync(file) || fs.copyFileSync(file + '.example', file, fs.constants.COPYFILE_EXCL)"
pnpm install --frozen-lockfile
```

El ejemplo usa `WXT_API_BASE_URL=http://localhost:3000`. Esa URL apunta a la API de la extensión y queda incluida en el código que recibe el navegador. Guardá las credenciales fuera de la extensión. El repositorio ignora los archivos `.env` locales.

## Configurar PostgreSQL

Iniciá PostgreSQL con el servicio de tu instalación. Si lo administrás con `pg_ctl`, usá `pg_ctl -D <directorio-de-datos> start` con la ruta del clúster local ya inicializado. Verificá que `pg_isready -h 127.0.0.1 -p 5432` indique que acepta conexiones.

Creá la base local y generá una clave del servidor **una sola vez**. El ejemplo supone un rol local `iolx` con permiso `CREATEDB`. Usá tu propio rol si tiene otro nombre. Si todavía no existe, un administrador local puede crearlo con `createuser --createdb --pwprompt iolx`.

```sh
createdb -h 127.0.0.1 -p 5432 -U iolx iolx_dev
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Guardá los 64 caracteres hexadecimales en un gestor de secretos. Usá la misma `IOLX_ENCRYPTION_KEY` en cada reinicio e instancia de este entorno. Si la cambiás, perdés acceso a las autorizaciones cifradas. Mantené la clave y las credenciales fuera del repositorio y del navegador.

Definí las variables en la terminal de la web. Reemplazá `CLAVE_LOCAL` por la contraseña de PostgreSQL codificada para URL y `CLAVE_HEX` por la clave que generaste. La web usa `DATABASE_URL` o, si falta, `POSTGRES_URL`.

**Bash**

```bash
export DATABASE_URL='postgresql://iolx:CLAVE_LOCAL@127.0.0.1:5432/iolx_dev'
export IOLX_ENCRYPTION_KEY='CLAVE_HEX'
```

**PowerShell**

```powershell
$env:DATABASE_URL = 'postgresql://iolx:CLAVE_LOCAL@127.0.0.1:5432/iolx_dev'
$env:IOLX_ENCRYPTION_KEY = 'CLAVE_HEX'
```

Antes del primer arranque y cuando haya migraciones nuevas, compilá la web y aplicá los cambios al esquema con este comando.

```sh
pnpm --filter @iol/web db:migrate
```

Si usás otro rol para migrar o importar, definí `IOLX_MIGRATION_URL` para esos comandos con la misma base de destino. Las conexiones remotas verifican TLS. Si el servidor usa una autoridad certificadora privada, pasá su certificado PEM en `IOLX_DATABASE_CA`. Para el despliegue, seguí [Preparar Vercel y Supabase](vercel-supabase.md).

### Importar datos de SQLite

Antes de hacer la copia, cada integrante con carpetas debe asociar un correo y una contraseña en la versión anterior desde **Mi cuenta → Acceso a tu perfil**. Así puede recuperar su perfil aunque cambie el dominio.

Detené la versión anterior y hacé una copia consistente de SQLite. Antes de iniciar la web, ejecutá `pnpm --filter @iol/web db:import-sqlite <ruta>` con la ruta absoluta a esa copia y una base PostgreSQL **recién migrada y vacía**.

```sh
pnpm --filter @iol/web db:import-sqlite "$HOME/respaldo/folders.sqlite"
```

Se conservan los perfiles, las contraseñas, las llaves de acceso para el mismo dominio, las carpetas, los enlaces de invitación y el historial de valuaciones. Quedan afuera las sesiones, las credenciales temporales de IOL, las autorizaciones MCP y los chats. Volvé a ingresar con tu correo y reconectá IOL desde **Mi cuenta**.

## Levantar la web sola

```sh
pnpm --filter @iol/web dev
```

Abrí [http://localhost:3000](http://localhost:3000). Sin sesión, **Explorar IOLX** muestra las demos con datos de ejemplo. Con sesión, se abre tu panel y el recorrido sigue disponible en [/explorar](http://localhost:3000/explorar). Para probar tus propias carpetas, seguí estos pasos.

1. Elegí **Ingresar → Ingresar sin conectar IOL → Crear una cuenta sin IOL**. Registrate con correo y contraseña o con tu dispositivo si el navegador lo admite.
2. Creá una carpeta e invitá a otra persona. Para probar en la misma computadora, abrí el enlace en una ventana privada y registrá un segundo perfil. Al volver a la invitación, elegí **Unirme**.
3. Desde la carpeta, elegí **Agregar inversión → La compramos entre varios**. Cargá la compra a mano, agregá una cotización y completá los aportes. Al guardar, revisá el reparto. Este registro no envía órdenes a IOL.
4. Abrí **Tori** desde esa carpeta y preguntá cuánto te corresponde. El chat funciona con los datos guardados, incluso sin un modelo de IA.

El comando `dev` compila TypeScript una vez y observa los archivos de `dist`. Si cambiás `src`, volvé a ejecutar el comando o corré `pnpm --filter @iol/web build` en otra terminal. Para cambios en `public`, recargá el navegador. Con **Ctrl+C** detenés el proceso.

## Datos y acceso a IOL

La web usa PostgreSQL. Solo el importador lee SQLite. El token REST queda cifrado en PostgreSQL hasta que cerrás la sesión que lo importó o se revoca el acceso.

| Configuración | Cómo usarla |
| --- | --- |
| `PORT`, `HOST`, `APP_ORIGIN` | El puerto predeterminado es `3000`. El origen por defecto es `http://localhost:<puerto>`. `HOST` define dónde escucha Node. `APP_ORIGIN` debe coincidir con el origen que abrís, incluido el puerto. |
| `IOL_CLIENT_ID` | Opcional. Para usar un cliente público ya registrado, verificá que admita el retorno exacto `<APP_ORIGIN>/oauth/callback`. |

Para consultar **datos reales**, elegí **Ingresar con IOL** o, desde tu perfil, **Mi cuenta → Conectar IOL**. La web se conecta directamente al MCP oficial de IOL. Revisá los permisos en IOL. Si el ingreso creó un perfil nuevo, asociá un correo y una contraseña o tu dispositivo en **Mi cuenta → Acceso a tu perfil** antes de cerrar sesión. También podés importar con un token REST personal desde **Mi cuenta → Integraciones**. Los permisos y el token son independientes.

Para compartir invitaciones entre equipos, usá un origen HTTPS accesible desde ambos. Un enlace a `localhost` apunta a la propia computadora de quien lo abre. Consultá [la configuración de retorno y las sesiones](../apps/web/README.md#configurar-la-url-de-retorno).

## Ejecutar varios componentes juntos

La web y la API de la extensión usan el puerto 3000 por defecto. El comando general `pnpm dev` intenta iniciar ambas y también la app de escritorio. Para evitar el conflicto, detené la web del paso anterior y abrí una terminal por componente. Usá este reparto de puertos.

| Componente | Dirección o transporte | Qué necesita |
| --- | --- | --- |
| IOLX web | [localhost:3001](http://localhost:3001) | Node, PostgreSQL y la clave del servidor |
| API de IOL Insights | [localhost:3000/health](http://localhost:3000/health) | Credenciales de la API de IOL para el catálogo |
| Extensión de Chrome | WXT en el puerto `3100` | Chrome y la API anterior |
| Simulador de gestos | [localhost:5173](http://localhost:5173) | Navegador con cámara para probar gestos |
| MCP local | Entrada y salida estándar, o HTTP en `8787` | Cliente MCP para consultar herramientas |
| Tori de escritorio | Proceso nativo y MCP local por entrada y salida estándar | macOS o Linux, Rust y GPU |
| Ollama | `127.0.0.1:11434` | Modelo local opcional para el chat web |

### Web en el puerto 3001

Usá la terminal donde configuraste las variables de la web. En PowerShell, ejecutá estos comandos.

```powershell
$env:PORT = '3001'
pnpm --filter @iol/web dev
```

En Bash o Zsh, ejecutá este comando.

```sh
PORT=3001 pnpm --filter @iol/web dev
```

Si ya definiste `APP_ORIGIN`, ajustalo a `http://localhost:3001`. Para limitar la escucha a la propia computadora, podés configurar también `HOST=localhost`.

### Extensión y API en otra terminal

Para obtener cotizaciones reales, creá `apps/api/.env` a partir de [su ejemplo](../apps/api/.env.example) si todavía no existe. Completá `IOL_USERNAME` e `IOL_PASSWORD` solo ahí, con una cuenta habilitada para la API. El servidor local usa esas credenciales para pedir datos y actualizar noticias. Mantené el servidor en una red de confianza. La clave `ANTHROPIC_API_KEY` es opcional para resumir noticias. En desarrollo, el historial usa almacenamiento local si no configurás Redis.

```sh
pnpm dev:extension
```

Este comando levanta ambas partes y compila los paquetes compartidos que necesitan. Verificá que [el control de estado](http://localhost:3000/health) devuelva `{"status":"ok"}`. Esa respuesta confirma que la API está activa, aun sin credenciales.

Si necesitás **solo la API**, usá `pnpm turbo run dev --filter=@iol/api` en lugar de `pnpm dev:extension`. Si solo querés desarrollar la extensión contra la API publicada, definí `WXT_API_BASE_URL=https://iol-api.vercel.app` en `apps/extension/.env` y ejecutá `pnpm turbo run dev --filter=@iol/extension`. En ese caso, la web puede usar el puerto 3000.

En `chrome://extensions`, activá **Modo de desarrollador → Cargar descomprimida** y elegí `apps/extension/.output/chrome-mv3-dev`. Permití el acceso al sitio que quieras probar. [Guía de IOL Insights](../apps/extension/README.md).

### Simulador con gestos

```sh
pnpm --filter @iol/gesture-purchase run dev --port 5173 --strictPort
```

El primer inicio descarga y verifica el modelo de MediaPipe. Abrí la dirección que muestra Vite. La cámara requiere permiso del navegador y `localhost` o HTTPS. La [demo](../apps/gesture-purchase/README.md#probar-desde-el-monorepo) usa datos ficticios.

### Servidor MCP para asistentes

```sh
pnpm --filter @iol/crypto-mcp build
```

Para usar entrada y salida estándar, configurá el cliente MCP para que ejecute `node` con la ruta absoluta a `apps/crypto-mcp/dist/index.js`. El cliente inicia el proceso. Las consultas públicas funcionan sin credenciales. Para leer la cuenta, configurá `IOL_API_ACCESS_TOKEN` o el par `IOL_API_USERNAME` e `IOL_API_PASSWORD` en el entorno privado de ese cliente. Conservá `IOL_MODE=read` para consultas.

Si necesitás HTTP, seguí [la guía de claves y acceso](../apps/crypto-mcp/README.md#por-la-tailnet-con-streamable-http) antes de ejecutar `pnpm --filter @iol/crypto-mcp start:http`. Requiere `IOL_MCP_HTTP_KEY`. Escucha en `127.0.0.1:8787/mcp` y también en Tailscale si detecta la interfaz compatible. El puerto se cambia con `IOL_MCP_PORT`.

### Tori de escritorio

Instalá rustup y un compilador de C. [La configuración de Rust](../apps/desktop-pet/rust-toolchain.toml) fija la versión, Clippy y rustfmt.

- En macOS 14 o posterior necesitás Xcode, sus herramientas de línea de comandos y una GPU con Metal.
- En Linux necesitás una GPU con Vulkan, X11 con Shape, Fontconfig, libxkbcommon, libxkbcommon-x11 y una sesión D-Bus. La bandeja usa StatusNotifierItem.
- En Windows podés levantar la web, la extensión y el simulador. La mascota de escritorio está preparada para macOS y Linux.

```sh
pnpm --filter @iol/desktop-pet dev
```

El comando compila el MCP y abre la mascota con Cargo. Tori inicia su propio proceso MCP. Para probar compras, conservá el modo **Simular compras**. [Configuración y permisos de Tori](../apps/desktop-pet/README.md).

### Modelo opcional para el chat web

Si ya tenés Ollama y el servicio no está activo, ejecutá `ollama serve`. En otra terminal, descargá el modelo con `ollama pull qwen2.5:3b`. Definí `IOLX_CHAT_MODEL=qwen2.5:3b` antes de iniciar la web. Si el modelo no responde, Tori usa los datos de la consulta. [Opciones del chat](../apps/web/README.md#gráficos-y-tori).

## Pruebas y compilación

Para las pruebas de la web, definí `IOLX_TEST_DATABASE_URL` de forma explícita. Usá un servidor PostgreSQL de pruebas en la máquina local (`127.0.0.1`, `localhost` o `[::1]`) y un rol con permiso `CREATEDB`. Cada caso que necesita PostgreSQL crea una base temporal con nombre aleatorio y la elimina al terminar. **Nunca uses datos reales.**

```bash
export IOLX_TEST_DATABASE_URL='postgresql://iolx:CLAVE_LOCAL@127.0.0.1:5432/postgres'
```

```powershell
$env:IOLX_TEST_DATABASE_URL = 'postgresql://iolx:CLAVE_LOCAL@127.0.0.1:5432/postgres'
```

Desde la raíz, ejecutá los controles de la web.

```sh
pnpm --filter @iol/web lint
pnpm --filter @iol/web typecheck
pnpm --filter @iol/web build
pnpm --filter @iol/web test
```

Para comprobar todo el monorepo, prepará también el entorno de escritorio y permití la descarga inicial del modelo de gestos. Ejecutá las pruebas de la web por separado: Turbo no le pasa `IOLX_TEST_DATABASE_URL` al proceso en modo estricto.

```sh
pnpm lint
pnpm typecheck
pnpm build
pnpm --filter @iol/web test
pnpm test --filter='!@iol/web'
```

## Problemas comunes

| Síntoma | Qué revisar |
| --- | --- |
| WXT pide `WXT_API_BASE_URL` | Verificá que `apps/extension/.env` contenga la URL de la API. Repetí la instalación si se interrumpió. Si cambiaste la URL, reiniciá WXT y recargá la extensión. |
| `EADDRINUSE` o aparece la página equivocada | Revisá qué proceso usa el puerto. Separá web y API en 3001 y 3000, con variables propias de cada terminal. |
| La autorización falla al volver | Usá el mismo navegador y origen durante todo el flujo. Revisá el puerto, el dominio y la URL de retorno. Empezá de nuevo si pasaron diez minutos. |
| La web abre otro perfil | Entrá por **Ingresar sin conectar IOL** con el correo o dispositivo vinculado al perfil original. Revisá a qué base apunta `DATABASE_URL` o `POSTGRES_URL`. |
| Faltan tablas | Ejecutá `pnpm --filter @iol/web db:migrate` sobre la misma base de la web. |
| Falla Cargo | Revisá los requisitos de escritorio. Para trabajar solo en la web, usá los comandos filtrados por `@iol/web`. |
