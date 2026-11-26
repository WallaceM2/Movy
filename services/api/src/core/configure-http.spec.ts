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

  it('keeps Swagger disabled in production even if an override is supplied', () => {
    expect(isSwaggerEnabled(config({ NODE_ENV: 'production', SWAGGER_ENABLED: true }))).toBe(false);
  });

  it('honors explicit disablement in development', () => {
    expect(isSwaggerEnabled(config({ NODE_ENV: 'development', SWAGGER_ENABLED: false }))).toBe(false);
  });
});
