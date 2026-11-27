import Joi from 'joi';
import { databaseUrlSchema, formatEnvironmentValidationDetail } from '../database/database-environment.js';

function corsOriginsSchema(environment: 'production' | 'local') {
  return Joi.string().allow('').default('').custom((value: string, helpers) => {
    if (value === '') return value;
    const origins = value.split(',').map((origin) => origin.trim());
    if (origins.some((origin) => origin === '' || origin === '*') || new Set(origins).size !== origins.length) {
      return helpers.error('any.invalid');
    }

    const validOrigins = origins.every((origin) => {
      try {
        const parsed = new URL(origin);
        const normalizedOrigin = origin.endsWith('/') ? origin.slice(0, -1) : origin;
        const isCanonicalOrigin = parsed.origin === normalizedOrigin
          && parsed.username === ''
          && parsed.password === '';
        if (!isCanonicalOrigin) return false;
        if (parsed.protocol === 'https:') return true;
        if (environment === 'production' || parsed.protocol !== 'http:') return false;
        return ['localhost', '127.0.0.1', '[::1]', '::1'].includes(parsed.hostname);
      } catch {
        return false;
      }
    });

    return validOrigins ? value : helpers.error('any.invalid');
  });
}

export const environmentSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'test', 'production').required(),
  PORT: Joi.number().port().default(3000),
  TRUST_PROXY_HOPS: Joi.number().integer().min(0).max(10).default(0),
  DATABASE_URL: databaseUrlSchema.required(),
  DATABASE_SSL: Joi.boolean().truthy('true').falsy('false').default(false)
    .when('NODE_ENV', { is: 'production', then: Joi.valid(true).required() }),
  DATABASE_POOL_SIZE: Joi.number().integer().min(2).max(100).default(10),
  REDIS_HOST: Joi.string().hostname().default('127.0.0.1'),
  REDIS_PORT: Joi.number().port().default(6379),
  REDIS_PASSWORD: Joi.when('NODE_ENV', {
    is: 'production',
    then: Joi.string().min(32).required(),
    otherwise: Joi.string().allow('').optional(),
  }),
  REDIS_TLS: Joi.boolean().truthy('true').falsy('false').default(false)
    .when('NODE_ENV', { is: 'production', then: Joi.valid(true).required() }),
  OUTBOX_BATCH_SIZE: Joi.number().integer().min(1).max(250).default(25),
  OUTBOX_POLL_INTERVAL_MS: Joi.number().integer().min(250).max(60_000).default(1000),
  OUTBOX_MAX_PUBLISH_ATTEMPTS: Joi.number().integer().min(1).max(100).default(12),
  JWT_ACCESS_SECRET: Joi.string().min(32).required(),
  JWT_ISSUER: Joi.string().min(1).default('movy-api'),
  JWT_AUDIENCE: Joi.string().min(1).default('movy-clients'),
  ACCESS_TOKEN_TTL_SECONDS: Joi.number().integer().min(60).max(3600).default(900),
  REFRESH_TOKEN_TTL_DAYS: Joi.number().integer().min(1).max(90).default(30),
  RATE_LIMIT_KEY_SECRET: Joi.string().min(32).required(),
  CORS_ORIGINS: Joi.when('NODE_ENV', {
    is: 'production',
    then: corsOriginsSchema('production'),
    otherwise: corsOriginsSchema('local'),
  }),
  SWAGGER_ENABLED: Joi.boolean().truthy('true').falsy('false').optional()
    .when('NODE_ENV', { is: 'production', then: Joi.valid(false) }),
  LOG_LEVEL: Joi.string().valid('fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent').default('info'),
}).unknown(true);

export function validateEnvironment(environment: Record<string, unknown>): Record<string, unknown> {
  const { error, value } = environmentSchema.validate(environment, {
    abortEarly: false,
    convert: true,
  });

  if (error) {
    const details = error.details.map(({ path, type }) => formatEnvironmentValidationDetail(
      path.join('.') || 'configuration',
      type,
    ));
    throw new Error(`Invalid environment configuration: ${details.join('; ')}`);
  }

  return value as Record<string, unknown>;
}
