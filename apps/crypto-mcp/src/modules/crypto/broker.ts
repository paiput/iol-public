import { accountEvents, activityRange, movements, operations } from "./activity.js";
import { z } from "zod";
import type { BrokerApi } from "../broker/index.js";
import { ProviderError } from "../../shared/http.js";

const brokerUrl = "https://api.iolinversiones.com/broker";
const options = z.array(z.object({ id: z.string().min(1), name: z.string() }));
const screener = z.array(
  z.object({
    instrument: z.object({
      symbol: z.string(),
      name: z.string(),
      currency: z.string(),
      market: z.string(),
    }),
    quotes: z.object({ last: z.number(), change_percent: z.number() }),
    book: z.object({
      ask: z.object({ price: z.number(), size: z.number() }),
      bid: z.object({ price: z.number(), size: z.number() }),
    }),
  }),
);

function isCryptoType(value: string) {
  return /^(?:cripto|crypto|criptomonedas?|cryptocurrenc(?:y|ies)|criptoactivos?|cryptoassets?)$/i.test(
    value.replace(/[ _-]/g, ""),
  );
}

export function createBrokerClient(api: BrokerApi) {
  async function read<T>(path: string, params: Record<string, string>, schema: z.ZodType<T>) {
    return schema.parse(await api.query(path, params));
  }

  async function fetchAccountActivity() {
    const range = activityRange(Date.now());
    const [activities, orders] = await Promise.all([
      read("/accounts/activities", { ...range, movement_type: "all" }, movements),
      read("/accounts/activities/operations", range, operations),
    ]);
    return accountEvents(activities, orders);
  }

  async function fetchCryptoPanels() {
    const types = await read("/assets/types", { country: "AR" }, options);
    const cryptoTypes = types.filter(({ id, name }) => isCryptoType(id) || isCryptoType(name));
    const groups = await Promise.all(
      cryptoTypes.map(async ({ id }) => ({
        assetType: id,
        panels: await read("/assets/panels", { country: "AR", asset_type: id }, options),
      })),
    );
    return {
      source: brokerUrl,
      groups,
      notice: groups.length
        ? "Los paneles del bróker no acreditan acceso a la billetera de IOL cripto."
        : "La API del bróker no devolvió una categoría cripto reconocible para Argentina.",
    };
  }

  async function fetchCryptoPanel(assetType: string, panel: string, term: "T0" | "T1") {
    const { groups } = await fetchCryptoPanels();
    const group = groups.find((item) => item.assetType === assetType);
    if (!group?.panels.some(({ id }) => id === panel)) {
      throw new ProviderError("IOL no informó ese panel para cripto. Consultá los paneles disponibles.");
    }
    const instruments = await read(
      "/market-data/screener",
      {
        country: "AR",
        asset_type: assetType,
        panel,
        term,
      },
      screener,
    );
    return {
      source: brokerUrl,
      assetType,
      panel,
      term,
      instruments,
      retrievedAt: new Date().toISOString(),
    };
  }

  async function fetchPortfolioValue() {
    const data = await read(
      "/accounts/AR/positions",
      { valuation_currency: "ARS" },
      z.object({
        account: z.literal("AR"),
        currency: z.literal("ARS"),
        total_market_value: z.number().nonnegative(),
      }),
    );
    return { valueARS: data.total_market_value, source: brokerUrl + "/accounts/AR/positions" };
  }

  return { fetchAccountActivity, fetchCryptoPanels, fetchCryptoPanel, fetchPortfolioValue };
}
