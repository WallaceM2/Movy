import { execFile } from 'node:child_process';
import { createServer } from 'node:net';

const EXPECTED_CONTEXT = 'desktop-linux';
const EXPECTED_ENGINE_PIPE = 'npipe:////./pipe/dockerDesktopLinuxEngine';
const EXPECTED_CONTAINER = 'movy-cycle01-postgres';
const EXPECTED_IMAGE = 'postgis/postgis:18-3.7';
const EXPECTED_PROJECT = 'movy-cycle01';
const EXPECTED_VOLUME = 'movy-cycle01-postgres-data';
const EXPECTED_NETWORK = 'movy-cycle01-network';
const EXPECTED_MOUNT = '/var/lib/postgresql';
const EXPECTED_HEALTHCHECK = 'pg_isready -U "${POSTGRES_USER}" -d "${POSTGRES_DB}"';
const HOST_ADDRESS = '127.0.0.1';
const HOST_PORT = '55433';
const CONTAINER_PORT_KEY = '5432/tcp';
const DOCKER_COMMAND_TIMEOUT_MS = 5_000;
const MAX_DOCKER_OUTPUT_BYTES = 1_048_576;

const DOCKER_ENDPOINT_OVERRIDES = [
  'DOCKER_HOST',
  'DOCKER_CONTEXT',
  'DOCKER_TLS_VERIFY',
  'DOCKER_CERT_PATH',
] as const;

const PROJECT_LABELS = {
  'com.movy.project': EXPECTED_PROJECT,
  'com.docker.compose.project': EXPECTED_PROJECT,
} as const;

export class Cycle01DockerTargetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'Cycle01DockerTargetError';
  }
}

export type Cycle01DockerCommand = (args: readonly string[]) => Promise<string>;
export type Cycle01PortAvailabilityCheck = (host: string, port: number) => Promise<void>;

interface DockerContext {
  Endpoints?: {
    docker?: {
      Host?: string;
    };
  };
}

interface PortBinding {
  HostIp?: string;
  HostPort?: string;
}

interface ContainerInspection {
  Id?: string;
  Name?: string;
  Config?: {
    Image?: string;
    Env?: string[] | null;
    Labels?: Record<string, string> | null;
    Healthcheck?: {
      Test?: string[] | null;
    } | null;
  };
  State?: {
    Running?: boolean;
    Status?: string;
    Health?: {
      Status?: string;
    } | null;
  };
  HostConfig?: {
    PortBindings?: Record<string, PortBinding[] | null> | null;
    RestartPolicy?: {
      Name?: string;
    };
  };
  Mounts?: Array<{
    Type?: string;
    Name?: string;
    Destination?: string;
    RW?: boolean;
  }> | null;
  NetworkSettings?: {
    Ports?: Record<string, PortBinding[] | null> | null;
    Networks?: Record<string, { NetworkID?: string }> | null;
  };
}

interface DockerVolume {
  Name?: string;
  Driver?: string;
  Labels?: Record<string, string> | null;
}

interface DockerNetwork {
  Name?: string;
  Driver?: string;
  Scope?: string;
  Internal?: boolean;
  Labels?: Record<string, string> | null;
  Containers?: Record<string, unknown> | null;
}

function runDocker(args: readonly string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'docker',
      [...args],
      {
        encoding: 'utf8',
        windowsHide: true,
        timeout: DOCKER_COMMAND_TIMEOUT_MS,
        maxBuffer: MAX_DOCKER_OUTPUT_BYTES,
      },
      (error, stdout) => {
        if (error) {
          reject(new Cycle01DockerTargetError('Docker target inspection failed.'));
          return;
        }
        resolve(String(stdout));
      },
    );
  });
}

function parseJson<T>(value: string): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    throw new Cycle01DockerTargetError('Docker returned invalid target inspection data.');
  }
}

function outputLines(value: string): string[] {
  return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function assertNoDockerEndpointOverrides(environment: Record<string, string | undefined>): void {
  if (DOCKER_ENDPOINT_OVERRIDES.some((key) => Object.prototype.hasOwnProperty.call(environment, key))) {
    throw new Cycle01DockerTargetError('Docker host/context overrides are not allowed for the Cycle 01 target check.');
  }
}

async function assertLocalDesktopContext(execute: Cycle01DockerCommand): Promise<void> {
  const contextName = (await execute(['context', 'show'])).trim();
  if (contextName !== EXPECTED_CONTEXT) {
    throw new Cycle01DockerTargetError('Docker context is not the local desktop-linux context.');
  }

  const contexts = parseJson<DockerContext[]>(
    await execute(['context', 'inspect', EXPECTED_CONTEXT]),
  );
  const endpoint = contexts[0]?.Endpoints?.docker?.Host;
  if (
    !Array.isArray(contexts)
    || contexts.length !== 1
    || typeof endpoint !== 'string'
    || endpoint.replaceAll('\\', '/').toLowerCase() !== EXPECTED_ENGINE_PIPE.toLowerCase()
  ) {
    throw new Cycle01DockerTargetError('Docker context does not point to the local Docker Desktop Linux Engine.');
  }
}

function assertOneLoopbackBinding(value: unknown): void {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Cycle01DockerTargetError('The Cycle 01 PostgreSQL container port is not exclusively published on loopback.');
  }

  const bindings = value as Record<string, unknown>;
  if (Object.keys(bindings).length !== 1 || !Array.isArray(bindings[CONTAINER_PORT_KEY]) || bindings[CONTAINER_PORT_KEY].length !== 1) {
    throw new Cycle01DockerTargetError('The Cycle 01 PostgreSQL container port mapping is ambiguous.');
  }

  const binding = bindings[CONTAINER_PORT_KEY][0] as PortBinding | undefined;
  if (binding?.HostIp !== HOST_ADDRESS || binding.HostPort !== HOST_PORT) {
    throw new Cycle01DockerTargetError('The Cycle 01 PostgreSQL container is not published exclusively at 127.0.0.1:55433.');
  }
}

function assertLabels(
  actual: Record<string, string> | null | undefined,
  expected: Record<string, string>,
  message: string,
): void {
  if (!actual || Object.entries(expected).some(([key, value]) => actual[key] !== value)) {
    throw new Cycle01DockerTargetError(message);
  }
}

function hasSingleEnvironmentValue(entries: string[] | null | undefined, name: string, expected: string): boolean {
  if (!Array.isArray(entries)) return false;
  const matches = entries.filter((entry) => entry.startsWith(name + '='));
  return matches.length === 1 && matches[0] === name + '=' + expected;
}

function assertContainerInspection(value: unknown): ContainerInspection {
  if (!Array.isArray(value) || value.length !== 1) {
    throw new Cycle01DockerTargetError('Docker did not identify exactly one Cycle 01 PostgreSQL container.');
  }

  const container = value[0] as ContainerInspection | undefined;
  const healthcheck = container?.Config?.Healthcheck?.Test;
  if (
    !container
    || typeof container.Id !== 'string'
    || !/^[0-9a-f]{64}$/i.test(container.Id)
    || container.Name !== '/' + EXPECTED_CONTAINER
    || container.Config?.Image !== EXPECTED_IMAGE
    || !hasSingleEnvironmentValue(container.Config.Env, 'POSTGRES_DB', 'movy_test')
    || !hasSingleEnvironmentValue(container.Config.Env, 'POSTGRES_USER', 'movy_test')
    || container.State?.Running !== true
    || container.State.Status !== 'running'
    || container.State.Health?.Status !== 'healthy'
    || container.HostConfig?.RestartPolicy?.Name !== 'no'
    || !Array.isArray(healthcheck)
    || healthcheck[0] !== 'CMD-SHELL'
    || healthcheck.length !== 2
    || healthcheck[1] !== EXPECTED_HEALTHCHECK
  ) {
    throw new Cycle01DockerTargetError('The dedicated Cycle 01 PostgreSQL container is stopped, unhealthy, or misconfigured.');
  }

  assertLabels(container.Config?.Labels, {
    ...PROJECT_LABELS,
    'com.movy.purpose': 'cycle01-synthetic-postgres',
    'com.docker.compose.service': 'postgres',
  }, 'The dedicated Cycle 01 PostgreSQL container labels are invalid.');
  assertOneLoopbackBinding(container.HostConfig?.PortBindings);
  assertOneLoopbackBinding(container.NetworkSettings?.Ports);

  const mounts = container.Mounts;
  if (
    !Array.isArray(mounts)
    || mounts.length !== 1
    || mounts[0]?.Type !== 'volume'
    || mounts[0]?.Name !== EXPECTED_VOLUME
    || mounts[0]?.Destination !== EXPECTED_MOUNT
    || mounts[0]?.RW !== true
  ) {
    throw new Cycle01DockerTargetError('The PostgreSQL data volume is missing, shared, or mounted at an unexpected path.');
  }

  const networks = container.NetworkSettings?.Networks;
  if (!networks || Object.keys(networks).length !== 1 || !networks[EXPECTED_NETWORK]?.NetworkID) {
    throw new Cycle01DockerTargetError('The PostgreSQL container is not attached exclusively to the Cycle 01 network.');
  }

  return container;
}

function assertVolumeInspection(value: unknown): void {
  if (!Array.isArray(value) || value.length !== 1) {
    throw new Cycle01DockerTargetError('The exclusive Cycle 01 PostgreSQL volume is missing or ambiguous.');
  }
  const volume = value[0] as DockerVolume | undefined;
  if (!volume || volume.Name !== EXPECTED_VOLUME || volume.Driver !== 'local') {
    throw new Cycle01DockerTargetError('The Cycle 01 PostgreSQL volume identity is invalid.');
  }
  assertLabels(volume.Labels, {
    ...PROJECT_LABELS,
    'com.movy.purpose': 'cycle01-synthetic-postgres-data',
    'com.docker.compose.volume': 'postgres-data',
  }, 'The Cycle 01 PostgreSQL volume labels are invalid.');
}

function assertNetworkInspection(value: unknown, containerId: string): void {
  if (!Array.isArray(value) || value.length !== 1) {
    throw new Cycle01DockerTargetError('The exclusive Cycle 01 network is missing or ambiguous.');
  }
  const network = value[0] as DockerNetwork | undefined;
  const attachedContainerIds = network?.Containers ? Object.keys(network.Containers) : [];
  if (
    !network
    || network.Name !== EXPECTED_NETWORK
    || network.Driver !== 'bridge'
    || network.Scope !== 'local'
    || network.Internal !== false
    || attachedContainerIds.length !== 1
    || attachedContainerIds[0]?.toLowerCase() !== containerId.toLowerCase()
  ) {
    throw new Cycle01DockerTargetError('The Cycle 01 network is shared or has an unexpected configuration.');
  }
  assertLabels(network.Labels, {
    ...PROJECT_LABELS,
    'com.movy.purpose': 'cycle01-synthetic-postgres-network',
    'com.docker.compose.network': 'cycle01',
  }, 'The Cycle 01 network labels are invalid.');
}

async function assertOnlyContainerId(
  execute: Cycle01DockerCommand,
  args: readonly string[],
  expectedId: string,
  message: string,
): Promise<void> {
  const ids = outputLines(await execute(args));
  if (ids.length !== 1 || ids[0]?.toLowerCase() !== expectedId.toLowerCase()) {
    throw new Cycle01DockerTargetError(message);
  }
}

async function assertPortAvailable(host: string, port: number): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const server = createServer();
    let settled = false;
    const fail = () => {
      if (settled) return;
      settled = true;
      reject(new Cycle01DockerTargetError('TCP port 55433 is already in use on loopback.'));
    };
    server.once('error', fail);
    server.listen({ host, port, exclusive: true }, () => {
      server.close((error) => {
        if (settled) return;
        settled = true;
        if (error) {
          reject(new Cycle01DockerTargetError('Loopback port availability could not be confirmed.'));
        } else {
          resolve();
        }
      });
    });
  });
}

export async function assertCycle01DockerResourcesAvailable(
  environment: Record<string, string | undefined> = process.env,
  execute: Cycle01DockerCommand = runDocker,
  checkPort: Cycle01PortAvailabilityCheck = assertPortAvailable,
): Promise<void> {
  assertNoDockerEndpointOverrides(environment);
  try {
    await assertLocalDesktopContext(execute);
    const docker = (args: readonly string[]) => execute(['--context', EXPECTED_CONTEXT, ...args]);
    const conflicts: Array<{ args: readonly string[]; message: string }> = [
      {
        args: ['ps', '--all', '--quiet', '--filter', 'name=' + EXPECTED_CONTAINER],
        message: 'A container name conflicts with the dedicated Cycle 01 PostgreSQL container.',
      },
      {
        args: ['ps', '--all', '--quiet', '--filter', 'label=com.movy.project=' + EXPECTED_PROJECT],
        message: 'Docker containers already carry the Cycle 01 project label.',
      },
      {
        args: ['ps', '--all', '--quiet', '--filter', 'publish=' + HOST_PORT],
        message: 'A Docker container already publishes host port 55433.',
      },
      {
        args: ['volume', 'ls', '--quiet', '--filter', 'name=' + EXPECTED_VOLUME],
        message: 'The dedicated Cycle 01 PostgreSQL volume already exists.',
      },
      {
        args: ['volume', 'ls', '--quiet', '--filter', 'label=com.movy.project=' + EXPECTED_PROJECT],
        message: 'Docker volumes already carry the Cycle 01 project label.',
      },
      {
        args: ['network', 'ls', '--quiet', '--filter', 'name=' + EXPECTED_NETWORK],
        message: 'The dedicated Cycle 01 network already exists.',
      },
      {
        args: ['network', 'ls', '--quiet', '--filter', 'label=com.movy.project=' + EXPECTED_PROJECT],
        message: 'Docker networks already carry the Cycle 01 project label.',
      },
    ];
    for (const conflict of conflicts) {
      if (outputLines(await docker(conflict.args)).length > 0) {
        throw new Cycle01DockerTargetError(conflict.message);
      }
    }

    const imageId = (await docker(['image', 'inspect', '--format', '{{.Id}}', EXPECTED_IMAGE])).trim();
    if (!/^sha256:[0-9a-f]{64}$/i.test(imageId)) {
      throw new Cycle01DockerTargetError('The exact Cycle 01 PostgreSQL image is not available locally.');
    }
    await checkPort(HOST_ADDRESS, Number(HOST_PORT));
  } catch (error) {
    if (error instanceof Cycle01DockerTargetError) throw error;
    throw new Cycle01DockerTargetError('Cycle 01 Docker resources or loopback port could not be safely preflighted.');
  }
}

export async function assertCycle01DockerTarget(
  environment: Record<string, string | undefined> = process.env,
  execute: Cycle01DockerCommand = runDocker,
): Promise<void> {
  assertNoDockerEndpointOverrides(environment);
  try {
    await assertLocalDesktopContext(execute);
    const docker = (args: readonly string[]) => execute(['--context', EXPECTED_CONTEXT, ...args]);
    const inspected = parseJson<ContainerInspection[]>(
      await docker(['inspect', '--type', 'container', EXPECTED_CONTAINER]),
    );
    const container = assertContainerInspection(inspected);
    const id = container.Id!;

    assertVolumeInspection(parseJson<DockerVolume[]>(
      await docker(['volume', 'inspect', EXPECTED_VOLUME]),
    ));
    assertNetworkInspection(parseJson<DockerNetwork[]>(
      await docker(['network', 'inspect', EXPECTED_NETWORK]),
    ), id);

    await assertOnlyContainerId(docker, [
      'ps', '--all', '--no-trunc', '--quiet', '--filter', 'label=com.movy.project=' + EXPECTED_PROJECT,
    ], id, 'Unexpected containers share the Cycle 01 project label.');
    await assertOnlyContainerId(docker, [
      'ps', '--all', '--no-trunc', '--quiet', '--filter', 'name=' + EXPECTED_CONTAINER,
    ], id, 'The dedicated Cycle 01 container name is ambiguous.');
    await assertOnlyContainerId(docker, [
      'ps', '--all', '--no-trunc', '--quiet', '--filter', 'publish=' + HOST_PORT,
    ], id, 'Another Docker container conflicts with host port 55433.');
    await assertOnlyContainerId(docker, [
      'ps', '--all', '--no-trunc', '--quiet', '--filter', 'volume=' + EXPECTED_VOLUME,
    ], id, 'The Cycle 01 PostgreSQL volume is attached to another container.');
  } catch (error) {
    if (error instanceof Cycle01DockerTargetError) throw error;
    throw new Cycle01DockerTargetError('Cycle 01 Docker target could not be independently verified.');
  }
}

export const CYCLE01_DOCKER_TARGET = Object.freeze({
  context: EXPECTED_CONTEXT,
  container: EXPECTED_CONTAINER,
  image: EXPECTED_IMAGE,
  host: HOST_ADDRESS,
  hostPort: Number(HOST_PORT),
  containerPort: 5432,
  volume: EXPECTED_VOLUME,
  network: EXPECTED_NETWORK,
});
