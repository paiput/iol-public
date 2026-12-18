import { createHash, randomBytes } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { z } from 'zod';
import { historyArguments, readPriceHistory, type HistoryQuery } from '../../shared/price-history.js';
import { readPurchases } from '../../shared/purchases.js';

const resource = 'https://mcp.invertironline.com';
const requestTimeout = 12_000;
const identifier = z.string().min(1);
const includesValue = (expected: string) => z.array(z.string()).refine(values => values.includes(expected));
const officialEndpoint = z.url().refine(value => new URL(value).origin === resource);
const metadataSchema = z.object({
  issuer: z.literal(resource),
  authorization_endpoint: officialEndpoint,
  token_endpoint: officialEndpoint,
  registration_endpoint: officialEndpoint.optional(),
  grant_types_supported: z.array(z.string()).optional(),
  code_challenge_methods_supported: includesValue('S256'),
  response_types_supported: includesValue('code'),
  token_endpoint_auth_methods_supported: includesValue('none'),
});

export const grantSchema = z.object({
  accessToken: identifier, refreshToken: identifier.optional(), expiresAt: z.number().nonnegative(),
  clientId: identifier, tokenEndpoint: officialEndpoint, redirectUri: z.url(),
});
export type Grant = z.infer<typeof grantSchema>;
export const attemptSchema = z.object({
  authorize: officialEndpoint, state: identifier, verifier: identifier, clientId: identifier, tokenEndpoint: officialEndpoint,
});

export class ConnectionError extends Error {
  constructor(readonly reason: 'expired' | 'registration' | 'unavailable') {
    super(reason);
  }
}

export function createProvider(redirectUri: string, configuredClientId?: string, request = fetch) {
  async function send(url: string, options: RequestInit = {}) {
    return request(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(requestTimeout) });
  }

  async function discover() {
    const discovery = await send(resource + '/.well-known/oauth-protected-resource');
    if (!discovery.ok) throw new ConnectionError('unavailable');
    z.object({
      resource: z.literal(resource),
      authorization_servers: includesValue(resource),
    }).parse(await discovery.json());
    const response = await send(resource + '/.well-known/oauth-authorization-server');
    if (!response.ok) throw new ConnectionError('unavailable');
    const metadata = metadataSchema.parse(await response.json());
    if (configuredClientId) return { metadata, clientId: configuredClientId };
    if (!metadata.registration_endpoint) throw new ConnectionError('registration');
    const registration = await send(metadata.registration_endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_name: 'IOLX',
        redirect_uris: [redirectUri],
        grant_types: metadata.grant_types_supported?.includes('refresh_token') ? ['authorization_code','refresh_token'] : ['authorization_code'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      }),
    });
    if (!registration.ok) {
      throw new ConnectionError(registration.status >= 500 ? 'unavailable' : 'registration');
    }
    const registered = z.object({
      client_id: identifier,
      redirect_uris: includesValue(redirectUri),
    }).parse(await registration.json());
    return { metadata, clientId: registered.client_id };
  }

  let registration: ReturnType<typeof discover> | undefined;
  async function begin() {
    registration ??= discover().catch(error => {
      registration = undefined;
      throw error;
    });
    const { metadata, clientId } = await registration;
    const state = randomBytes(32).toString('base64url');
    const verifier = randomBytes(48).toString('base64url');
    const authorize = new URL(metadata.authorization_endpoint);
    authorize.search = new URLSearchParams({
      client_id: clientId, redirect_uri: redirectUri, response_type: 'code', resource, state,
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    }).toString();
    return { authorize: authorize.href, state, verifier, clientId, tokenEndpoint: metadata.token_endpoint };
  }

  async function requestGrant(client: Pick<Grant,'tokenEndpoint'|'clientId'|'redirectUri'>, fields: Record<string,string>, previousRefresh?: string): Promise<Grant> {
    const response = await send(client.tokenEndpoint, { method: 'POST', body: new URLSearchParams({
      ...fields, client_id: client.clientId, redirect_uri: client.redirectUri, resource,
    }) });
    if (!response.ok) {
      const error = z.object({ error: z.string() }).safeParse(await response.json().catch(() => null));
      if (error.success && error.data.error === 'invalid_grant') throw new ConnectionError('expired');
      if (error.success && error.data.error === 'invalid_client') {
        registration = undefined;
        throw new ConnectionError(fields.grant_type === 'refresh_token' ? 'expired' : 'registration');
      }
      throw new ConnectionError('unavailable');
    }
    const token = z.object({
      token_type: z.string().regex(/^bearer$/i),
      access_token: identifier,
      refresh_token: identifier.optional(),
      expires_in: z.number().finite().nonnegative().optional(),
    }).parse(await response.json());
    return {
      tokenEndpoint: client.tokenEndpoint, clientId: client.clientId, redirectUri: client.redirectUri,
      accessToken: token.access_token,
      refreshToken: token.refresh_token ?? previousRefresh,
      expiresAt: token.expires_in === undefined ? Number.MAX_SAFE_INTEGER : Date.now() + token.expires_in * 1000,
    };
  }

  function exchange(code: string, attempt: Awaited<ReturnType<typeof begin>>) {
    return requestGrant({ tokenEndpoint: attempt.tokenEndpoint, clientId: attempt.clientId, redirectUri },
      { grant_type: 'authorization_code', code, code_verifier: attempt.verifier });
  }

  function refresh(grant: Grant) {
    if (!grant.refreshToken) throw new ConnectionError('expired');
    return requestGrant(grant, { grant_type: 'refresh_token', refresh_token: grant.refreshToken }, grant.refreshToken);
  }

  async function withClient<T>(accessToken: string, read: (client: Client, signal: AbortSignal) => Promise<T>) {
    const client = new Client({ name: 'IOLX', version: '0.1.0' });
    const signal = AbortSignal.timeout(requestTimeout);
    const transport = new StreamableHTTPClientTransport(new URL(resource), {
      requestInit: { headers: { Authorization: 'Bearer ' + accessToken } },
      fetch: async (input, options) => {
        const response = await request(input, {
          ...options, redirect: 'error',
          signal: options?.signal ? AbortSignal.any([signal, options.signal]) : signal,
        });
        if (response.status === 401 || (response.status === 403 && response.headers.get('www-authenticate')?.includes('invalid_token'))) throw new ConnectionError('expired');
        return response;
      },
    });
    try {
      await client.connect(transport, { signal });
      return await read(client, signal);
    } finally {
      if (transport.sessionId) await transport.terminateSession().catch(() => undefined);
      await client.close();
    }
  }

  async function verify(accessToken: string) {
    await withClient(accessToken, (client, signal) => client.listTools({}, { signal }));
  }
  async function readTool(client: Client, signal: AbortSignal, name: 'get_portfolio' | 'get_balance' | 'get_price_history' | 'get_activities' | 'get_order_status', args: Record<string,unknown>): Promise<unknown> {
      const result = await client.callTool({ name, arguments: args }, undefined, { signal });
      if (result.isError) throw new ConnectionError('unavailable');
      const blocks = z.array(z.object({ type: z.string(), text: z.string().optional() })).parse(result.content);
      const text = blocks.filter(block => block.type === 'text' && block.text).map(block => block.text).join('\n');
      if (result.structuredContent && Object.keys(result.structuredContent).length) return result.structuredContent;
      const json = text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1');
      try { return JSON.parse(json); } catch { return text; }
  }
  function portfolio(accessToken: string, includePurchases = false) {
    return withClient(accessToken, async (client,signal) => {
      const [argentina, unitedStates, balances, history] = await Promise.allSettled([
        readTool(client,signal,'get_portfolio',{}),
        readTool(client,signal,'get_portfolio',{country:'estados_Unidos'}),
        readTool(client,signal,'get_balance',{}),
        includePurchases ? readTool(client,signal,'get_activities',{}).then(payload =>
          readPurchases(payload,orderId => readTool(client,signal,'get_order_status',{order_id:orderId}))) : undefined,
      ]);
      for (const result of [argentina, unitedStates, balances, history]) {
        if (result.status === 'rejected' && result.reason instanceof ConnectionError && result.reason.reason === 'expired') {
          throw result.reason;
        }
      }
      if (argentina.status === 'rejected' && unitedStates.status === 'rejected') throw new ConnectionError('unavailable');
      return {
        markets: {
          AR: argentina.status === 'fulfilled' ? argentina.value : undefined,
          US: unitedStates.status === 'fulfilled' ? unitedStates.value : undefined,
        },
        balances: balances.status === 'fulfilled' ? balances.value : undefined,
        history: history.status === 'fulfilled' ? history.value : undefined,
      };
    });
  }
  function priceHistory(accessToken: string, query: HistoryQuery) {
    return withClient(accessToken, async (client,signal) => {
      let cursor: string | undefined;
      do {
        const page = await client.listTools({cursor},{signal});
        const tool = page.tools.find(tool => tool.name === 'get_price_history');
        if (tool) return readPriceHistory(await readTool(client,signal,'get_price_history',historyArguments(tool.inputSchema,query)),query);
        cursor = page.nextCursor;
      } while (cursor);
      throw new ConnectionError('unavailable');
    });
  }
  return { begin, exchange, refresh, verify, portfolio, priceHistory };
}
