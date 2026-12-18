import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { readOnly, respond } from "../../shared/tools.js";
import { confirmInput, prepareInput, type FavoritesBackend } from "./schemas.js";

export { createFavoritesGateway } from "./gateway.js";
export { createFavoritesPlanner } from "./planner.js";

export function registerFavorites(server: McpServer, backend: FavoritesBackend) {
  server.registerTool(
    "get_iol_favorites",
    {
      description:
        "Consultá tus listas de favoritos de IOL con el mercado y el símbolo de cada instrumento, sin cotizaciones ni datos de la cuenta.",
      inputSchema: z.strictObject({}),
      annotations: readOnly,
    },
    () => respond(backend.list),
  );
  server.registerTool(
    "prepare_iol_favorites",
    {
      description:
        "Prepará cambios en tus favoritos de IOL sin enviarlos. Indicá listId para agregar o quitar instrumentos de una lista existente, o solo name para crear una lista. Devuelve un código de un solo uso que vence a los 60 segundos.",
      inputSchema: prepareInput,
      annotations: readOnly,
    },
    (input) => respond(() => backend.prepare(input)),
  );
  server.registerTool(
    "confirm_iol_favorites",
    {
      description:
        "Aplicá en IOL los cambios preparados, solo después de que el usuario los confirme de forma explícita. Modifica la cuenta real. No reintentes automáticamente.",
      inputSchema: confirmInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    ({ token }, { signal }) => respond(() => backend.confirm(token, signal)),
  );
}
