const base = require('./jest.config.cjs');

module.exports = {
  ...base,
  testMatch: ['<rootDir>/test/**/*.integration.spec.ts'],
  setupFiles: ['<rootDir>/scripts/setup-integration-environment.cjs'],
  cache: false,
};
