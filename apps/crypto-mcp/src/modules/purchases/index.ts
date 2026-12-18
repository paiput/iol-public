import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { readOnly, respond } from "../../shared/tools.js";
import { confirmInput, prepareInput, type PurchasesBackend } from "./schemas.js";

export { createPurchasesGateway } from "./gateway.js";
export { createPurchasePlanner } from "./planner.js";

export function registerPurchases(server: McpServer, backend: PurchasesBackend) {
  server.registerTool(
    "prepare_iol_purchase",
    {
      description:
        "Prepará una compra limitada en IOL sin enviarla. Solo compras por cantidad entera con precio límite, que vencen hoy y usan liquidación T+1. Devuelve los costos estimados y un código de un solo uso que vence a los 60 segundos.",
      inputSchema: prepareInput,
      annotations: readOnly,
    },
    (input) => respond(() => backend.prepare(input)),
  );
  server.registerTool(
    "confirm_iol_purchase",
    {
      description:
        "Enviá a IOL la compra preparada, solo después de que el usuario la confirme de forma explícita. Opera con dinero real en la cuenta. No reintentes automáticamente.",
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
