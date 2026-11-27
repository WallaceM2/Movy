import Joi from 'joi';

export const POSTGRES_TLS_URL_PARAMETERS = [
  'ssl',
  'sslmode',
  'sslcert',
  'sslkey',
  'sslrootcert',
  'sslnegotiation',
  'uselibpqcompat',
] as const;

const postgresTlsUrlParameters = new Set<string>(POSTGRES_TLS_URL_PARAMETERS);
const malformedPercentEscape = /%(?![0-9a-f]{2})/i;

export const databaseUrlSchema = Joi.string()
  .uri({ scheme: ['postgres', 'postgresql'] })
  .custom((value: string, helpers) => {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return helpers.error('database.invalidUrl');
    }
    if (malformedPercentEscape.test(url.search)) {
      return helpers.error('database.malformedUrlEscape');
    }
    for (const parameter of url.searchParams.keys()) {
      if (postgresTlsUrlParameters.has(parameter.toLowerCase())) {
        return helpers.error('database.tlsUrlParameter');
      }
    }
    return value;
  });

export function formatEnvironmentValidationDetail(path: string, type: string): string {
  if (type === 'database.invalidUrl') return `${path} (must be a valid PostgreSQL URL)`;
  if (type === 'database.malformedUrlEscape') return `${path} (query contains a malformed percent escape)`;
  if (type === 'database.tlsUrlParameter') {
    return `${path} (SSL/TLS query parameters are not allowed; configure PostgreSQL TLS with DATABASE_SSL)`;
  }
  return `${path} (${type})`;
}

const databaseEnvironmentSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'test', 'production').required(),
  DATABASE_URL: databaseUrlSchema.required(),
  DATABASE_SSL: Joi.boolean().truthy('true').falsy('false').default(false)
    .when('NODE_ENV', { is: 'production', then: Joi.valid(true).required() }),
  DATABASE_POOL_SIZE: Joi.number().integer().min(2).max(100).default(10),
}).unknown(true);

export interface DatabaseEnvironment {
  DATABASE_URL: string;
  DATABASE_SSL: boolean;
  DATABASE_POOL_SIZE: number;
}

export interface PostgresConnectionConfiguration {
  url: string;
  ssl: false | { rejectUnauthorized: true };
  poolSize: number;
}

export function validateDatabaseEnvironment(environment: Record<string, unknown>): DatabaseEnvironment {
  const { error, value } = databaseEnvironmentSchema.validate(environment, {
    abortEarly: false,
    convert: true,
  });
  if (error) {
    const details = error.details.map(({ path, type }) => formatEnvironmentValidationDetail(
      path.join('.') || 'database configuration',
      type,
    ));
    throw new Error(`Invalid database configuration: ${details.join('; ')}`);
  }
  return value as DatabaseEnvironment;
}

export function createPostgresConnectionConfiguration(
  environment: Record<string, unknown>,
): PostgresConnectionConfiguration {
  const validated = validateDatabaseEnvironment(environment);
  return {
    url: validated.DATABASE_URL,
    ssl: validated.DATABASE_SSL ? { rejectUnauthorized: true } : false,
    poolSize: validated.DATABASE_POOL_SIZE,
  };
}
