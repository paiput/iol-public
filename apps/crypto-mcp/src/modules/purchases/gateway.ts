import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import {
  StreamableHTTPClientTransport,
  StreamableHTTPError,
} from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { CallToolResultSchema, ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js";
import type { z } from "zod";
import { readConnection } from "../../shared/connection.js";
import { ProviderError } from "../../shared/http.js";
import { confirmResult, preparedPlan, type PurchasesBackend } from "./schemas.js";

type Session = { client: Client; transport: StreamableHTTPClientTransport };
type CallOptions = { timeout: number; signal?: AbortSignal };

const uncertain =
  "Resultado incierto. Revisá tus órdenes en IOL antes de volver a intentar. No reintentes automáticamente.";
const isExpiredSession = (error: unknown) =>
  error instanceof StreamableHTTPError && error.code === 404;

async function open(keyFile: string): Promise<Session> {
  const { key, url } = await readConnection(keyFile);
  const client = new Client({ name: "iol-purchases", version: "0.1.0" });
  const transport = new StreamableHTTPClientTransport(url, {
    requestInit: { headers: { Authorization: "Bearer " + key }, redirect: "error" },
    // Never try to resume a dropped response stream. A lost answer stays an uncertain result.
    reconnectionOptions: {
      initialReconnectionDelay: 1_000,
      maxReconnectionDelay: 1_000,
      reconnectionDelayGrowFactor: 1,
      maxRetries: 0,
    },
    fetch(input, init) {
      // The server never calls back on this scope, so the session needs no idle event stream.
      if (init?.method === "GET") return Promise.resolve(new Response(null, { status: 405 }));
      const timeout = AbortSignal.timeout(init?.method === "DELETE" ? 5_000 : 55_000);
      return fetch(input, {
        ...init,
        signal: AbortSignal.any([timeout, ...(init?.signal ? [init.signal] : [])]),
      });
    },
  });
  await client.connect(transport, { timeout: 10_000 });
  return { client, transport };
}

// A prepared purchase lives in the remote session, so every call in this process shares one.
export function createPurchasesGateway(keyFile: string) {
  let session: Promise<Session> | undefined;

  async function discard(active: Promise<Session>, isGone = false) {
    if (session === active) session = undefined;
    await active.then(
      async ({ client, transport }) => {
        if (!isGone) await transport.terminateSession().catch(() => {});
        await client.close();
      },
      () => {},
    );
  }

  async function call<T extends z.ZodType>(
    active: Promise<Session>,
    name: string,
    args: Record<string, unknown>,
    options: CallOptions,
    schema: T,
  ) {
    let reply;
    try {
      const { client } = await active;
      reply = await client.callTool({ name, arguments: args }, undefined, options);
    } catch (error) {
      // A slow answer leaves the session usable. Closing it would drop a purchase awaiting confirmation.
      const isSlow = error instanceof McpError && error.code === ErrorCode.RequestTimeout;
      if (!isSlow) await discard(active, isExpiredSession(error));
      throw error;
    }
    const result = CallToolResultSchema.parse(reply);
    if (result.isError) {
      const [message] = result.content;
      throw new ProviderError(
        message?.type === "text" && message.text
          ? message.text.slice(0, 500)
          : "El servidor de IOL no pudo completar el pedido.",
      );
    }
    return schema.parse(result.structuredContent);
  }

  const backend: PurchasesBackend = {
    async prepare(input) {
      const attempt = () =>
        call(
          (session ??= open(keyFile)),
          "prepare_iol_purchase",
          input,
          { timeout: 30_000 },
          preparedPlan,
        );
      try {
        return await attempt();
      } catch (error) {
        // An idle session expires on the server. Preparing sends no order, so open another one once.
        if (!isExpiredSession(error)) throw error;
        return attempt();
      }
    },
    async confirm(token, signal) {
      const active = session;
      if (!active)
        throw new ProviderError(
          "No hay una compra pendiente con ese código. Prepará la compra de nuevo.",
        );
      try {
        return await call(
          active,
          "confirm_iol_purchase",
          { token, confirm: true },
          { timeout: 50_000, signal },
          confirmResult,
        );
      } catch (error) {
        if (error instanceof ProviderError) throw error;
        if (isExpiredSession(error))
          throw new ProviderError(
            "La confirmación venció. No se envió nada a IOL. Prepará la compra de nuevo.",
          );
        // The order may have reached IOL. Never send it again.
        throw new ProviderError(uncertain);
      }
    },
  };

  return {
    backend,
    async close() {
      if (session) await discard(session);
    },
  };
}
