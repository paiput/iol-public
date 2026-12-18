import { randomUUID, timingSafeEqual } from "node:crypto";
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from "node:http";
import { isTailnetIp, tailnetAddress } from "./shared/network.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

const idleTimeout = 30 * 60_000;
const maxSessions = 16;
export type Scope = "full" | "activity" | "favorites" | "purchases";
type Session = {
  scope: Scope;
  transport: StreamableHTTPServerTransport;
  server: McpServer;
  lastActivity: number;
};

export function startHttp(
  createServer: (scope: Scope) => McpServer,
  key: string,
  port: number,
  address = "127.0.0.1",
  activityKey?: string,
  favoritesKey?: string,
  purchasesKey?: string,
) {
  if (address !== "127.0.0.1" && address !== tailnetAddress()) {
    throw new Error("Expected loopback or this host's Tailscale IPv4 address.");
  }
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(key)) {
    throw new Error("Set IOL_MCP_HTTP_KEY to a random local key (32–128 URL-safe characters).");
  }
  const scopedKeys = [activityKey, favoritesKey, purchasesKey].filter((value) => value !== undefined);
  if (
    new Set([key, ...scopedKeys]).size !== scopedKeys.length + 1 ||
    scopedKeys.some((value) => !/^[A-Za-z0-9_-]{32,128}$/.test(value))
  ) {
    throw new Error("Expected a separate random key for each restricted access.");
  }
  const bearer = (value?: string) => (value ? Buffer.from("Bearer " + value) : undefined);
  const expected = Buffer.from("Bearer " + key);
  const activity = bearer(activityKey);
  const favorites = bearer(favoritesKey);
  const purchases = bearer(purchasesKey);
  const sessions = new Map<string, Session>();

  async function handle(request: IncomingMessage, response: ServerResponse) {
    response.setHeader("Cache-Control", "no-store");
    const host = address + ":" + request.socket.localPort;
    const { origin, authorization } = request.headers;
    const isOutsideTailnet = address !== "127.0.0.1" && !isTailnetIp(request.socket.remoteAddress ?? "");
    if (
      isOutsideTailnet ||
      request.headers.host !== host ||
      (origin !== undefined && origin !== "http://" + host)
    ) {
      response.writeHead(403).end();
      return;
    }
    if (request.url !== "/mcp") {
      response.writeHead(404).end();
      return;
    }
    const supplied = Buffer.from(authorization ?? "");
    const matches = (value: Buffer) =>
      supplied.length === value.length && timingSafeEqual(value, supplied);
    const scope: Scope | undefined = matches(expected)
      ? "full"
      : activity && matches(activity)
        ? "activity"
        : favorites && matches(favorites)
          ? "favorites"
          : purchases && matches(purchases)
            ? "purchases"
            : undefined;
    if (!scope) {
      response.writeHead(401, { "WWW-Authenticate": 'Bearer realm="iol-mcp"' }).end();
      return;
    }

    const id = request.headers["mcp-session-id"];
    if (id !== undefined) {
      const session = typeof id === "string" && sessions.get(id);
      if (!session || session.scope !== scope) {
        response.writeHead(404).end();
        return;
      }
      session.lastActivity = Date.now();
      await session.transport.handleRequest(request, response);
      return;
    }
    if (request.method !== "POST") {
      response.writeHead(400).end();
      return;
    }
    if (sessions.size >= maxSessions) {
      response.writeHead(429).end();
      return;
    }

    // Every initialized MCP client needs its own transport for confirmation responses.
    const server = createServer(scope);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      maxRequestBodySize: 256 * 1024,
      onsessioninitialized(sessionId) {
        sessions.set(sessionId, { scope, server, transport, lastActivity: Date.now() });
      },
      onsessionclosed(sessionId) {
        sessions.delete(sessionId);
      },
    });
    await server.connect(transport);
    try {
      await transport.handleRequest(request, response);
    } finally {
      if (!transport.sessionId) await server.close();
    }
  }

  const listener = createHttpServer((request, response) => {
    handle(request, response).catch(() => {
      if (!response.headersSent) response.writeHead(500);
      response.end();
    });
  });
  function expireSessions(shutdown: boolean) {
    for (const [id, session] of sessions) {
      if (!shutdown && Date.now() - session.lastActivity < idleTimeout) continue;
      sessions.delete(id);
      void session.server.close();
    }
  }
  const timer = setInterval(() => expireSessions(false), 60_000).unref();
  listener.once("close", () => clearInterval(timer));
  function stop() {
    listener.close();
    expireSessions(true);
    listener.closeAllConnections();
  }
  listener.listen(port, address);
  return { listener, stop };
}
