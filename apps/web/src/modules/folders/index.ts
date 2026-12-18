import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Database } from '../../shared/database.js';
import { readImport, saveImport, discardImport } from './imports.js';
import { ChatError, createChat } from './chat.js';
import { randomUUID } from 'node:crypto';
import { landingPage } from '../landing/index.js';
import { Store, sessionSeconds } from './store.js';
import { createPasskeys } from './passkeys.js';
import { amount, InputError, makeFolder, requireInput, summarize, type Portfolio } from './model.js';
import { fetchPortfolio, fetchPriceHistory, ImportAccessError, readMcpPortfolio } from './broker.js';
import { servePriceHistory, type HistoryReader } from './history.js';
import { calculateGrowth } from './growth.js';
import { linkPurchase, positionsWithRemainingUnits, recordInvestment, unlinkedPurchases } from './investments.js';
import * as view from './views.js';

export const allocationScript = new URL('./allocation.js', import.meta.url);
type PortfolioReader = (includePurchases?: boolean) => Promise<unknown>;

function go(res: ServerResponse, path: string) {
  res.writeHead(303, { Location: path }).end();
}
function html(res: ServerResponse, body: string, status = 200) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' }).end(body);
}
async function readBody(req: IncomingMessage, contentType: string) {
  requireInput(req.headers['content-type']?.split(';')[0] === contentType, 'Revisá el formato del formulario.');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    requireInput(size <= 32000, 'El formulario es demasiado largo.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString();
}
async function readForm(req: IncomingMessage) {
  return new URLSearchParams(await readBody(req,'application/x-www-form-urlencoded'));
}
export function createWorkspace(db: Database, origin: string, request: typeof fetch,
  portfolioReader: (req: IncomingMessage, owner: string) => Promise<PortfolioReader | undefined>,
  priceHistoryReader: (owner: string) => Promise<HistoryReader | undefined>,
  takeConnectionConfirmation: (req: IncomingMessage, owner: string) => Promise<boolean>) {
  const store = new Store(db);
  const chat = createChat(store.db);
  const passkeys = createPasskeys(store, new URL(origin).origin);
  const secure = origin.startsWith('https:');
  const cookieName = secure ? '__Host-iolx' : 'iolx';
  const challengeCookie = secure ? '__Host-iolx_passkey' : 'iolx_passkey';
  const attributes = '; Path=/; HttpOnly; SameSite=Lax' + (secure ? '; Secure' : '');
  const sessionCookie = (token: string) => cookieName+'='+token+attributes+'; Max-Age='+sessionSeconds;
  async function folderGroups(viewer: string) {
    return (await store.folders())
      .filter(folder => folder.members.some(member => member.id === viewer))
      .map(folder => ({ folder, summary: summarize(folder,viewer) }));
  }

  async function refresh(user: string, session: string, readMcp?: PortfolioReader, provided?: string, includePurchases = false) {
    const previousImport = await readImport(db,session);
    const token = provided ?? previousImport?.token;
    async function read() {
      if (token) return fetchPortfolio(token,request);
      if (!readMcp) throw new Error('Missing IOL connection');
      return readMcpPortfolio(await readMcp(includePurchases));
    }
    try {
      const snapshot = await read();
      await store.writeFolders(async () => {
        if ((await store.identify(session,'session'))?.id !== user ||
          (await readImport(db,session))?.revision !== previousImport?.revision) throw new Error('Connection changed');
        const previous = await store.portfolio(user);
        if (!token && !includePurchases && previous?.operationsAvailable) {
          snapshot.purchases = previous.purchases;
          snapshot.operationsAvailable = true;
          snapshot.operationsIncomplete = previous.operationsIncomplete;
        }
        if (provided) await saveImport(db,session,provided);
        if (!previous || provided || Date.parse(previous.asOf) <= Date.parse(snapshot.asOf)) await store.savePortfolio(user,snapshot);
      });
      return snapshot;
    } catch (error) {
      if (error instanceof ImportAccessError && previousImport && !provided) {
        await discardImport(db,session,previousImport.revision);
      }
      throw error;
    }
  }
  async function handle(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    const path = url.pathname;
    const cookies = (req.headers.cookie ?? '').split(/;\s*/);
    const session = cookies.find(value => value.startsWith(cookieName+'='))?.slice(cookieName.length+1) ?? '';
    const user = session ? await store.identify(session,'session') : undefined;
    if (path === '/api/positions/history') {
      const token = user && (await readImport(db,session))?.token;
      await servePriceHistory(res,url,req.method,Boolean(user),user && await store.portfolio(user.id),
        user && await priceHistoryReader(user.id),token ? query => fetchPriceHistory(token,request,query) : undefined);
      return true;
    }
    if (['/connect','/signin/iol','/disconnect','/oauth/callback','/connection'].includes(path)) return false;
    if (path === '/' && !user && (url.searchParams.has('notice') || cookies.some(c => /^(?:__Host-)?iol_session=/.test(c)))) return false;
    const isPost = req.method === 'POST';
    if (isPost && req.headers.origin !== new URL(origin).origin) { res.writeHead(403).end(); return true; }
    if (!isPost && req.method !== 'GET') { res.writeHead(405).end(); return true; }
    const invite = url.searchParams.get('invite') ?? '';
    const inviteId = /^[a-f0-9-]{36}$/.test(invite) ? invite : '';
    if (user && !isPost && await store.renewSession(session)) res.setHeader('Set-Cookie',sessionCookie(session));
    const isPublicHome = path === '/' && !user && !invite && !url.searchParams.has('method');
    if (!isPost && (isPublicHome || path === '/explorar')) {
      html(res, landingPage);
      return true;
    }
    if (isPost && (path === '/passkeys/options' || path === '/passkeys/verify')) {
      try {
        const data: unknown = JSON.parse(await readBody(req,'application/json'));
        if (path === '/passkeys/options') {
          const attempt = await passkeys.begin(data,user);
          res.setHeader('Set-Cookie',challengeCookie+'='+attempt.ticket+attributes+'; Max-Age=120');
          res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(attempt.options));
        } else {
          const ticket = cookies.find(value => value.startsWith(challengeCookie+'='))?.slice(challengeCookie.length+1) ?? '';
          const { person, invite } = await passkeys.finish(ticket,data,user);
          if (session) await store.revoke(session);
          const outputCookies = [sessionCookie(await store.issue(person.id,'session')),challengeCookie+'='+attributes+'; Max-Age=0'];
          if (!user) outputCookies.push((secure ? '__Host-iol_session' : 'iol_session')+'='+attributes+'; Max-Age=0');
          res.setHeader('Set-Cookie',outputCookies);
          const next = invite ? '/invite/'+invite : user ? '/account?access=ready' : '/';
          res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({next}));
        }
      } catch (error) {
        const message = error instanceof InputError ? error.message : 'No pudimos verificar el acceso. Volvé a intentar o usá correo y contraseña.';
        res.writeHead(400,{'Content-Type':'application/json'}).end(JSON.stringify({message}));
      }
      return true;
    }
    if (path === '/welcome-iol' && !isPost) { go(res,user ? '/#posiciones' : '/'); return true; }
    if (path === '/login' || path === '/register' || (path === '/' && !user)) {
      if (!isPost) {
        const notices: Record<string,string> = { expired:'La autorización venció. Volvé a ingresar con IOL.', cancelled:'Cancelaste la autorización en IOL.', invalid:'No pudimos confirmar la conexión con IOL.', unavailable:'IOL no pudo completar el ingreso. Volvé a intentar.', registration:'IOL no aceptó el registro de la app.' };
        if (user) { go(res,inviteId ? '/invite/'+inviteId : '/'); return true; }
        const method = url.searchParams.get('method') ?? '';
        html(res,view.authView(path === '/register',inviteId,notices[url.searchParams.get('notice') ?? ''],
          ['email','other'].includes(method)));
      }
      else {
        try {
          const data = await readForm(req);
          const person = await store.authenticate(data.get('email') ?? '',data.get('password') ?? '',path === '/register' ? data.get('name') ?? '' : undefined);
          if (session) await store.revoke(session);
          const cookies = [sessionCookie(await store.issue(person.id,'session')),(secure ? '__Host-iol_session' : 'iol_session')+'='+attributes+'; Max-Age=0'];
          res.setHeader('Set-Cookie',cookies);
          go(res,inviteId ? '/invite/'+inviteId : '/');
        } catch (error) {
          if (!(error instanceof InputError)) throw error;
          html(res,view.authView(path === '/register',inviteId,error.message,true),400);
        }
      }
      return true;
    }
    if (path.startsWith('/invite/')) {
      const token = path.slice(8);
      const findInvitation = async () => (await store.folders()).find(group => group.invitation &&
        (group.invitation === token || Object.values(group.memberInvites ?? {}).includes(token)));
      const folder = isPost && user ? await store.writeFolders(async () => {
        const current = await findInvitation();
        if (current && !current.members.some(member => member.id === user.id)) {
          current.members.push(user);
          current.memberInvites ??= {};
          current.memberInvites[user.id] = randomUUID();
          await store.save(current);
        }
        return current;
      }) : await findInvitation();
      if (!folder) html(res,view.layout('Invitación vencida','<h1>Este enlace ya no está activo</h1><p>Pedile otro a quien te invitó.</p>',user),404);
      else if (user && folder.members.some(member => member.id === user.id)) go(res,'/folders/'+folder.id);
      else if (!isPost) html(res,view.invitation(folder,token,user));
      else go(res,'/login?invite='+token);
      return true;
    }
    const api = /^\/api\/folders\/([a-f0-9-]+)$/.exec(path);
    if (api) {
      const member = await store.identify(req.headers.authorization?.match(/^Bearer ([\w-]+)$/)?.[1] ?? '', 'mcp');
      const folder = member && (await store.folders()).find(group => group.id === api[1] && group.members.some(m => m.id === member?.id));
      if (!member || !folder || isPost) res.writeHead(member ? 403 : 401).end();
      else res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(summarize(folder,member.id)));
      return true;
    }
    if (path === '/chat' || path === '/chat/history' || path === '/chat/questions') {
      const isPage = path === '/chat' && !isPost;
      if (isPage && !user) { go(res,'/login'); return true; }
      const folders = user ? await store.folders() : [];
      const folderId = url.searchParams.get('folder');
      const folder = folderId && user ? folders.find(f => f.id === folderId && f.members.some(m => m.id === user.id)) : undefined;
      if (isPage && user) {
        if (folderId !== null && !folder) html(res,view.layout('Sin acceso','<h1>No tenés acceso a esta carpeta</h1>'+view.link('/','Volver al inicio'),user),403);
        else html(res,view.renderChat(user,folder));
        return true;
      }
      res.setHeader('Content-Type','application/json; charset=utf-8');
      res.setHeader('Cache-Control','no-store');
      if (!user) {
        res.writeHead(401).end(JSON.stringify({error:'Volvé a ingresar para consultar tus datos.'}));
        return true;
      }
      if (folderId !== null && !folder) {
        res.writeHead(403).end(JSON.stringify({error:'No tenés acceso a esta carpeta.'}));
        return true;
      }
      if (path === '/chat/history' && !isPost) {
        const {thread,messages} = await chat.history(session,user.id,folder?.id);
        res.end(JSON.stringify({thread,messages}));
        return true;
      }
      if (path !== '/chat/questions' || !isPost) { res.writeHead(405).end(); return true; }
      try {
        const data = await readForm(req);
        const readMcp = await portfolioReader(req,user.id);
        const answer = await chat.ask(session,data.get('message') ?? '',data.get('thread') ?? '',{
          member:user.id, folders, folderId:folder?.id, cached:await store.portfolio(user.id),
          growth:async group => calculateGrowth(group,await store.valuationHistory(group.id)),
          read:readMcp || await readImport(db,session) ? () => refresh(user.id,session,readMcp) : undefined,
        },async () => (await store.identify(session,'session'))?.id === user.id);
        res.end(JSON.stringify(answer));
      } catch (error) {
        const status = error instanceof ChatError ? error.status : error instanceof InputError ? 400 : 503;
        const explanation = error instanceof ChatError || error instanceof InputError ? error.message : 'No pudimos consultar el asistente. Volvé a intentar.';
        res.writeHead(status).end(JSON.stringify({error:explanation}));
      }
      return true;
    }
    if (!user && path === '/account/sync') { res.writeHead(401).end(); return true; }
    if (!user) { go(res,'/login'); return true; }
    try {
      if (path === '/folders' && !isPost) {
        html(res,view.foldersPage(user,await folderGroups(user.id)));
        return true;
      }
      const [portfolio, imported, readMcp] = await Promise.all([
        store.portfolio(user.id), readImport(db,session), portfolioReader(req,user.id),
      ]);
      const canRefresh = Boolean(imported || readMcp);
      const accountPage = async (message = '', key?: string, showImport = false) =>
        view.accountView(user,{
          portfolio, key, message, showImport,
          hasPassword: await store.hasPassword(user.id),
          hasDevice: await passkeys.hasDevice(user.id),
          hasImportToken: Boolean(await readImport(db,session)),
          hasAuthorization: Boolean(await portfolioReader(req,user.id)),
        });
      if (path === '/' && !isPost) {
        html(res,view.dashboard(user,await folderGroups(user.id),portfolio,canRefresh,
          await takeConnectionConfirmation(req,user.id)));
      } else if (path === '/logout' && isPost) {
        await db.transaction(async () => {
          await chat.forget(session);
          await store.revoke(session);
        });
        res.setHeader('Set-Cookie',[cookieName+'='+attributes+'; Max-Age=0',(secure ? '__Host-iol_session' : 'iol_session')+'='+attributes+'; Max-Age=0']);
        go(res,'/');
      } else if (path === '/account' && !isPost) html(res,await accountPage(url.searchParams.get('access') === 'ready' ? 'Tu acceso quedó configurado.' : url.searchParams.has('renamed') ? 'Nombre actualizado.' : ''));
      else if (path === '/account/key' && isPost) html(res,await accountPage('',await store.issue(user.id,'mcp')));
      else if (path === '/account/access' && isPost) {
        const data = await readForm(req);
        try {
          await store.attachEmail(user.id,data.get('email') ?? '',data.get('password') ?? '');
          go(res,'/account?access=ready');
        } catch (error) {
          if (!(error instanceof InputError)) throw error;
          html(res,await accountPage(error.message),400);
        }
      }
      else if (path === '/account/name' && isPost) {
        const data = await readForm(req);
        try {
          await store.rename(user.id,data.get('name') ?? '');
          go(res,'/account?renamed=1');
        } catch (error) {
          if (!(error instanceof InputError)) throw error;
          html(res,await accountPage(error.message),400);
        }
      }
      else if (['/account/connect','/account/refresh','/account/sync'].includes(path) && isPost) {
        const background = path === '/account/sync';
        const provided = path === '/account/connect' ? (await readForm(req)).get('token')?.trim() : undefined;
        if (path === '/account/connect') requireInput(provided && provided.length <= 8192, 'Ingresá un token de IOL vigente.');
        const recent = portfolio && Date.now() - Date.parse(portfolio.asOf) < 60000;
        if (background && (!canRefresh || recent)) { res.writeHead(204).end(); return true; }
        try {
          const folders = await store.folders();
          const needsPurchases = folders.some(folder => folder.investments.some(item =>
            item.kind === 'shared' && item.holder === user.id && !item.operation));
          const snapshot = await refresh(user.id,session,readMcp,provided,needsPurchases);
          const needsFolderUpdate = folders.some(folder => folder.investments.some(item => item.holder === user.id && item.positionKey));
          if (!background) go(res,'/#posiciones');
          else if (needsFolderUpdate) res.writeHead(200).end();
          else res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(view.portfolioSnapshot(snapshot)));
        } catch (error) {
          const importRejected = error instanceof ImportAccessError;
          const mustReconnect = !provided && !imported && !await portfolioReader(req,user.id);
          const status = importRejected || mustReconnect ? 403 : 503;
          const message = importRejected
            ? 'IOL rechazó el token de importación. Ingresá uno vigente en Integraciones.'
            : mustReconnect ? 'El acceso a IOL venció. Tu sesión de IOLX y tus carpetas siguen disponibles.'
            : 'No pudimos actualizar las posiciones. Volvé a intentar en unos minutos.';
          if (background) res.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify({message}));
          else html(res,await accountPage(message,undefined,importRejected || Boolean(provided)),status);
        }
      } else if (path === '/folders/new') {
        if (!isPost) html(res,view.creation(user));
        else {
          const data = await readForm(req);
          const values = {name:data.get('name') ?? '',currency:data.get('currency') ?? '',goal:data.get('goal') ?? ''};
          try {
            const folder = makeFolder(user,values.name,values.currency,values.goal);
            await store.save(folder);
            go(res,'/folders/'+folder.id+'?created=1');
          } catch (error) {
            if (!(error instanceof InputError)) throw error;
            html(res,view.creation(user,values,error.message),400);
          }
        }
      } else {
        const route = /^\/folders\/([a-f0-9-]+)(?:\/(add|invitation|price|link))?$/.exec(path);
        // Read mutable membership and allocations after the entire request body arrives.
        const data = isPost ? await readForm(req) : new URLSearchParams();
        const folders = await store.folders();
        const folder = folders.find(f => f.id === route?.[1] && f.members.some(m => m.id === user.id));
        if (!folder || !route) { html(res,view.layout('Carpeta inaccesible','<h1>No tenés acceso a esta carpeta</h1>'+view.link('/','Volver al inicio'),user),404); return true; }
        const action = route[2];
        const withAvailableTrades = (snapshot?: Portfolio) => snapshot && canRefresh
          ? {...snapshot,purchases:unlinkedPurchases(snapshot,folders,user.id)} : undefined;
        const investmentPage = (snapshot: Portfolio | undefined, mode: string, message = '') => {
          const connected = canRefresh;
          const choices = (mode === 'own' || mode === 'shared') && connected && snapshot
            ? positionsWithRemainingUnits(snapshot.positions,folders,user.id)
              .filter(position => mode === 'shared' || position.remaining !== '0') : [];
          return view.investmentView(user,folder,mode === 'shared' ? withAvailableTrades(snapshot) : snapshot,mode,data,message,connected,choices);
        };
        if (!isPost && !action) {
          const version = await store.valuationVersion(folder.id);
          if (req.headers['x-folder-version'] === version) { res.writeHead(204).end(); return true; }
          const history = await store.valuationHistory(folder.id);
          const growth = calculateGrowth(folder,history);
          html(res,view.detail(user,folder,summarize(folder,user.id),growth,version,url.searchParams.get('growth'),
            url.searchParams.has('created'),withAvailableTrades(portfolio)));
        }
        else if (!isPost && action === 'add') {
          const mode = url.searchParams.get('mode') ?? '';
          let snapshot = portfolio;
          const needsPurchases = mode === 'shared' && folder.members.length >= 2;
          if ((mode === 'own' || needsPurchases) && canRefresh) {
            try { snapshot = await refresh(user.id,session,readMcp,undefined,needsPurchases); }
            catch { snapshot = undefined; }
            if ((await store.identify(session,'session'))?.id !== user.id) { go(res,'/login'); return true; }
          }
          html(res,investmentPage(snapshot,mode));
        }
        else if (isPost && action) {
          try {
            await store.writeFolders(async () => {
              const current = (await store.folders()).find(group => group.id === folder.id);
              requireInput(current?.members.some(member => member.id === user.id) && current,'No tenés acceso a esta carpeta.');
              if (action === 'invitation') {
                requireInput(current.owner === user.id,'Solo quien creó la carpeta puede cambiar el enlace.');
                const state = data.get('state');
                requireInput(state === 'active' || state === 'disabled','Elegí si querés activar o desactivar los enlaces.');
                if ((state === 'active') !== Boolean(current.invitation)) {
                  current.invitation = state === 'active' ? randomUUID() : null;
                  current.memberInvites = current.invitation ? Object.fromEntries(current.members.filter(m => m.id !== current.owner).map(m => [m.id,randomUUID()])) : {};
                  await store.save(current);
                }
              } else if (action === 'add') {
                if (data.get('kind') === 'own' || data.get('operation')) requireInput(canRefresh,'Reconectá IOL para elegir una inversión.');
                await recordInvestment(store,current,user.id,data);
              } else if (action === 'link') {
                requireInput(canRefresh,'Reconectá IOL para vincular la operación.');
                await linkPurchase(store,current,user.id,data);
              }
              else {
                const item = current.investments.find(i => i.id === data.get('id') && i.holder === user.id && !i.positionKey);
                requireInput(item,'No podés actualizar esta cotización.');
                const price = amount(data.get('price') ?? '',8);
                const asOf = new Date().toISOString();
                for (const lot of current.investments) {
                  if (!lot.positionKey && lot.holder === user.id && lot.symbol === item.symbol && lot.currency === item.currency) {
                    lot.price = price; lot.asOf = asOf;
                  }
                }
                await store.save(current);
              }
            });
          } catch (error) {
            if (action !== 'add' || !(error instanceof InputError)) throw error;
            html(res,investmentPage(await store.portfolio(user.id),data.get('kind') ?? '',error.message),400);
            return true;
          }
          go(res,'/folders/'+folder.id);
        } else res.writeHead(405).end();
      }
    } catch (error) {
      if (!(error instanceof InputError)) throw error;
      html(res,view.layout('Revisá los datos',`<div class="panel narrow"><h1>Revisá los datos</h1><p role="alert">${view.escape(error.message)}</p>${view.link(path,'Volver')}</div>`,user),400);
    }
    return true;
  }
  async function principal(req: IncomingMessage) {
    const token = req.headers.cookie?.split(/;\s*/).find(value => value.startsWith(cookieName+'='))?.slice(cookieName.length+1);
    return token ? (await store.identify(token,'session'))?.id : undefined;
  }
  async function openIolProfile(saveGrant: (owner: string) => Promise<void>) {
    const {owner,session} = await store.openIolSession(saveGrant);
    return {owner,cookie:sessionCookie(session)};
  }
  return { handle, principal, openIolProfile };
}

export { Store };
