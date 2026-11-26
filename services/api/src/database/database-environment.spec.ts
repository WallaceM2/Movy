import { validateDatabaseEnvironment } from './database-environment.js';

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
});
