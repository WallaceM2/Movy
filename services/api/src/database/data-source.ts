import 'reflect-metadata';
import dotenv from 'dotenv';
import { DataSource, type DataSourceOptions } from 'typeorm';
import { API_ENV_FILE_PATH } from '../config/environment-file.js';
import { DATABASE_ENTITIES, DATABASE_MIGRATIONS } from './database.constants.js';
import { validateDatabaseEnvironment } from './database-environment.js';

dotenv.config({ path: API_ENV_FILE_PATH });

export function createDataSourceOptions(databaseUrl = process.env.DATABASE_URL): DataSourceOptions {
  const environment = validateDatabaseEnvironment({ ...process.env, DATABASE_URL: databaseUrl });

  return {
    type: 'postgres',
    url: environment.DATABASE_URL,
    ssl: environment.DATABASE_SSL ? { rejectUnauthorized: true } : false,
    entities: DATABASE_ENTITIES,
    migrations: DATABASE_MIGRATIONS,
    synchronize: false,
    migrationsRun: false,
    migrationsTransactionMode: 'all',
    logging: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
    extra: { max: environment.DATABASE_POOL_SIZE },
  };
}

export function createAppDataSource(databaseUrl?: string): DataSource {
  return new DataSource(createDataSourceOptions(databaseUrl));
}
