import {
  POSTGRES_TLS_URL_PARAMETERS,
  validateDatabaseEnvironment,
} from './database-environment.js';

describe('database environment validation', () => {
  it('requires an explicit runtime mode and provides bounded defaults for migration commands', () => {
    expect(validateDatabaseEnvironment({
      NODE_ENV: 'development',
      DATABASE_URL: 'postgresql://movy_dev:local-only@127.0.0.1:5432/movy_dev',
    })).toEqual({
      DATABASE_URL: 'postgresql://movy_dev:local-only@127.0.0.1:5432/movy_dev',
      NODE_ENV: 'development',
      DATABASE_SSL: false,
      DATABASE_POOL_SIZE: 10,
    });
    expect(() => validateDatabaseEnvironment({
      DATABASE_URL: 'postgresql://movy_dev:local-only@127.0.0.1:5432/movy_dev',
    })).toThrow(/NODE_ENV/);
    expect(() => validateDatabaseEnvironment({
      NODE_ENV: 'staging',
      DATABASE_URL: 'postgresql://movy_dev:local-only@127.0.0.1:5432/movy_dev',
    })).toThrow(/NODE_ENV/);
    expect(validateDatabaseEnvironment({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://movy_test:local-only@127.0.0.1:5432/movy_test',
    })).toMatchObject({ NODE_ENV: 'test' });
  });

  it('rejects invalid pool settings without echoing supplied connection secrets', () => {
    const connectionUrl = 'postgresql://movy_dev:do-not-print-this@127.0.0.1:5432/movy_dev';
    let message = '';
    try {
      validateDatabaseEnvironment({ DATABASE_URL: connectionUrl, DATABASE_POOL_SIZE: 'not-a-number' });
    } catch (error) {
      message = error instanceof Error ? error.message : '';
    }

    expect(message).toContain('DATABASE_POOL_SIZE');
    expect(message).not.toContain('do-not-print-this');
  });

  it('requires encrypted database connections for production migration commands', () => {
    const DATABASE_URL = 'postgresql://movy_prod:local-only@db.example:5432/movy';
    expect(() => validateDatabaseEnvironment({ DATABASE_URL, NODE_ENV: 'production' }))
      .toThrow(/DATABASE_SSL/);
    expect(() => validateDatabaseEnvironment({ DATABASE_URL, NODE_ENV: 'production', DATABASE_SSL: false }))
      .toThrow(/DATABASE_SSL/);
    expect(validateDatabaseEnvironment({ DATABASE_URL, NODE_ENV: 'production', DATABASE_SSL: true }))
      .toMatchObject({ NODE_ENV: 'production', DATABASE_SSL: true });
  });

  it('rejects every TLS-related URL parameter, including normalized and repeated names', () => {
    const tlsOptions = [
      'ssl=1',
      'ssl=true',
      'ssl=0',
      'ssl=false',
      'sslmode=disable',
      'sslmode=no-verify',
      'sslmode=prefer&uselibpqcompat=true',
      'sslmode=require&uselibpqcompat=true',
      'sslmode=require&sslrootcert=ca.crt&uselibpqcompat=true',
      'sslmode=verify-ca&uselibpqcompat=true',
      'sslmode=verify-ca&sslrootcert=ca.crt&uselibpqcompat=true',
      'sslmode=verify-full',
      'sslcert=client.crt',
      'sslkey=client.key',
      'sslrootcert=ca.crt',
      'sslnegotiation=direct',
      'uselibpqcompat=true',
      'SSLMode=disable',
      '%73slmode=disable',
      'sslmode=verify-full&sslmode=disable',
    ];

    expect(POSTGRES_TLS_URL_PARAMETERS).toEqual([
      'ssl',
      'sslmode',
      'sslcert',
      'sslkey',
      'sslrootcert',
      'sslnegotiation',
      'uselibpqcompat',
    ]);
    for (const options of tlsOptions) {
      expect(() => validateDatabaseEnvironment({
        NODE_ENV: 'production',
        DATABASE_SSL: true,
        DATABASE_URL: `postgresql://movy:synthetic-secret@db.example:5432/movy?${options}`,
      })).toThrow(/SSL\/TLS query parameters are not allowed/);
    }
  });

  it('allows ordinary URL options and rejects malformed URLs without showing credentials', () => {
    expect(validateDatabaseEnvironment({
      NODE_ENV: 'development',
      DATABASE_URL: 'postgresql://movy_dev:local-only@127.0.0.1:5432/movy_dev?application_name=movy-api',
    }).DATABASE_URL).toContain('application_name=movy-api');
    expect(() => validateDatabaseEnvironment({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://movy_test:local-only@127.0.0.1:5432/movy_test',
    })).not.toThrow();

    const sensitiveUrl = 'postgresql://[invalid-host';
    let message = '';
    try {
      validateDatabaseEnvironment({ NODE_ENV: 'test', DATABASE_URL: sensitiveUrl });
    } catch (error) {
      message = error instanceof Error ? error.message : '';
    }
    expect(message).toMatch(/DATABASE_URL|valid PostgreSQL URL/);
    expect(message).not.toContain(sensitiveUrl);

    const tlsUrlWithSecret = 'postgresql://movy:synthetic-secret@db.example:5432/movy?sslmode=no-verify';
    try {
      validateDatabaseEnvironment({
        NODE_ENV: 'production',
        DATABASE_SSL: true,
        DATABASE_URL: tlsUrlWithSecret,
      });
    } catch (error) {
      message = error instanceof Error ? error.message : '';
    }
    expect(message).toContain('SSL/TLS query parameters are not allowed');
    expect(message).not.toContain('synthetic-secret');
  });

  it('rejects malformed percent escapes in query strings through the migration validation path', () => {
    const malformedUrl = 'postgresql://movy_test:synthetic-secret@127.0.0.1:5432/movy_test?application_name=movy%ZZ';
    let message = '';
    try {
      validateDatabaseEnvironment({ NODE_ENV: 'test', DATABASE_URL: malformedUrl });
    } catch (error) {
      message = error instanceof Error ? error.message : '';
    }

    expect(message).toContain('DATABASE_URL (query contains a malformed percent escape)');
    expect(message).not.toContain('synthetic-secret');
  });
});
