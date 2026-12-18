import { randomBytes, randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';
import { Database } from '../src/shared/database.js';
import { migrate } from '../src/shared/migrations.js';

process.env.IOLX_ENCRYPTION_KEY = randomBytes(32).toString('hex');

export async function testDatabase(context: TestContext) {
  const address = process.env.IOLX_TEST_DATABASE_URL;
  if (!address) throw new Error('Set IOLX_TEST_DATABASE_URL to a local PostgreSQL instance with CREATEDB.');
  const url = new URL(address);
  if (!['localhost','127.0.0.1','[::1]'].includes(url.hostname)) throw new Error('Only local test clusters are supported');
  const admin = new Database(address);
  const name = 'iolx_test_'+randomUUID().replaceAll('-','');
  await admin.exec('CREATE DATABASE '+name);
  url.pathname = '/'+name;
  const database = new Database(url.href);
  context.after(async () => {
    await database.close();
    try { await admin.exec('DROP DATABASE '+name); } finally { await admin.close(); }
  });
  await migrate(database,new URL('../../migrations/',import.meta.url));
  return database;
}
