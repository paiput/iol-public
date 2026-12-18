import { load } from "cheerio/slim";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ProviderError, request } from "../../shared/http.js";
import { readOnly, respond } from "../../shared/tools.js";
import type { BrokerApi } from "./api.js";
import { currency, identifier } from "./inputs.js";

const fundsUrl = "https://iol.invertironline.com/mercado/cotizaciones/argentina/Fondos";

export function parseFunds(html: string) {
  const $ = load(html);
  const rows = $("#cotizaciones tbody tr").toArray();
  const funds = rows.map((row) => {
    const cells = $(row).find("td");
    const symbol = cells.find("a[data-symbol]").attr("data-symbol")?.trim();
    const name = cells.find("small").text().trim();
    const field = (index: number) => cells.eq(index).text().trim().replace(/\s+/g, " ");
    const price = field(3).match(/^(AR|US)\$\s*([\d.]+(?:,\d+)?)$/);
    if (!symbol || !name || !price || cells.length < 9)
      throw new ProviderError("No se pudo validar el formato del catálogo de fondos de IOL.");
    return {
      symbol,
      name,
      category: field(1),
      horizon: field(2),
      currency: price[1] === "AR" ? "ARS" : "USD",
      last: price[2].replaceAll(".", "").replace(",", "."),
      redemption: field(7),
      manager: field(8),
    };
  });
  if (!funds.length || new Set(funds.map((f) => f.symbol)).size !== funds.length)
    throw new ProviderError("No se pudo leer el catálogo de fondos de IOL.");
  return funds;
}

const termsSchema = z.array(
  z.object({ term_id: z.int(), term_days: z.int().positive(), due_date: z.string() }),
);
const side = z.object({ rate: z.number(), amount: z.number() });
const bookSchema = z.array(z.object({ position: z.int(), bid: side, ask: side }));

async function repoRates(api: BrokerApi, currency: string, days?: number) {
  const terms = termsSchema.parse(await api.query("/market-data/repos/terms", { currency }));
  const selected =
    days === undefined
      ? terms.sort((a, b) => a.term_days - b.term_days).slice(0, 3)
      : terms.filter((t) => t.term_days === days);
  if (!selected.length) throw new ProviderError("IOL no informó plazos disponibles para esa consulta.");
  const rates = await Promise.all(
    selected.map(async (term) => {
      const book = bookSchema.parse(
        await api.query("/market-data/repos/quotes", { currency, term_id: term.term_id }),
      );
      const best = book.find((row) => row.position === 1);
      return { ...term, bid: best?.bid ?? null, ask: best?.ask ?? null };
    }),
  );
  return {
    currency,
    rates,
    retrievedAt: new Date().toISOString(),
    notice:
      "TNA en porcentaje. Se muestran las puntas de colocador (bid) y tomador (ask) de los plazos informados por IOL.",
  };
}

export function registerServices(server: McpServer, api: BrokerApi) {
  server.registerTool(
    "iol_get_fci_funds",
    {
      description:
        "Consultá el catálogo público de fondos de IOL y los plazos de rescate. El último precio es informativo.",
      inputSchema: z.strictObject({ currency: currency.optional() }),
      annotations: readOnly,
    },
    ({ currency }) =>
      respond(async () => {
        const response = await request(fundsUrl);
        const funds = parseFunds(await response.text()).filter(
          (fund) => !currency || fund.currency === currency,
        );
        return { funds, source: fundsUrl, retrievedAt: new Date().toISOString() };
      }),
  );
  server.registerTool(
    "iol_get_caucion_rates",
    {
      description: "Consultá las tasas de caución de los tres plazos más cortos que devuelve IOL.",
      inputSchema: z.strictObject({ currency }),
      annotations: readOnly,
    },
    ({ currency }) => respond(() => repoRates(api, currency)),
  );
  server.registerTool(
    "iol_get_caucion_rate",
    {
      description: "Consultá las tasas de caución para una cantidad exacta de días.",
      inputSchema: z.strictObject({ currency, days: z.int().positive() }),
      annotations: readOnly,
    },
    ({ currency, days }) => respond(() => repoRates(api, currency, days)),
  );
  server.registerTool(
    "iol_get_order_status",
    {
      description:
        "Buscá una orden por su número exacto y rango de fechas en el historial de operaciones.",
      inputSchema: z.strictObject({
        order_id: identifier,
        start_date: z.iso.date(),
        end_date: z.iso.date(),
        country: z.enum(["AR", "US"]),
      }),
      annotations: readOnly,
    },
    ({ order_id, ...range }) =>
      respond(async () => {
        if (range.start_date > range.end_date) throw new ProviderError("Revisá el rango de fechas.");
        const operations = z
          .array(z.looseObject({ order_id: z.string(), status: z.string() }))
          .parse(await api.query("/accounts/activities/operations", range));
        const matches = operations.filter((item) => item.order_id === order_id);
        if (!matches.length)
          throw new ProviderError(
            "La orden no figura en el período consultado. Verificá las fechas y el país.",
          );
        return { order_id, operations: matches };
      }),
  );
}
