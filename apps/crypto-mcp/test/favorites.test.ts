import assert from "node:assert/strict";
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
import { startHttp } from "../src/http.js";
import { createFavoritesGateway, registerFavorites } from "../src/modules/favorites/index.js";
import { createServerFactory } from "../src/server.js";

const login = { username: "test", password: "example" };
const tools = ["confirm_iol_favorites", "get_iol_favorites", "prepare_iol_favorites"];
const ggal = { market: "BCBA", symbol: "GGAL" };
const ypf = { market: "BCBA", symbol: "YPFD" };
const aapl = { market: "NASDAQ", symbol: "AAPL" };
type Item = { market: string | null; symbol: string };
type List = { id: number; name: string | null; items: Item[] };

// The MCP client declares no elicitation support, so nothing can be accepted on the user's behalf.
async function connect(context: TestContext, server: McpServer) {
  const [left, right] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await server.connect(right);
  await client.connect(left);
  context.after(() => client.close());
  return client;
}

function fakeBroker(context: TestContext, lists: List[], localOrigin?: string) {
  const nativeFetch = globalThis.fetch;
  const broker = {
    lists,
    requests: [] as string[],
    bodies: [] as unknown[],
    sessions: [] as string[],
    failWrite: undefined as undefined | ((request: string) => Response | undefined),
  };
  context.mock.method(
    globalThis,
    "fetch",
    async (input: Parameters<typeof fetch>[0], init: RequestInit = {}) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.origin === localOrigin) {
        const session = new Headers(init.headers).get("mcp-session-id");
        if (session) broker.sessions.push(session);
        return nativeFetch(input, init);
      }
      assert.equal(url.origin, "https://api.iolinversiones.com");
      const ok = (data: unknown) => Response.json({ data, error: null });
      if (url.pathname === "/auth/token")
        return ok({ access_token: "one", refresh_token: "refresh", expires_in: 900 });
      const method = init.method ?? "GET";
      const request = method + " " + url.pathname.replace("/broker", "");
      broker.requests.push(request);
      const path = request.split("/").slice(1);
      if (method === "GET" && path[0] === "assets")
        return path[1] === "NOPE" ? new Response(null, { status: 404 }) : ok({ symbol: path[1] });
      if (method === "GET")
        return ok(broker.lists.map((list) => ({ ...list, items_count: list.items.length })));
      const body: unknown = init.body ? JSON.parse(String(init.body)) : undefined;
      broker.bodies.push(body);
      const failure = broker.failWrite?.(request);
      if (failure) return failure;
      if (path.length === 1) {
        const created = { id: 90, ...(body as { name: string; items?: Item[] }) };
        broker.lists.push({ ...created, items: created.items ?? [] });
        return ok({ ...created, items: created.items ?? [] });
      }
      const list = broker.lists.find((item) => String(item.id) === path[1]);
      assert.ok(list && path[2] === "items");
      if (method === "POST") {
        list.items.push(body as Item);
        return ok({ added: true });
      }
      assert.equal(method, "DELETE");
      const market = url.searchParams.get("market");
      list.items = list.items.filter((item) => item.symbol !== path[3] || item.market !== market);
      return ok({ removed: true });
    },
  );
  return broker;
}

const writes = (requests: string[]) => requests.filter((request) => !request.startsWith("GET "));
async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = CallToolResultSchema.parse(await client.callTool({ name, arguments: args }));
  const [message] = result.content;
  return {
    isError: result.isError === true,
    data: result.structuredContent ?? {},
    text: message?.type === "text" ? message.text : "",
  };
}
async function prepare(client: Client, args: Record<string, unknown>) {
  const { data, isError, text } = await call(client, "prepare_iol_favorites", args);
  assert.equal(isError, false, text);
  assert.match(String(data.token), /^[A-Za-z0-9_-]{43}$/);
  return data as { token: string; listName: string; add: Item[]; remove: Item[] };
}
const confirm = (client: Client, token: string) =>
  call(client, "confirm_iol_favorites", { token, confirm: true });

test("favorites tools exist only on the favorites scope with write access", async (context) => {
  const names = async (server: McpServer) => {
    const client = await connect(context, server);
    if (!client.getServerCapabilities()?.tools) return [];
    return (await client.listTools()).tools.map((tool) => tool.name).sort();
  };
  const factory = createServerFactory(login, "confirm");
  assert.deepEqual(await names(factory("favorites")), tools);
  assert.deepEqual(await names(createServerFactory(login, "automatic")("favorites")), tools);
  assert.deepEqual(await names(createServerFactory(login, "read")("favorites")), []);
  assert.deepEqual(await names(createServerFactory()("favorites")), []);
  for (const scope of ["full", "activity"] as const) {
    assert.ok(!(await names(factory(scope))).some((name) => tools.includes(name)), scope);
  }
});

test("lists favorites without quotes and prepares a delta without writing", async (context) => {
  const broker = fakeBroker(context, [
    { id: 27, name: "Acciones", items: [ggal, ggal, { market: null, symbol: "X" }] },
    { id: 28, name: null, items: [] },
  ]);
  const client = await connect(context, createServerFactory(login, "confirm")("favorites"));
  assert.deepEqual((await call(client, "get_iol_favorites")).data, {
    lists: [
      { id: "27", name: "Acciones", items: [ggal, { market: "", symbol: "X" }] },
      { id: "28", name: "", items: [] },
    ],
  });
  broker.lists.push({ id: 29, name: "Tech & AI", items: [ggal] });
  const lower = { market: "BCBA", symbol: "ggal" };
  const echoed = await prepare(client, { listId: "29", name: " Tech & AI ", remove: [lower] });
  assert.deepEqual([echoed.listName, echoed.remove], ["Tech & AI", [lower]]);
  assert.deepEqual((await confirm(client, echoed.token)).data, { ok: true, applied: 1 });
  assert.deepEqual(writes(broker.requests), ["DELETE /watchlists/29/items/GGAL"]);
  broker.requests.length = 0;
  broker.bodies.length = 0;
  const plan = await prepare(client, { listId: "27", add: [ypf, aapl], remove: [ggal] });
  assert.deepEqual(
    { listName: plan.listName, add: plan.add, remove: plan.remove },
    { listName: "Acciones", add: [ypf, aapl], remove: [ggal] },
  );
  assert.deepEqual(writes(broker.requests), []);

  const result = await confirm(client, plan.token);
  assert.deepEqual(result.data, { ok: true, applied: 3 });
  assert.deepEqual(writes(broker.requests), [
    "POST /watchlists/27/items",
    "POST /watchlists/27/items",
    "DELETE /watchlists/27/items/GGAL",
  ]);
  assert.deepEqual(broker.bodies, [ypf, aapl, undefined]);

  const replay = await confirm(client, plan.token);
  assert.equal(replay.isError, true);
  assert.equal(writes(broker.requests).length, 3);
});

test("creates a list with one request, even when it is empty", async (context) => {
  const broker = fakeBroker(context, []);
  const client = await connect(context, createServerFactory(login, "automatic")("favorites"));
  assert.deepEqual((await call(client, "get_iol_favorites")).data, { lists: [] });
  const empty = await prepare(client, { name: "Seguimiento" });
  assert.deepEqual((await confirm(client, empty.token)).data, { ok: true, applied: 0 });
  const filled = await prepare(client, { name: "Bancos", add: [ggal] });
  assert.deepEqual((await confirm(client, filled.token)).data, { ok: true, applied: 1 });
  assert.deepEqual(writes(broker.requests), ["POST /watchlists", "POST /watchlists"]);
  assert.deepEqual(broker.bodies, [{ name: "Seguimiento" }, { name: "Bancos", items: [ggal] }]);
});

test("rejects conflicting or unknown changes before a code exists", async (context) => {
  const broker = fakeBroker(context, [{ id: 27, name: "Acciones", items: [ggal] }]);
  const client = await connect(context, createServerFactory(login, "confirm")("favorites"));
  for (const args of [
    {},
    { add: [ypf] },
    { listId: "27" },
    { listId: "99", add: [ypf] },
    { listId: "27", name: "Otra", add: [ypf] },
    { name: "Tech & AI" },
    { listId: "27", add: [ggal] },
    { listId: "27", add: [{ market: "BCBA", symbol: "ggal" }] },
    { listId: "27", remove: [ypf] },
    { listId: "27", add: [ypf, ypf] },
    { listId: "27", add: [ypf], remove: [ypf] },
    { listId: "27", add: [{ market: "BCBA", symbol: "NOPE" }] },
    { listId: "27", add: [{ market: "BYMA", symbol: "YPFD" }] },
    { listId: "27", add: [{ ...ypf, term: "T1" }] },
    { listId: "27/items", add: [ypf] },
    { name: "acciones" },
    { name: "Nueva", remove: [ggal] },
    { name: "../x" },
  ]) {
    const result = await call(client, "prepare_iol_favorites", args);
    assert.equal(result.isError, true, JSON.stringify(args));
  }
  for (const args of [
    { token: "x".repeat(43), confirm: true },
    { token: "x".repeat(43) },
    { token: "x".repeat(43), confirm: false },
  ]) {
    assert.equal((await call(client, "confirm_iol_favorites", args)).isError, true);
  }
  assert.deepEqual(writes(broker.requests), []);
});

test("a code works once, in its own session, for 60 seconds and only for the latest plan", async (context) => {
  const broker = fakeBroker(context, [{ id: 27, name: "Acciones", items: [ggal] }]);
  const factory = createServerFactory(login, "confirm");
  const client = await connect(context, factory("favorites"));
  const other = await connect(context, factory("favorites"));
  context.mock.timers.enable({ apis: ["Date"], now: Date.now() });

  const foreign = await prepare(client, { listId: "27", add: [ypf] });
  assert.equal((await confirm(other, foreign.token)).isError, true);

  const replaced = await prepare(client, { listId: "27", add: [aapl] });
  assert.equal((await confirm(client, foreign.token)).isError, true);
  context.mock.timers.tick(60_000);
  const expired = await confirm(client, replaced.token);
  assert.match(expired.text, /venció/);
  assert.deepEqual(writes(broker.requests), []);

  const fresh = await prepare(client, { listId: "27", add: [aapl] });
  context.mock.timers.tick(59_000);
  assert.deepEqual((await confirm(client, fresh.token)).data, { ok: true, applied: 1 });
});

test("a concurrent change cancels the plan before any write", async (context) => {
  const broker = fakeBroker(context, [{ id: 27, name: "Acciones", items: [ggal] }]);
  const client = await connect(context, createServerFactory(login, "confirm")("favorites"));
  const changed = await prepare(client, { listId: "27", add: [ypf] });
  broker.lists[0].items.push(aapl);
  assert.match((await confirm(client, changed.token)).text, /cambiaron/);

  const renamed = await prepare(client, { listId: "27", remove: [ggal] });
  broker.lists[0].name = "Otra";
  assert.equal((await confirm(client, renamed.token)).isError, true);

  const created = await prepare(client, { name: "Nueva" });
  broker.lists.push({ id: 30, name: "nueva", items: [] });
  assert.equal((await confirm(client, created.token)).isError, true);

  const removed = await prepare(client, { listId: "30", add: [ypf] });
  broker.lists.pop();
  assert.equal((await confirm(client, removed.token)).isError, true);
  assert.deepEqual(writes(broker.requests), []);
});

test("a failed or ambiguous write stops the plan without retries or rollback", async (context) => {
  const broker = fakeBroker(context, [{ id: 27, name: "Acciones", items: [ggal] }]);
  const client = await connect(context, createServerFactory(login, "confirm")("favorites"));
  const args = { listId: "27", add: [ypf, aapl], remove: [ggal] };

  let sent = 0;
  broker.failWrite = () => (++sent === 2 ? new Response(null, { status: 500 }) : undefined);
  const partial = await confirm(client, (await prepare(client, args)).token);
  assert.match(partial.text, /1 de 3 cambios\. Revisá/);
  assert.deepEqual(writes(broker.requests), [
    "POST /watchlists/27/items",
    "POST /watchlists/27/items",
  ]);

  broker.requests.length = 0;
  broker.failWrite = () => Response.json({ data: { added: false }, error: null });
  const refused = await confirm(
    client,
    (await prepare(client, { listId: "27", add: [aapl] })).token,
  );
  assert.match(refused.text, /no se modificaron/);
  assert.equal(writes(broker.requests).length, 1);

  broker.requests.length = 0;
  broker.failWrite = () => Response.json({ data: { id: 91, name: "Nueva", items: [] }, error: null });
  const incomplete = await confirm(client, (await prepare(client, { name: "Nueva", add: [aapl] })).token);
  assert.match(incomplete.text, /Revisá/);
  assert.deepEqual(writes(broker.requests), ["POST /watchlists"]);
  assert.ok(!broker.requests.some((request) => request.startsWith("DELETE /watchlists/")));
});

test("the favorites key reaches only its own scope and the gateway keeps one session", async (context) => {
  const [key, activityKey, favoritesKey] = [1, 2, 3].map(() => randomBytes(32).toString("base64url"));
  const factory = createServerFactory(login, "confirm");
  assert.throws(() => startHttp(factory, key, 0, "127.0.0.1", activityKey, key));
  assert.throws(() => startHttp(factory, key, 0, "127.0.0.1", activityKey, activityKey));
  assert.throws(() => startHttp(factory, key, 0, "127.0.0.1", undefined, "short"));
  const { listener, stop } = startHttp(factory, key, 0, "127.0.0.1", activityKey, favoritesKey);
  context.after(stop);
  await once(listener, "listening");
  const address = listener.address();
  assert.ok(address && typeof address !== "string");
  const url = new URL("http://127.0.0.1:" + address.port + "/mcp");
  const broker = fakeBroker(context, [{ id: 27, name: "Acciones", items: [ggal] }], url.origin);
  const dropSession = async (id: string) => {
    const headers = { authorization: "Bearer " + favoritesKey, "mcp-session-id": id };
    assert.equal((await fetch(url, { method: "DELETE", headers })).status, 200);
  };

  async function open(secret: string) {
    const transport = new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { authorization: "Bearer " + secret } },
    });
    const client = new Client({ name: "test", version: "1" });
    await client.connect(transport);
    context.after(() => client.close());
    return { client, transport };
  }
  const direct = await open(favoritesKey);
  assert.deepEqual((await direct.client.listTools()).tools.map((tool) => tool.name).sort(), tools);
  for (const secret of [key, activityKey]) {
    const { client, transport } = await open(secret);
    const names = (await client.listTools()).tools.map((tool) => tool.name);
    assert.ok(!names.some((name) => tools.includes(name)));
    const crossScope = await fetch(url, {
      method: "DELETE",
      headers: { authorization: "Bearer " + secret, "mcp-session-id": direct.transport.sessionId ?? "" },
    });
    assert.equal(crossScope.status, 404);
    await transport.terminateSession();
  }

  const directory = await mkdtemp(join(tmpdir(), "iol-favorites-"));
  context.after(() => rm(directory, { recursive: true }));
  const keyFile = join(directory, "favorites.env");
  await writeFile(keyFile, `IOL_MCP_HTTP_KEY=${favoritesKey}\nIOL_MCP_HTTP_URL=${url.href}\n`);
  await chmod(keyFile, 0o644);
  const exposed = createFavoritesGateway(keyFile);
  await assert.rejects(exposed.backend.list());
  await chmod(keyFile, 0o600);

  const gateway = createFavoritesGateway(keyFile);
  const server = new McpServer({ name: "gateway", version: "1" });
  registerFavorites(server, gateway.backend);
  const pet = await connect(context, server);
  assert.deepEqual((await pet.listTools()).tools.map((tool) => tool.name).sort(), tools);
  assert.equal((await confirm(pet, "x".repeat(43))).isError, true);
  assert.deepEqual(broker.requests, []);
  assert.deepEqual((await call(pet, "get_iol_favorites")).data, {
    lists: [{ id: "27", name: "Acciones", items: [ggal] }],
  });
  const rejected = await call(pet, "prepare_iol_favorites", { listId: "27", add: [ggal] });
  assert.match(rejected.text, /ya está en la lista/);
  const plan = await prepare(pet, { listId: "27", add: [ypf], remove: [ggal] });
  assert.equal((await confirm(direct.client, plan.token)).isError, true);
  assert.deepEqual(writes(broker.requests), []);
  assert.deepEqual((await confirm(pet, plan.token)).data, { ok: true, applied: 2 });
  assert.equal((await confirm(pet, plan.token)).isError, true);
  assert.deepEqual(writes(broker.requests), [
    "POST /watchlists/27/items",
    "DELETE /watchlists/27/items/GGAL",
  ]);
  assert.deepEqual(broker.lists[0].items, [ypf]);

  // The server drops idle sessions. Reads open another one, a confirmation never does.
  const first = broker.sessions.at(-1);
  assert.ok(first && first !== direct.transport.sessionId);
  const stale = await prepare(pet, { listId: "27", add: [aapl] });
  await dropSession(first);
  assert.match((await confirm(pet, stale.token)).text, /venció/);
  assert.equal((await call(pet, "get_iol_favorites")).isError, false);
  assert.notEqual(broker.sessions.at(-1), first);

  const pending = await prepare(pet, { listId: "27", add: [aapl] });
  await gateway.close();
  assert.equal((await confirm(pet, pending.token)).isError, true);
  assert.equal(writes(broker.requests).length, 2);
  await direct.transport.terminateSession();
});

test("the favorites stdio process exposes only its three tools and ignores IOL credentials", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "iol-favorites-"));
  context.after(() => rm(directory, { recursive: true }));
  const keyFile = join(directory, "favorites.env");
  const key = randomBytes(32).toString("base64url");
  // Port 9 is closed, so the gateway cannot reach a server during this test.
  await writeFile(keyFile, `IOL_MCP_HTTP_KEY=${key}\nIOL_MCP_HTTP_URL=http://127.0.0.1:9/mcp\n`, {
    mode: 0o600,
  });
  const entry = fileURLToPath(new URL("../src/index.js", import.meta.url));
  const client = new Client({ name: "test", version: "1" });
  context.after(() => client.close());
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [entry],
      env: {
        IOL_MCP_FAVORITES_KEY_FILE: keyFile,
        IOL_API_ACCESS_TOKEN: "unused",
        IOL_MODE: "automatic",
      },
    }),
  );
  assert.deepEqual((await client.listTools()).tools.map((tool) => tool.name).sort(), tools);
  assert.equal((await call(client, "get_iol_favorites")).isError, true);
  assert.equal((await confirm(client, "x".repeat(43))).isError, true);
});
