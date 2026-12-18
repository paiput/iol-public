import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';

import type { Database } from '../../shared/database.js';
import { InputError, type Folder, type Portfolio, type Person, positionUnitValue, requireInput, summarize } from './model.js';

export type ValuationSample = { investmentId: string; recordedAt: string; value: string | null };
const valuationDay = new Intl.DateTimeFormat('es-AR', {timeZone:'America/Argentina/Buenos_Aires'});

function derive(password: string, salt: string, length: number) {
  return new Promise<Buffer>((resolve,reject) => scrypt(password,salt,length,(error,key) => error ? reject(error) : resolve(key)));
}
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
export const credentialLifetimeDays = 30;
export const sessionSeconds = credentialLifetimeDays * 86400;

function normalizeEmail(value: string) {
  const email = value.trim().toLowerCase();
  requireInput(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254, 'Revisá el correo electrónico.');
  return email;
}

async function passwordCredential(password: string) {
  requireInput(password.length >= 8 && password.length <= 256, 'Usá una contraseña de entre 8 y 256 caracteres.');
  const salt = randomBytes(16).toString('hex');
  return { salt, hash: (await derive(password, salt, 64)).toString('hex') };
}

export class Store {
  constructor(readonly db: Database) {}

  async writeFolders<T>(action: () => Promise<T>) {
    return this.db.transaction(async () => {
      await this.db.lock('folders');
      return action();
    });
  }

  async backfillValuations() {
    await this.writeFolders(async () => {
      // A quote can predate the folder. Start history at the first observation, never at the quote date.
      const existing = await this.db.all(`SELECT data FROM iolx.folders f WHERE NOT EXISTS
        (SELECT 1 FROM iolx.folder_valuations WHERE folder_id=f.id)`);
      for (const row of existing) await this.recordValuations(JSON.parse(String(row.data)));
    });
  }

  async authenticate(email: string, password: string, name?: string): Promise<Person> {
    email = normalizeEmail(email);
    requireInput(password.length <= 256, 'Revisá el correo y la contraseña.');
    if (name !== undefined) {
      name = name.trim();
      requireInput(name && name.length <= 60, 'Ingresá tu nombre (hasta 60 caracteres).');
      const {salt,hash} = await passwordCredential(password);
      const id = randomUUID();
      const inserted = await this.db.run(`INSERT INTO iolx.people(id,name,email,salt,hash) VALUES($1,$2,$3,$4,$5)
        ON CONFLICT(email) DO NOTHING`, id,name,email,salt,hash);
      requireInput(inserted, 'Ese correo ya está registrado. Iniciá sesión.');
      return { id, name };
    }
    const row = await this.db.get('SELECT id,name,salt,hash FROM iolx.people WHERE email=$1',email);
    const derived = await derive(password, String(row?.salt ?? 'iolx-missing-user'), 64);
    requireInput(row && timingSafeEqual(derived, Buffer.from(String(row.hash), 'hex')), 'Revisá el correo y la contraseña.');
    return { id: String(row.id), name: String(row.name) };
  }

  async attachEmail(person: string, email: string, password: string) {
    email = normalizeEmail(email);
    const { salt,hash } = await passwordCredential(password);
    const conflict = 'El perfil o el correo ya tienen acceso por contraseña.';
    try {
      const updated = await this.db.run("UPDATE iolx.people SET email=$1,salt=$2,hash=$3 WHERE id=$4 AND hash=''",email,salt,hash,person);
      requireInput(updated,conflict);
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === '23505') throw new InputError(conflict);
      throw error;
    }
  }

  async hasPassword(person: string) {
    return Boolean(await this.db.get("SELECT 1 FROM iolx.people WHERE id=$1 AND hash<>''",person));
  }

  async rename(person: string, value: string) {
    const name = value.trim();
    requireInput(name && name.length <= 60,'Ingresá un nombre de hasta 60 caracteres.');
    await this.writeFolders(async () => {
      await this.db.run('UPDATE iolx.people SET name=$1 WHERE id=$2',name,person);
      for (const folder of await this.folders()) {
        const member = folder.members.find(item => item.id === person);
        if (!member || member.name === name) continue;
        member.name = name;
        await this.db.run('UPDATE iolx.folders SET data=$1 WHERE id=$2',JSON.stringify(folder),folder.id);
      }
    });
  }

  async openIolSession(saveGrant: (owner: string) => Promise<void>) {
    return this.db.transaction(async () => {
      const person = await this.newProfile('Perfil IOL',randomUUID());
      const session = await this.issue(person.id,'session');
      await saveGrant(person.id);
      return { owner:person.id, session };
    });
  }

  async newProfile(name: string, id: string): Promise<Person> {
    name = name.trim();
    requireInput(name && name.length <= 60,'Ingresá tu nombre (hasta 60 caracteres).');
    // The internal handle contains no @ and cannot be used for password sign-in.
    await this.db.run("INSERT INTO iolx.people(id,name,email,salt,hash) VALUES($1,$2,$3,'','')",id,name,'profile:'+id);
    return { id,name };
  }

  async issue(person: string, kind: 'session' | 'mcp') {
    return this.db.transaction(async () => {
      // Concurrent key rotations must leave only one usable MCP credential.
      if (kind === 'mcp') await this.db.lock('mcp-key:'+person);
      const now = Date.now();
      await this.db.run("DELETE FROM iolx.credentials WHERE expires <= $1 OR (person=$2 AND kind=$3 AND kind='mcp')",now,person,kind);
      const token = randomBytes(32).toString('base64url');
      await this.db.run('INSERT INTO iolx.credentials(digest,person,kind,expires) VALUES($1,$2,$3,$4)',
        digest(token),person,kind,now + sessionSeconds * 1000);
      return token;
    });
  }

  async identify(token: string, kind: 'session' | 'mcp'): Promise<Person | undefined> {
    const row = await this.db.get(`SELECT p.id,p.name FROM iolx.people p JOIN iolx.credentials c ON c.person=p.id
      WHERE digest=$1 AND kind=$2 AND expires>$3`,digest(token),kind,Date.now());
    if (row) return { id: String(row.id), name: String(row.name) };
  }

  async revoke(token: string) {
    await this.db.run('DELETE FROM iolx.credentials WHERE digest=$1',digest(token));
  }

  async renewSession(token: string) {
    const now = Date.now();
    const updated = await this.db.run(`UPDATE iolx.credentials SET expires=$1
      WHERE digest=$2 AND kind='session' AND expires>$3 AND expires<$4`,
      now + sessionSeconds * 1000,digest(token),now,now + 23 * 86400000);
    return updated > 0;
  }

  async folders(): Promise<Folder[]> {
    const rows = await this.db.all('SELECT data FROM iolx.folders ORDER BY ordinal DESC');
    return rows.map(row => JSON.parse(String(row.data)));
  }

  async save(folder: Folder) {
    await this.writeFolders(async () => {
      const previous = await this.db.get('SELECT data FROM iolx.folders WHERE id=$1',folder.id);
      await this.saveLocked(folder,previous ? JSON.parse(String(previous.data)) : undefined);
    });
  }

  private async saveLocked(folder: Folder, previous?: Folder) {
    await this.db.run(`INSERT INTO iolx.folders(id,data) VALUES($1,$2)
      ON CONFLICT(id) DO UPDATE SET data=excluded.data`,folder.id,JSON.stringify(folder));
    await this.recordValuations(folder,previous);
  }

  private async recordValuations(folder: Folder, previous?: Folder) {
    const prior = new Map(previous?.investments.map(item => [item.id,item]));
    const investments = folder.investments.filter(item => {
      const old = prior.get(item.id);
      return !old || old.price !== item.price || old.asOf !== item.asOf || old.quantity !== item.quantity ||
        old.currency !== item.currency || previous?.currency !== folder.currency;
    });
    if (!investments.length) return;
    const now = new Date();
    const today = valuationDay.format(now);
    const latest = await this.db.all(`SELECT DISTINCT ON (investment_id) investment_id,recorded_at,value
      FROM iolx.folder_valuations WHERE folder_id=$1 ORDER BY investment_id,recorded_at DESC,id DESC`,folder.id);
    const byInvestment = new Map(latest.map(row => [row.investment_id,row]));
    const samples = summarize({...folder,investments},folder.owner).investments.flatMap(({id,value}) => {
      const last = byInvestment.get(id);
      if (last && last.value === value && valuationDay.format(new Date(String(last.recorded_at))) === today) return [];
      return [{id,value}];
    });
    if (!samples.length) return;
    await this.db.run(`INSERT INTO iolx.folder_valuations(folder_id,investment_id,recorded_at,value)
      SELECT $1,sample->>'id',$2,sample->>'value'
      FROM jsonb_array_elements($3::jsonb) WITH ORDINALITY AS samples(sample,ordinal) ORDER BY ordinal`,
      folder.id,now.toISOString(),JSON.stringify(samples));
  }

  async valuationVersion(folderId: string) {
    const row = await this.db.get('SELECT COUNT(*) AS count FROM iolx.folder_valuations WHERE folder_id=$1',folderId);
    return String(row?.count ?? 0);
  }

  async valuationHistory(folderId: string): Promise<ValuationSample[]> {
    const rows = await this.db.all(`SELECT investment_id,recorded_at,value FROM iolx.folder_valuations
      WHERE folder_id=$1 ORDER BY recorded_at,id`,folderId);
    return rows.map(row => ({
      investmentId:String(row.investment_id), recordedAt:String(row.recorded_at), value:row.value === null ? null : String(row.value),
    }));
  }

  async portfolio(id: string): Promise<Portfolio | undefined> {
    const row = await this.db.get('SELECT portfolio FROM iolx.people WHERE id=$1',id);
    if (row?.portfolio) return JSON.parse(String(row.portfolio));
  }

  async savePortfolio(id: string, portfolio: Portfolio) {
    await this.writeFolders(async () => {
      await this.db.run('UPDATE iolx.people SET portfolio=$1 WHERE id=$2',JSON.stringify(portfolio),id);
      for (const folder of await this.folders()) {
        const investments = folder.investments.map(item => {
          if (item.holder !== id || !item.positionKey) return item;
          const position = portfolio.positions.find(row => row.key === item.positionKey);
          if (!position && portfolio.unavailableMarkets?.includes(item.country ?? 'AR')) return item;
          return {...item,price:position ? positionUnitValue(position) : null,
            currency:position?.currency ?? item.currency,asOf:portfolio.asOf};
        });
        if (investments.some((item,index) => item !== folder.investments[index])) {
          await this.saveLocked({...folder,investments},folder);
        }
      }
    });
  }
}
