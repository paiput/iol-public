import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { attemptSchema, ConnectionError, createProvider, grantSchema } from './provider.js';
import { createGrantStore } from './grants.js';
import { renderPage, type Screen } from './page.js';
import type { Database } from '../../shared/database.js';
import { seal, unseal } from '../../shared/encryption.js';
import type { HistoryQuery } from '../../shared/price-history.js';

const stateSchema = z.object({
  signIn: z.object({ invite: z.string() }).optional(),
  pending: attemptSchema.optional(),
  token: grantSchema.optional(),
  returnToPositions: z.boolean().optional(),
  showConfirmation: z.boolean().optional(),
});
type State = z.infer<typeof stateSchema>;
type Session = { digest: string; owner?: string; expiresAt: number; revision: string; state: State };
const attemptLifetime = 10 * 60_000;
const sessionLifetime = 8 * 60 * 60_000;
const notices = ['cancelled', 'expired', 'invalid', 'registration', 'unavailable', 'disconnected'] as const;
function sendRedirect(response: ServerResponse, location: string) {
  response.writeHead(303, { Location: location }).end();
}
function failureReason(error: unknown) {
  return error instanceof ConnectionError ? error.reason : 'unavailable';
}

function createSessionStore(db: Database, origin: string) {
  function aad({digest,owner,expiresAt,revision}: Omit<Session,'state'>) {
    return JSON.stringify(['iolx-oauth-v1',origin,digest,owner,expiresAt,revision]);
  }
  function digestOf(id: string) {
    return createHash('sha256').update(id).digest('hex');
  }
  async function load(id: string, owner?: string): Promise<Session | undefined> {
    const digest = digestOf(id);
    const row = await db.get(`SELECT revision, expires, sealed FROM iolx.oauth_sessions
      WHERE digest=$1 AND owner IS NOT DISTINCT FROM $2 AND expires>$3`,digest,owner ?? null,Date.now());
    if (!row) return;
    const session = {digest,owner,expiresAt:Number(row.expires),revision:String(row.revision)};
    return { ...session, state:stateSchema.parse(unseal(row.sealed,aad(session))) };
  }
  async function begin(owner: string | undefined, state: State, previous?: Session) {
    const id = randomBytes(32).toString('base64url');
    const session = { digest:digestOf(id),owner,expiresAt:Date.now()+attemptLifetime,revision:randomUUID() };
    await db.transaction(async () => {
      await db.run('DELETE FROM iolx.oauth_sessions WHERE expires <= $1 OR digest=$2',Date.now(),previous?.digest ?? null);
      await db.run(`INSERT INTO iolx.oauth_sessions(digest,owner,expires,revision,sealed) VALUES($1,$2,$3,$4,$5)`,
        session.digest,owner ?? null,session.expiresAt,session.revision,seal(state,aad(session)));
    });
    return id;
  }
  async function advance(previous: Session, state: State, owner = previous.owner, expiresAt = previous.expiresAt) {
    const next = {digest:previous.digest,owner,expiresAt,revision:randomUUID(),state};
    const changed = await db.run(`UPDATE iolx.oauth_sessions SET owner=$1,expires=$2,revision=$3,sealed=$4
      WHERE digest=$5 AND revision=$6 AND expires>$7`,
      owner ?? null,expiresAt,next.revision,seal(state,aad(next)),next.digest,previous.revision,Date.now());
    if (!changed) throw new ConnectionError('expired');
    return next;
  }
  async function discard(session: Session) {
    return db.run('DELETE FROM iolx.oauth_sessions WHERE digest=$1 AND revision=$2',session.digest,session.revision);
  }
  return { load,begin,advance,discard };
}

export function createConnection(db: Database, publicOrigin: string, configuredClientId?: string, request = fetch) {
  const origin = new URL(publicOrigin);
  const isSecure = origin.protocol === 'https:';
  const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname);
  if (publicOrigin.replace(/\/$/, '') !== origin.origin || !(isSecure || (isLoopback && origin.protocol === 'http:'))) {
    throw new Error('APP_ORIGIN must be an HTTPS origin or a local HTTP loopback origin');
  }
  const callbackPath = '/oauth/callback';
  const provider = createProvider(origin.origin + callbackPath, configuredClientId, request);
  const grants = createGrantStore(db,provider.refresh);
  const sessions = createSessionStore(db,origin.origin);
  const cookieName = isSecure ? '__Host-iol_session' : 'iol_session';
  const attributes = '; Path=/; HttpOnly; SameSite=Lax' + (isSecure ? '; Secure' : '');
  function sessionId(input: IncomingMessage) {
    const cookie = input.headers.cookie?.split(/;\s*/).find(value => value.startsWith(cookieName + '='));
    return cookie?.slice(cookieName.length + 1);
  }

  async function handle(input: IncomingMessage, response: ServerResponse, url: URL, owner: string | undefined,
    openProfile: (saveGrant: (owner: string) => Promise<void>) => Promise<{ owner: string; cookie: string }>) {

    if (input.method === 'POST' && input.headers.origin !== origin.origin) {
      response.writeHead(403).end();
      return;
    }
    const id = sessionId(input);
    const session = id ? await sessions.load(id,owner) : undefined;
    let signIn = session?.state.signIn;
    function redirect(res: ServerResponse, location: string) {
      if (signIn && location.startsWith('/?notice=')) {
        return sendRedirect(res,'/login' + location.slice(1) + '&invite=' + encodeURIComponent(signIn.invite));
      }
      sendRedirect(res, owner && location.startsWith('/') ? '/connection' + location.slice(1) : location);
    }
    if (input.method === 'GET' && url.pathname === '/' && !url.searchParams.has('notice') && !owner && id && !session) {
      response.setHeader('Set-Cookie', cookieName + '=' + attributes + '; Max-Age=0');
      return sendRedirect(response,'/login');
    }
    if (input.method === 'POST' && url.pathname === '/disconnect') {
      await db.transaction(async () => {
        if (owner) {
          await db.run('DELETE FROM iolx.oauth_sessions WHERE owner=$1',owner);
          await grants.remove(owner);
        } else if (session) {
          await db.run('DELETE FROM iolx.oauth_sessions WHERE digest=$1',session.digest);
        }
      });
      response.setHeader('Set-Cookie', cookieName + '=' + attributes + '; Max-Age=0');
      return redirect(response, '/?notice=disconnected');
    }
    const signingIn = url.pathname === '/signin/iol';
    if (input.method === 'POST' && (url.pathname === '/connect' || signingIn)) {
      if (signingIn && owner) return sendRedirect(response,'/');
      if (session?.state.token || (owner && await grants.has(owner))) return redirect(response, '/');
      const invite = url.searchParams.get('invite') ?? '';
      signIn = signingIn ? { invite: /^[a-f0-9-]{36}$/.test(invite) ? invite : '' } : undefined;
      if (session?.state.pending && signIn?.invite === session.state.signIn?.invite) {
        return redirect(response,session.state.pending.authorize);
      }
      try {
        const pending = await provider.begin();
        const nextId = await sessions.begin(owner,{pending,signIn},session);
        response.setHeader('Set-Cookie', cookieName + '=' + nextId + attributes);
        return redirect(response,pending.authorize);
      } catch (error) {
        return redirect(response, '/?notice=' + failureReason(error));
      }
    }
    if (input.method === 'GET' && url.pathname === callbackPath) {
      if (!session?.state.pending) {
        return redirect(response, session?.state.token || (owner && await grants.has(owner)) ? '/' : '/?notice=expired');
      }
      const attempt = session.state.pending;
      if (url.searchParams.get('state') !== attempt.state) return redirect(response, '/?notice=invalid');
      try {
        // Commit the claim before calling IOL so two instances cannot exchange the same code.
        const claimed = await sessions.advance(session,{signIn});
        const error = url.searchParams.get('error');
        if (error === 'access_denied') return redirect(response, '/?notice=cancelled');
        if (error === 'invalid_grant' || error === 'expired_token') return redirect(response, '/?notice=expired');
        if (error) return redirect(response, '/?notice=unavailable');
        const code = url.searchParams.get('code');
        if (!code) return redirect(response, '/?notice=invalid');
        const token = await provider.exchange(code,attempt);
        const expiresAt = Math.floor(Math.min(token.expiresAt,Date.now()+sessionLifetime));
        if (expiresAt <= Date.now()) return redirect(response,'/?notice=expired');
        await db.transaction(async () => {
          await sessions.advance(claimed,owner ? {returnToPositions:true} : {token,signIn},owner,expiresAt);
          if (owner) await grants.save(owner,token);
        });
        return redirect(response, '/');
      } catch (cause) {
        return redirect(response, '/?notice=' + failureReason(cause));
      }
    }
    if (input.method === 'GET' && (url.pathname === '/' || url.pathname === '/connection')) {
      let screen: Screen = notices.find(value => value === url.searchParams.get('notice'))
        ?? (session?.state.pending ? 'pending' : id && !session ? 'expired' : 'initial');
      if (owner && await grants.has(owner)) {
        try {
          await grants.withToken(owner,provider.verify);
          if (session?.state.returnToPositions) {
            await sessions.advance(session,{showConfirmation:true});
            return sendRedirect(response,'/#posiciones');
          }
          screen = 'connected';
        } catch (error) {
          screen = failureReason(error) === 'expired' ? 'expired' : 'unverified';
        }
      } else if (session?.state.token) {
        const token = session.state.token;
        try {
          await provider.verify(token.accessToken);
          const profile = await db.transaction(async () => {
            const created = await openProfile(ownerId => grants.save(ownerId,token));
            await sessions.advance(session,{showConfirmation:true},created.owner);
            return created;
          });
          response.setHeader('Set-Cookie',profile.cookie);
          return sendRedirect(response,signIn?.invite ? '/invite/'+signIn.invite : '/#posiciones');
        } catch (error) {
          if (failureReason(error) === 'expired') {
            await sessions.discard(session);
            screen = 'expired';
          } else {
            screen = 'unverified';
          }
        }
      }
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(renderPage(screen,Boolean(owner)));
      return;
    }
    response.writeHead(404).end();
  }

  async function portfolioReader(_input: IncomingMessage, owner: string) {
    if (await grants.has(owner)) return (includePurchases = false) => grants.withToken(owner,token => provider.portfolio(token,includePurchases));
  }
  async function priceHistoryReader(owner: string) {
    if (await grants.has(owner)) return (query: HistoryQuery) => grants.withToken(owner,token => provider.priceHistory(token,query));
  }
  async function takeConnectionConfirmation(input: IncomingMessage, owner: string) {
    const id = sessionId(input);
    const session = id ? await sessions.load(id,owner) : undefined;
    if (!session?.state.showConfirmation || !await sessions.discard(session)) return false;
    return grants.has(owner);
  }
  return { handle, portfolioReader, priceHistoryReader, takeConnectionConfirmation };
}
