import {
  assertCycle01DockerTarget,
  Cycle01DockerTargetError,
} from './cycle01-docker-target.js';

void assertCycle01DockerTarget(process.env).then(() => {
  process.stdout.write('Cycle 01 PostgreSQL container is healthy and exclusively uses its verified port, volume, and network.\n');
}).catch((error: unknown) => {
  process.stderr.write((error instanceof Cycle01DockerTargetError
    ? error.message
    : 'Cycle 01 Docker target verification failed.') + '\n');
  process.exitCode = 1;
});
