import { createAppDataSource } from '../data-source.js';
import { applyMigrationTarget } from '../../config/environment-file.js';
import {
  assertNoAutomaticSchemaChanges,
  assertPassengerTestDataSourceConfiguration,
  MigrationSafetyError,
  readOnlyMigrationStatus,
} from './migration-safety.js';

async function showMigrations(): Promise<void> {
  const target = applyMigrationTarget(process.argv.slice(2));
  if (target) {
    process.stdout.write(`Migration target verified: ${target.host}:${target.port}/${target.database} as ${target.username}.\n`);
  }

  const dataSource = createAppDataSource();
  if (target?.name === 'passenger-test') {
    assertPassengerTestDataSourceConfiguration(dataSource.options);
  } else {
    assertNoAutomaticSchemaChanges(dataSource.options);
  }
  try {
    await dataSource.initialize();
    const status = await readOnlyMigrationStatus(dataSource, target?.name === 'passenger-test');
    if (!status.historyExists) {
      process.stdout.write('Migration history table is absent; no schema changes were made.\n');
    } else if (status.pending.length > 0) {
      process.stdout.write(`Pending migrations: ${status.pending.map(({ name }) => name).join(', ')}\n`);
    } else {
      process.stdout.write('No pending migrations.\n');
    }
    if (status.unexpectedApplied.length > 0) {
      process.stdout.write(`Unexpected applied migrations: ${status.unexpectedApplied.map(({ name }) => name).join(', ')}\n`);
    }
  } finally {
    if (dataSource.isInitialized) await dataSource.destroy();
  }
}

void showMigrations().catch((error: unknown) => {
  const code = typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
    ? error.code
    : error instanceof Error ? error.name : 'UnknownError';
  const reason = error instanceof MigrationSafetyError ? ` ${error.message}` : ' Verify database configuration and availability.';
  process.stderr.write(`Migration check failed (${code}).${reason}\n`);
  process.exitCode = 1;
});
