import { createHash, randomUUID } from 'node:crypto';
import type { Database } from '../../shared/database.js';
import { seal, unseal } from '../../shared/encryption.js';

const digest = (session: string) => createHash('sha256').update(session).digest('hex');

export async function readImport(db: Database, session: string) {
  const id = digest(session);
  const row = await db.get('SELECT revision,sealed FROM iolx.import_tokens WHERE digest=$1',id);
  if (!row) return;
  const revision = String(row.revision);
  const token = unseal(row.sealed,'iolx-import:'+id+':'+revision);
  if (typeof token !== 'string') throw new Error('Invalid import credential');
  return { revision,token };
}

export async function saveImport(db: Database, session: string, token: string) {
  const id = digest(session);
  const revision = randomUUID();
  await db.run(`INSERT INTO iolx.import_tokens(digest,revision,sealed) VALUES($1,$2,$3)
    ON CONFLICT(digest) DO UPDATE SET revision=excluded.revision,sealed=excluded.sealed`,
    id,revision,seal(token,'iolx-import:'+id+':'+revision));
}

export async function discardImport(db: Database, session: string, revision: string) {
  await db.run('DELETE FROM iolx.import_tokens WHERE digest=$1 AND revision=$2',digest(session),revision);
}
