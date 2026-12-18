import { Database } from './shared/database.js';
import { migrate } from './shared/migrations.js';

const database = new Database(process.env.IOLX_MIGRATION_URL || undefined);
try {
  await migrate(database,new URL('../migrations/',import.meta.url));
  console.info('IOLX PostgreSQL schema is ready.');
} finally { await database.close(); }
