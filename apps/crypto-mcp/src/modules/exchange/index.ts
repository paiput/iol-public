import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Decimal } from "decimal.js";
import { z } from "zod";
import { ProviderError, request } from "../../shared/http.js";
import { readOnly, respond } from "../../shared/tools.js";

const cacheDuration = 5 * 60_000;
// Long weekends can leave the previous trading day's quote in effect for four days.
const maximumAge = 4 * 24 * 60 * 60_000;
const mepQuote = z.object({
  moneda: z.literal("USD"),
  casa: z.literal("bolsa"),
  venta: z.number().positive(),
  fechaActualizacion: z.iso.datetime({ offset: true }),
});

async function fetchReference() {
  const response = await request("https://dolarapi.com/v1/dolares/bolsa");
  const quote = mepQuote.parse(await response.json());
  return {
    sellPrice: new Decimal(quote.venta).toFixed(),
    updatedAt: new Date(quote.fechaActualizacion).toISOString(),
    source: "DolarAPI" as const,
  };
}

export function createExchangeReader() {
  let cached: ReturnType<typeof fetchReference> | undefined;
  let expiresAt = 0;

  return async () => {
    if (!cached || Date.now() >= expiresAt) {
      cached = fetchReference();
      expiresAt = Date.now() + cacheDuration;
    }
    const reference = await cached;
    const age = Date.now() - Date.parse(reference.updatedAt);
    if (age < 0 || age > maximumAge) {
      throw new ProviderError("La cotización del dólar MEP está fuera del período válido.");
    }
    return reference;
  };
}

export function registerExchangeReference(server: McpServer) {
  const readReference = createExchangeReader();
  server.registerTool(
    "get_mep_reference",
    {
      description:
        "Consultá el dólar MEP vendedor de DolarAPI en pesos por dólar para ver en USD las acciones que cotizan en pesos.",
      inputSchema: z.strictObject({}),
      annotations: readOnly,
    },
    () => respond(readReference),
  );
}
