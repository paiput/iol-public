import { registerServices } from "./services.js";
import type { AccessMode } from "../../shared/confirmation.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { BrokerApi } from "./api.js";
import { registerQueries } from "./queries.js";
import { registerActions } from "./actions.js";

export { createBrokerApi, type Credentials, type BrokerApi, type Change } from "./api.js";
export { instrument, symbol, watchlistId, watchlistName } from "./inputs.js";

export function registerBrokerTools(server: McpServer, api: BrokerApi, mode: AccessMode) {
  registerQueries(server, api);
  registerServices(server, api);
  registerActions(server, api, mode);
}

export function registerActivityTools(server: McpServer, api: BrokerApi) {
  registerQueries(server, api, true);
}

export { createWatchlistReader, registerWatchlist } from "./watchlist.js";
