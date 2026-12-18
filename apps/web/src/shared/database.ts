import { AsyncLocalStorage } from 'node:async_hooks';
import { Pool, type PoolClient } from 'pg';

type Row = Record<string, unknown>;
type Parameter = string | number | boolean | Uint8Array | null;

export function databaseUrl() {
  const address = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!address) throw new Error('Set DATABASE_URL to the private PostgreSQL connection URL.');
  return address;
}

export class Database {
  private readonly pool: Pool;
  private readonly transactionClient = new AsyncLocalStorage<PoolClient>();

  constructor(address = databaseUrl()) {
    const url = new URL(address);
    if (!['postgres:','postgresql:'].includes(url.protocol)) throw new Error('Expected a PostgreSQL URL');
    const local = ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
    // pg gives URL parameters priority over the SSL object. Never allow a remote downgrade.
    for (const key of ['sslmode','ssl','sslcert','sslkey','sslrootcert','uselibpqcompat']) url.searchParams.delete(key);
    const ca = process.env.IOLX_DATABASE_CA?.replaceAll('\\n','\n');
    this.pool = new Pool({
      connectionString: url.toString(), ssl: local ? false : { rejectUnauthorized: true, ca },
      max: 3, idleTimeoutMillis: 10000, connectionTimeoutMillis: 10000, allowExitOnIdle: true,
    });
    this.pool.on('error', () => console.error('Idle PostgreSQL connection closed unexpectedly'));
  }

  private get client() { return this.transactionClient.getStore() ?? this.pool; }

  async all(sql: string, ...params: Parameter[]): Promise<Row[]> {
    return (await this.client.query<Row>(sql,params)).rows;
  }

  async get(sql: string, ...params: Parameter[]): Promise<Row | undefined> {
    return (await this.all(sql,...params))[0];
  }

  async run(sql: string, ...params: Parameter[]): Promise<number> {
    return (await this.client.query(sql,params)).rowCount ?? 0;
  }

  async exec(sql: string): Promise<void> { await this.client.query(sql); }

  async transaction<T>(action: () => Promise<T>): Promise<T> {
    if (this.transactionClient.getStore()) return action();
    const client = await this.pool.connect();
    let discard = false;
    try {
      await client.query('BEGIN');
      const result = await this.transactionClient.run(client,action);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch { discard = true; }
      throw error;
    } finally { client.release(discard); }
  }

  async lock(key: string) {
    if (!this.transactionClient.getStore()) throw new Error('Locks require a transaction');
    await this.run('SELECT pg_advisory_xact_lock(hashtextextended($1,0))','iolx:'+key);
  }

  close() { return this.pool.end(); }
}
