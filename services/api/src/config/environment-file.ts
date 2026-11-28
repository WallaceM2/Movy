import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const environmentLoader = require('../../scripts/environment.cjs') as {
  API_ENV_FILE_PATH: string;
  loadApiEnvironment: () => Record<string, string>;
  validatePostgresTestTarget: (value: string | undefined) => PostgresTestTarget;
  applyMigrationTarget: (
    args: string[],
    environment?: Record<string, string | undefined>,
  ) => MigrationTarget | undefined;
};

export interface MigrationTarget {
  name: 'passenger-test';
  host: '127.0.0.1';
  port: 55432;
  username: 'movy_test';
  database: 'movy_test';
}

export interface PostgresTestTarget {
  connectionString: string;
  host: '127.0.0.1';
  port: 55432;
  username: 'movy_test';
  database: 'movy_test';
}

export const API_ENV_FILE_PATH = environmentLoader.API_ENV_FILE_PATH;
export const loadApiEnvironment = environmentLoader.loadApiEnvironment;
export const validatePostgresTestTarget = environmentLoader.validatePostgresTestTarget;
export const applyMigrationTarget = environmentLoader.applyMigrationTarget;
