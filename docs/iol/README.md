# Documentación de Invertir Online (IOL)

Copia local de la documentación pública de las APIs y del MCP de IOL. Descargada el 2026-12-12.

## Contenido

| Archivo | Qué es | Fuente |
| --- | --- | --- |
| `api/openapi.json` | Spec OpenAPI 3.1.2 de la API IOL Inversiones v1.0.0 (32 paths, 35 operaciones) | https://api.iolinversiones.com/openapi.json |
| `api/referencia-endpoints.md` | Referencia de endpoints en Markdown, generada desde el OpenAPI | https://developers.iolinversiones.com/api/llms |
| `api/websocket-guia.md` | Guía de la API WebSocket para asistentes de IA (versión del documento 2026-11-06) | https://developers.iolinversiones.com/IOL-WebSocket-Guia-para-IA.md |
| `api/portal/*.md` | Texto de las páginas de docs: autenticación, quickstart, primera cotización, WebSocket y recursos | https://developers.iolinversiones.com/docs |
| `api/coleccion-postman-api-clasica.json` | Colección Postman "IOL APIs DOC" de la API clásica (22 carpetas, 61 requests) | https://developers.invertironline.com/ |
| `mcp/documentacion.md` | Documentación del MCP de IOL (texto extraído de la página) | https://mcp.invertironline.com/ |

## Notas

- Hay dos APIs distintas: la **clásica** (colección Postman, `api.invertironline.com`) y **IOL Inversiones** (OpenAPI, `api.iolinversiones.com`). Antes de usar una, confirmar cuál corresponde a la cuenta y al entorno.
- Los archivos de `api/portal/` y `mcp/documentacion.md` son texto extraído de HTML: se pierden formato y bloques de código. Para la versión original, usar las URLs de la tabla.
- **Credenciales redactadas:** la colección clásica publicada incluía un `access_token` y un `refresh_token` de ejemplo con pinta de valores reales, además de un usuario y emails. En esta copia fueron reemplazados por `<SECRET_REDACTED>`, `<USUARIO>` y `<EMAIL>`. Si esos tokens siguen vigentes, conviene revocarlos.
- No se incluyó el MCP comunitario `fernandezpablo85/mcpiol`: no es oficial de IOL.
- Las páginas `https://www.invertironline.com/api` y `https://www.invertironline.com/mcp` son marketing. El contenido técnico está en las fuentes de la tabla.
