import Joi from 'joi';

const databaseEnvironmentSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
  DATABASE_URL: Joi.string().uri({ scheme: ['postgres', 'postgresql'] }).required(),
  DATABASE_SSL: Joi.boolean().truthy('true').falsy('false').default(false)
    .when('NODE_ENV', { is: 'production', then: Joi.valid(true).required() }),
  DATABASE_POOL_SIZE: Joi.number().integer().min(2).max(100).default(10),
}).unknown(true);

export interface DatabaseEnvironment {
  DATABASE_URL: string;
  DATABASE_SSL: boolean;
  DATABASE_POOL_SIZE: number;
}

export function validateDatabaseEnvironment(environment: Record<string, unknown>): DatabaseEnvironment {
  const { error, value } = databaseEnvironmentSchema.validate(environment, {
    abortEarly: false,
    convert: true,
  });
  if (error) {
    const details = error.details.map(({ path, type }) => `${path.join('.') || 'database configuration'} (${type})`);
    throw new Error(`Invalid database configuration: ${details.join('; ')}`);
  }
  return value as DatabaseEnvironment;
}
