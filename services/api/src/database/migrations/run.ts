import { createAppDataSource } from '../data-source.js';

async function runMigrations(): Promise<void> {
  const dataSource = createAppDataSource();
  try {
    await dataSource.initialize();
    const migrations = await dataSource.runMigrations({ transaction: 'all' });
    process.stdout.write(`Applied ${migrations.length} migration(s).\n`);
  } finally {
    if (dataSource.isInitialized) await dataSource.destroy();
  }
}

void runMigrations().catch((error: unknown) => {
  const code = typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
    ? error.code
    : error instanceof Error ? error.name : 'UnknownError';
  process.stderr.write(`Migration failed (${code}); verify database configuration and availability.\n`);
  process.exitCode = 1;
});
