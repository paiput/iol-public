# API y MCP de IOL Inversiones

Referencia consultada el 12 de diciembre de 2026. Para integrar una aplicación propia, IOL publica una API REST. Para trabajar desde un asistente, ofrece un servidor MCP remoto. El MCP propio de este repositorio reúne las dos integraciones y agrega consultas de cripto y simulaciones locales de renta fija.

La [copia local de la documentación](iol/README.md) incluye la [especificación OpenAPI](iol/api/openapi.json), la [referencia de endpoints](iol/api/referencia-endpoints.md), la [guía de WebSocket](iol/api/websocket-guia.md) y el [catálogo del MCP](iol/mcp/documentacion.md). La [colección Postman](iol/api/coleccion-postman-api-clasica.json) corresponde a la API clásica de `api.invertironline.com`. Para reproducir las consultas de este proyecto, usá la especificación de `api.iolinversiones.com`.

## API REST

La URL base es `https://api.iolinversiones.com`. La especificación cubre cuentas, instrumentos, datos de mercado, órdenes, cauciones, fondos comunes de inversión y listas de seguimiento. Para comprobar la disponibilidad del servicio podés usar `GET /health`. [Especificación oficial por operación, con parámetros y respuestas](https://developers.iolinversiones.com/api/llms)

1. Enviá un `POST /auth/token` con cuerpo JSON y los campos `grant_type` (valor `password`), `username` y `password`.
2. Leé `data.access_token` y usalo en el encabezado `Authorization: Bearer <access_token>` de las consultas al bróker.
3. Para renovar el acceso, enviá al mismo endpoint `grant_type` con el valor `refresh_token` y el campo `refresh_token` obtenido al autenticarte. La guía de IOL indica una vigencia de 15 minutos para el token de acceso. [Autenticación y renovación](https://developers.iolinversiones.com/docs/auth)

Las respuestas tienen los campos `meta`, `data` y `error`. En una consulta exitosa, leé `data`. Ante un error, revisá el estado HTTP y `error.code`. Para que soporte pueda identificar la solicitud, usá `meta.trace_id` o el encabezado `X-IOL-Trace-ID`. [Formato de respuesta](https://developers.iolinversiones.com/api/llms)

### Consultas del MCP propio que combinan inversiones y cripto

Todas las rutas de la tabla usan `GET` sobre la URL base. Los identificadores de categoría y panel se obtienen de la API en ese orden.

| Herramienta local | Ruta | Uso en el proyecto |
| --- | --- | --- |
| `get_iol_account_activity` | `/broker/accounts/activities` y `/broker/accounts/activities/operations` | Reúne siete días de actividad de la cuenta argentina para los avisos de [IOL Pet](../apps/desktop-pet/README.md). |
| `list_iol_crypto_panels` | `/broker/assets/types?country=AR` y `/broker/assets/panels?country=AR&asset_type=…` | Busca categorías cripto y enumera sus paneles. Si IOL no informa una categoría reconocida, devuelve una lista vacía. |
| `get_iol_crypto_panel` | `/broker/market-data/screener` | Consulta instrumentos y puntas de un panel con `country=AR`, `asset_type`, `panel` y `term` (`T0` o `T1`). |
| `value_iol_and_crypto_positions` | `/broker/accounts/AR/positions?valuation_currency=ARS` | Toma `data.total_market_value` como valor de las posiciones argentinas y lo combina con la valuación de las cantidades cripto que ingresaste. El efectivo queda fuera del cálculo. |

Podés contrastar el contrato publicado con las consultas y los campos que efectivamente lee el proyecto. [Especificación REST](https://developers.iolinversiones.com/api/llms) · [Cliente del bróker](../apps/crypto-mcp/src/modules/crypto/broker.ts)

## MCP oficial

En un cliente compatible, agregá un servidor remoto con la URL `https://mcp.invertironline.com` y transporte **Streamable HTTP**. Completá el consentimiento OAuth 2.0 en IOL y elegí el modo de acceso para tu cuenta. Podés revocar el permiso desde IOL. [Conexión y permisos](https://mcp.invertironline.com/documentacion-tecnica)

| Modo | Qué permite |
| --- | --- |
| Solo lectura | Consultar, por ejemplo, posiciones con `get_portfolio`, efectivo con `get_balance` y movimientos con `get_activities`. |
| Confirmar operaciones | Revisar la validación previa y autorizar el envío de la operación mediante un enlace de un solo uso que vence. |
| Automático | El servidor puede ejecutar la operación después de validarla. |

IOL clasifica 34 herramientas en 22 de consulta, 4 de validación y 8 operativas. Por ejemplo, `validate_order` estima costos, comisiones e impuestos antes de enviar una orden. La disponibilidad de las herramientas depende del modo elegido. [Catálogo oficial de herramientas y efectos](https://mcp.invertironline.com/documentacion-tecnica)

## Uso desde el MCP propio

Conectá el cliente por `stdio` o por Streamable HTTP dentro de la tailnet. Las herramientas locales cubren la API REST, las consultas públicas de cripto y los cálculos de bonos. La sesión REST se renueva automáticamente cuando configurás usuario y contraseña. Si suministrás un token REST aislado, necesitás reemplazarlo al vencer.

Para sumar las funciones exclusivas de IOL, ejecutá `pnpm --filter @iol/crypto-mcp login` en la máquina del servidor, autorizá la cuenta en IOL, configurá `IOL_OFFICIAL=true` y reiniciá el servicio. Las herramientas oficiales usan sus nombres originales. Por ejemplo, `get_portfolio` usa OAuth e `iol_get_portfolio` consulta la API REST. Los permisos de IOL y el modo local determinan las operaciones disponibles. Verificá qué herramientas devuelve `tools/list` y evitá enviar una misma orden por las dos vías. [Configuración y herramientas](../apps/crypto-mcp/README.md)
