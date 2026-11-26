import type { ConfigService } from '@nestjs/config';
import { isSwaggerEnabled } from './configure-http.js';

function config(values: Record<string, unknown>): ConfigService {
  return {
    get: (key: string) => values[key],
  } as unknown as ConfigService;
}

describe('isSwaggerEnabled', () => {
  it('disables API docs in production by default', () => {
    expect(isSwaggerEnabled(config({ NODE_ENV: 'production' }))).toBe(false);
  });

  it('enables API docs outside production by default', () => {
    expect(isSwaggerEnabled(config({ NODE_ENV: 'development' }))).toBe(true);
  });

  it('honors explicit enablement for a controlled production environment', () => {
    expect(isSwaggerEnabled(config({ NODE_ENV: 'production', SWAGGER_ENABLED: true }))).toBe(true);
  });

  it('honors explicit disablement in development', () => {
    expect(isSwaggerEnabled(config({ NODE_ENV: 'development', SWAGGER_ENABLED: false }))).toBe(false);
  });
});
