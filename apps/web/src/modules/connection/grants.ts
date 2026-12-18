import { randomUUID } from 'node:crypto';
import type { Database } from '../../shared/database.js';
import { seal, unseal } from '../../shared/encryption.js';
import { ConnectionError, grantSchema, type Grant } from './provider.js';

type Stored = { grant: Grant; generation: string; revision: string };

function aad(owner: string, generation: string, revision: string) {
  return JSON.stringify(['iolx-mcp-v1',owner,generation,revision]);
}

export function createGrantStore(db: Database, renew: (grant: Grant) => Promise<Grant>) {
  async function load(owner: string, forUpdate = false): Promise<Stored | undefined> {
    const row = await db.get('SELECT generation,revision,sealed FROM iolx.mcp_grants WHERE owner=$1' +
      (forUpdate ? ' FOR UPDATE' : ''),owner);
    if (!row) return;
    const generation = String(row.generation), revision = String(row.revision);
    const grant = grantSchema.parse(unseal(row.sealed,aad(owner,generation,revision)));
    return { generation,revision,grant };
  }

  async function save(owner: string, grant: Grant) {
    const generation = randomUUID(), revision = randomUUID();
    const inserted = await db.run(`INSERT INTO iolx.mcp_grants(owner,generation,revision,sealed)
      VALUES($1,$2,$3,$4) ON CONFLICT(owner) DO NOTHING`,
      owner,generation,revision,seal(grant,aad(owner,generation,revision)));
    if (!inserted) throw new ConnectionError('expired');
  }
  async function remove(owner: string) {
    await db.run('DELETE FROM iolx.mcp_grants WHERE owner=$1',owner);
  }
  async function has(owner: string) {
    return Boolean(await db.get('SELECT 1 FROM iolx.mcp_grants WHERE owner=$1',owner));
  }
  async function discard(owner: string, version: Stored) {
    await db.run('DELETE FROM iolx.mcp_grants WHERE owner=$1 AND revision=$2',owner,version.revision);
  }

  async function refresh(owner: string, previous: Stored): Promise<Stored> {
    // Refresh tokens can be single-use. Serialize rotation across server instances.
    const result = await db.transaction(async () => {
      const current = await load(owner,true);
      if (!current || current.generation !== previous.generation) return;
      if (current.revision !== previous.revision) return current;
      try {
        const grant = await renew(current.grant);
        const generation = current.generation, revision = randomUUID();
        await db.run('UPDATE iolx.mcp_grants SET revision=$1, sealed=$2 WHERE owner=$3',
          revision,seal(grant,aad(owner,generation,revision)),owner);
        return { generation,revision,grant };
      } catch (error) {
        if (!(error instanceof ConnectionError && error.reason === 'expired')) throw error;
        await discard(owner,current);
      }
    });
    // An expired grant must stay deleted even when the caller receives an error.
    if (!result) throw new ConnectionError('expired');
    return result;
  }

  async function withToken<T>(owner: string, read: (token: string) => Promise<T>): Promise<T> {
    let stored = await load(owner);
    if (!stored) throw new ConnectionError('expired');
    const expired = stored.grant.expiresAt <= Date.now();
    if (expired) stored = await refresh(owner,stored);
    let value: T;
    try { value = await read(stored.grant.accessToken); }
    catch (error) {
      if (!(error instanceof ConnectionError && error.reason === 'expired')) throw error;
      if (expired) { await discard(owner,stored); throw error; }
      stored = await refresh(owner,stored);
      try { value = await read(stored.grant.accessToken); }
      catch (retryError) {
        if (retryError instanceof ConnectionError && retryError.reason === 'expired') await discard(owner,stored);
        throw retryError;
      }
    }
    const current = await db.get('SELECT generation FROM iolx.mcp_grants WHERE owner=$1',owner);
    if (current?.generation !== stored.generation) throw new ConnectionError('expired');
    return value;
  }
  return { save, remove, has, withToken };
}
