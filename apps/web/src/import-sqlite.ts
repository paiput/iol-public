import { isAbsolute } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { Store } from './modules/folders/index.js';
import { Database } from './shared/database.js';

class ImportError extends Error {}

const identifier = z.string().min(1);
const profile = z.object({
  id:identifier, name:z.string(), email:z.string(), salt:z.string(), hash:z.string(), portfolio:z.string().nullable(),
});
const passkey = z.object({
  id:identifier, owner:identifier, public_key:z.instanceof(Uint8Array), counter:z.number().int().nonnegative(),
});
const folder = z.object({
  id:identifier, owner:identifier, members:z.array(z.object({id:identifier})).min(1), investments:z.array(z.object({id:identifier})),
});

async function requireEmptyDestination(db: Database) {
  const tables = [
    'iolx.people','iolx.passkeys','iolx.folders','iolx.folder_valuations','iolx.credentials',
    'iolx.passkey_challenges','iolx.mcp_grants','iolx.oauth_sessions','iolx.import_tokens',
    'iolx.conversations','iolx.chat_limits',
  ];
  // Keep the empty check valid even if another process starts accepting requests.
  await db.exec('LOCK TABLE '+tables.join(', ')+' IN SHARE ROW EXCLUSIVE MODE NOWAIT');
  const existing = await db.get(tables.map(table => 'SELECT 1 FROM '+table).join(' UNION ALL ')+' LIMIT 1');
  if (existing) throw new ImportError('El destino de IOLX debe estar vacío. La importación no reemplaza datos.');
}

function hasTable(source: DatabaseSync, name: string) {
  return Boolean(source.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(name));
}

async function copyProfiles(source: DatabaseSync, db: Database) {
  const accessible = new Set<string>();
  let count = 0;
  for (const row of source.prepare('SELECT id,name,email,salt,hash,portfolio FROM people').iterate()) {
    const {id,name,email,salt,hash,portfolio} = profile.parse(row);
    await db.run('INSERT INTO iolx.people(id,name,email,salt,hash,portfolio) VALUES($1,$2,$3,$4,$5,$6)',
      id,name,email,salt,hash,portfolio);
    if (salt && /^[0-9a-f]{128}$/i.test(hash) && email.includes('@')) accessible.add(id);
    count++;
  }
  if (hasTable(source,'passkeys')) {
    for (const row of source.prepare('SELECT id,owner,public_key,counter FROM passkeys').iterate()) {
      const {id,owner,public_key,counter} = passkey.parse(row);
      if (!public_key.length) throw new ImportError('La copia contiene una llave de acceso incompleta.');
      await db.run('INSERT INTO iolx.passkeys(id,owner,public_key,counter) VALUES($1,$2,$3,$4)',
        id,owner,Buffer.from(public_key),counter);
      accessible.add(owner);
    }
  }
  return {accessible,hasUnlinkedProfiles:accessible.size < count};
}

async function copyFolders(source: DatabaseSync, db: Database, accessible: Set<string>) {
  // Preserve the original creation order, including folders without investments.
  for (const row of source.prepare('SELECT id,data FROM folders ORDER BY rowid').iterate()) {
    const data = z.string().parse(row.data);
    const {id,owner,members} = folder.parse(JSON.parse(data));
    if (id !== row.id || !members.some(member => member.id === owner)) {
      throw new ImportError('La copia contiene una carpeta inconsistente. Revisá el origen antes de volver a intentar.');
    }
    if (members.some(member => !accessible.has(member.id))) {
      throw new ImportError('Hay integrantes de carpetas sin acceso recuperable. Antes de crear otra copia, pediles que vinculen un correo y contraseña o un dispositivo en Mi cuenta.');
    }
    await db.run('INSERT INTO iolx.folders(id,data) VALUES($1,$2)',id,data);
  }
}

async function copyHistory(source: DatabaseSync, db: Database) {
  if (!hasTable(source,'folder_valuations')) return;
  const rows = source.prepare(`SELECT CAST(id AS TEXT) AS sample_id,folder_id,investment_id,recorded_at,value
    FROM folder_valuations ORDER BY id`);
  const batch = [];
  let nextId = 1n;
  const insert = `INSERT INTO iolx.folder_valuations(id,folder_id,investment_id,recorded_at,value)
    OVERRIDING SYSTEM VALUE SELECT sample_id,folder_id,investment_id,recorded_at,value
    FROM jsonb_to_recordset($1::jsonb) AS samples(sample_id bigint,folder_id text,investment_id text,recorded_at text,value text)`;
  for (const row of rows.iterate()) {
    nextId = BigInt(String(row.sample_id)) + 1n;
    batch.push(row);
    if (batch.length === 500) {
      await db.run(insert,JSON.stringify(batch));
      batch.length = 0;
    }
  }
  if (batch.length) await db.run(insert,JSON.stringify(batch));
  // RESTART is transactional, so a failed backfill rolls back the identity too.
  if (nextId > 1n) await db.exec('ALTER TABLE iolx.folder_valuations ALTER COLUMN id RESTART WITH '+nextId);
}

export async function importSqlite(db: Database, path: string) {
  if (!isAbsolute(path)) throw new ImportError('Indicá una ruta absoluta a una copia de SQLite.');
  const source = new DatabaseSync(path,{readOnly:true});
  try {
    source.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN');
    return await db.transaction(async () => {
      await db.lock('schema');
      await db.lock('folders');
      await requireEmptyDestination(db);
      const {accessible,hasUnlinkedProfiles} = await copyProfiles(source,db);
      await copyFolders(source,db,accessible);
      await copyHistory(source,db);
      await new Store(db).backfillValuations();
      return {hasUnlinkedProfiles};
    });
  } finally {
    source.close();
  }
}

async function main() {
  const path = process.argv[2];
  if (process.argv.length !== 3 || !path || !isAbsolute(path)) {
    throw new ImportError('Uso: node dist/import-sqlite.js <ruta-absoluta-a-copia-sqlite>');
  }
  console.warn('Las llaves de acceso requieren el mismo dominio de registro. Si cambia, vinculá un correo y contraseña antes de crear la copia.');
  const db = new Database(process.env.IOLX_MIGRATION_URL || undefined);
  try {
    const {hasUnlinkedProfiles} = await importSqlite(db,path);
    if (hasUnlinkedProfiles) console.warn('Hay perfiles sin carpetas que no tienen un método de ingreso vinculado.');
    console.info('Importación completa. Volvé a ingresar y autorizá de nuevo la conexión con IOL.');
  } finally {
    await db.close();
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof ImportError ? error.message : 'No se pudo completar la importación. Revisá la copia, la conexión y las migraciones del destino.');
    process.exitCode = 1;
  }
}
