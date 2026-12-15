const base = require('./jest.config.cjs');

module.exports = {
  ...base,
  testMatch: ['**/cycle01-authorization.harness.ts'],
  setupFiles: [],
  setupFilesAfterEnv: [],
  cache: false,
};
