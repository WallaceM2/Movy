import {
  BadRequestException,
  INestApplication,
  ValidationError,
  ValidationPipe,
  VersioningType,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { HttpExceptionFilter } from './http-exception.filter.js';

export function isSwaggerEnabled(config: ConfigService): boolean {
  if (config.get<string>('NODE_ENV') === 'production') return false;
  const explicitlyEnabled = config.get<boolean>('SWAGGER_ENABLED');
  return explicitlyEnabled ?? true;
}

export function configureHttpApplication(app: INestApplication, config: ConfigService): void {
  app.use(helmet({ contentSecurityPolicy: false }));
  const swaggerEnabled = isSwaggerEnabled(config);
  if (swaggerEnabled) {
    app.use('/api/docs', helmet.contentSecurityPolicy({
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        fontSrc: ["'self'", 'https:', 'data:'],
        formAction: ["'self'"],
        frameAncestors: ["'self'"],
        imgSrc: ["'self'", 'data:', 'https:'],
        objectSrc: ["'none'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        scriptSrcAttr: ["'none'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https:'],
      },
    }));
  }
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });

  const express = app.getHttpAdapter().getInstance() as { set(name: string, value: unknown): void };
  express.set('trust proxy', config.get<number>('TRUST_PROXY_HOPS') ?? 0);
  const origins = (config.get<string>('CORS_ORIGINS') ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  const effectiveOrigins = origins.length > 0
    ? origins
    : config.get<string>('NODE_ENV') === 'production'
      ? []
      : ['http://localhost:3001', 'http://localhost:3002'];
  app.enableCors({
    origin: effectiveOrigins,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type', 'X-Request-Id'],
    maxAge: 600,
  });

  app.useGlobalPipes(new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    exceptionFactory: (errors: ValidationError[]) => new BadRequestException({
      message: 'Request validation failed',
      details: errors.map((error) => ({
        field: error.property,
        constraints: Object.values(error.constraints ?? {}),
      })),
    }),
  }));
  app.useGlobalFilters(app.get(HttpExceptionFilter));

  if (!swaggerEnabled) return;

  const openApi = new DocumentBuilder()
    .setTitle('MOVY API')
    .setDescription('API version 1 for the MOVY mobility platform.')
    .setVersion('1.0.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, openApi);
  SwaggerModule.setup('api/docs', app, document, {
    swaggerOptions: { persistAuthorization: false, displayRequestDuration: true },
  });
}
