import { registerMarketSnapshot } from "./modules/crypto/index.js";
import { registerExchangeReference } from "./modules/exchange/index.js";
import { createFavoritesGateway, registerFavorites } from "./modules/favorites/index.js";
import { connectOfficial } from "./modules/official/index.js";
import { createPurchasesGateway, registerPurchases } from "./modules/purchases/index.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { startHttp } from "./http.js";
import { tailnetAddress } from "./shared/network.js";
import { createServerFactory } from "./server.js";

const isHttp = process.argv.includes("--http");
const sharedKeyFile = isHttp ? undefined : process.env.IOL_MCP_HTTP_KEY_FILE;
const favoritesKeyFile = isHttp ? undefined : process.env.IOL_MCP_FAVORITES_KEY_FILE;

const purchasesKeyFile = isHttp ? undefined : process.env.IOL_MCP_PURCHASES_KEY_FILE;

if (purchasesKeyFile) {
  if (sharedKeyFile || favoritesKeyFile) throw new Error("Use a dedicated process for purchases access.");
  await servePurchasesGateway(purchasesKeyFile);
} else if (favoritesKeyFile) {
  if (sharedKeyFile) throw new Error("Use a dedicated process for favorites access.");
  await serveFavoritesGateway(favoritesKeyFile);
} else {
  await serve();
}

// Exposes nothing but the three favorites tools of the shared server, with no local IOL session.
async function serveFavoritesGateway(keyFile: string) {
  const gateway = createFavoritesGateway(keyFile);
  const server = new McpServer({ name: "iol-favorites", version: "0.3.0" });
  registerFavorites(server, gateway.backend);
  const stop = () => void gateway.close().finally(() => process.exit(0));
  process.stdin.once("end", stop);
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  await server.connect(new StdioServerTransport());
}

// Exposes nothing but the two purchase tools of the shared server, with no local IOL session.
async function servePurchasesGateway(keyFile: string) {
  const gateway = createPurchasesGateway(keyFile);
  const server = new McpServer({ name: "iol-purchases", version: "0.3.0" });
  registerPurchases(server, gateway.backend);
  const stop = () => void gateway.close().finally(() => process.exit(0));
  process.stdin.once("end", stop);
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  await server.connect(new StdioServerTransport());
}

async function serve() {
  const {
    IOL_API_USERNAME: username,
    IOL_API_PASSWORD: password,
    IOL_API_ACCESS_TOKEN: token,
    IOL_MODE: mode = "read",
  } = sharedKeyFile ? {} : process.env;
  if ((username || password) && (!username || !password || token)) {
    throw new Error("Configure either an IOL username and password or a single REST access token.");
  }
  if (mode !== "read" && mode !== "confirm" && mode !== "automatic") throw new Error("Invalid IOL_MODE.");
  const credentials = username && password ? { username, password } : token;
  const official =
    !sharedKeyFile && process.env.IOL_OFFICIAL === "true"
      ? await connectOfficial().catch(() => {
          console.error("Official MCP unavailable. Run the login command and restart to reconnect.");
          return undefined;
        })
      : undefined;
  if (mode !== "read" && !credentials && !official)
    throw new Error("IOL credentials required for write access.");
  const createServer = createServerFactory(credentials, mode, official, sharedKeyFile);

  if (!isHttp) {
    const server = createServer();
    registerMarketSnapshot(server);
    registerExchangeReference(server);
    await server.connect(new StdioServerTransport());
    return;
  }
  const port = Number(process.env.IOL_MCP_PORT ?? 8787);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid IOL_MCP_PORT.");
  const favoritesKey = process.env.IOL_MCP_FAVORITES_KEY;
  if (favoritesKey !== undefined && (!credentials || mode === "read")) {
    throw new Error("Favorites access requires IOL REST credentials and confirm or automatic mode.");
  }
  const purchasesKey = process.env.IOL_MCP_PURCHASES_KEY;
  if (purchasesKey !== undefined && (!credentials || mode !== "confirm")) {
    throw new Error("Purchases access requires IOL REST credentials and confirm mode.");
  }
  const tailnet = tailnetAddress();
  if (!tailnet) console.error("No Tailscale IPv4 on tailscale0. Listening on loopback only.");
  const addresses = tailnet ? ["127.0.0.1", tailnet] : ["127.0.0.1"];
  for (const address of addresses) {
    const { listener, stop } = startHttp(
      createServer,
      process.env.IOL_MCP_HTTP_KEY ?? "",
      port,
      address,
      process.env.IOL_MCP_ACTIVITY_KEY,
      favoritesKey,
      purchasesKey,
    );
    if (address === tailnet)
      listener.once("listening", () =>
        console.error(`IOL MCP listening at http://${address}:${port}/mcp`),
      );
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  }
}
