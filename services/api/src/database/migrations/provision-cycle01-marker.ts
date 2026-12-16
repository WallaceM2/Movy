import { Cycle01MarkerProvisionerError, provisionCycle01CloneMarker } from './cycle01-marker-provisioner.js';

void provisionCycle01CloneMarker(process.env).then(() => {
  process.stdout.write('Cycle 01 clone identity marker was provisioned and verified.\n');
}).catch((error: unknown) => {
  process.stderr.write((error instanceof Cycle01MarkerProvisionerError
    ? error.message
    : 'Cycle 01 marker provision failed; database state was not approved for reuse.') + '\n');
  process.exitCode = 1;
});
