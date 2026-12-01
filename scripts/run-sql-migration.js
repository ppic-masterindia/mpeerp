import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { closeDatabase, initializeDatabase, query } from '../server/database.js';

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL must be configured before running database migrations.');
  }

  const schema = await initializeDatabase();
  if (!schema.connected || schema.missingTables.length > 0) {
    throw new Error('Database schema initialization did not complete successfully.');
  }

  const migrationPath = path.join(process.cwd(), 'database', 'migration.sql');
  const migration = await fs.readFile(migrationPath, 'utf8');
  await query(migration);
  console.info(JSON.stringify({
    level: 'info',
    event: 'database.migration.completed',
    migration: path.basename(migrationPath),
  }));
}

main()
  .catch((error) => {
    console.error(JSON.stringify({
      level: 'error',
      event: 'database.migration.failed',
      message: error instanceof Error ? error.message : String(error),
    }));
    process.exitCode = 1;
  })
  .finally(closeDatabase);
