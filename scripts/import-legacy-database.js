import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { closeDatabase, initializeDatabase } from '../server/database.js';
import { importLegacyDatabase } from '../server/erpRepository.js';

const sourcePath = process.env.LEGACY_ERP_DATA_FILE ||
  path.join(process.cwd(), '.erp-data', 'erp-state.json');

async function main() {
  if (!process.argv.includes('--confirm')) {
    throw new Error('Pass --confirm to import the legacy ERP snapshot into the configured database.');
  }
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL must be configured before importing legacy ERP data.');
  }

  await initializeDatabase();
  const contents = await fs.readFile(sourcePath, 'utf8');
  const legacyState = JSON.parse(contents);
  const result = await importLegacyDatabase(legacyState);
  console.info(JSON.stringify({
    level: 'info',
    event: 'legacy_import.completed',
    usersImported: result.usersImported,
    revision: result.revision,
  }));
}

main()
  .catch((error) => {
    console.error(JSON.stringify({
      level: 'error',
      event: 'legacy_import.failed',
      message: error instanceof Error ? error.message : String(error),
    }));
    process.exitCode = 1;
  })
  .finally(closeDatabase);
