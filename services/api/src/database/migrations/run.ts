import { createAppDataSource } from '../data-source.js';
import { applyMigrationTarget } from '../../config/environment-file.js';
import {
  assertPassengerTestDataSourceConfiguration,
  MigrationSafetyError,
  requireMigrationLockTimeout,
  runPassengerTestMigration,
} from './migration-safety.js';

async function runMigrations(): Promise<void> {
  const target = applyMigrationTarget(process.argv.slice(2));
  if (target?.name === 'passenger-test') {
    requireMigrationLockTimeout(process.env.MOVY_MIGRATION_LOCK_TIMEOUT);
  }
  if (target) {
    process.stdout.write(`Migration target verified: ${target.host}:${target.port}/${target.database} as ${target.username}.\n`);
  }

  const dataSource = createAppDataSource();
  if (target?.name === 'passenger-test') {
    assertPassengerTestDataSourceConfiguration(dataSource.options);
  }
  try {
    await dataSource.initialize();
    if (target?.name === 'passenger-test') {
      await runPassengerTestMigration(dataSource);
      process.stdout.write('Applied the reviewed Passenger migration target.\n');
      return;
    }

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
  const reason = error instanceof MigrationSafetyError ? ` ${error.message}` : ' Verify database configuration and availability.';
  process.stderr.write(`Migration failed (${code}).${reason}\n`);
  process.exitCode = 1;
});
