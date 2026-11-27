const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const test = require('node:test');
const {
  IntegrationEnvironmentError,
  validateIntegrationTargets,
  applyMigrationTarget,
} = require('./environment.cjs');

function validEnvironment() {
  const syntheticPassword = randomBytes(24).toString('base64url');
  return {
    MOVY_TEST_DATABASE_URL: `postgresql://movy_test:${syntheticPassword}@127.0.0.1:55432/movy_test`,
    MOVY_TEST_REDIS_URL: 'redis://127.0.0.1:56379/0',
  };
}

function captureIntegrationError(action) {
  let error;
  try {
    action();
  } catch (caught) {
    error = caught;
  }
  assert.ok(error instanceof IntegrationEnvironmentError);
  return error;
}

test('accepts only the configured local PostgreSQL and Redis test targets', () => {
  const targets = validateIntegrationTargets(validEnvironment());

  assert.deepEqual(targets.postgresTarget && {
    host: targets.postgresTarget.host,
    port: targets.postgresTarget.port,
    username: targets.postgresTarget.username,
    database: targets.postgresTarget.database,
  }, {
    host: '127.0.0.1',
    port: 55432,
    username: 'movy_test',
    database: 'movy_test',
  });
  assert.deepEqual(targets.redisTarget, {
    connectionString: 'redis://127.0.0.1:56379/0',
    host: '127.0.0.1',
    port: 56379,
    database: 0,
  });
});

test('rejects PostgreSQL target mismatches and connection overrides without echoing credentials', () => {
  const invalidUrls = [
    'postgresql://movy_test:synthetic@db.example:55432/movy_test',
    'postgresql://movy_test:synthetic@127.0.0.1:5432/movy_test',
    'postgresql://other:synthetic@127.0.0.1:55432/movy_test',
    'postgresql://movy_test:synthetic@127.0.0.1:55432/movy_dev',
    'postgresql://movy_test@127.0.0.1:55432/movy_test',
    'postgresql://movy_test:synthetic@127.0.0.1:55432/movy_test?host=db.example',
    'postgresql://movy_test:synthetic@127.1:55432/movy_test',
    'postgresql://%6dovy_test:synthetic@127.0.0.1:55432/movy_test',
    'postgresql://movy_test:synthetic@127.0.0.1:055432/movy_test',
    'postgresql://movy_test:synthetic@127.0.0.1:55432/movy_test#other',
    'postgresql://movy_test:synthetic@127.0.0.1:55432/movy_test?',
  ];

  for (const connectionString of invalidUrls) {
    const error = captureIntegrationError(() => validateIntegrationTargets({
      MOVY_TEST_DATABASE_URL: connectionString,
      MOVY_TEST_REDIS_URL: 'redis://127.0.0.1:56379/0',
    }));
    assert.doesNotMatch(error.message, /synthetic|db\.example|movy_dev/);
  }
});

test('rejects Redis target mismatches and credentials', () => {
  const invalidUrls = [
    'redis://redis:56379/0',
    'redis://127.0.0.1:6379/0',
    'redis://127.0.0.1:56379/1',
    'rediss://127.0.0.1:56379/0',
    'redis://user:password@127.0.0.1:56379/0',
    'redis://:@127.0.0.1:56379/0',
    'redis://@127.0.0.1:56379/0',
    'redis://127.0.0.1:56379/0?host=redis',
    'redis://127.1:56379/0',
    'redis://127.0.0.1:056379/0',
  ];

  for (const connectionString of invalidUrls) {
    assert.throws(() => validateIntegrationTargets({
      ...validEnvironment(),
      MOVY_TEST_REDIS_URL: connectionString,
    }), IntegrationEnvironmentError);
  }
});

test('Passenger validation migrations require the explicit flag and verified test URL', () => {
  const environment = {
    ...validEnvironment(),
    DATABASE_URL: 'must-not-be-used-for-passenger-test',
    NODE_ENV: 'development',
    DATABASE_SSL: 'true',
  };

  const target = applyMigrationTarget(['--target=passenger-test'], environment);

  assert.deepEqual(target, {
    name: 'passenger-test',
    host: '127.0.0.1',
    port: 55432,
    username: 'movy_test',
    database: 'movy_test',
  });
  assert.equal(environment.DATABASE_URL, environment.MOVY_TEST_DATABASE_URL);
  assert.equal(environment.NODE_ENV, 'test');
  assert.equal(environment.DATABASE_SSL, 'false');
});

test('rejects invalid or ambiguous Passenger migration targets before a DataSource is created', () => {
  const wrongTarget = {
    MOVY_TEST_DATABASE_URL: 'postgresql://movy_test:synthetic@127.0.0.1:55432/movy_dev',
  };

  assert.throws(() => applyMigrationTarget(['--target=passenger-test'], wrongTarget), IntegrationEnvironmentError);
  assert.throws(() => applyMigrationTarget(['--target=some-other-database'], validEnvironment()), /Unsupported migration target/);
});
