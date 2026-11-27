import { ConfigService } from '@nestjs/config';
import { DataSource, type DataSourceOptions } from 'typeorm';
import { createDatabaseModuleOptions } from './database.module.js';
import { createAppDataSource, createDataSourceOptions } from './data-source.js';

type PostgresDataSourceOptions = Extract<DataSourceOptions, { type: 'postgres' }>;

const productionDatabaseUrl = 'postgresql://movy:synthetic-test-only@db.example:5432/movy?application_name=movy-api';

async function capturePoolOptions(options: DataSourceOptions): Promise<Record<string, unknown>> {
  let captured: Record<string, unknown> | undefined;

  class InterceptedPool {
    constructor(poolOptions: Record<string, unknown>) {
      captured = poolOptions;
    }

    on(): void {}

    connect(callback: (error: Error) => void): void {
      callback(new Error('synthetic connection intercepted by unit test'));
    }
  }

  const dataSource = new DataSource({ ...options, driver: { Pool: InterceptedPool } });
  await expect(dataSource.driver.connect()).rejects.toThrow('synthetic connection intercepted by unit test');
  if (!captured) throw new Error('TypeORM did not construct the intercepted PostgreSQL pool');
  return captured;
}

describe('PostgreSQL data source configuration', () => {
  it('rejects a conflicting TLS URL before creating a data source or connecting', () => {
    expect(() => createAppDataSource(
      'postgresql://movy_test:synthetic-secret@127.0.0.1:5432/movy_test?sslmode=no-verify',
    )).toThrow(/SSL\/TLS query parameters are not allowed/);
  });

  it('builds the same validated production TLS policy for the API and migration CLI', async () => {
    const original = new Map(['NODE_ENV', 'DATABASE_SSL', 'DATABASE_POOL_SIZE']
      .map((key) => [key, process.env[key]] as const));

    try {
      process.env.NODE_ENV = 'production';
      process.env.DATABASE_SSL = 'true';
      process.env.DATABASE_POOL_SIZE = '12';

      const cliOptions = createDataSourceOptions(productionDatabaseUrl) as PostgresDataSourceOptions;
      const apiOptions = createDatabaseModuleOptions(new ConfigService({
        NODE_ENV: 'production',
        DATABASE_URL: productionDatabaseUrl,
        DATABASE_SSL: true,
        DATABASE_POOL_SIZE: 12,
      })) as PostgresDataSourceOptions;

      expect(apiOptions.ssl).toEqual({ rejectUnauthorized: true });
      expect(cliOptions.ssl).toEqual({ rejectUnauthorized: true });
      expect(apiOptions.url).toBe(cliOptions.url);
      expect(apiOptions.extra).toEqual(cliOptions.extra);

      const [apiPool, cliPool] = await Promise.all([
        capturePoolOptions(apiOptions),
        capturePoolOptions(cliOptions),
      ]);

      expect(apiPool.ssl).toEqual({ rejectUnauthorized: true });
      expect(cliPool.ssl).toEqual({ rejectUnauthorized: true });
      expect(apiPool.connectionString).toBe(productionDatabaseUrl);
      expect(cliPool.connectionString).toBe(productionDatabaseUrl);
    } finally {
      for (const [key, value] of original) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it('rejects incomplete production TLS configuration before constructing or connecting a data source', () => {
    const originalNodeEnv = process.env.NODE_ENV;
    const originalDatabaseSsl = process.env.DATABASE_SSL;
    try {
      process.env.NODE_ENV = 'production';
      process.env.DATABASE_SSL = 'false';

      expect(() => createDataSourceOptions(productionDatabaseUrl)).toThrow(/DATABASE_SSL/);
      expect(() => createDatabaseModuleOptions(new ConfigService({
        NODE_ENV: 'production',
        DATABASE_URL: productionDatabaseUrl,
        DATABASE_SSL: false,
      }))).toThrow(/DATABASE_SSL/);
    } finally {
      if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = originalNodeEnv;
      if (originalDatabaseSsl === undefined) delete process.env.DATABASE_SSL;
      else process.env.DATABASE_SSL = originalDatabaseSsl;
    }
  });
});
