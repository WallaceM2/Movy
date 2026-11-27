import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule, type TypeOrmModuleOptions } from '@nestjs/typeorm';
import { DATABASE_ENTITIES, DATABASE_MIGRATIONS } from './database.constants.js';
import { createPostgresConnectionConfiguration } from './database-environment.js';

export function createDatabaseModuleOptions(config: ConfigService): TypeOrmModuleOptions {
  const postgres = createPostgresConnectionConfiguration({
    NODE_ENV: config.getOrThrow<string>('NODE_ENV'),
    DATABASE_URL: config.getOrThrow<string>('DATABASE_URL'),
    DATABASE_SSL: config.get<boolean>('DATABASE_SSL'),
    DATABASE_POOL_SIZE: config.get<number>('DATABASE_POOL_SIZE'),
  });

  return {
    type: 'postgres',
    url: postgres.url,
    ssl: postgres.ssl,
    entities: DATABASE_ENTITIES,
    migrations: DATABASE_MIGRATIONS,
    synchronize: false,
    migrationsRun: false,
    migrationsTransactionMode: 'all',
    retryAttempts: 5,
    retryDelay: 1000,
    extra: { max: postgres.poolSize },
  };
}

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: createDatabaseModuleOptions,
    }),
  ],
  exports: [TypeOrmModule],
})
export class DatabaseModule {}
