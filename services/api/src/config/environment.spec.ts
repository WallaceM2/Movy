import { validateEnvironment } from './environment.js';

describe('environment validation', () => {
  const valid = {
    DATABASE_URL: 'postgresql://movy_dev:local-test-only@127.0.0.1:5432/movy_dev',
    JWT_ACCESS_SECRET: 'unit-test-jwt-secret-value-32-chars-minimum',
    RATE_LIMIT_KEY_SECRET: 'unit-test-rate-key-value-32-chars-minimum',
  };

  it('fails fast when required secrets are missing', () => {
    expect(() => validateEnvironment({ DATABASE_URL: valid.DATABASE_URL })).toThrow(/JWT_ACCESS_SECRET/);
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

  it('requires encrypted database and Redis connections in production', () => {
    expect(() => validateEnvironment({ ...valid, NODE_ENV: 'production' }))
      .toThrow(/DATABASE_SSL|REDIS_TLS/);
    expect(validateEnvironment({
      ...valid,
      NODE_ENV: 'production',
      DATABASE_SSL: 'true',
      REDIS_TLS: 'true',
    })).toMatchObject({ DATABASE_SSL: true, REDIS_TLS: true });
  });

  it('accepts only explicit HTTP(S) origins without wildcard or path components', () => {
    expect(validateEnvironment({ ...valid, CORS_ORIGINS: 'https://admin.movy.example,https://www.movy.example/' }).CORS_ORIGINS)
      .toBe('https://admin.movy.example,https://www.movy.example/');
    expect(() => validateEnvironment({ ...valid, CORS_ORIGINS: '*' })).toThrow(/CORS_ORIGINS/);
    expect(() => validateEnvironment({ ...valid, CORS_ORIGINS: 'https://admin.movy.example/admin' })).toThrow(/CORS_ORIGINS/);
  });
});
