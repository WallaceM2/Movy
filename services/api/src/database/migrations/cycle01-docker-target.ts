import { execFile } from 'node:child_process';

const EXPECTED_CONTEXT = 'desktop-linux';
const EXPECTED_ENGINE_PIPE = 'npipe:////./pipe/dockerDesktopLinuxEngine';
const EXPECTED_CONTAINER = 'movy-cycle01-postgres';
const EXPECTED_IMAGE = 'postgis/postgis:18-3.7';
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

export class Cycle01DockerTargetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'Cycle01DockerTargetError';
  }
}

export type Cycle01DockerCommand = (args: readonly string[]) => Promise<string>;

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
  };
  State?: {
    Running?: boolean;
    Status?: string;
  };
  HostConfig?: {
    PortBindings?: Record<string, PortBinding[] | null> | null;
  };
  NetworkSettings?: {
    Ports?: Record<string, PortBinding[] | null> | null;
  };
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

function isLocalDesktopPipe(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  return value.replaceAll('\\', '/').toLowerCase() === EXPECTED_ENGINE_PIPE.toLowerCase();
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

function assertContainerInspection(value: unknown): void {
  if (!Array.isArray(value) || value.length !== 1) {
    throw new Cycle01DockerTargetError('Docker did not identify exactly one Cycle 01 PostgreSQL container.');
  }

  const container = value[0] as ContainerInspection | undefined;
  if (
    !container
    || typeof container.Id !== 'string'
    || !/^[0-9a-f]{64}$/i.test(container.Id)
    || container.Name !== '/' + EXPECTED_CONTAINER
    || container.Config?.Image !== EXPECTED_IMAGE
    || container.State?.Running !== true
    || container.State.Status !== 'running'
  ) {
    throw new Cycle01DockerTargetError('The dedicated Cycle 01 PostgreSQL container identity is invalid.');
  }

  assertOneLoopbackBinding(container.HostConfig?.PortBindings);
  assertOneLoopbackBinding(container.NetworkSettings?.Ports);
}

export async function assertCycle01DockerTarget(
  environment: Record<string, string | undefined> = process.env,
  execute: Cycle01DockerCommand = runDocker,
): Promise<void> {
  if (DOCKER_ENDPOINT_OVERRIDES.some((key) => Object.prototype.hasOwnProperty.call(environment, key))) {
    throw new Cycle01DockerTargetError('Docker host/context overrides are not allowed for the Cycle 01 target check.');
  }

  try {
    const contextName = (await execute(['context', 'show'])).trim();
    if (contextName !== EXPECTED_CONTEXT) {
      throw new Cycle01DockerTargetError('Docker context is not the local desktop-linux context.');
    }

    const contexts = parseJson<DockerContext[]>(
      await execute(['context', 'inspect', EXPECTED_CONTEXT]),
    );
    if (
      !Array.isArray(contexts)
      || contexts.length !== 1
      || !isLocalDesktopPipe(contexts[0]?.Endpoints?.docker?.Host)
    ) {
      throw new Cycle01DockerTargetError('Docker context does not point to the local Docker Desktop Linux Engine.');
    }

    const inspection = parseJson<ContainerInspection[]>(
      await execute([
        '--context',
        EXPECTED_CONTEXT,
        'inspect',
        '--type',
        'container',
        EXPECTED_CONTAINER,
      ]),
    );
    assertContainerInspection(inspection);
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
});
