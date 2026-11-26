import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';

dotenv.config({ path: fileURLToPath(new URL('../../../.env', import.meta.url)), quiet: true });

const failures = [];
const databaseUrl = process.env.MOVY_TEST_DATABASE_URL;
const redisUrl = process.env.MOVY_TEST_REDIS_URL;
const loopbackHosts = new Set(['127.0.0.1', 'localhost', '::1']);

function parseUrl(value, label, protocols) {
  if (!value) {
    failures.push(`${label} is required.`);
    return undefined;
  }
  try {
    const url = new URL(value);
    if (!protocols.includes(url.protocol)) failures.push(`${label} must use a supported local service protocol.`);
    const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!loopbackHosts.has(hostname)) failures.push(`${label} must point to a loopback service.`);
    return url;
  } catch {
    failures.push(`${label} must be a valid URL.`);
    return undefined;
  }
}

const database = parseUrl(databaseUrl, 'MOVY_TEST_DATABASE_URL', ['postgres:', 'postgresql:']);
if (database && database.pathname !== '/movy_test') {
  failures.push('MOVY_TEST_DATABASE_URL must target the isolated database named movy_test.');
}
const redis = parseUrl(redisUrl, 'MOVY_TEST_REDIS_URL', ['redis:', 'rediss:']);
if (redis && !['', '/', '/0'].includes(redis.pathname)) {
  failures.push('MOVY_TEST_REDIS_URL must use Redis database 0 for the application integration suite.');
}

if (failures.length > 0) {
  console.error('Integration-test preflight failed:');
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log('Integration-test services are configured for local, isolated targets.');
}
