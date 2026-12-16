import { DataSource } from 'typeorm';
import {
  Cycle01SyntheticMigrationError,
  runCycle01SyntheticMigrations,
} from './cycle01-synthetic-migration-runner.js';

async function main(): Promise<void> {
  const names = await runCycle01SyntheticMigrations(process.env, {
    createDataSource: (validatedOptions) => new DataSource(validatedOptions),
  });
  if (names.length === 0) {
    throw new Cycle01SyntheticMigrationError('Cycle 01 synthetic migration runner applied no migrations.');
  }
  process.stdout.write('Applied the exact five Cycle 01 migrations in reviewed order.\n');
  process.stdout.write('No clone marker was created by this runner.\n');
}

void main().catch((error: unknown) => {
  const message = error instanceof Cycle01SyntheticMigrationError
    ? error.message
    : 'Cycle 01 synthetic migration failed; no error details were emitted.';
  process.stderr.write(message + '\n');
  process.exitCode = 1;
});
