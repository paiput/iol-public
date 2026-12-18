import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ProviderError } from "./http.js";

export type AccessMode = "read" | "confirm" | "automatic";

export async function confirmChange(
  server: McpServer,
  summary: string,
  signal: AbortSignal,
  requestId: string | number,
) {
  if (!server.server.getClientCapabilities()?.elicitation?.form) {
    throw new ProviderError(
      "Tu cliente MCP no admite formularios de confirmación. No se envió la operación.",
    );
  }
  const expiresAt = Date.now() + 60_000;
  const decision = await server.server.elicitInput(
    {
      mode: "form",
      message: `Vas a realizar un cambio real en IOL. ${summary}`,
      requestedSchema: {
        type: "object",
        properties: {
          confirm: {
            type: "boolean",
            title: "Confirmo este cambio en mi cuenta de IOL",
            default: false,
          },
        },
        required: ["confirm"],
      },
    },
    { timeout: 60_000, signal, relatedRequestId: requestId },
  );
  if (
    signal.aborted ||
    Date.now() >= expiresAt ||
    decision.action !== "accept" ||
    decision.content?.confirm !== true
  )
    throw new ProviderError("No se confirmó el cambio. No se envió a IOL.");
}
