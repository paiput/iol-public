import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { startHttp } from "../src/http.js";
import { createServerFactory } from "../src/server.js";

test(
  "HTTP requires the local key on every request and isolates confirmations between sessions",
  { timeout: 10000 },
  async (context) => {
    const key = randomBytes(32).toString("base64url");
    const factory = createServerFactory({ username: "example", password: "example" }, "confirm");
    assert.throws(() => startHttp(factory, "", 0));
    assert.throws(() => startHttp(factory, key, 0, "0.0.0.0"));
    assert.throws(() => startHttp(factory, key, 0, "192.168.1.1"));
    const activityKey = randomBytes(32).toString("base64url");
    assert.throws(() => startHttp(factory, key, 0, "127.0.0.1", key));
    const { listener, stop } = startHttp(factory, key, 0, "127.0.0.1", activityKey);
    context.after(stop);
    await once(listener, "listening");
    const address = listener.address();
    assert.ok(address && typeof address !== "string");
    assert.equal(address.address, "127.0.0.1");
    const url = new URL("http://127.0.0.1:" + address.port + "/mcp");
    const headers = { authorization: "Bearer " + key };
    const nativeFetch = globalThis.fetch;
    const brokerRequests: string[] = [];
    context.mock.method(
      globalThis,
      "fetch",
      async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
        const endpoint = new URL(input instanceof Request ? input.url : input);
        if (endpoint.origin === url.origin) return nativeFetch(input, init);
        assert.equal(endpoint.origin, "https://api.iolinversiones.com");
        brokerRequests.push(endpoint.pathname);
        if (endpoint.pathname === "/auth/token")
          return Response.json({
            data: { access_token: "api-token", refresh_token: "refresh", expires_in: 900 },
            error: null,
          });
        assert.equal(new Headers(init?.headers).get("authorization"), "Bearer api-token");
        return Response.json({ data: [], error: null });
      },
    );
    assert.equal((await fetch(url)).status, 401);
    assert.equal(
      (await fetch(url, { headers: { ...headers, origin: "https://example.com" } })).status,
      403,
    );

    const prompts: string[] = [];
    async function connect(name: string, clientHeaders = headers) {
      const transport = new StreamableHTTPClientTransport(url, {
        requestInit: { headers: clientHeaders },
      });
      const client = new Client({ name, version: "1" }, { capabilities: { elicitation: { form: {} } } });
      client.setRequestHandler(ElicitRequestSchema, () => {
        prompts.push(name);
        return { action: "decline" };
      });
      await client.connect(transport);
      context.after(() => client.close());
      return { client, transport };
    }
    const first = await connect("first");
    const second = await connect("second");
    const id = first.transport.sessionId;
    assert.ok(id);
    assert.notEqual(id, second.transport.sessionId);
    const activityHeaders = { authorization: "Bearer " + activityKey };
    const pet = await connect("pet", activityHeaders);
    assert.deepEqual((await pet.client.listTools()).tools.map((tool) => tool.name).sort(), [
      "get_iol_watchlist",
      "iol_get_activities",
      "iol_get_operations",
    ]);
    const crossScope = await fetch(url, {
      method: "DELETE",
      headers: { ...activityHeaders, "mcp-session-id": id },
    });
    assert.equal(crossScope.status, 404);
    await pet.transport.terminateSession();
    const list = await first.client.listTools();
    assert.ok(list.tools.some((tool) => tool.name === "iol_place_order"));
    assert.ok(!list.tools.some((tool) => tool.name === "get_crypto_market_snapshot"));
    assert.ok(!list.tools.some((tool) => tool.name === "get_mep_reference"));
    assert.equal((await fetch(url, { headers: { "mcp-session-id": id } })).status, 401);
    const results = await Promise.all(
      [first, second].map(({ client }) =>
        client.callTool({ name: "iol_get_asset_types", arguments: { country: "AR" } }),
      ),
    );
    for (const result of results) assert.deepEqual(result.structuredContent, { data: [] });
    const result = await first.client.callTool({
      name: "iol_cancel_order",
      arguments: { order_id: "123" },
    });
    assert.equal(result.isError, true);
    assert.deepEqual(prompts, ["first"]);
    assert.deepEqual(brokerRequests, ["/auth/token", "/broker/assets/types", "/broker/assets/types"]);
    await first.transport.terminateSession();
    assert.equal((await fetch(url, { headers: { ...headers, "mcp-session-id": id } })).status, 404);
    await second.transport.terminateSession();
  },
);
