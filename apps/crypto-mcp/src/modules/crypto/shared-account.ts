import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { z } from "zod";
import { readConnection } from "../../shared/connection.js";
import { accountEvents, activityRange, movements, operations } from "./activity.js";

// Reuse the broker session without giving the desktop client access to write tools.
async function withSharedAccount<T>(path: string, read: (client: Client) => Promise<T>) {
  const { key, url } = await readConnection(path);
  const client = new Client({ name: "iol-pet", version: "0.1.0" });
  const transport = new StreamableHTTPClientTransport(url, {
    requestInit: { headers: { Authorization: "Bearer " + key }, redirect: "error" },
    fetch: (input, init) =>
      fetch(input, {
        ...init,
        signal: AbortSignal.any([AbortSignal.timeout(12_000), ...(init?.signal ? [init.signal] : [])]),
      }),
  });
  try {
    await client.connect(transport);
    return await read(client);
  } finally {
    if (transport.sessionId) await transport.terminateSession().catch(() => {});
    await client.close();
  }
}

export function readSharedWatchlist(path: string, symbols?: string[]) {
  return withSharedAccount(path, async (client) => {
    const result = await client.callTool({
      name: "get_iol_watchlist",
      arguments: symbols?.length ? { symbols } : {},
    });
    if (result.isError) throw new Error("Watchlist query failed");
    return result.structuredContent;
  });
}

export function readSharedAccount(path: string) {
  return withSharedAccount(path, async (client) => {
    const range = activityRange(Date.now());
    async function query(name: "iol_get_activities" | "iol_get_operations") {
      const args = name === "iol_get_activities" ? { ...range, movement_type: "all" } : range;
      const result = await client.callTool({ name, arguments: args });
      if (result.isError) throw new Error("Account query failed");
      return z.object({ data: z.array(z.unknown()) }).parse(result.structuredContent).data;
    }
    const [activities, orders] = await Promise.all([
      query("iol_get_activities"),
      query("iol_get_operations"),
    ]);
    return accountEvents(movements.parse(activities), operations.parse(orders));
  });
}
