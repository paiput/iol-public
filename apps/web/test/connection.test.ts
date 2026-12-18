import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { testDatabase } from './database.js';
import { test, type TestContext } from 'node:test';
import { createWebServer } from '../src/server.js';

const resource = 'https://mcp.invertironline.com';
const origin = 'http://localhost:3000';
const callback = origin + '/oauth/callback';


async function setup(context: TestContext) {
  const calls: string[] = [];
  const authorizedHeaders = new Set<string>();
  let challenge = '';
  let listStatus = 200;
  let tokenStatus = 200;
  let importStatus = 200;
  let hasPositions = false;
  let operations: unknown[] | undefined = [];
  let activityReads = 0;
  const provider: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.origin === 'https://api.iolinversiones.com') {
      if (importStatus !== 200) return new Response(null,{status:importStatus});
      const data = url.pathname.endsWith('/positions')
        ? {account:'AR',currency:'ARS',total_market_value:0,positions:[]} : {};
      return Response.json({data,error:null});
    }
    assert.equal(url.origin, resource);
    switch (url.pathname) {
      case '/.well-known/oauth-protected-resource':
        return Response.json({ resource, authorization_servers: [resource] });
      case '/.well-known/oauth-authorization-server':
        return Response.json({
          issuer: resource, registration_endpoint: resource + '/register',
          authorization_endpoint: resource + '/authorize', token_endpoint: resource + '/token',
          code_challenge_methods_supported: ['S256'], response_types_supported: ['code'],
          token_endpoint_auth_methods_supported: ['none'],
        });
      case '/register':
        assert.deepEqual(JSON.parse(String(init?.body)).redirect_uris, [callback]);
        return Response.json({ client_id: 'test-client', redirect_uris: [callback] }, { status: 201 });
      case '/token': {
        calls.push('exchange');
        const form = new URLSearchParams(String(init?.body));
        assert.equal(form.get('redirect_uri'), callback);
        assert.equal(form.get('resource'), resource);
        assert.equal(form.get('client_id'), 'test-client');
        assert.equal(createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url'), challenge);
        if (tokenStatus !== 200) return Response.json({ error: 'invalid_grant' }, { status: tokenStatus });
        const accessToken = 'test-bearer-' + authorizedHeaders.size;
        authorizedHeaders.add('Bearer ' + accessToken);
        return Response.json({ access_token: accessToken, token_type: 'Bearer', expires_in: 3600 });
      }
      case '/': {
        assert.ok(authorizedHeaders.has(new Headers(init?.headers).get('Authorization') ?? ''));
        if (init?.method === 'GET') return new Response(null, { status: 405 });
        const message = JSON.parse(String(init?.body));
        calls.push(message.method);
        if (message.method === 'notifications/initialized') return new Response(null, { status: 202 });
        if (message.method === 'tools/list' && listStatus !== 200) return new Response(null, { status: listStatus });
        if (message.method === 'tools/call') {
          const balances = {arg_ars:{available:{t0:145}},arg_usd:{available:{t0:2}}};
          if (message.params.name === 'get_balance') {
            return Response.json({jsonrpc:'2.0',id:message.id,result:{content:[],structuredContent:balances}});
          }
          if (message.params.name === 'get_activities') {
            activityReads++;
            const result = operations ? {content:[],structuredContent:{operations,movements:[]}} : {isError:true,content:[]};
            return Response.json({jsonrpc:'2.0',id:message.id,result});
          }
          if (message.params.name === 'get_order_status') {
            assert.equal(message.params.arguments.order_id,42);
            const order = {number:42,symbol:'AL30',currency:'ARS',current_status:'terminada',operation_amount:100000,
              executions:[{quantity:150.25},{quantity:249.75}]};
            return Response.json({jsonrpc:'2.0',id:message.id,result:{content:[{type:'text',text:JSON.stringify(order)}]}});
          }
          assert.equal(message.params.name,'get_portfolio');
          const usa = message.params.arguments.country === 'estados_Unidos';
          const position = {
            asset:{symbol:usa ? 'SAMPLE' : 'AL30',type:'TIT. PUBLICOS',market:usa ? 'NYSE' : 'BCBA',
              currency:'USD',description:'Instrumento de prueba',units_per_lot:100},
            quantity:1000, lot_price:23000, unit_price:230, valuation:230000, valuation_status:'Exact', weight_pct:100,
          };
          const portfolio = { country:usa ? 'USA' : 'ARG', currency:usa ? 'USD' : 'ARS', portfolio_valuation:hasPositions ? position.valuation : 0,
            available_balance:usa ? 0 : 345, positions:hasPositions ? [position] : [] };
          return Response.json({ jsonrpc:'2.0', id:message.id, result:{content:[{type:'text',text:JSON.stringify(portfolio)}]} });
        }
        assert.ok(['initialize', 'tools/list'].includes(message.method));
        const result = message.method === 'initialize' ? {
          protocolVersion: message.params.protocolVersion, capabilities: { tools: {} },
          serverInfo: { name: 'test-server', version: '1' },
        } : { tools: [] };
        return Response.json({ jsonrpc: '2.0', id: message.id, result });
      }
      default: throw new Error('Unexpected provider URL');
    }
  };
  const database = await testDatabase(context);
  async function startServer() {
    const server = createWebServer(origin,undefined,provider,database);
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    context.after(() => new Promise<void>(resolve => server.close(() => resolve())));
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    return 'http://127.0.0.1:'+address.port;
  }
  // Consecutive requests need not reach the same function instance.
  const servers = [await startServer(),await startServer()];
  let nextServer = 0;
  function createBrowser() {
    const cookies = new Map<string,string>();
    async function visit(path: string, method = 'GET', body?: URLSearchParams) {
      const cookie = Array.from(cookies, ([name,value]) => name+'='+value).join('; ');
      const response = await fetch(servers[nextServer++ % servers.length] + path, { method, body, redirect: 'manual', headers: { origin, cookie } });
      for (const setCookie of response.headers.getSetCookie()) {
        assert.match(setCookie, /HttpOnly/);
        assert.match(setCookie, /SameSite=Lax/);
        const [name,value] = setCookie.split(';')[0].split('=');
        if (name === 'iolx' && value) assert.match(setCookie,/Max-Age=[1-9]\d*/);
        if (value) cookies.set(name,value);
        else cookies.delete(name);
      }
      return response;
    }
    async function start(path = '/connect') {
      const response = await visit(path, 'POST');
      assert.equal(response.status, 303);
      const location = new URL(response.headers.get('location') ?? '');
      assert.equal(location.origin + location.pathname, resource + '/authorize');
      assert.equal(location.searchParams.get('redirect_uri'), callback);
      assert.equal(location.searchParams.get('code_challenge_method'), 'S256');
      challenge = location.searchParams.get('code_challenge') ?? '';
      return location.searchParams.get('state');
    }
    async function land(path: string) {
      for (let redirects = 0; redirects < 8; redirects++) {
        const response = await visit(path);
        if (response.status !== 303) return {path,response};
        const next = response.headers.get('location');
        assert.ok(next && next.startsWith('/') && !next.startsWith('//'),'Expected a local redirect');
        path = next;
      }
      assert.fail('The return from IOL did not reach a page');
    }
    return {visit,start,land};
  }
  return { ...createBrowser(), createBrowser, calls, addHoldings: () => { hasPositions = true; }, setListStatus: (value: number) => { listStatus = value; },
    setOperations: (value?: unknown[]) => { operations = value; }, activityReads: () => activityReads,
    setTokenStatus: (value: number) => { tokenStatus = value; },
    setImportStatus: (value: number) => { importStatus = value; } };
}

test('keeps the public tour separate from sign-in, invitations and the private dashboard', async context => {
  const app = await setup(context);
  const tour = await (await app.visit('/')).text();
  assert.match(tour, /href="\/login"/);
  assert.doesNotMatch(tour, /data-portfolio-payload/);
  const download = '/descargas/tori-mac';
  assert.ok(tour.includes(`href="${download}"`));
  const installer = await app.visit(download);
  assert.equal(installer.status, 302);
  assert.match(installer.headers.get('location') ?? '', /^https:\/\//);
  assert.equal(installer.headers.get('set-cookie'), null);
  const invitation = 'b4850963-6065-499c-b17e-cfcc2665255b';
  assert.match(await (await app.visit('/?invite=' + invitation)).text(), new RegExp('/signin/iol\\?invite=' + invitation));
  assert.match(await (await app.visit('/login')).text(), /\/signin\/iol/);
  await app.visit('/register','POST',new URLSearchParams({name:'Tour',email:'tour@example.test',password:'test-password'}));
  const dashboard = await (await app.visit('/')).text();
  assert.match(dashboard, /class="dashboard-home"/);
  assert.ok(dashboard.includes(`href="${download}"`));
  assert.equal(await (await app.visit('/explorar')).text(), tour);
});

test('keeps the last portfolio and only discards the rejected import, preserving the IOLX session', async context => {
  const app = await setup(context);
  assert.equal((await app.visit('/account/sync','POST')).status,401);
  await app.visit('/register','POST',new URLSearchParams({name:'Demo',email:'demo@example.test',password:'test-password'}));
  assert.equal((await app.visit('/account/connect','POST',new URLSearchParams({token:'fixture'}))).status,303);
  app.setImportStatus(503);
  const unavailable = await app.visit('/account/refresh','POST');
  assert.equal(unavailable.status,503);
  const importedAccount = await unavailable.text();
  assert.match(importedAccount,/Actualizar posiciones/);
  assert.doesNotMatch(importedAccount,/Administrar autorización de IOL|Antes de cerrar sesión/);
  app.setImportStatus(401);
  const rejected = await app.visit('/account/refresh','POST');
  assert.equal(rejected.status,403);
  const page = await rejected.text();
  assert.match(page,/IOL rechazó el token/);
  assert.match(page,/Reconectar IOL/);
  assert.doesNotMatch(page,/Actualizar posiciones/);
  assert.match(await (await app.visit('/')).text(),/data-portfolio-payload/);
});

test('opens a private dashboard directly from IOL, retries verification and preserves folders and invitations', async context => {
  const app = await setup(context);
  const state = await app.start('/signin/iol');
  app.setListStatus(503);
  const unavailable = await app.land('/oauth/callback?code=test&state=' + state);
  assert.match(await unavailable.response.text(), /<h1>Falta verificar la conexión/);
  assert.equal((await app.visit('/chat/history')).status,401);
  app.setListStatus(200);
  const dashboardArrival = await app.land('/connection');
  assert.equal(dashboardArrival.path,'/#posiciones');
  assert.match(await dashboardArrival.response.text(),/Cuenta conectada/);
  assert.equal((await app.visit('/account/sync','POST')).status,200);
  const dashboard = await (await app.visit('/')).text();
  assert.match(dashboard,/data-portfolio-payload/);
  assert.match(dashboard,/available_balance.{0,16}:345/);
  assert.doesNotMatch(dashboard,/Cuenta conectada/);
  const profile = await (await app.visit('/account')).text();
  assert.match(profile,/Administrar autorización de IOL/);
  assert.match(profile,/Antes de cerrar sesión/);
  const question = new URLSearchParams({message:'¿Cuánto tengo disponible?'});
  const chat = await app.visit('/chat/questions','POST',question);
  assert.equal(chat.status,200);
  const reply = await chat.json();
  assert.match(reply.answer,/ARS 345/);
  assert.match(reply.answer,/ARS 145/);
  assert.match(reply.answer,/USD 2/);
  assert.equal(app.calls.filter(method => method === 'tools/call').length,6);
  assert.match(await (await app.visit('/connection')).text(), /<h1>Cuenta conectada/);
  assert.equal(app.calls.filter(method => method === 'exchange').length,1);
  const creation = await app.visit('/folders/new','POST',new URLSearchParams({name:'Mudanza', currency:'ARS'}));
  const folderPath = creation.headers.get('location')?.split('?')[0];
  assert.ok(folderPath && folderPath.startsWith('/folders/'));
  const listing = await (await app.visit('/folders')).text();
  assert.match(listing,/Mudanza/);
  assert.doesNotMatch(listing,/data-portfolio-payload/);
  const folderPage = await (await app.visit(folderPath)).text();
  const invite = /data-invite-path="(\/invite\/([\w-]+))"/.exec(folderPage);
  assert.ok(invite);
  app.setListStatus(401);
  assert.match(await (await app.visit('/connection')).text(), /<h1>La autorización venció/);
  const nextState = await app.start();
  app.setListStatus(503);
  const unavailableAgain = await app.land('/oauth/callback?code=again&state=' + nextState);
  assert.match(await unavailableAgain.response.text(), /<h1>Falta verificar la conexión/);
  app.setListStatus(200);
  const reconnected = await app.land('/connection');
  assert.equal(reconnected.path,'/#posiciones');
  assert.match(await reconnected.response.text(),/Mudanza/);
  assert.match(await (await app.visit('/connection')).text(), /<h1>Cuenta conectada/);

  const invited = app.createBrowser();
  assert.equal((await invited.visit('/folders')).headers.get('location'),'/login');
  const invitationState = await invited.start('/signin/iol?invite='+invite[2]);
  const landing = await invited.land('/oauth/callback?code=invite&state='+invitationState);
  assert.equal(landing.path,invite[1]);
  assert.match(await landing.response.text(),/Unirme/);
  assert.equal((await invited.visit(folderPath)).status,404);
  assert.doesNotMatch(await (await invited.visit('/folders')).text(),/Mudanza/);
  assert.equal((await invited.visit(invite[1],'POST')).headers.get('location'),folderPath);
  assert.match(await (await invited.visit('/folders')).text(),/Mudanza/);
  assert.equal((await invited.visit(folderPath)).status,200);
  const logout = await app.visit('/disconnect', 'POST');
  assert.match(logout.headers.get('set-cookie') ?? '', /Max-Age=0/);
  assert.doesNotMatch(await (await app.visit('/connection')).text(), /<h1>Cuenta conectada/);
});

test('refreshes both markets when choosing a holding and allocates the IOL valuation per unit', async context => {
  const app = await setup(context);
  const state = await app.start('/signin/iol');
  await app.land('/oauth/callback?code=test&state=' + state);
  const creation = await app.visit('/folders/new','POST',new URLSearchParams({name:'Mudanza',currency:'ARS'}));
  const folder = creation.headers.get('location')?.split('?')[0];
  assert.ok(folder);
  const picker = folder + '/add?mode=own';
  assert.match(await (await app.visit(picker)).text(),/Tenés efectivo disponible/);
  app.addHoldings();
  const refreshed = await (await app.visit(picker)).text();
  assert.match(refreshed,/AL30/);
  assert.match(refreshed,/SAMPLE/);
  const position = JSON.stringify(['BCBA','TIT. PUBLICOS','AL30','ARS']);
  const save = await app.visit(folder+'/add','POST',new URLSearchParams({kind:'own',position,quantity:'100'}));
  assert.equal(save.status,303);
  const detail = await (await app.visit(folder)).text();
  assert.match(detail,/ARS 23\.000</);
  assert.doesNotMatch(detail,/SAMPLE/);
  assert.match(await (await app.visit(picker)).text(),/900 un\./);
  const byAmount = (amount: string, quotedUnitValue = '230') => app.visit(folder+'/add','POST',
    new URLSearchParams({kind:'own',position,allocationMode:'amount',amount,quotedUnitValue}));
  assert.equal((await byAmount('207.000,01')).status,400);
  assert.equal((await byAmount('23.000,50','231')).status,400);
  assert.equal((await byAmount('23.000,50')).status,303);
  const partial = await (await app.visit(folder)).text();
  assert.match(partial,/ARS 46\.000,50</);
  assert.match(partial,/100,00217391 unidades/);
  assert.equal((await byAmount('183999.50')).status,303);
  assert.match(await (await app.visit(folder)).text(),/ARS 230\.000</);
  assert.doesNotMatch(await (await app.visit(picker)).text(),/AL30/);
});

test('loads private IOL purchases, resolves fund units from fills and keeps contributions separate from valuation', async context => {
  const app = await setup(context);
  const state = await app.start('/signin/iol');
  await app.land('/oauth/callback?code=test&state=' + state);
  app.addHoldings();
  const creation = await app.visit('/folders/new','POST',new URLSearchParams({name:'Mudanza',currency:'ARS'}));
  const folder = creation.headers.get('location')?.split('?')[0];
  assert.ok(folder);
  const invite = /data-invite-path="(\/invite\/[\w-]+)"/.exec(await (await app.visit(folder)).text())?.[1];
  assert.ok(invite);
  const guest = app.createBrowser();
  await guest.visit('/register','POST',new URLSearchParams({name:'Invitada',email:'guest@example.test',password:'test-password'}));
  assert.equal((await guest.visit(invite,'POST')).status,303);
  const picker = folder+'/add?mode=shared';
  app.setOperations();
  assert.match(await (await app.visit(picker)).text(),/Reintentar/);
  app.setOperations([]);
  assert.match(await (await app.visit(picker)).text(),/No hay compras de IOL/);
  const trade = {transaction_id:42,type:'Suscripción FCI',symbol:'AL30',quantity:0,amount:100000,
    currency:'ARS',market:'BCBA',status:'Terminada',order_date:'2026-12-11T14:30:00'};
  app.setOperations([trade,{...trade,type:'Venta',symbol:'SALE'},{...trade,status:'Pendiente',symbol:'WAITING'}]);
  const page = await (await app.visit(picker)).text();
  assert.match(page,/AL30 · ARS 100\.000 · 11\/12/);
  assert.match(page,/data-qty="400"/);
  assert.doesNotMatch(page,/SALE|WAITING|Reintentar/);
  assert.doesNotMatch(await (await guest.visit(picker)).text(),/data-symbol="AL30"|ARS 100\.000|name="operation"/);
  assert.equal(app.activityReads(),3);
  const ids = Array.from(page.matchAll(/name="share-([\w-]+)"/g),match => match[1]);
  assert.equal(ids.length,2);
  const form = new URLSearchParams({kind:'shared',holder:ids[0],operation:JSON.stringify(['42','']),
    ['share-'+ids[0]]:'60.000,00',['share-'+ids[1]]:'40.000,00'});
  assert.equal((await app.visit(folder+'/add','POST',form)).status,303);
  assert.equal((await app.visit(folder+'/add','POST',form)).status,400);
  const detail = await (await guest.visit(folder)).text();
  assert.match(detail,/member-current">ARS 36\.800/);
  assert.match(detail,/member-contributed">ARS 40\.000/);
  const scope = '?folder='+folder.split('/').at(-1);
  const message = new URLSearchParams({message:'Tori, ¿cuánto creció mi capital?'});
  const reply = await guest.visit('/chat/questions'+scope,'POST',message);
  const result = await reply.json();
  assert.match(result.answer,/bajó ARS 3\.200 \(-8 %\).*ARS 36\.800/);
  assert.doesNotMatch(result.answer,/Mudanza|40\.000/);
  const basis = await guest.visit('/chat/questions'+scope,'POST',new URLSearchParams({message:'¿Y la base?'}));
  const explanation = await basis.json();
  assert.match(explanation.answer,/ARS 40\.000/);
  assert.doesNotMatch(explanation.answer,/ARS 100\.000/);
  const outsider = app.createBrowser();
  await outsider.visit('/register','POST',new URLSearchParams({name:'Demo',email:'visitor@example.test',password:'test-password'}));
  assert.equal((await outsider.visit(folder+'?growth=member-1')).status,404);
  assert.equal((await outsider.visit('/chat/questions'+scope,'POST',message)).status,403);
  assert.doesNotMatch(await (await app.visit(picker)).text(),/data-qty="400"/);
});

test('keeps folder questions and history private to the member and the selected folder', async context => {
  const app = await setup(context);
  const guest = app.createBrowser();
  for (const [browser, name] of [[app,'Owner'],[guest,'Guest']] as const) {
    await browser.visit('/register','POST',new URLSearchParams({name,email:name+'@example.test',password:'test-password'}));
  }
  const create = async (name: string) => {
    const response = await app.visit('/folders/new','POST',new URLSearchParams({name,currency:'ARS',goal:'500.000'}));
    const id = response.headers.get('location')?.split('?')[0].split('/').pop();
    assert.ok(id);
    return '?folder='+id;
  };
  const moving = await create('Mudanza');
  const trip = await create('Viaje');
  const question = new URLSearchParams({message:'¿Cuánto me corresponde y cuánto falta para la meta?'});
  const response = await app.visit('/chat/questions'+moving,'POST',question);
  const {answer} = await response.json();
  assert.match(answer,/Mudanza/);
  assert.doesNotMatch(answer,/Viaje/);
  for (const scope of [trip,'']) {
    const history = await (await app.visit('/chat/history'+scope)).json();
    assert.deepEqual(history.messages,[]);
  }
  assert.equal((await guest.visit('/chat/history'+moving)).status,403);
  assert.equal((await guest.visit('/chat/questions'+moving,'POST',question)).status,403);
});

test('binds one-time state to the browser and distinguishes cancellation and an expired grant', async context => {
  const app = await setup(context);
  const state = await app.start();
  assert.match(await (await app.visit('/')).text(), /<h1>La autorización quedó pendiente/);
  assert.equal(await app.start(), state);
  const invalid = await app.visit('/oauth/callback?state=wrong&code=test');
  assert.equal(invalid.headers.get('location'), '/?notice=invalid');
  const cancelled = await app.visit('/oauth/callback?error=access_denied&state=' + state);
  assert.equal(cancelled.headers.get('location'), '/?notice=cancelled');
  const replay = await app.visit('/oauth/callback?code=test&state=' + state);
  assert.equal(replay.headers.get('location'), '/?notice=expired');
  assert.deepEqual(app.calls, []);
  const next = await app.start();
  app.setTokenStatus(400);
  const expired = await app.visit('/oauth/callback?code=expired&state=' + next);
  assert.equal(expired.headers.get('location'), '/?notice=expired');
  assert.deepEqual(app.calls, ['exchange']);
});
