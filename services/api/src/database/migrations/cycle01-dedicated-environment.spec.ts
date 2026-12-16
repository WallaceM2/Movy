import { describe, expect, it } from '@jest/globals';
import { assertCycle01DedicatedEnvironment } from './cycle01-dedicated-environment.js';

const url = 'postgresql://movy_test:temporary-cycle01-password@127.0.0.1:55433/movy_test';
const uuid = '8e2d54fb-a14d-4ad4-b984-25ed541e7810';
const base = { MOVY_CYCLE01_DATABASE_URL: url, MOVY_CYCLE01_CLONE_ID: uuid };

describe('Cycle 01 dedicated environment contract', () => {
  it('accepts only the dedicated local target and a UUID v4', () => {
    expect(assertCycle01DedicatedEnvironment(base)).toEqual({ databaseUrl: url, cloneId: uuid });
  });

  it.each([
    ['missing URL', { ...base, MOVY_CYCLE01_DATABASE_URL: undefined }],
    ['missing clone id', { ...base, MOVY_CYCLE01_CLONE_ID: undefined }],
    ['invalid UUID version', { ...base, MOVY_CYCLE01_CLONE_ID: '8e2d54fb-a14d-1ad4-b984-25ed541e7810' }],
    ['wrong host', { ...base, MOVY_CYCLE01_DATABASE_URL: 'postgresql://movy_test:pw@localhost:55433/movy_test' }],
    ['wrong port', { ...base, MOVY_CYCLE01_DATABASE_URL: 'postgresql://movy_test:pw@127.0.0.1:5432/movy_test' }],
    ['wrong database', { ...base, MOVY_CYCLE01_DATABASE_URL: 'postgresql://movy_test:pw@127.0.0.1:55433/movy_dev' }],
    ['wrong user', { ...base, MOVY_CYCLE01_DATABASE_URL: 'postgresql://postgres:pw@127.0.0.1:55433/movy_test' }],
    ['missing password', { ...base, MOVY_CYCLE01_DATABASE_URL: 'postgresql://movy_test@127.0.0.1:55433/movy_test' }],
    ['SSL override', { ...base, MOVY_CYCLE01_DATABASE_URL: url + '?sslmode=require' }],
    ['shared URL even empty', { ...base, DATABASE_URL: '' }],
    ['shared test target', { ...base, MOVY_TEST_DATABASE_URL: url }],
    ['dotenv override', { ...base, DOTENV_CONFIG_PATH: '' }],
    ['libpq override', { ...base, PGHOST: '' }],
  ])('rejects %s', (_label, environment) => {
    expect(() => assertCycle01DedicatedEnvironment(environment)).toThrow();
  });
});
