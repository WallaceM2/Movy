import {
  assertCycle01DockerResourcesAvailable,
  Cycle01DockerTargetError,
} from './cycle01-docker-target.js';

void assertCycle01DockerResourcesAvailable(process.env).then(() => {
  process.stdout.write('Cycle 01 Docker context, image, resource names, and loopback port are available.\n');
}).catch((error: unknown) => {
  process.stderr.write((error instanceof Cycle01DockerTargetError
    ? error.message
    : 'Cycle 01 Docker resource preflight failed; nothing was created.') + '\n');
  process.exitCode = 1;
});
