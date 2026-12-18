import { createHash, randomUUID } from 'node:crypto';
import type { Database } from '../../shared/database.js';
import { summarize, type Folder, type Portfolio } from './model.js';
import { accountFacts, folderFacts, growthFacts, normalize, topicFor, type Context, type Fact } from './chat-facts.js';
import type { calculateGrowth } from './growth.js';
import { compose, type Message } from './chat-language.js';

type Conversation = { thread: string; messages: Message[]; context?: Context };
type Sources = {
  member: string;
  folders: Folder[];
  folderId?: string;
  growth: (folder: Folder) => Promise<ReturnType<typeof calculateGrowth>>;
  cached?: Portfolio;
  read?: () => Promise<Portfolio>;
};
type Response = { answer: string; cachedAt?: string; context: Context };
function sessionKey(session:string, folderId?:string) {
  const hash = createHash('sha256').update(session).digest('hex');
  return folderId ? hash+':'+folderId : hash;
}
const plain = (facts: Fact[]) => facts.map(f => f.text).join('\n');
const intro = '¿Querés ver tu saldo, tus posiciones o tus carpetas?';

export class ChatError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

async function respond(question:string, conversation:Conversation, sources:Sources): Promise<Response> {
  const text = normalize(question).replace(/^[¡¿! ]*tori\b[\s,:!]+/,'');
  const previous = conversation.context;
  const explicitCurrency = /\b(usd|dolar(?:es)?|dolar estadounidense)\b/.test(text) ? 'USD' : /\b(ars|pesos?)\b/.test(text) ? 'ARS' : undefined;
  const folders = sources.folders.filter(f => (!sources.folderId || f.id === sources.folderId) && f.members.some(m => m.id === sources.member));
  if (sources.folderId && !folders.length) throw new ChatError(403,'No tenés acceso a esta carpeta.');
  const words = ' '+text.replace(/[^\p{L}\p{N}]+/gu,' ').trim()+' ';
  const named = folders.filter(f => {
    const name = normalize(f.name).replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    return name && words.includes(' '+name+' ');
  });
  const asksPersonalBasis = sources.folderId !== undefined && previous?.showedPersonalGrowth && previous.folderId === sources.folderId &&
    /^[¿¡ ]*(?:y )?(?:(?:cual|cuanto|de cuanto) (?:es|fue) |como se calcula )?(?:la |mi )?base[.?! ]*$/.test(text);
  const asksGrowth = asksPersonalBasis || /\b(creci\w*|crece\w*|evolu\w*|rindi\w*|rendim\w*|gan\w*|perd\w*|resultado\w*|variacion\w*|subio|bajo)\b/.test(text);
  const followsFolder = asksGrowth && (previous?.topic === 'folders' || text.includes('mi capital')) && !/\b(cuenta|cartera|iol)\b/.test(text);
  const topic = sources.folderId || named.length || followsFolder ? 'folders' : topicFor(text,previous);
  const context: Context = { topic, currency: explicitCurrency };
  if (/^(?:muchas )?gracias[.! ]*$/.test(text)) return {answer:'¡De nada!',context:previous ?? context};
  if (/\b(extension|insights|gestos|simulador)\b/.test(text)) {
    const answer = /\b(extension|insights)\b/.test(text) ? 'En “Extensión para Chrome” tenés la guía para instalar IOL Insights.'
      : 'Con “Compra con gestos” en Mac podés ajustar la cantidad con la mano sin enviar órdenes a IOL.';
    return {answer:answer+' Buscá “Herramientas de IOLX” en Inicio.',context:previous ?? context};
  }
  if (/\bescritorio\b/.test(text) && /\b(tori|descarg\w*|alertas?)\b/.test(text)) {
    return {answer:'Tori para escritorio te avisa cuando una inversión alcanza el precio que elegiste.',context:previous ?? context};
  }
  if (/^[¿¡ ]*(hola|buenas|ayuda|tori|que (?:podes|sabes) hacer|quien es tori)[ .!?¿¡]*$/.test(text)) {
    return {answer:sources.folderId ? '¿Querés consultar tu parte, las inversiones o la meta de esta carpeta?' : intro,context};
  }
  if (/\b(compra(?:me|r? por mi)|vende(?:me|r por mi)|ejecut[áa]\w*|transferime|coloca(?:me)? una orden)\b/.test(text)) {
    return {answer:'Para operar, ingresá a IOL.',context};
  }
  if (topic === 'folders') {
    if (!folders.length) return {answer:'Todavía no tenés carpetas. Podés crear la primera desde Inicio.',context};
    const all = /\b(todas|todos|cada|carpetas|metas)\b/.test(text);
    const prior = folders.find(f => f.id === previous?.folderId);
    const relevant = named.length ? named : !all && prior ? [prior] : folders;
    if (relevant.length === 1) context.folderId = relevant[0].id;
    const facts: Fact[] = [];
    const scope = asksPersonalBasis ? 'personalBasis' : sources.folderId ? 'folder' : 'general';
    const sections = await Promise.all(relevant.map(async (folder,index) => {
      const info = asksGrowth ? growthFacts(folder,await sources.growth(folder),sources.member,text,scope)
        : folderFacts(summarize(folder,sources.member),text);
      if (asksPersonalBasis) return plain(info);
      if (info[0]?.key === 'personal_growth') {
        context.showedPersonalGrowth = true;
        return plain(info);
      }
      for (const fact of info) facts.push({key:index+'_'+fact.key,text:folder.name+' · '+fact.text});
      return folder.name + (info.length === 1 ? ' · ' : '\n') + (plain(info) || 'Todavía no hay inversiones.');
    }));
    const fallback = sections.join('\n\n');
    const answer = asksGrowth || all || relevant.length > 1 || /cuanto|meta|mi parte|repart|inversiones/.test(text) ? fallback : await compose(question,conversation.messages,facts,fallback);
    return {answer,context};
  }
  let portfolio = sources.cached;
  let cachedAt = portfolio?.asOf;
  if (sources.read) {
    try {
      portfolio = await sources.read();
      cachedAt = undefined;
    } catch {
      if (!portfolio) throw new ChatError(503,'No pudimos consultar IOL. Volvé a intentar en un momento.');
    }
  }
  if (!portfolio) return {
    answer:'Conectá IOL desde Mi cuenta para ver ese dato.',context,
  };
  const facts = accountFacts(portfolio,context,text);
  const fallback = plain(facts) || 'IOL no informó el dato que pediste para esta cuenta.';
  const simple = /^(?:¿)?(?:que posiciones tengo|que saldo tengo disponible|cual es mi saldo disponible|cuanto tengo disponible|mostrame mis posiciones)[?.! ]*$/.test(text);
  const answer = simple || !facts.length ? fallback : await compose(question,conversation.messages,facts,fallback);
  return {answer,cachedAt,context};
}

// Older conversations stored a transport label on every assistant turn.
function presentHistory(messages: (Message & { source?: string; asOf?: string })[]): Message[] {
  return messages.map((message,index) => {
    const {role,content} = message;
    if (role === 'user') return {role,content};
    const cachedAt = message.cachedAt ?? (message.source === 'Última consulta guardada de IOL' ? message.asOf : undefined);
    const question = messages[index-1];
    const emptyHoldings = content.includes('IOL no informa posiciones en instrumentos para esta cuenta.') &&
      question?.role === 'user' && topicFor(normalize(question.content)) === 'holdings';
    const answer = emptyHoldings ? 'No tenés posiciones en IOL.' : content.replace('IOL no informa posiciones en instrumentos para esta cuenta.','No tenés posiciones en IOL.');
    return {role,content:answer,cachedAt};
  });
}

const nowInMilliseconds = '(extract(epoch FROM statement_timestamp()) * 1000)::bigint';
const retention = 30 * 86_400_000;
const rateWindow = 60_000;
const leaseDuration = 120_000;
const requestLimit = 10;

export function createChat(db: Database) {
  async function history(session:string, owner:string, folderId?:string): Promise<Conversation> {
    const row = await db.get(`SELECT thread,messages,context FROM iolx.conversations
      WHERE session_hash=$1 AND person=$2 AND updated > ${nowInMilliseconds} - $3::bigint`,
      sessionKey(session,folderId),owner,retention);
    if (!row) return {thread:'',messages:[]};
    return {thread:String(row.thread),messages:presentHistory(JSON.parse(String(row.messages))),context:row.context ? JSON.parse(String(row.context)) : undefined};
  }

  async function forget(session:string) {
    const hash = sessionKey(session);
    await db.transaction(async () => {
      await db.lock('chat:session:'+hash);
      await db.run('DELETE FROM iolx.conversations WHERE session_hash=$1 OR session_hash LIKE $2',hash,hash+':%');
    });
  }

  // A short lease survives process boundaries without holding a connection while IOL or the model responds.
  async function reserve(member:string, lease:string) {
    await db.run(`DELETE FROM iolx.chat_limits WHERE window_ends <= ${nowInMilliseconds} AND lease_expires <= ${nowInMilliseconds}`);
    await db.transaction(async () => {
      const acquired = await db.run(`INSERT INTO iolx.chat_limits AS quota (person,window_ends,requests,lease,lease_expires)
        VALUES ($1,${nowInMilliseconds} + $2::bigint,1,$3,${nowInMilliseconds} + $4::bigint)
        ON CONFLICT (person) DO UPDATE SET
          window_ends = CASE WHEN quota.window_ends <= ${nowInMilliseconds} THEN EXCLUDED.window_ends ELSE quota.window_ends END,
          requests = CASE WHEN quota.window_ends <= ${nowInMilliseconds} THEN 1 ELSE quota.requests + 1 END,
          lease = EXCLUDED.lease, lease_expires = EXCLUDED.lease_expires
        WHERE quota.lease_expires <= ${nowInMilliseconds}
          AND (quota.window_ends <= ${nowInMilliseconds} OR quota.requests < $5)`,
        member,rateWindow,lease,leaseDuration,requestLimit);
      if (acquired) return;
      const pending = await db.get(`SELECT 1 FROM iolx.chat_limits WHERE person=$1 AND lease_expires > ${nowInMilliseconds}`,member);
      if (pending) throw new ChatError(409,'Ya estoy respondiendo tu consulta anterior.');
      throw new ChatError(429,'Llegaste al límite de consultas por minuto. Esperá un momento y volvé a intentar.');
    });
  }

  function release(member:string, lease:string) {
    return db.run(`UPDATE iolx.chat_limits SET lease=NULL,lease_expires=0
      WHERE person=$1 AND lease=$2 AND lease_expires > ${nowInMilliseconds}`,member,lease);
  }

  async function ask(session:string, message:string, thread:string, sources:Sources, isCurrent:()=>Promise<boolean>) {
    const question = message.trim();
    if (!question || question.length > 1200) throw new ChatError(400,'Escribí una pregunta de hasta 1200 caracteres.');
    const lease = randomUUID();
    await reserve(sources.member,lease);
    try {
      const conversation = await history(session,sources.member,sources.folderId);
      if (thread && thread !== conversation.thread) throw new ChatError(409,'La conversación cambió. Recargá el chat para retomarla.');
      const {answer,cachedAt,context} = await respond(question,conversation,sources);
      const id = conversation.thread || randomUUID();
      const bounded = answer.length > 18000 ? answer.slice(0,17920)+'\nPodés preguntar por un elemento en particular.' : answer;
      const messages:Message[] = [...conversation.messages,{role:'user',content:question},{role:'assistant',content:bounded,cachedAt}];
      await db.run(`DELETE FROM iolx.conversations WHERE updated <= ${nowInMilliseconds} - $1::bigint`,retention);
      await db.transaction(async () => {
        await db.lock('chat:session:'+sessionKey(session));
        if (!await isCurrent()) throw new ChatError(401,'Tu sesión venció. Volvé a ingresar para consultar tus datos.');
        // Only the current lease holder can commit a reply, even if a stalled worker resumes later.
        if (!await release(sources.member,lease)) throw new ChatError(409,'La conversación cambió. Recargá el chat para retomarla.');
        await db.run(`INSERT INTO iolx.conversations (session_hash,person,thread,messages,context,updated)
          VALUES ($1,$2,$3,$4,$5,${nowInMilliseconds})
          ON CONFLICT (session_hash) DO UPDATE SET person=EXCLUDED.person,thread=EXCLUDED.thread,
            messages=EXCLUDED.messages,context=EXCLUDED.context,updated=EXCLUDED.updated`,
          sessionKey(session,sources.folderId),sources.member,id,JSON.stringify(messages.slice(-30)),JSON.stringify(context));
      });
      return {thread:id,answer:bounded,cachedAt};
    } catch (error) {
      await release(sources.member,lease);
      throw error;
    }
  }
  return {history,ask,forget};
}
