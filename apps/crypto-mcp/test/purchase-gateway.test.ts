import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { startHttp, type Scope } from "../src/http.js";
import { createPurchasesGateway, registerPurchases } from "../src/modules/purchases/index.js";
import { createServerFactory } from "../src/server.js";
import { ProviderError } from "../src/shared/http.js";

type PurchasesBackend = Parameters<typeof registerPurchases>[1];

const login = { username: "test", password: "example" };
const tools = ["confirm_iol_purchase", "prepare_iol_purchase"];
const order = { symbol: "GGAL", market: "BCBA", currency: "ARS", quantity: "10", limitPrice: "100.50" } as const;
const entry = fileURLToPath(new URL("../src/index.js", import.meta.url));
const randomKey = () => randomBytes(32).toString("base64url");

async function connect(context: TestContext, server: McpServer) {
  const [left, right] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await server.connect(right);
  await client.connect(left);
  context.after(() => client.close());
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown>) {
  const result = CallToolResultSchema.parse(await client.callTool({ name, arguments: args }));
  const [message] = result.content;
  return {
    isError: result.isError === true,
    data: result.structuredContent ?? {},
    text: message?.type === "text" ? message.text : "",
  };
}
async function prepare(client: Client) {
  const { data, isError, text } = await call(client, "prepare_iol_purchase", order);
  assert.equal(isError, false, text);
  return data as { token: string };
}
const confirm = (client: Client, token: string) =>
  call(client, "confirm_iol_purchase", { token, confirm: true });
async function names(client: Client) {
  if (!client.getServerCapabilities()?.tools) return [];
  return (await client.listTools()).tools.map((tool) => tool.name).sort();
}

// Stands in for the planner. Each MCP session gets its own, so a code only works where it was prepared.
function fakeShop() {
  const shop = { sessions: 0, orders: [] as string[] };
  const backend = (): PurchasesBackend => {
    let pending: string | undefined;
    return {
      async prepare(input) {
        pending = randomKey();
        return {
          token: pending,
          ...input,
          dueDate: "2026-12-14",
          settlementTerm: "T1",
          amount: "1005.00",
          commission: "5.03",
          vat: "1.06",
          marketFee: "0.80",
        };
      },
      async confirm(token) {
        if (token !== pending) throw new ProviderError("No hay una compra pendiente con ese código.");
        pending = undefined;
        shop.orders.push(token);
        return { orderId: String(9000 + shop.orders.length) };
      },
    };
  };
  const others = createServerFactory(login, "confirm");
  const factory = (scope: Scope = "full") => {
    if (scope !== "purchases") return others(scope);
    shop.sessions += 1;
    const server = new McpServer({ name: "iol-purchases", version: "1" });
    registerPurchases(server, backend());
    return server;
  };
  return { shop, factory };
}

async function exitOf(env: Record<string, string>, args: string[] = []) {
  const child = spawn(process.execPath, [entry, ...args], { env, stdio: ["ignore", "ignore", "pipe"] });
  let errors = "";
  child.stderr.on("data", (chunk) => (errors += String(chunk)));
  const [code] = (await once(child, "exit")) as [number | null];
  return { code, errors };
}

test("purchase tools exist only on the purchases scope in confirm mode with REST", async (context) => {
  const list = async (server: McpServer) => names(await connect(context, server));
  const factory = createServerFactory(login, "confirm");
  assert.deepEqual(await list(factory("purchases")), tools);
  assert.deepEqual(await list(createServerFactory("rest-token", "confirm")("purchases")), tools);
  assert.deepEqual(await list(createServerFactory(login, "automatic")("purchases")), []);
  assert.deepEqual(await list(createServerFactory(login, "read")("purchases")), []);
  assert.deepEqual(await list(createServerFactory()("purchases")), []);
  for (const scope of ["full", "activity", "favorites"] as const) {
    for (const mode of ["confirm", "automatic"] as const) {
      const exposed = await list(createServerFactory(login, mode)(scope));
      assert.ok(!exposed.some((name) => tools.includes(name)), scope + " " + mode);
    }
  }
});

test("the purchases key reaches only its two tools and must differ from every other key", async (context) => {
  const [key, activityKey, favoritesKey, purchasesKey] = [1, 2, 3, 4].map(randomKey);
  const { shop, factory } = fakeShop();
  for (const repeated of [key, activityKey, favoritesKey, "short"]) {
    assert.throws(() => startHttp(factory, key, 0, "127.0.0.1", activityKey, favoritesKey, repeated));
  }
  assert.throws(() => startHttp(factory, key, 0, "127.0.0.1", undefined, undefined, key));
  const { listener, stop } = startHttp(
    factory,
    key,
    0,
    "127.0.0.1",
    activityKey,
    favoritesKey,
    purchasesKey,
  );
  context.after(stop);
  await once(listener, "listening");
  const address = listener.address();
  assert.ok(address && typeof address !== "string");
  const url = new URL("http://127.0.0.1:" + address.port + "/mcp");

  async function open(secret: string) {
    const transport = new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { authorization: "Bearer " + secret } },
    });
    const client = new Client({ name: "test", version: "1" });
    await client.connect(transport);
    context.after(() => client.close());
    return { client, transport };
  }
  const buyer = await open(purchasesKey);
  assert.deepEqual(await names(buyer.client), tools);
  const plan = await prepare(buyer.client);
  for (const secret of [key, activityKey, favoritesKey]) {
    const { client, transport } = await open(secret);
    const exposed = await names(client);
    assert.ok(!exposed.some((name) => tools.includes(name)));
    assert.equal((await confirm(client, plan.token)).isError, true);
    const crossScope = await fetch(url, {
      method: "DELETE",
      headers: { authorization: "Bearer " + secret, "mcp-session-id": buyer.transport.sessionId ?? "" },
    });
    assert.equal(crossScope.status, 404);
    await transport.terminateSession();
  }
  const ownSession = { authorization: "Bearer " + purchasesKey, "mcp-session-id": "" };
  for (const secret of [key, activityKey, favoritesKey]) {
    const { transport } = await open(secret);
    ownSession["mcp-session-id"] = transport.sessionId ?? "";
    assert.equal((await fetch(url, { method: "DELETE", headers: ownSession })).status, 404);
    await transport.terminateSession();
  }
  assert.deepEqual(shop.orders, []);
  assert.deepEqual((await confirm(buyer.client, plan.token)).data, { orderId: "9001" });
  await buyer.transport.terminateSession();
});

test("the gateway prepares and confirms in one session and never sends a confirmation twice", async (context) => {
  const [key, purchasesKey] = [1, 2].map(randomKey);
  const { shop, factory } = fakeShop();
  const { listener, stop } = startHttp(factory, key, 0, "127.0.0.1", undefined, undefined, purchasesKey);
  context.after(stop);
  await once(listener, "listening");
  const address = listener.address();
  assert.ok(address && typeof address !== "string");
  const url = new URL("http://127.0.0.1:" + address.port + "/mcp");

  const nativeFetch = globalThis.fetch;
  const wire = { sessions: [] as string[], confirmations: 0, dropNextConfirmation: false };
  context.mock.method(
    globalThis,
    "fetch",
    async (input: Parameters<typeof fetch>[0], init: RequestInit = {}) => {
      const session = new Headers(init.headers).get("mcp-session-id");
      if (session) wire.sessions.push(session);
      if (!String(init.body ?? "").includes("confirm_iol_purchase")) return nativeFetch(input, init);
      wire.confirmations += 1;
      const response = await nativeFetch(input, init);
      if (!wire.dropNextConfirmation) return response;
      wire.dropNextConfirmation = false;
      // The server finishes the order, then the answer is lost on the way back.
      await response.text();
      throw new TypeError("fetch failed");
    },
  );

  const directory = await mkdtemp(join(tmpdir(), "iol-purchases-"));
  context.after(() => rm(directory, { recursive: true }));
  const keyFile = join(directory, "purchases.env");
  await writeFile(keyFile, `IOL_MCP_HTTP_KEY=${purchasesKey}\nIOL_MCP_HTTP_URL=${url.href}\n`);
  await chmod(keyFile, 0o644);
  await assert.rejects(createPurchasesGateway(keyFile).backend.prepare(order));
  await chmod(keyFile, 0o600);
  assert.equal(shop.sessions, 0);

  const gateway = createPurchasesGateway(keyFile);
  const server = new McpServer({ name: "gateway", version: "1" });
  registerPurchases(server, gateway.backend);
  const pet = await connect(context, server);
  assert.deepEqual(await names(pet), tools);

  // A confirmation never opens a session of its own.
  assert.equal((await confirm(pet, randomKey())).isError, true);
  assert.equal(shop.sessions, 0);
  assert.equal(wire.confirmations, 0);

  const plan = await prepare(pet);
  assert.deepEqual({ ...plan, token: undefined }, {
    ...order,
    token: undefined,
    dueDate: "2026-12-14",
    settlementTerm: "T1",
    amount: "1005.00",
    commission: "5.03",
    vat: "1.06",
    marketFee: "0.80",
  });
  assert.deepEqual((await confirm(pet, plan.token)).data, { orderId: "9001" });
  assert.equal((await confirm(pet, plan.token)).isError, true);
  assert.equal(shop.sessions, 1);
  assert.equal(new Set(wire.sessions).size, 1);
  assert.deepEqual(shop.orders, [plan.token]);

  // The server drops idle sessions. A confirmation reports it without opening another one.
  const first = wire.sessions[0];
  const stale = await prepare(pet);
  const headers = { authorization: "Bearer " + purchasesKey, "mcp-session-id": first };
  assert.equal((await nativeFetch(url, { method: "DELETE", headers })).status, 200);
  const sent = wire.confirmations;
  const expired = await confirm(pet, stale.token);
  assert.match(expired.text, /venció/);
  assert.equal(wire.confirmations, sent + 1);
  assert.equal(shop.sessions, 1);
  assert.deepEqual(shop.orders, [plan.token]);
  assert.equal((await confirm(pet, stale.token)).isError, true);
  assert.equal(wire.confirmations, sent + 1);

  // Preparing sends no order, so it may open the next session.
  const second = await prepare(pet);
  assert.equal(shop.sessions, 2);
  wire.dropNextConfirmation = true;
  const lost = await confirm(pet, second.token);
  assert.equal(lost.isError, true);
  assert.match(lost.text, /Resultado incierto/);
  assert.match(lost.text, /No reintentes/);
  assert.deepEqual(shop.orders, [plan.token, second.token]);
  assert.equal(wire.confirmations, sent + 2);
  assert.equal((await confirm(pet, second.token)).isError, true);
  assert.equal(wire.confirmations, sent + 2);
  assert.equal(shop.orders.length, 2);
  assert.equal(shop.sessions, 2);

  const pending = await prepare(pet);
  await gateway.close();
  assert.equal((await confirm(pet, pending.token)).isError, true);
  assert.equal(shop.orders.length, 2);
});

test("the purchases stdio process exposes only its two tools and ignores IOL credentials", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "iol-purchases-"));
  context.after(() => rm(directory, { recursive: true }));
  const keyFile = join(directory, "purchases.env");
  // Port 9 is closed, so the gateway cannot reach a server during this test.
  await writeFile(keyFile, `IOL_MCP_HTTP_KEY=${randomKey()}\nIOL_MCP_HTTP_URL=http://127.0.0.1:9/mcp\n`, {
    mode: 0o600,
  });
  const client = new Client({ name: "test", version: "1" });
  context.after(() => client.close());
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [entry],
      env: {
        IOL_MCP_PURCHASES_KEY_FILE: keyFile,
        IOL_API_ACCESS_TOKEN: "unused",
        IOL_MODE: "automatic",
      },
    }),
  );
  assert.deepEqual(await names(client), tools);
  assert.equal((await call(client, "prepare_iol_purchase", order)).isError, true);
  assert.equal((await confirm(client, randomKey())).isError, true);

  for (const other of ["IOL_MCP_FAVORITES_KEY_FILE", "IOL_MCP_HTTP_KEY_FILE"]) {
    const shared = await exitOf({ IOL_MCP_PURCHASES_KEY_FILE: keyFile, [other]: keyFile });
    assert.equal(shared.code, 1);
    assert.match(shared.errors, /dedicated process for purchases/);
  }
});

test("the HTTP server refuses the purchases key outside confirm mode with REST", async () => {
  const keys = { IOL_MCP_HTTP_KEY: randomKey(), IOL_MCP_PURCHASES_KEY: randomKey(), IOL_MCP_PORT: "1" };
  const rejected: Record<string, string>[] = [
    { IOL_MODE: "automatic", IOL_API_ACCESS_TOKEN: "unused" },
    { IOL_MODE: "read", IOL_API_ACCESS_TOKEN: "unused" },
    { IOL_MODE: "read" },
  ];
  for (const env of rejected) {
    const { code, errors } = await exitOf({ ...keys, ...env }, ["--http"]);
    assert.equal(code, 1);
    assert.match(errors, /Purchases access requires IOL REST credentials and confirm mode/);
  }
});
