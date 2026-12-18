import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { ProviderError } from "./http.js";

export const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: true };

export async function respond(action: () => Promise<Record<string, unknown>>): Promise<CallToolResult> {
  try {
    const data = await action();
    return { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data };
  } catch (error) {
    const text =
      error instanceof ProviderError
        ? error.message
        : "No se pudo consultar o validar la respuesta del proveedor. Volvé a intentar más tarde.";
    return { isError: true, content: [{ type: "text", text }] };
  }
}
