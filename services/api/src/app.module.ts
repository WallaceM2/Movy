import { MiddlewareConsumer, Module, NestModule, RequestMethod } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { BullModule } from '@nestjs/bullmq';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { LoggerModule } from 'nestjs-pino';
import { API_ENV_FILE_PATH } from './config/environment-file.js';
import { AuthModule } from './auth/auth.module.js';
import { AuditModule } from './audit/audit.module.js';
import { validateEnvironment } from './config/environment.js';
import { DatabaseModule } from './database/database.module.js';
import { DriversModule } from './drivers/drivers.module.js';
import { HealthModule } from './health/health.module.js';
import { LedgerModule } from './ledger/ledger.module.js';
import { RequestContextMiddleware } from './core/request-context.js';
import { RedisModule } from './core/redis.module.js';
import { HttpExceptionFilter } from './core/http-exception.filter.js';
import { QueuesModule } from './queues/queues.module.js';

// Integration tests exercise queue behavior through isolated queue names and
// must not start the production relay/worker against shared test data.
const backgroundModules = process.env.NODE_ENV === 'test' ? [] : [QueuesModule];

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      envFilePath: API_ENV_FILE_PATH,
      validate: (environment) => validateEnvironment(environment),
    }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        pinoHttp: {
          level: config.get<string>('LOG_LEVEL') ?? 'info',
          redact: {
            paths: [
              'req.headers.authorization',
              'req.headers.cookie',
              'req.headers.x-api-key',
              'req.url',
              'req.query',
              'req.body.password',
              'req.body.refreshToken',
              'res.headers.set-cookie',
            ],
            censor: '[REDACTED]',
          },
          genReqId: (request, response) => {
            const requestContext = request as typeof request & { requestId?: string };
            const supplied = request.headers['x-request-id'];
            const validSupplied = typeof supplied === 'string'
              && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(supplied)
              ? supplied
              : undefined;
            const requestId = requestContext.requestId ?? validSupplied ?? randomUUID();
            requestContext.requestId = requestId;
            response.setHeader('x-request-id', requestId);
            return requestId;
          },
          autoLogging: { ignore: (request) => request.url?.endsWith('/health/live') ?? false },
        },
      }),
    }),
    DatabaseModule,
    RedisModule,
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        connection: {
          host: config.getOrThrow<string>('REDIS_HOST'),
          port: config.getOrThrow<number>('REDIS_PORT'),
          password: config.get<string>('REDIS_PASSWORD') || undefined,
          tls: config.get<boolean>('REDIS_TLS') ? {} : undefined,
          maxRetriesPerRequest: null,
          enableReadyCheck: true,
        },
        defaultJobOptions: {
          attempts: 5,
          backoff: { type: 'exponential', delay: 1000 },
          removeOnComplete: 100,
          removeOnFail: 500,
        },
        ...(config.get<string>('NODE_ENV') === 'test' ? { prefix: 'movy-test' } : {}),
      }),
    }),
    HealthModule,
    AuditModule,
    AuthModule,
    DriversModule,
    ...backgroundModules,
    LedgerModule,
  ],
  providers: [HttpExceptionFilter],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware).forRoutes({ path: '{*splat}', method: RequestMethod.ALL });
  }
}
