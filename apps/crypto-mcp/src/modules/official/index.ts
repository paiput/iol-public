import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { CallToolResultSchema, type Tool } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { confirmChange, type AccessMode } from "../../shared/confirmation.js";
import { ProviderError } from "../../shared/http.js";
import { readOnly } from "../../shared/tools.js";
import { loadSession, oauthProvider, officialFetch, officialUrl, sessionFile } from "./oauth.js";

export { login } from "./login.js";

const queries = new Set([
  "get_portfolio",
  "get_balance",
  "get_activities",
  "get_asset_quote",
  "get_asset_info",
  "get_price_history",
  "get_options_chain",
  "get_next_corporate_events",
  "get_caucion_rates",
  "get_caucion_rate",
  "get_fixed_income_analytics",
  "simulate_fixed_income_by_amount",
  "simulate_fixed_income_by_nominals",
  "get_yield_curves",
  "get_yield_curve",
  "get_yield_curve_history",
  "get_yield_curve_instruments",
  "simulate_yield_curve",
  "get_fci_funds",
  "get_order_status",
  "get_stop_loss_and_take_profit",
  "get_ddjj",
]);
const validations = new Set([
  "validate_order",
  "validate_caucion",
  "validate_fci_subscription",
  "validate_fci_redemption",
]);
const changes = new Map([
  ["accept_ddjj", "Aceptar una declaración jurada con efecto legal e irreversible"],
  ["place_order", "Enviar una orden"],
  ["cancel_order", "Cancelar una orden"],
  ["place_caucion", "Colocar una caución"],
  ["subscribe_fci", "Suscribir un fondo"],
  ["redeem_fci", "Rescatar un fondo"],
  ["create_stop_loss_or_take_profit", "Crear una orden automática de venta"],
  ["delete_stop_loss_or_take_profit", "Eliminar una orden automática de venta"],
]);

export type OfficialConnection = {
  client: Pick<Client, "callTool">;
  tools: Tool[];
};

export async function connectOfficial(): Promise<OfficialConnection> {
  const { redirectUrl } = loadSession(sessionFile);
  const transport = new StreamableHTTPClientTransport(new URL(officialUrl), {
    authProvider: oauthProvider(sessionFile, redirectUrl),
    fetch: officialFetch,
  });
  const client = new Client({ name: "iol-mcp", version: "0.3.0" });
  const tools: Tool[] = [];
  try {
    const signal = AbortSignal.timeout(15_000);
    await client.connect(transport, { signal });
    let cursor: string | undefined;
    do {
      const page = await client.listTools({ cursor }, { signal });
      tools.push(...page.tools);
      cursor = page.nextCursor;
    } while (cursor);
    return { client, tools };
  } catch (error) {
    await client.close();
    throw error;
  }
}

export function registerOfficialTools(
  server: McpServer,
  connection: OfficialConnection,
  mode: AccessMode,
) {
  const active = new Set<string>();
  for (const { name, inputSchema, description } of connection.tools) {
    const action = changes.get(name);
    const isQuery = queries.has(name);
    if (!isQuery && (mode === "read" || (!validations.has(name) && !action))) continue;
    if (active.has(name)) continue;
    try {
      // MCP describes nested JSON schemas as plain objects. Zod validates their structure during conversion.
      const schema = z.fromJSONSchema(inputSchema as z.core.JSONSchema.JSONSchema);
      if (!(schema instanceof z.ZodObject)) continue;
      // Reject schemas that cannot be published before they can break tools/list for the other modules.
      z.toJSONSchema(schema, { io: "input" });
      server.registerTool(
        name,
        {
          description: "MCP oficial de IOL. " + (description ?? name),
          inputSchema: schema,
          annotations: isQuery
            ? readOnly
            : {
                readOnlyHint: false,
                destructiveHint: !!action,
                idempotentHint: false,
                openWorldHint: true,
              },
        },
        async (args, { signal, requestId }) => {
          try {
            if (action && (mode !== "automatic" || name === "accept_ddjj")) {
              await confirmChange(
                server,
                action + " mediante el MCP oficial de IOL. Parámetros " + JSON.stringify(args),
                signal,
                requestId,
              );
            }
            signal.throwIfAborted();
            const result = await connection.client.callTool(
              { name, arguments: args },
              CallToolResultSchema,
              { signal, timeout: 30_000 },
            );
            return CallToolResultSchema.parse(result);
          } catch (error) {
            const text =
              error instanceof ProviderError
                ? error.message
                : action
                  ? "No se pudo confirmar el resultado. Verificá el estado en IOL antes de volver a operar."
                  : "No se pudo completar la consulta al MCP oficial. Revisá la conexión y los permisos.";
            return { isError: true, content: [{ type: "text", text }] };
          }
        },
      );
      active.add(name);
    } catch {
      console.error("Unsupported IOL schema for " + name);
    }
  }
  return [...active];
}
