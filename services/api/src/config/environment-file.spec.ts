import { resolve } from 'node:path';
import { API_ENV_FILE_PATH } from './environment-file.js';

describe('API environment file path', () => {
  it('resolves the monorepo-root .env from the API workspace', () => {
    expect(API_ENV_FILE_PATH).toBe(resolve(process.cwd(), '../../.env'));
  });
});
