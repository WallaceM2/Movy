import 'reflect-metadata';
import { DataSource, type DataSourceOptions } from 'typeorm';
import { loadApiEnvironment } from '../config/environment-file.js';
import { DATABASE_ENTITIES, DATABASE_MIGRATIONS } from './database.constants.js';
import { createPostgresConnectionConfiguration } from './database-environment.js';

loadApiEnvironment();

export function createDataSourceOptions(databaseUrl = process.env.DATABASE_URL): DataSourceOptions {
  const postgres = createPostgresConnectionConfiguration({ ...process.env, DATABASE_URL: databaseUrl });

  return {
    type: 'postgres',
    url: postgres.url,
    ssl: postgres.ssl,
    entities: DATABASE_ENTITIES,
    migrations: DATABASE_MIGRATIONS,
    synchronize: false,
    migrationsRun: false,
    migrationsTransactionMode: 'all',
    logging: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
    extra: { max: postgres.poolSize },
  };
}

export function createAppDataSource(databaseUrl?: string): DataSource {
  return new DataSource(createDataSourceOptions(databaseUrl));
}
