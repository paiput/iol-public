import { z } from "zod";
import { ProviderError, request } from "../../shared/http.js";

const origin = "https://api.iolinversiones.com";
const sessionSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_in: z.number().positive(),
});
const envelope = z.object({
  data: z.union([z.record(z.string(), z.unknown()), z.array(z.unknown())]),
  error: z.null(),
});
export type Credentials = string | { username: string; password: string };
export type Params = Record<string, string | number | undefined>;
export type Change = {
  method: "POST" | "PUT" | "DELETE";
  path: string;
  params?: Params;
  body?: object;
  idempotencyKey?: string;
};

function createSession(credentials: Credentials) {
  let session: { accessToken: string; refreshToken: string; expiresAt: number } | undefined;
  let pending: Promise<string> | undefined;
  async function authenticate(login: Exclude<Credentials, string>) {
    const payload = session
      ? { grant_type: "refresh_token", refresh_token: session.refreshToken }
      : { grant_type: "password", username: login.username, password: login.password };
    const response = await request(origin + "/auth/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const { data } = z.object({ data: sessionSchema, error: z.null() }).parse(await response.json());
    session = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: Date.now() + data.expires_in * 1000,
    };
    return session.accessToken;
  }
  return async (rejectedToken?: string) => {
    if (typeof credentials === "string") return credentials;
    if (session && session.expiresAt > Date.now() + 30_000 && session.accessToken !== rejectedToken)
      return session.accessToken;
    pending ??= authenticate(credentials).finally(() => {
      pending = undefined;
    });
    return pending;
  };
}

export function createBrokerApi(credentials: Credentials) {
  const accessToken = createSession(credentials);
  async function send(
    input: Change | { method: "GET"; path: string; params: Params; signal?: AbortSignal },
    writeSignal?: AbortSignal,
  ) {
    const isWrite = writeSignal !== undefined;
    const url = new URL(origin + "/broker" + input.path);
    for (const [key, value] of Object.entries(input.params ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    async function run(token: string) {
      const headers: Record<string, string> = { Authorization: "Bearer " + token };
      const body = "body" in input && input.body ? JSON.stringify(input.body) : undefined;
      if (body) headers["Content-Type"] = "application/json";
      if ("idempotencyKey" in input && input.idempotencyKey)
        headers["X-Idempotency-Key"] = input.idempotencyKey;
      const signal = input.method === "GET" ? input.signal : undefined;
      signal?.throwIfAborted();
      const response = await request(url.href, { method: input.method, headers, body, signal });
      const result = await response.json();
      const { data } = envelope.parse(result);
      if (
        input.method === "GET" &&
        input.path.startsWith("/accounts/activities") &&
        Array.isArray(data)
      ) {
        const { meta } = z
          .object({ meta: z.object({ total_count: z.int().nonnegative().optional() }).nullish() })
          .parse(result);
        if (meta?.total_count !== undefined && meta.total_count > data.length) {
          throw new ProviderError("IOL devolvió una lista incompleta. Volvé a intentar más tarde.");
        }
      }
      return data;
    }
    const token = await accessToken();
    if (writeSignal?.aborted) throw new ProviderError("El pedido se canceló antes de enviarlo a IOL.");
    try {
      return await run(token);
    } catch (error) {
      if (
        error instanceof ProviderError &&
        error.status === 401 &&
        !isWrite &&
        typeof credentials !== "string"
      ) {
        return run(await accessToken(token));
      }
      // A timeout can occur after the broker has already processed the operation.
      if (
        isWrite &&
        (!(error instanceof ProviderError) ||
          !error.status ||
          error.status >= 500 ||
          error.status === 408)
      ) {
        throw new ProviderError(
          "Resultado incierto. Revisá el estado en IOL antes de volver a operar. No reintentes automáticamente.",
        );
      }
      throw error;
    }
  }
  return {
    query: (path: string, params: Params = {}, signal?: AbortSignal) =>
      send({ method: "GET", path, params, signal }),
    preview: (path: string, body: object) => send({ method: "POST", path, body }),
    apply: (change: Change, signal: AbortSignal) => send(change, signal),
  };
}
export type BrokerApi = ReturnType<typeof createBrokerApi>;
