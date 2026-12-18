# Fuentes de datos — Extensión IOL

> Definición inicial de fuentes de noticias, hechos relevantes y datos de mercado para la extensión de Chrome que detecta tickers en páginas web y muestra noticias y un análisis por IA.
>
> Fuentes y endpoints verificados el 12/12/2026.

## 1. Alcance

- **Instrumentos:** acciones locales (BYMA) y CEDEARs.
- **Fuera de alcance por ahora:** bonos, ONs, opciones, FCIs, cauciones.

## 2. Arquitectura

La extensión no consulta las fuentes directamente: todo pasa por un backend propio. Así las credenciales de IOL y la clave de Anthropic nunca llegan al navegador. Además, las noticias se leen una sola vez para todos los usuarios y el análisis de IA queda en caché por ticker.

```
apps/extension     Detecta tickers, resalta y muestra el tooltip y el modal (Manifest V3)
apps/api           Lee las fuentes, guarda las noticias, consulta IOL y genera el análisis
packages/tickers   Lista de tickers con nombres alternativos y razón social, compartida por ambas apps
```

### Infraestructura: Vercel

El proyecto es para una hackatón, así que la prioridad es poder disparar todo a mano durante la demo.

| Necesidad | Servicio |
|---|---|
| API HTTP para la extensión | Vercel Functions |
| Lectura de fuentes | Endpoints de ingesta, disparados por cron jobs o a mano |
| Noticias, hechos relevantes, caché y token de IOL | Upstash Redis, agregado desde el Marketplace de Vercel (Vercel KV ya no existe) |
| Credenciales | Variables de entorno del proyecto en Vercel |

### Ejecución de las tareas de ingesta

Cada fuente tiene un endpoint de ingesta protegido con `CRON_SECRET`. Vercel llama a ese endpoint con `GET` y el header `Authorization: Bearer <CRON_SECRET>`. Para dispararlo a mano, por ejemplo en la demo, se hace el mismo request:

```sh
curl -H "Authorization: Bearer $CRON_SECRET" https://<proyecto>.vercel.app/api/cron/<tarea>
```

| Tarea | Frecuencia en Hobby | Frecuencia objetivo |
|---|---|---|
| Noticias (RSS) | 1 vez por día | Cada 10 min |
| Hechos relevantes de la CNV | 1 vez por día | Cada 15 min |
| Filings de SEC EDGAR | 1 vez por día | Cada 30 min |

- **Plan Hobby:** los cron jobs corren como máximo una vez por día, con una precisión de ±59 minutos. Las funciones duran como máximo 300 s, que alcanza para procesar los feeds.
- **Plan Pro:** para pasar a la frecuencia objetivo hay que cambiar el plan y el cron en `vercel.json`. El código no cambia.

## 3. Noticias

Método: **RSS** leído desde el backend.

| Medio | Feed | Notas |
|---|---|---|
| Ámbito — Finanzas | `https://www.ambito.com/rss/pages/finanzas.xml` | Muy enfocado en mercado |
| Infobae — Economía | `https://www.infobae.com/arc/outboundfeeds/rss/category/economia/` | Feed grande; parece incluir el texto completo (`content:encoded`) |
| Infobae — Tecno | `https://www.infobae.com/arc/outboundfeeds/rss/category/tecno/` | Para empresas como Apple. Solo menciones en título y bajada; se filtran guías de uso. |
| La Nación — Economía | `https://www.lanacion.com.ar/arc/outboundfeeds/rss/category/economia/?outputType=xml` | Mismo formato que Infobae (Arc) |
| iProfesional — Finanzas | `https://www.iprofesional.com/rss/finanzas` | |

**Ingesta:** la API lee los cinco RSS en paralelo, comparte las lecturas en curso y reutiliza cada feed exitoso por 10 minutos. Conserva las menciones de todos los símbolos durante 7 días desde la publicación, aunque las notas desaparezcan del RSS. El historial se construye desde la primera ingesta, sin rellenar períodos anteriores. En desarrollo se consulta al iniciar y cada 10 minutos si hay credenciales de IOL. Las consultas también actualizan datos vencidos.

**Persistencia:** en local, sin Redis, se usa `apps/api/.news-cache/` (ignorado por git). Con `KV_REST_API_URL` y `KV_REST_API_TOKEN` se usa Upstash Redis en su lugar. En Vercel se necesitan ambas variables para persistir entre instancias. `GET /api/cron/news` requiere `Authorization: Bearer <CRON_SECRET>` y se ejecuta a las 20:00 UTC una vez por día. También precalcula los resúmenes de SPY y AAPL si hay notas y clave de IA. Sin Redis en Vercel, el cron devuelve 503 y las consultas solo tienen caché en memoria.

**Asociación a tickers:** cada nota se cruza con `@iol/tickers` (símbolos y alias curados) usando el título, la bajada y el cuerpo si viene en el feed. Se priorizan menciones en la bajada o el título y se descartan duplicados por URL normalizada o extracto. Para SPY se incluyen noticias de su índice de referencia, S&P 500, sin atribuirle al ETF el rendimiento del índice. Este criterio no modifica el resaltado de símbolos en las páginas.

**Qué se muestra:** `GET /api/instruments/:symbol/news?summary=cached` devuelve hasta cuatro notas, con preferencia por medios distintos, y el resumen si ya está listo. Si `isSummaryPending` es verdadero, la extensión muestra los extractos y consulta la misma ruta sin el parámetro para generar el resumen. Si no hay clave o falla la IA, quedan los extractos. Si fallan medios se indica cobertura parcial y se aprovechan las notas guardadas; sin feeds ni archivo disponible, la API devuelve 502. La extensión guarda respuestas completas con resumen en memoria hasta 60 segundos.

**Limitación conocida:** los medios locales cubren poco a los CEDEARs, salvo los más operados. En esos casos, los filings de SEC EDGAR compensan en parte.

## 4. Hechos relevantes

### CNV — Autopista de Información Financiera

- **Método:** scraping del HTML del listado público.
- **Listado:** `https://www.cnv.gov.ar/SitioWeb/HechosRelevantes` (pestaña Empresas). Es una tabla con fecha, entidad, descripción y número de documento.
- **Documento:** cada fila enlaza a `https://aif2.cnv.gov.ar/Presentations/publicview/{id}`.
- **Asociación a tickers:** la CNV identifica a cada entidad por su **razón social** (por ejemplo, `BANCO MACRO SA`), no por ticker. Por eso `@iol/tickers` tiene que incluir la razón social de cada emisora.
- **CEDEARs:** los anuncios de dividendos, pagos y spin-offs los publica el emisor del CEDEAR (por ejemplo, Banco Comafi) con los tickers en la descripción (`CEDEARS-ANUNCIO DE DIVIDENDOS ABEV-ABT-...`). Hay que extraerlos de ese texto.
- **Frecuencia:** ver la sección 2.

### SEC EDGAR

- **Método:** API JSON oficial y gratuita.
- **Mapeo ticker → CIK:** `https://www.sec.gov/files/company_tickers.json`.
- **Filings de una empresa:** `https://data.sec.gov/submissions/CIK{cik de 10 dígitos}.json`.
- **Formularios relevantes:**
  - ADRs de empresas argentinas (YPF, GGAL, PAM, BMA, etc.) y CEDEARs de emisores extranjeros: `6-K`, `20-F`.
  - CEDEARs de empresas de EE. UU.: `8-K`, `10-Q`, `10-K`.
- **Requisito de la SEC:** enviar un `User-Agent` con un email de contacto y respetar el límite de 10 requests por segundo.
- **Frecuencia:** ver la sección 2. Solo se consultan los tickers con actividad reciente en la extensión.

## 5. Datos de mercado — API de IOL

- **Documentación:** `https://api.invertironline.com/Help`
- **Swagger:** `https://api.invertironline.com/v2/swagger`

> Esta es la API **clásica** de IOL, la que se verificó con la cuenta del proyecto. IOL también publica la API **IOL Inversiones** (`api.iolinversiones.com`), documentada en [`iol-api-mcp.md`](iol-api-mcp.md), que es la que usa `apps/crypto-mcp`. Queda pendiente evaluar si conviene migrar.

### Autenticación

1. `POST https://api.invertironline.com/token` con `username`, `password` y `grant_type=password` (`application/x-www-form-urlencoded`).
2. La respuesta trae un bearer token y un refresh token. El vencimiento real del bearer es a los **15 minutos**, según el campo `.expires`, aunque `expires_in` declare 1200 s. El refresh token vence 20 minutos después de emitido (`.refreshexpires`).
3. Para renovar: mismo endpoint, con `refresh_token` y `grant_type=refresh_token`.
4. El backend guarda el token en memoria de la instancia y lo renueva un minuto antes de que venza. Si IOL responde 401, vuelve a iniciar sesión y reintenta una vez.

> **Las credenciales dan acceso a la cuenta real**, incluida la operatoria. El cliente de IOL del backend expone solo métodos de lectura de mercado. No se implementa ningún proxy genérico hacia la API de IOL.

### Endpoints en uso (verificados)

| Uso | Endpoint |
|---|---|
| Todas las acciones (96 símbolos, con variantes en dólares) | `GET /api/v2/Cotizaciones/acciones/argentina/Todos` |
| Todos los CEDEARs (alrededor de 1.065 símbolos, con variantes en dólares) | `GET /api/v2/Cotizaciones/cedears/argentina/Todos` |
| Datos del título (`tipo`: `ACCIONES`, `CEDEARS`, etc.) | `GET /api/v2/bCBA/Titulos/{simbolo}` |
| Cotización actual | `GET /api/v2/bCBA/Titulos/{simbolo}/Cotizacion` |
| Serie histórica | `GET /api/v2/bCBA/Titulos/{simbolo}/Cotizacion/seriehistorica/{desde}/{hasta}/{ajustada\|sinAjustar}` |

### Particularidades de la API de IOL

- **Símbolo inexistente:** responde 404 en los tres endpoints de título.
- **Fecha final del histórico:** la serie **no incluye** la fecha `hasta`.
- **Serie ajustada:** trae una fila por rueda para las acciones, pero viene **vacía para los CEDEARs**.
- **Serie sin ajustar:** trae **una fila por operación**, de la más reciente a la más antigua. La última fila de cada día es la foto de cierre, con apertura, máximo, mínimo, cierre y volumen total. El backend arma la vela diaria con esa fila.
- **Cotización fuera de horario:** `Cotizacion` devuelve `variacion: 0` y `cierreAnterior` igual al último precio. Por eso la variación diaria se calcula contra el cierre de la rueda anterior en el histórico. Se verificó contra el `variacionPorcentual` del panel en 5 instrumentos y coincide.
- **Variantes en dólares:** un mismo instrumento aparece con varios símbolos (`AAPL`, `AAPLD`, `AAPLC`; `BMA`, `BMA.D`; `TGNO4`, `TGN4D`; `YPFD`, `YPFDD`), con la misma descripción. El catálogo se queda con un símbolo por instrumento: 72 acciones y 479 CEDEARs.

### Caché

Mientras no esté conectado Redis, la caché vive en la memoria de cada instancia de la función.

| Dato | Duración | Estado |
|---|---|---|
| Token de IOL | Hasta un minuto antes de vencer | Implementado |
| Catálogo de instrumentos | 24 h | Implementado |
| Cotización, en horario de mercado | 60 s | Pendiente |
| Cotización, fuera de horario | Hasta la próxima apertura | Pendiente |
| Serie histórica | 24 h | Pendiente |

## 6. Detección de tickers en la página

Para evitar falsos positivos con tickers que también son palabras comunes (por ejemplo, `COME`, `A3`, `LOMA` o `VALO`):

- Se detecta un ticker solo en mayúsculas exactas, con límites de palabra.
- Se acepta el formato cashtag (`$GGAL`).
- Se detectan nombres de empresa de la lista curada de alias, como "Galicia", "Pampa Energía" o "Mercado Libre".
- Hay una lista de tickers ambiguos que solo se resaltan con `$` o cuando aparecen cerca de contexto financiero.

## 7. Análisis por IA

**Resumen de noticias implementado:** la API envía a Anthropic solo el símbolo y los datos públicos de las notas seleccionadas (título, medio, fecha, enlace y extracto). Usa `claude-sonnet-5-5` con esfuerzo bajo y salida breve. El resumen dura 4 horas y se invalida si cambian las notas, el modelo o las instrucciones. Las consultas simultáneas a la misma instancia comparten una sola generación. Una falla deja disponibles los extractos y activa una espera de 60 segundos antes de reintentar.

**Análisis de mercado previsto, todavía no implementado:**

- **Proveedor:** Anthropic, llamado solo desde el backend.
- **Insumos:** serie histórica y cotización (IOL), noticias de los últimos 7–14 días y hechos relevantes recientes.
- **Formato:** un resumen de cómo viene el instrumento en el mercado, los factores relevantes y **escenarios** (alcista, base y bajista) con sus supuestos. No se dan precios objetivo ni recomendaciones de compra o venta.
- **Descargo:** siempre visible en el modal. Ofrecer recomendaciones de inversión puede estar alcanzado por la regulación de la CNV.
- **Caché:** por ticker, con una vigencia de 1–4 h. Se invalida antes si entra una noticia o un hecho relevante nuevo.

## 8. Secretos

| Variable | Uso |
|---|---|
| `IOL_USERNAME` | Usuario de IOL con la API activada |
| `IOL_PASSWORD` | Contraseña de IOL |
| `ANTHROPIC_API_KEY` | Clave de la API de Anthropic |
| `ANTHROPIC_NEWS_MODEL` | Modelo opcional para los resúmenes de noticias. Debe admitir `output_config.effort` bajo. |
| `SEC_CONTACT_EMAIL` | Email de contacto para el `User-Agent` de SEC EDGAR |
| `CRON_SECRET` | Protege los endpoints de ingesta. Vercel lo envía en cada cron y se usa para dispararlos a mano |
| `KV_REST_API_URL` · `KV_REST_API_TOKEN` | Upstash Redis. Vercel las agrega solas al conectar la integración |

- **En local:** `apps/api/.env`, que está ignorado por git. La plantilla es `apps/api/.env.example`.
- **En producción:** variables de entorno del proyecto en Vercel. Si se cambia `CRON_SECRET`, hay que volver a desplegar para que tome el valor nuevo.

## 9. Riesgos y pendientes

- **Términos de la API de IOL:** revisar si permiten mostrar datos de mercado obtenidos con una cuenta personal a terceros que usen la extensión.
- **Bloqueos:** algún medio o la CNV podría bloquear los rangos de IP de Vercel (AWS). Hay que verificarlo en el primer deploy.
- **Cambios en el HTML de la CNV:** el scraping se rompe si cambia la estructura. El parser tiene que fallar de forma visible (con logs y alertas) y no guardar datos vacíos.
- **Cobertura de CEDEARs:** es limitada en medios locales (ver sección 3).

## 10. Fuentes evaluadas y descartadas por ahora

Clarín, Perfil y El Cronista (no tiene RSS público), Google News RSS, BYMA Open Data (sus endpoints piden sesión), Data912, Yahoo Finance, GDELT, BCRA y ArgentinaDatos. Se pueden sumar más adelante sin cambiar la arquitectura.
