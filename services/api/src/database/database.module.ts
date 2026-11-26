import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DATABASE_ENTITIES, DATABASE_MIGRATIONS } from './database.constants.js';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres' as const,
        url: config.getOrThrow<string>('DATABASE_URL'),
        ssl: config.get<boolean>('DATABASE_SSL') ? { rejectUnauthorized: true } : false,
        entities: DATABASE_ENTITIES,
        migrations: DATABASE_MIGRATIONS,
        synchronize: false,
        migrationsRun: false,
        migrationsTransactionMode: 'all' as const,
        retryAttempts: 5,
        retryDelay: 1000,
        extra: { max: config.get<number>('DATABASE_POOL_SIZE') ?? 10 },
      }),
    }),
  ],
  exports: [TypeOrmModule],
})
export class DatabaseModule {}
