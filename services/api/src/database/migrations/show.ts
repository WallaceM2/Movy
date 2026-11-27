import { createAppDataSource } from '../data-source.js';
import { applyMigrationTarget } from '../../config/environment-file.js';

async function showMigrations(): Promise<void> {
  const target = applyMigrationTarget(process.argv.slice(2));
  if (target) {
    process.stdout.write(`Migration target verified: ${target.host}:${target.port}/${target.database} as ${target.username}.\n`);
  }

  const dataSource = createAppDataSource();
  try {
    await dataSource.initialize();
    const pending = await dataSource.showMigrations();
    process.stdout.write(pending ? 'Pending migrations exist.\n' : 'No pending migrations.\n');
  } finally {
    if (dataSource.isInitialized) await dataSource.destroy();
  }
}

void showMigrations().catch((error: unknown) => {
  const code = typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
    ? error.code
    : error instanceof Error ? error.name : 'UnknownError';
  process.stderr.write(`Migration check failed (${code}); verify database configuration and availability.\n`);
  process.exitCode = 1;
});
