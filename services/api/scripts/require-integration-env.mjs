import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  IntegrationEnvironmentError,
  loadApiEnvironment,
  validateIntegrationTargets,
} = require('./environment.cjs');

try {
  loadApiEnvironment();
  validateIntegrationTargets(process.env);
  process.stdout.write('Integration targets accepted: PostgreSQL 127.0.0.1:55432/movy_test as movy_test; Redis 127.0.0.1:56379/0.\n');
} catch (error) {
  console.error('Integration-test preflight failed:');
  if (error instanceof IntegrationEnvironmentError) {
    for (const failure of error.failures) console.error(`- ${failure}`);
  } else {
    console.error('The repository environment file (.env) could not be loaded.');
  }
  process.exitCode = 1;
}
