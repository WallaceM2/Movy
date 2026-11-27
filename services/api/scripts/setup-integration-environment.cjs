const {
  IntegrationEnvironmentError,
  loadApiEnvironment,
  validateIntegrationTargets,
} = require('./environment.cjs');

try {
  loadApiEnvironment();
  validateIntegrationTargets(process.env);
} catch (error) {
  const failures = error instanceof IntegrationEnvironmentError
    ? error.failures
    : ['The repository .env file could not be loaded.'];
  throw new Error([
    'Integration Jest setup rejected the local target configuration.',
    ...failures.map((failure) => `- ${failure}`),
  ].join('\n'));
}
