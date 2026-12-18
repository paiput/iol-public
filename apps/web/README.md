# IOLX

[Desarrollo local desde cero](../../docs/local-development.md) · [Levantar la web](#levantar-la-app) · [Configurar la URL de retorno](#configurar-la-url-de-retorno)

IOLX permite crear carpetas con metas de ahorro, invitar integrantes y repartir compras por aporte. Podés entrar desde la autorización oficial de IOL o registrarte con correo y contraseña sin vincular una cuenta de inversión.

Sin sesión, la portada en `/` ofrece **Explorar IOLX** e **Ingresar** (`/login`). El recorrido usa datos de ejemplo para mostrarte a Tori, los controles por voz y gestos, Insights, la cartera, las criptos y el asistente. Con sesión, `/` abre tu panel. Podés volver al recorrido en `/explorar`.

## Entrar desde IOL

**Ingresar con IOL** abre la autorización oficial con PKCE. Al volver, IOLX verifica el acceso con `tools/list`, guarda el permiso y abre Inicio. Si llegaste por una invitación, volvés a la invitación y podés elegir **Unirme**.

Si entrás con IOL sin una sesión activa de IOLX, se crea un perfil nuevo. Antes de cerrar sesión, elegí **Mi cuenta → Acceso a tu perfil** y asociá un correo y una contraseña o agregá tu dispositivo. Para volver al mismo perfil, elegí **Ingresar sin conectar IOL** y usá el método que vinculaste. Desde ahí también podés elegir **Crear una cuenta sin IOL**. Usá un dominio estable para las llaves de acceso.

## Carpetas y consultas

Para ingresar mil unidades, escribí `1.000` o `1000`. Usá coma para las fracciones, por ejemplo `1,125`. Antes de compartir, revisá las unidades y el valor de referencia. La cantidad compartida queda fija y su valor cambia con la cotización. No se mueve plata.

El enlace permite sumarse y ver las inversiones de esa carpeta. Todos los integrantes pueden invitar. Solo quien creó la carpeta puede desactivar todos los enlaces. Esto mantiene el acceso de los integrantes actuales.

El inicio muestra la última consulta mientras actualiza IOL. Al elegir **Es mía y la comparto**, la carpeta vuelve a pedir las posiciones. El MCP consulta `get_portfolio` para Argentina y Estados Unidos y `get_balance` para el efectivo. Podés compartir por unidades o por monto según la valuación de IOL. Si falta una cuenta o una fila es ilegible, se informa qué mercado quedó incompleto. [Consultas de IOL](https://mcp.invertironline.com/documentacion-tecnica)

En **La compramos entre varios**, elegí tu cuenta y una operación de los últimos 30 días o cargá la compra a mano. La conexión con IOL consulta `get_activities` y, si faltan unidades o importe, busca las ejecuciones con `get_order_status`. Solo se ofrecen compras y suscripciones terminadas que todavía no vinculaste. Si IOL no confirma las cantidades, el formulario permite reintentar. Registrar la participación no envía órdenes al bróker.

En **Mi cuenta → Integraciones** podés importar posiciones y saldos de ambos países con un token personal de la API REST. Mientras esté activo, la app usa esa fuente y consulta también las compras ejecutadas en Argentina de los últimos 30 días para vincularlas con las compras compartidas. IOLX guarda el token REST cifrado en PostgreSQL para esa sesión hasta que cerrás sesión o se revoca el acceso. [Autenticación de la API](https://developers.iolinversiones.com/docs/auth)

El historial de una posición muestra los precios de cierre diarios publicados por IOL para los últimos 30, 90 o 365 días. La ruta `GET /api/positions/history?symbol=GGAL&days=90` verifica la sesión y busca el símbolo en la cartera de ese perfil. Consulta `get_price_history` con los parámetros que anuncia el servidor MCP o, si la sesión tiene un token REST, las barras históricas de la API. [Herramientas oficiales de IOL](https://mcp.invertironline.com/documentacion-tecnica)

Las carpetas guardan cada compra, quién custodia las unidades y los aportes de cada integrante. En **Integrantes**, **Valor actual** muestra el reparto de la carpeta valuada y **Aportes** compara los importes originales de las compras compartidas. Al actualizar las posiciones, se revalúan las unidades compartidas. Las compras manuales permiten actualizar su cotización y vincular luego una operación compatible. Los valores sin precio o conversión quedan pendientes y el total se rotula parcial. La cuenta IOL tiene un resumen separado.

IOLX guarda los perfiles, las sesiones y las carpetas en PostgreSQL. La autorización MCP de cada perfil se cifra con AES-256-GCM y se conserva al cerrar sesión o reiniciar la web. IOLX renueva el acceso cuando IOL entrega un token de renovación.

Si tenés una autorización guardada, entrá en **Mi cuenta → Administrar autorización de IOL → Desconectar IOL de IOLX** para eliminarla del perfil. Para revocar los permisos en IOL, hacelo desde IOL.

## Evolución en carpetas

Elegí **Toda la carpeta**, una persona o una inversión en **Evolución del capital**. El gráfico compara el valor con la base en la moneda de la carpeta. Podés tocar cada fecha, usar las flechas del teclado o abrir la tabla en **Ver historial**.

Para una compra conjunta, la base de cada persona es su aporte. Para una posición propia, es el primer valor registrado en la carpeta. El resultado es la diferencia entre valor y base. El porcentaje compara el resultado con la base acumulada y queda pendiente si la base es cero. Cada compra del mismo símbolo se calcula por separado.

La app registra el primer valor disponible al activar el seguimiento y conserva los cambios de cada día. No reconstruye fechas anteriores. Mientras la carpeta está visible revisa los cambios cada minuto. Con IOL conectado actualiza las posiciones vinculadas de quien la está consultando. Cada titular también puede actualizar los precios manuales. Cuando falta una cotización o conversión, el historial deja un hueco en las series afectadas.

## Gráficos y Tori

Inicio separa el disponible de hoy del importe que podés retirar. Las carpetas siguen accesibles durante la actualización. La composición aparece cuando hay instrumentos para comparar. Al elegir un instrumento podés consultar sus cierres de 30, 90 o 365 días en el gráfico o la tabla.

Abrí **Tori** desde una carpeta para consultar tu resultado, las inversiones o la meta en una conversación privada. Desde Inicio podés preguntar por tu saldo, tus posiciones o el avance de todas tus carpetas. Si IOL no responde y hay datos guardados, la respuesta indica la fecha de la última consulta. Las conversaciones se conservan al recargar y terminan al cerrar sesión.

Tori funciona sin un modelo de IA. Para que un modelo local seleccione los datos relevantes de la consulta, instalá Ollama, descargá el modelo con `ollama pull qwen2.5:3b` y configurá `IOLX_CHAT_MODEL=qwen2.5:3b` al iniciar la web. El servidor usa el modelo local en `127.0.0.1:11434`. Si está ocupado o fuera de línea, el chat responde con los datos de la consulta.

En un servidor sin Ollama podés configurar `AI_GATEWAY_API_KEY` e `IOLX_GATEWAY_MODEL` con `openai/gpt-4.1-nano` o `google/gemini-2.5-flash-lite`. Vercel AI Gateway recibe etiquetas de intención predefinidas. Los mensajes, montos, símbolos y datos del perfil quedan en IOLX. Los cálculos se hacen en el servidor incluso si el modelo no responde. Revisá el [plan y los créditos de tu cuenta](https://vercel.com/docs/ai-gateway/pricing). Esta integración es independiente del alojamiento de la app.

La portada y **Descargá Tori** enlazan a `/descargas/tori-mac`. La ruta redirige al ZIP público para Apple Silicon. Para cambiar de versión, configurá `IOLX_PET_DOWNLOAD_URL` con la URL HTTPS del nuevo archivo.

## Consultar desde un asistente externo

Generá una clave desde **Mi cuenta → Integraciones → Conectar un asistente externo**. El asistente puede consultar `GET /api/folders/{folderId}` con la clave en el encabezado de autorización Bearer. La clave es personal, dura 30 días y se reemplaza al generar otra. La web valida al titular y su pertenencia antes de devolver el mismo resumen que ves en la carpeta.

## Levantar la app

Usá Node.js 24.x, pnpm 12.21.0 y PostgreSQL 16 o posterior. [Instalá las dependencias](../../docs/local-development.md#preparar-el-repositorio) y [configurá la base y la clave del servidor en Bash o PowerShell](../../docs/local-development.md#configurar-postgresql).

Desde la raíz, compilá y aplicá las migraciones con `db:migrate`. Si venís de SQLite, [importá una copia en la base vacía](../../docs/local-development.md#importar-datos-de-sqlite) antes de ejecutar `dev`.

```sh
pnpm --filter @iol/web db:migrate
pnpm --filter @iol/web dev
```

Abrí [la app local](http://localhost:3000). Si también usás la extensión, [iniciá la web en el puerto 3001](../../docs/local-development.md#web-en-el-puerto-3001). Para ejecutar la versión compilada, corré `pnpm --filter @iol/web build` y después `pnpm --filter @iol/web start`. La aplicación usa el directorio `public` de este paquete y sirve Barlow desde su dependencia local.

## Configurar la URL de retorno

Para probar desde el celular con Cloudflare, ejecutá `cloudflared tunnel --url http://127.0.0.1:34781` y copiá el origen HTTPS que te devuelve. En otra terminal, configurá `APP_ORIGIN` con ese origen, `HOST=127.0.0.1` y `PORT=34781`. Para aislar la prueba, usá una base PostgreSQL separada, ya migrada, con datos de ejemplo. Iniciá la web compilada con `pnpm --filter @iol/web start` y entrá por el enlace HTTPS. Mantené ambos procesos activos durante la prueba. Si cambia la URL, los enlaces de invitación que compartiste con el dominio anterior dejan de funcionar. [Túneles temporales de Cloudflare](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)

| Variable de entorno | Uso |
| --- | --- |
| `PORT` | Puerto de escucha de Node. El valor predeterminado es `3000`. |
| `HOST` | Dirección de escucha de Node. Para uso local podés limitarla a `localhost`. |
| `DATABASE_URL` o `POSTGRES_URL` | URL privada de PostgreSQL. Se usa la primera si definís ambas. |
| `IOLX_ENCRYPTION_KEY` | Obligatoria. Guardá los 32 bytes en formato hexadecimal fuera del repositorio y conservá la misma clave en todas las instancias del entorno. |
| `IOLX_MIGRATION_URL` | Opcional. Conexión a la misma base con permisos para migrar el esquema o importar datos. |
| `IOLX_DATABASE_CA` | Opcional. Certificado PEM de la autoridad privada para conexiones remotas con TLS. |
| `APP_ORIGIN` | Origen público exacto que abrís en el navegador, incluido el puerto si corresponde. El valor predeterminado es `http://localhost:<PORT>`. Usá HTTPS fuera de loopback. |
| `IOL_CLIENT_ID` | Opcional. Identificador de un cliente público registrado en IOL con la misma URL de retorno y autenticación de cliente `none`. |

El retorno es `APP_ORIGIN/oauth/callback`. Configurá las variables en el entorno del proceso antes de iniciarlo. Por ejemplo, con `APP_ORIGIN=https://cuentas.ejemplo.com`, la URL que debe aceptar IOL es `https://cuentas.ejemplo.com/oauth/callback`. Si usás un proxy HTTPS, conservá ese origen público aunque Node escuche en otro puerto.

El 12 de diciembre de 2026 verificamos que IOL anunciaba registro dinámico, código de autorización, PKCE S256 y autenticación de cliente `none`. El registro aceptó `http://localhost:3000/oauth/callback` y la página oficial de autorización mostró `localhost` como destino. Los metadatos no publicaban una lista de dominios de retorno admitidos. Para cada instalación, la app registra su URI exacta y comprueba que IOL la devuelva entre las aceptadas. Reutiliza ese cliente mientras el proceso está activo. [Metadatos del recurso](https://mcp.invertironline.com/.well-known/oauth-protected-resource) · [Metadatos de autorización](https://mcp.invertironline.com/.well-known/oauth-authorization-server)

Si IOL restringe el registro de tu entorno, solicitá a IOL un cliente público habilitado para esa URI y configurá `IOL_CLIENT_ID`. En ese caso, iniciar la autorización y canjear el código dependen de que el identificador y la URI coincidan con el registro aprobado.

## Sesión y verificación

El intento de autorización dura diez minutos. Al regresar, la app valida el `state` de un solo uso contra la sesión del navegador y canjea el código con el verificador PKCE. La página confirma la conexión cuando el servidor completa `tools/list` por Streamable HTTP con el token. Al recargar, repite la consulta para detectar accesos vencidos. Si la consulta falla temporalmente, se puede reintentar sin repetir el consentimiento.

El navegador recibe cookies opacas `HttpOnly; SameSite=Lax`, con `Secure` sobre HTTPS. La sesión local del perfil dura 30 días y se extiende por actividad al transcurrir una semana. “Cerrar sesión” la invalida en el servidor. Para revocar el permiso de IOL, gestioná la autorización en tu cuenta. [Documentación del MCP](https://mcp.invertironline.com/documentacion-tecnica)

## Pruebas

Definí [`IOLX_TEST_DATABASE_URL`](../../docs/local-development.md#pruebas-y-compilación) con una URL local de pruebas y un rol con permiso `CREATEDB`. Ejecutá `pnpm --filter @iol/web test` desde la raíz. Cada caso que usa PostgreSQL crea y elimina su propia base temporal. Usá solo datos ficticios. Las pruebas de integración usan el servidor web y el cliente MCP de la app con un proveedor simulado para verificar el callback, el canje, la consulta autenticada, el reintento y la desconexión.
