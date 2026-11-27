const path = require('node:path');
const dotenv = require('dotenv');

const API_ENV_FILE_PATH = path.resolve(__dirname, '../../../.env');

class IntegrationEnvironmentError extends Error {
  constructor(failures) {
    super(failures.join('\n'));
    this.name = 'IntegrationEnvironmentError';
    this.code = 'MOVY_INTEGRATION_TARGET_INVALID';
    this.failures = failures;
  }
}

function loadApiEnvironment() {
  const result = dotenv.config({
    path: API_ENV_FILE_PATH,
    override: false,
    quiet: true,
  });

  if (result.error && result.error.code !== 'ENOENT') {
    throw new Error('Unable to read the repository environment file (.env).');
  }

  return result.parsed ?? {};
}

function readUrl(value, name, protocols, failures) {
  if (typeof value !== 'string' || value.length === 0) {
    failures.push(`${name} is required.`);
    return undefined;
  }

  if (value !== value.trim()) {
    failures.push(`${name} must not contain surrounding whitespace.`);
    return undefined;
  }

  let url;
  try {
    url = new URL(value);
  } catch {
    failures.push(`${name} must be a valid URL.`);
    return undefined;
  }

  if (!protocols.includes(url.protocol)) {
    failures.push(`${name} uses an unsupported protocol.`);
  }
  if (/[?#]/.test(value)) {
    failures.push(`${name} must not include query or fragment parameters.`);
  }

  return url;
}

function readRawAuthority(value) {
  const authority = value.match(/^[a-z][a-z\d+.-]*:\/\/([^/?#]*)/i)?.[1];
  if (!authority) return {};

  const atIndex = authority.lastIndexOf('@');
  const userInfo = atIndex < 0 ? '' : authority.slice(0, atIndex);
  const hostPort = authority.slice(atIndex + 1);
  const target = hostPort.match(/^([^:]+):(\d+)$/);

  return {
    hasUserInfo: atIndex >= 0,
    username: userInfo.split(':', 1)[0],
    host: target?.[1],
    port: target?.[2],
  };
}

function validatePostgresTestTarget(value) {
  const failures = [];
  const url = readUrl(value, 'MOVY_TEST_DATABASE_URL', ['postgres:', 'postgresql:'], failures);

  if (url) {
    let username;
    try {
      username = decodeURIComponent(url.username);
      decodeURIComponent(url.password);
    } catch {
      failures.push('MOVY_TEST_DATABASE_URL credentials must be valid percent-encoded values.');
    }

    const targetAuthority = readRawAuthority(value);

    if (url.hostname !== '127.0.0.1' || targetAuthority.host !== '127.0.0.1') {
      failures.push('MOVY_TEST_DATABASE_URL host must be 127.0.0.1.');
    }
    if (url.port !== '55432' || targetAuthority.port !== '55432') {
      failures.push('MOVY_TEST_DATABASE_URL port must be 55432.');
    }
    if (username !== 'movy_test' || targetAuthority.username !== 'movy_test') {
      failures.push('MOVY_TEST_DATABASE_URL user must be movy_test.');
    }
    if (url.password.length === 0) {
      failures.push('MOVY_TEST_DATABASE_URL must include the local test role password.');
    }
    if (url.pathname !== '/movy_test') {
      failures.push('MOVY_TEST_DATABASE_URL database must be movy_test.');
    }
  }

  if (failures.length > 0) throw new IntegrationEnvironmentError(failures);

  return {
    connectionString: value,
    host: '127.0.0.1',
    port: 55432,
    username: 'movy_test',
    database: 'movy_test',
  };
}

function validateRedisTestTarget(value) {
  const failures = [];
  const url = readUrl(value, 'MOVY_TEST_REDIS_URL', ['redis:'], failures);

  if (url) {
    const targetAuthority = readRawAuthority(value);

    if (url.hostname !== '127.0.0.1' || targetAuthority.host !== '127.0.0.1') {
      failures.push('MOVY_TEST_REDIS_URL host must be 127.0.0.1.');
    }
    if (url.port !== '56379' || targetAuthority.port !== '56379') {
      failures.push('MOVY_TEST_REDIS_URL port must be 56379.');
    }
    if (url.pathname !== '/0') {
      failures.push('MOVY_TEST_REDIS_URL must select Redis database 0.');
    }
    if (url.username || url.password || targetAuthority.hasUserInfo) {
      failures.push('MOVY_TEST_REDIS_URL must not include Redis credentials for the local service.');
    }
  }

  if (failures.length > 0) throw new IntegrationEnvironmentError(failures);

  return {
    connectionString: value,
    host: '127.0.0.1',
    port: 56379,
    database: 0,
  };
}

function validateIntegrationTargets(environment = process.env) {
  const failures = [];
  let postgresTarget;
  let redisTarget;

  try {
    postgresTarget = validatePostgresTestTarget(environment.MOVY_TEST_DATABASE_URL);
  } catch (error) {
    failures.push(...(error instanceof IntegrationEnvironmentError
      ? error.failures
      : ['MOVY_TEST_DATABASE_URL could not be validated.']));
  }

  try {
    redisTarget = validateRedisTestTarget(environment.MOVY_TEST_REDIS_URL);
  } catch (error) {
    failures.push(...(error instanceof IntegrationEnvironmentError
      ? error.failures
      : ['MOVY_TEST_REDIS_URL could not be validated.']));
  }

  if (failures.length > 0) throw new IntegrationEnvironmentError(failures);

  return { postgresTarget, redisTarget };
}

function applyMigrationTarget(args, environment = process.env) {
  if (args.length === 0) return undefined;
  if (args.length !== 1 || args[0] !== '--target=passenger-test') {
    throw new Error('Unsupported migration target. Use the dedicated passenger-test target.');
  }

  const postgresTarget = validatePostgresTestTarget(environment.MOVY_TEST_DATABASE_URL);
  environment.DATABASE_URL = postgresTarget.connectionString;
  environment.NODE_ENV = 'test';
  environment.DATABASE_SSL = 'false';

  return {
    name: 'passenger-test',
    host: postgresTarget.host,
    port: postgresTarget.port,
    username: postgresTarget.username,
    database: postgresTarget.database,
  };
}

module.exports = {
  API_ENV_FILE_PATH,
  IntegrationEnvironmentError,
  loadApiEnvironment,
  validatePostgresTestTarget,
  validateRedisTestTarget,
  validateIntegrationTargets,
  applyMigrationTarget,
};
