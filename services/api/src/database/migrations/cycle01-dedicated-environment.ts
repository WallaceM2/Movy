import {
  parseCycle01CloneId,
  parseCycle01DatabaseUrl,
} from './cycle01-authorization-safety.js';

const ALLOWED_KEYS = new Set([
  'MOVY_CYCLE01_DATABASE_URL',
  'MOVY_CYCLE01_CLONE_ID',
]);

const FORBIDDEN_PREFIXES = [
  'DATABASE_',
  'DB_',
  'MOVY_',
  'REDIS_',
  'POSTGRES_',
  'PG',
  'DOTENV_',
  'TYPEORM_',
  'MIGRATION_',
] as const;

const FORBIDDEN_KEYS = new Set([
  'DATABASE_URL',
  'MOVY_TEST_DATABASE_URL',
  'MOVY_TEST_REDIS_URL',
  'REDIS_URL',
  'NODE_OPTIONS',
  'NODE_PATH',
  'PGPASSWORD',
  'PGPASSFILE',
]);

export interface Cycle01DedicatedEnvironment {
  MOVY_CYCLE01_DATABASE_URL?: string | undefined;
  MOVY_CYCLE01_CLONE_ID?: string | undefined;
  [key: string]: string | undefined;
}

export interface Cycle01DedicatedTarget {
  databaseUrl: string;
  cloneId: string;
}

export function assertCycle01DedicatedEnvironment(
  environment: Cycle01DedicatedEnvironment,
): Cycle01DedicatedTarget {
  const conflict = Object.keys(environment).some((key) => {
    const normalized = key.toUpperCase();
    if (ALLOWED_KEYS.has(normalized)) return false;
    return FORBIDDEN_KEYS.has(normalized)
      || FORBIDDEN_PREFIXES.some((prefix) => normalized.startsWith(prefix));
  });
  if (conflict) {
    throw new Error('Cycle 01 requires only its dedicated database URL and clone UUID environment variables.');
  }

  try {
    return {
      databaseUrl: parseCycle01DatabaseUrl(environment.MOVY_CYCLE01_DATABASE_URL),
      cloneId: parseCycle01CloneId(environment.MOVY_CYCLE01_CLONE_ID),
    };
  } catch {
    throw new Error('Cycle 01 dedicated database target or clone UUID is invalid.');
  }
}
