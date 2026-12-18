import { readFile } from 'node:fs/promises';
import type { Database } from './database.js';

export async function migrate(database: Database, directory: URL) {
  const schema = await readFile(new URL('001_initial.sql',directory),'utf8');
  await database.transaction(async () => {
    await database.lock('schema');
    await database.exec(schema);
  });
}
