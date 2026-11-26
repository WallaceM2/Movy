import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import express from 'express';
import { AppModule } from './app.module.js';
import { configureHttpApplication } from './core/configure-http.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true, bodyParser: false });
  app.use(express.json({ limit: '16kb' }));
  app.use(express.urlencoded({ extended: false, limit: '16kb' }));
  app.useLogger(app.get(Logger));
  app.enableShutdownHooks();
  const config = app.get(ConfigService);
  configureHttpApplication(app, config);

  const port = config.get<number>('PORT') ?? 3000;
  await app.listen(port, '0.0.0.0');
  app.get(Logger).log({ port, apiPrefix: '/api/v1' }, 'MOVY API started');
}

void bootstrap().catch((error: unknown) => {
  const errorName = error instanceof Error ? error.name : 'UnknownError';
  process.stderr.write(`${randomUUID()} startup failed (${errorName}); verify environment and dependency availability.\n`);
  process.exitCode = 1;
});
