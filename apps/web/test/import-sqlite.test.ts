import assert from 'node:assert/strict';
import { randomUUID, scryptSync } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { importSqlite } from '../src/import-sqlite.js';
import { makeFolder, type Investment } from '../src/modules/folders/model.js';
import { Store } from '../src/modules/folders/store.js';
import { testDatabase } from './database.js';

test('imports a recoverable SQLite snapshot once and preserves folder access and valuation order', async context => {
  const db = await testDatabase(context);
  const path = join(tmpdir(),'iolx-import-'+randomUUID()+'.sqlite');
  const source = new DatabaseSync(path);
  context.after(async () => {
    source.close();
    await unlink(path);
  });
  const owner = {id:'a',name:'A'};
  const guest = {id:'b',name:'B'};
  const folder = makeFolder(owner,'Mudanza','ARS','');
  folder.members.push(guest);
  folder.memberInvites = {b:randomUUID()};
  const recordedAt = '2025-08-15T12:34:56.789Z';
  const lot: Investment = {id:'lot',kind:'own',holder:'a',symbol:'TEST',quantity:'2',currency:'ARS',
    price:'3',asOf:recordedAt,contributions:{a:'1'}};
  folder.investments.push(lot);
  const legacy = makeFolder(owner,'Viaje','ARS','');
  legacy.invitation = null;
  legacy.investments.push({...lot,id:'legacy'});
  source.exec(`CREATE TABLE people (id TEXT, name TEXT, email TEXT, salt TEXT, hash TEXT, portfolio TEXT);
    CREATE TABLE passkeys (id TEXT, owner TEXT, public_key BLOB, counter INTEGER);
    CREATE TABLE folders (id TEXT, data TEXT);
    CREATE TABLE folder_valuations (id INTEGER PRIMARY KEY, folder_id TEXT, investment_id TEXT, recorded_at TEXT, value TEXT);
    CREATE TABLE credentials (digest TEXT);
    INSERT INTO credentials VALUES ('discard');
    CREATE TABLE conversations (messages TEXT);
    INSERT INTO conversations VALUES ('discard');`);
  const salt = '00'.repeat(16);
  const hash = scryptSync('test-password',salt,64).toString('hex');
  source.prepare("INSERT INTO people VALUES('a','A','a@example.test',?,?,NULL)").run(salt,hash);
  source.exec("INSERT INTO people VALUES('b','B','profile:b','','',NULL)");
  for (const item of [folder,legacy]) source.prepare('INSERT INTO folders VALUES(?,?)').run(item.id,JSON.stringify(item));
  source.prepare("INSERT INTO folder_valuations VALUES(41,?,'lot',?,NULL),(45,?,'lot',?,'6.00')")
    .run(folder.id,recordedAt,folder.id,recordedAt);

  await assert.rejects(importSqlite(db,path),/sin acceso recuperable/);
  assert.equal(await db.get('SELECT 1 FROM iolx.people'),undefined);
  const publicKey = Buffer.from([0,128,255]);
  source.prepare("INSERT INTO passkeys VALUES('device','b',?,7)").run(publicKey);
  await importSqlite(db,path);
  const store = new Store(db);
  assert.deepEqual(await store.authenticate('a@example.test','test-password'),owner);
  assert.deepEqual(await db.get("SELECT public_key,counter::int FROM iolx.passkeys WHERE owner='b'"),
    {public_key:publicKey,counter:7});
  assert.deepEqual(await store.folders(),[legacy,folder]);
  assert.deepEqual(await store.valuationHistory(folder.id),[
    {investmentId:'lot',recordedAt,value:null},{investmentId:'lot',recordedAt,value:'6.00'},
  ]);
  assert.deepEqual((await db.all('SELECT id::int FROM iolx.folder_valuations ORDER BY id')).map(row => row.id),[41,45,46]);
  assert.equal(await db.get('SELECT 1 FROM iolx.credentials UNION ALL SELECT 1 FROM iolx.conversations'),undefined);
  await assert.rejects(importSqlite(db,path),/debe estar vacío/);
});
