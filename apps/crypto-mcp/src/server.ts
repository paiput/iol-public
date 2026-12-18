import { registerFixedIncome } from "./modules/fixed-income/index.js";
import { registerOfficialTools, type OfficialConnection } from "./modules/official/index.js";
import type { AccessMode } from "./shared/confirmation.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  createBrokerApi,
  createWatchlistReader,
  registerActivityTools,
  registerWatchlist,
  registerBrokerTools,
  type Credentials,
} from "./modules/broker/index.js";
import { registerCryptoTools } from "./modules/crypto/index.js";
import { createFavoritesPlanner, registerFavorites } from "./modules/favorites/index.js";
import { createPurchasePlanner, registerPurchases } from "./modules/purchases/index.js";
import type { Scope } from "./http.js";

export function createServerFactory(
  credentials?: Credentials,
  mode: AccessMode = "read",
  official?: OfficialConnection,
  sharedKeyFile?: string,
) {
  if (sharedKeyFile && (credentials || official || mode !== "read")) {
    throw new Error("Shared activity access requires a dedicated read-only client.");
  }
  const api = credentials ? createBrokerApi(credentials) : undefined;
  const readWatchlist = api && createWatchlistReader(api);
  return (scope: Scope = "full") => {
    if (scope === "favorites") {
      const server = new McpServer({ name: "iol-favorites", version: "0.3.0" });
      if (api && mode !== "read") registerFavorites(server, createFavoritesPlanner(api));
      return server;
    }
    if (scope === "purchases") {
      const server = new McpServer({ name: "iol-purchases", version: "0.3.0" });
      // Each purchase is confirmed by the user, so automatic mode never publishes these tools.
      if (api && mode === "confirm") registerPurchases(server, createPurchasePlanner(api));
      return server;
    }
    if (scope === "activity") {
      const server = new McpServer({ name: "iol-activity", version: "0.3.0" });
      if (api && readWatchlist) {
        registerActivityTools(server, api);
        registerWatchlist(server, readWatchlist);
      }
      return server;
    }
    const server = new McpServer(
      { name: "iol-mcp", title: "Inversiones y cripto", version: "0.3.0" },
      {
        instructions:
          "Mostrá los importes en formato es-AR con moneda explícita. Indicá la fuente y la hora de cada precio. Las tenencias cripto las aporta el usuario. Respetá el modo de operación. No dupliques una operación entre la API REST y el MCP oficial. Nunca solicites credenciales por chat ni reintentes una operación con resultado incierto.",
      },
    );
    registerCryptoTools(server, api, sharedKeyFile);
    if (readWatchlist) registerWatchlist(server, readWatchlist);
    registerFixedIncome(server);
    if (api) registerBrokerTools(server, api, mode);
    if (official) registerOfficialTools(server, official, mode);
    return server;
  };
}
