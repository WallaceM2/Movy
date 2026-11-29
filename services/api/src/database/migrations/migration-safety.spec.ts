import type { MigrationInterface } from 'typeorm';
import {
  EXPECTED_BASE_MIGRATIONS,
  EXPECTED_DRIVER_VEHICLES_MIGRATIONS,
  EXPECTED_MOVY_DRIVER_VEHICLES_MIGRATIONS,
  EXPECTED_MOVY_MIGRATIONS,
  MigrationSafetyError,
  assertNoAutomaticSchemaChanges,
  assertExpectedMigrationRegistry,
  assertMigrationExecutorHasNoImplicitMetadataDdl,
  assertPassengerMigrationPreconditions,
  assertPassengerTestDataSourceConfiguration,
  assertPassengerTestMigrationHistory,
  assertPassengerTestSchema,
  assertPassengerTestTargetConfiguration,
  describeMigrations,
  requireMigrationLockTimeout,
} from './migration-safety.js';

describe('migration safety rules', () => {
  const registered = EXPECTED_MOVY_MIGRATIONS.map(({ name }) => ({ name }) as unknown as MigrationInterface);
  const records = describeMigrations(registered);
  const baseRegistered = EXPECTED_BASE_MIGRATIONS.map(({ name }) => ({ name }) as unknown as MigrationInterface);
  const baseRecords = describeMigrations(baseRegistered);
  const vehiclesRegistered = EXPECTED_DRIVER_VEHICLES_MIGRATIONS.map(({ name }) => ({ name }) as unknown as MigrationInterface);
  const vehiclesRecords = describeMigrations(vehiclesRegistered);
  const passengerVehiclesRegistered = EXPECTED_MOVY_DRIVER_VEHICLES_MIGRATIONS.map(({ name }) => ({ name }) as unknown as MigrationInterface);
  const passengerVehiclesRecords = describeMigrations(passengerVehiclesRegistered);
  const testSchema = {
    migrationsTableExists: true,
    userProfilesTableExists: true,
    userProfilesUpdatedAtExists: true,
  };

  it('accepts only the reviewed, ordered migration registry', () => {
    expect(() => assertExpectedMigrationRegistry(records)).not.toThrow();
    expect(() => assertExpectedMigrationRegistry(baseRecords)).not.toThrow();
    expect(() => assertExpectedMigrationRegistry(vehiclesRecords)).not.toThrow();
    expect(() => assertExpectedMigrationRegistry(passengerVehiclesRecords)).not.toThrow();
    expect(() => assertExpectedMigrationRegistry([...baseRecords, records[2]!])).not.toThrow();
    expect(() => assertExpectedMigrationRegistry([...records, records[2]!])).toThrow(MigrationSafetyError);
    expect(() => assertExpectedMigrationRegistry([...records].reverse())).toThrow(MigrationSafetyError);
    expect(() => assertExpectedMigrationRegistry([...vehiclesRecords, records[2]!])).toThrow(MigrationSafetyError);
  });

  it('requires the complete migration history before integration suites can run', () => {
    expect(() => assertPassengerTestMigrationHistory(records, records)).not.toThrow();
    expect(() => assertPassengerTestMigrationHistory(baseRecords, baseRecords)).not.toThrow();
    expect(() => assertPassengerTestMigrationHistory(vehiclesRecords, vehiclesRecords)).not.toThrow();
    expect(() => assertPassengerTestMigrationHistory(passengerVehiclesRecords, passengerVehiclesRecords)).not.toThrow();
    expect(() => assertPassengerTestMigrationHistory(records, records.slice(0, 2))).toThrow(MigrationSafetyError);
    expect(() => assertPassengerTestMigrationHistory(records, [...records, {
      name: 'UnreviewedMigration1795824000000',
      timestamp: '1795824000000',
    }])).toThrow(MigrationSafetyError);
    expect(() => assertPassengerTestMigrationHistory(records, [...records].reverse())).toThrow(MigrationSafetyError);
  });

  it('accepts the Passenger migration only after the prior history and before its schema change', () => {
    const passengerPendingSchema = { ...testSchema, userProfilesUpdatedAtExists: false };
    expect(() => assertPassengerMigrationPreconditions(records, records.slice(0, 2), passengerPendingSchema)).not.toThrow();
    expect(() => assertPassengerMigrationPreconditions(records, records.slice(0, 1), passengerPendingSchema)).toThrow(MigrationSafetyError);
    expect(() => assertPassengerMigrationPreconditions(records, records, passengerPendingSchema)).toThrow(MigrationSafetyError);
    expect(() => assertPassengerMigrationPreconditions(records, records.slice(0, 2), testSchema)).toThrow(MigrationSafetyError);
    expect(() => assertPassengerMigrationPreconditions(records, records.slice(0, 2), {
      ...passengerPendingSchema,
      userProfilesTableExists: false,
    })).toThrow(MigrationSafetyError);
    expect(() => assertPassengerMigrationPreconditions(records, records.slice(0, 2), {
      ...passengerPendingSchema,
      migrationsTableExists: false,
    })).toThrow(MigrationSafetyError);
  });

  it('keeps the Passenger-only migration target scoped when a later vehicle migration is registered', () => {
    expect(() => assertPassengerMigrationPreconditions(passengerVehiclesRecords, baseRecords, {
      ...testSchema,
      userProfilesUpdatedAtExists: false,
    })).not.toThrow();
    expect(() => assertPassengerMigrationPreconditions(vehiclesRecords, baseRecords, {
      ...testSchema,
      userProfilesUpdatedAtExists: false,
    })).toThrow(MigrationSafetyError);
  });

  it('requires the schema used by Passenger integration suites to be complete', () => {
    expect(() => assertPassengerTestSchema(testSchema, true)).not.toThrow();
    expect(() => assertPassengerTestSchema({ ...testSchema, migrationsTableExists: false }, true)).toThrow(MigrationSafetyError);
    expect(() => assertPassengerTestSchema({ ...testSchema, userProfilesTableExists: false }, true)).toThrow(MigrationSafetyError);
    expect(() => assertPassengerTestSchema({ ...testSchema, userProfilesUpdatedAtExists: false }, true)).toThrow(MigrationSafetyError);
    expect(() => assertPassengerTestSchema({ ...testSchema, userProfilesUpdatedAtExists: false }, false)).not.toThrow();
    expect(() => assertPassengerTestSchema(testSchema, false)).toThrow(MigrationSafetyError);
  });

  it('accepts only the explicit test target and exact DataSource URL', () => {
    const url = 'postgresql://movy_test:synthetic-test-password@127.0.0.1:55432/movy_test';
    const options = { type: 'postgres', url, migrationsRun: false, synchronize: false, ssl: false, extra: { max: 5 } };
    expect(() => assertPassengerTestTargetConfiguration(url, { MOVY_TEST_DATABASE_URL: url })).not.toThrow();
    expect(() => assertPassengerTestDataSourceConfiguration(options, { MOVY_TEST_DATABASE_URL: url })).not.toThrow();
    expect(() => assertPassengerTestDataSourceConfiguration({
      ...options, migrationsRun: true,
    }, { MOVY_TEST_DATABASE_URL: url })).toThrow(MigrationSafetyError);
    expect(() => assertPassengerTestDataSourceConfiguration({
      ...options, synchronize: true,
    }, { MOVY_TEST_DATABASE_URL: url })).toThrow(MigrationSafetyError);
    expect(() => assertPassengerTestDataSourceConfiguration({ ...options, host: '192.0.2.4' }, {
      MOVY_TEST_DATABASE_URL: url,
    })).toThrow(MigrationSafetyError);
    expect(() => assertPassengerTestDataSourceConfiguration({ ...options, extra: { max: 5, database: 'movy_dev' } }, {
      MOVY_TEST_DATABASE_URL: url,
    })).toThrow(MigrationSafetyError);
    expect(() => assertPassengerTestDataSourceConfiguration({ ...options, migrationsTableName: 'custom_migrations' }, {
      MOVY_TEST_DATABASE_URL: url,
    })).toThrow(MigrationSafetyError);
    expect(() => assertNoAutomaticSchemaChanges({ migrationsRun: false, synchronize: false })).not.toThrow();
    expect(() => assertNoAutomaticSchemaChanges({ migrationsRun: true, synchronize: false })).toThrow(MigrationSafetyError);
    expect(() => assertPassengerTestTargetConfiguration(undefined, { MOVY_TEST_DATABASE_URL: url })).toThrow();
    expect(() => assertPassengerTestTargetConfiguration(url, { MOVY_TEST_DATABASE_URL: undefined })).toThrow();
    expect(() => assertPassengerTestTargetConfiguration(url, {
      MOVY_TEST_DATABASE_URL: 'postgresql://movy_test:synthetic-test-password@127.0.0.1:55432/movy_dev',
    })).toThrow();
  });

  it('requires an explicit lock timeout setting without choosing a default', () => {
    expect(requireMigrationLockTimeout('250ms')).toBe('250ms');
    expect(() => requireMigrationLockTimeout(undefined)).toThrow(MigrationSafetyError);
    expect(() => requireMigrationLockTimeout('   ')).toThrow(MigrationSafetyError);
  });

  it('blocks TypeORM metadata DDL outside the reviewed Passenger migration', () => {
    expect(() => assertMigrationExecutorHasNoImplicitMetadataDdl([
      { tableType: 'regular', columns: [{ generatedType: undefined }] },
    ])).not.toThrow();
    expect(() => assertMigrationExecutorHasNoImplicitMetadataDdl([
      { tableType: 'regular', columns: [{ generatedType: 'STORED' }] },
    ])).toThrow(MigrationSafetyError);
    expect(() => assertMigrationExecutorHasNoImplicitMetadataDdl([
      { tableType: 'view', synchronize: true, columns: [] },
    ])).toThrow(MigrationSafetyError);
  });
});
