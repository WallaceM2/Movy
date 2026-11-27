import { validateEnvironment } from './environment.js';

describe('environment validation', () => {
  const valid = {
    NODE_ENV: 'development',
    DATABASE_URL: 'postgresql://movy_dev:local-test-only@127.0.0.1:5432/movy_dev',
    JWT_ACCESS_SECRET: 'unit-test-jwt-secret-value-32-chars-minimum',
    RATE_LIMIT_KEY_SECRET: 'unit-test-rate-key-value-32-chars-minimum',
  };

  it('fails fast when required secrets are missing', () => {
    expect(() => validateEnvironment({ DATABASE_URL: valid.DATABASE_URL })).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('requires an explicit supported NODE_ENV', () => {
    const withoutNodeEnv = Object.fromEntries(
      Object.entries(valid).filter(([key]) => key !== 'NODE_ENV'),
    );
    expect(() => validateEnvironment(withoutNodeEnv)).toThrow(/NODE_ENV/);
    expect(() => validateEnvironment({ ...valid, NODE_ENV: 'staging' })).toThrow(/NODE_ENV/);
    expect(validateEnvironment(valid).NODE_ENV).toBe('development');
    expect(validateEnvironment({ ...valid, NODE_ENV: 'test' }).NODE_ENV).toBe('test');
  });

  it('applies the shared PostgreSQL TLS URL policy before API startup', () => {
    expect(() => validateEnvironment({ ...valid, DATABASE_URL: `${valid.DATABASE_URL}?sslmode=disable` }))
      .toThrow(/SSL\/TLS query parameters are not allowed/);
    expect(() => validateEnvironment({
      ...valid,
      NODE_ENV: 'production',
      DATABASE_SSL: true,
      REDIS_TLS: true,
      REDIS_PASSWORD: 'synthetic-production-redis-secret',
      DATABASE_URL: `${valid.DATABASE_URL}?%73slmode=no-verify`,
    })).toThrow(/SSL\/TLS query parameters are not allowed/);
  });

  it('rejects malformed PostgreSQL query escapes through the API startup validator', () => {
    expect(() => validateEnvironment({
      ...valid,
      DATABASE_URL: `${valid.DATABASE_URL}?application_name=movy%ZZ`,
    })).toThrow(/DATABASE_URL \(query contains a malformed percent escape\)/);
  });

  it('provides bounded development defaults', () => {
    const env = validateEnvironment(valid);
    expect(env.PORT).toBe(3000);
    expect(env.ACCESS_TOKEN_TTL_SECONDS).toBe(900);
    expect(env.REFRESH_TOKEN_TTL_DAYS).toBe(30);
    expect(env.DATABASE_SSL).toBe(false);
  });

  it('rejects weak secrets and invalid TTL values', () => {
    expect(() => validateEnvironment({ ...valid, JWT_ACCESS_SECRET: 'short' })).toThrow(/JWT_ACCESS_SECRET/);
    expect(() => validateEnvironment({ ...valid, ACCESS_TOKEN_TTL_SECONDS: 86400 })).toThrow(/ACCESS_TOKEN_TTL_SECONDS/);
  });

  it('converts the Swagger exposure override to a validated boolean', () => {
    expect(validateEnvironment({ ...valid, SWAGGER_ENABLED: 'true' }).SWAGGER_ENABLED).toBe(true);
    expect(() => validateEnvironment({ ...valid, SWAGGER_ENABLED: 'yes' })).toThrow(/SWAGGER_ENABLED/);
  });

  it('requires TLS and Redis authentication in production before startup', () => {
    expect(() => validateEnvironment({ ...valid, NODE_ENV: 'production' }))
      .toThrow(/DATABASE_SSL|REDIS_TLS|REDIS_PASSWORD/);
    expect(() => validateEnvironment({
      ...valid,
      NODE_ENV: 'production',
      REDIS_PASSWORD: '',
      DATABASE_SSL: true,
      REDIS_TLS: true,
    })).toThrow(/REDIS_PASSWORD/);
    const production = validateEnvironment({
      ...valid,
      NODE_ENV: 'production',
      REDIS_PASSWORD: 'synthetic-production-redis-secret',
      DATABASE_SSL: 'true',
      REDIS_TLS: 'true',
      CORS_ORIGINS: 'https://admin.example.com',
    });
    expect(production).toMatchObject({
      NODE_ENV: 'production',
      DATABASE_SSL: true,
      REDIS_TLS: true,
      REDIS_PASSWORD: 'synthetic-production-redis-secret',
    });
    expect(() => validateEnvironment({
      ...valid,
      NODE_ENV: 'production',
      REDIS_PASSWORD: 'synthetic-production-redis-secret',
      DATABASE_SSL: true,
      REDIS_TLS: true,
      SWAGGER_ENABLED: true,
    })).toThrow(/SWAGGER_ENABLED/);

    const shortPassword = 'too-short';
    let errorMessage = '';
    try {
      validateEnvironment({
        ...valid,
        NODE_ENV: 'production',
        REDIS_PASSWORD: shortPassword,
        DATABASE_SSL: true,
        REDIS_TLS: true,
      });
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : '';
    }
    expect(errorMessage).toContain('REDIS_PASSWORD');
    expect(errorMessage).not.toContain(shortPassword);
  });

  it('accepts HTTPS production origins and rejects HTTP, wildcard, and path components', () => {
    expect(validateEnvironment({ ...valid, CORS_ORIGINS: 'https://admin.example.com,https://www.example.com/' }).CORS_ORIGINS)
      .toBe('https://admin.example.com,https://www.example.com/');
    expect(validateEnvironment({
      ...valid,
      NODE_ENV: 'production',
      DATABASE_SSL: true,
      REDIS_TLS: true,
      REDIS_PASSWORD: 'synthetic-production-redis-secret',
      CORS_ORIGINS: 'https://admin.example.com',
    }).CORS_ORIGINS).toBe('https://admin.example.com');
    expect(() => validateEnvironment({ ...valid, CORS_ORIGINS: 'http://localhost:3001' })).not.toThrow();
    expect(() => validateEnvironment({ ...valid, CORS_ORIGINS: '*' })).toThrow(/CORS_ORIGINS/);
    expect(() => validateEnvironment({ ...valid, CORS_ORIGINS: 'https://admin.movy.example/admin' })).toThrow(/CORS_ORIGINS/);
    expect(() => validateEnvironment({ ...valid, CORS_ORIGINS: 'http://example.com' })).toThrow(/CORS_ORIGINS/);
    expect(() => validateEnvironment({
      ...valid,
      NODE_ENV: 'production',
      DATABASE_SSL: true,
      REDIS_TLS: true,
      REDIS_PASSWORD: 'synthetic-production-redis-secret',
      CORS_ORIGINS: 'http://admin.example.com',
    })).toThrow(/CORS_ORIGINS/);
  });
});
