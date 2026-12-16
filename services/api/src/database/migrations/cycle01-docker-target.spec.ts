import { readFileSync } from 'node:fs';
import { describe, expect, it, jest } from '@jest/globals';
import {
  assertCycle01DockerResourcesAvailable,
  assertCycle01DockerTarget,
  CYCLE01_DOCKER_TARGET,
  type Cycle01PortAvailabilityCheck,
} from './cycle01-docker-target.js';

const containerId = 'a'.repeat(64);
const otherContainerId = 'b'.repeat(64);
const imageId = 'sha256:' + 'c'.repeat(64);
const container = {
  Id: containerId,
  Name: '/movy-cycle01-postgres',
  Config: {
    Image: 'postgis/postgis:18-3.7',
    Env: ['POSTGRES_DB=movy_test', 'POSTGRES_USER=movy_test'],
    Labels: {
      'com.movy.project': 'movy-cycle01',
      'com.movy.purpose': 'cycle01-synthetic-postgres',
      'com.docker.compose.project': 'movy-cycle01',
      'com.docker.compose.service': 'postgres',
    },
    Healthcheck: {
      Test: ['CMD-SHELL', 'pg_isready -U "${POSTGRES_USER}" -d "${POSTGRES_DB}"'],
    },
  },
  State: { Running: true, Status: 'running', Health: { Status: 'healthy' } },
  HostConfig: {
    PortBindings: { '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: '55433' }] },
    RestartPolicy: { Name: 'no' },
  },
  Mounts: [{ Type: 'volume', Name: 'movy-cycle01-postgres-data', Destination: '/var/lib/postgresql', RW: true }],
  NetworkSettings: {
    Ports: { '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: '55433' }] },
    Networks: { 'movy-cycle01-network': { NetworkID: 'd'.repeat(64) } },
  },
};
const volume = {
  Name: 'movy-cycle01-postgres-data',
  Driver: 'local',
  Labels: {
    'com.movy.project': 'movy-cycle01',
    'com.movy.purpose': 'cycle01-synthetic-postgres-data',
    'com.docker.compose.project': 'movy-cycle01',
    'com.docker.compose.volume': 'postgres-data',
  },
};
const network = {
  Name: 'movy-cycle01-network',
  Driver: 'bridge',
  Scope: 'local',
  Internal: false,
  Labels: {
    'com.movy.project': 'movy-cycle01',
    'com.movy.purpose': 'cycle01-synthetic-postgres-network',
    'com.docker.compose.project': 'movy-cycle01',
    'com.docker.compose.network': 'cycle01',
  },
  Containers: { [containerId]: { Name: 'movy-cycle01-postgres' } },
};

interface TargetOverrides {
  context?: string;
  endpoint?: string;
  containers?: unknown;
  volumes?: unknown;
  networks?: unknown;
  projectContainers?: string;
  namedContainers?: string;
  publishedContainers?: string;
  volumeUsers?: string;
}

function targetCommand(overrides: TargetOverrides = {}) {
  return jest.fn(async (args: readonly string[]) => {
    if (args.includes('show')) return overrides.context ?? 'desktop-linux';
    if (args.includes('context') && args.includes('inspect')) {
      return JSON.stringify([{ Endpoints: { docker: { Host: overrides.endpoint ?? 'npipe:////./pipe/dockerDesktopLinuxEngine' } } }]);
    }
    if (args.includes('--type') && args.includes('container')) return JSON.stringify(overrides.containers ?? [container]);
    if (args.includes('volume') && args.includes('inspect')) return JSON.stringify(overrides.volumes ?? [volume]);
    if (args.includes('network') && args.includes('inspect')) return JSON.stringify(overrides.networks ?? [network]);
    if (args.includes('ps')) {
      if (args.some((item) => item.startsWith('volume='))) return overrides.volumeUsers ?? containerId;
      if (args.some((item) => item.startsWith('publish='))) return overrides.publishedContainers ?? containerId;
      if (args.some((item) => item.startsWith('label=com.movy.project='))) return overrides.projectContainers ?? containerId;
      return overrides.namedContainers ?? containerId;
    }
    throw new Error('Unexpected mocked Docker command.');
  });
}

interface PreflightOverrides {
  context?: string;
  endpoint?: string;
  conflict?: string;
  image?: string;
}

function preflightCommand(overrides: PreflightOverrides = {}) {
  return jest.fn(async (args: readonly string[]) => {
    if (args.includes('show')) return overrides.context ?? 'desktop-linux';
    if (args.includes('context') && args.includes('inspect')) {
      return JSON.stringify([{ Endpoints: { docker: { Host: overrides.endpoint ?? 'npipe:////./pipe/dockerDesktopLinuxEngine' } } }]);
    }
    if (args.includes('image') && args.includes('inspect')) return overrides.image ?? imageId;
    if (overrides.conflict && args.join(' ').includes(overrides.conflict)) return otherContainerId;
    return '';
  });
}

describe('Cycle 01 Docker target proof', () => {
  it('requires the local desktop context and a healthy, exclusive container, volume, network, and loopback publication', async () => {
    const execute = targetCommand();
    await expect(assertCycle01DockerTarget({}, execute)).resolves.toBeUndefined();
    expect(CYCLE01_DOCKER_TARGET).toMatchObject({
      context: 'desktop-linux',
      container: 'movy-cycle01-postgres',
      image: 'postgis/postgis:18-3.7',
      host: '127.0.0.1',
      hostPort: 55433,
      containerPort: 5432,
      volume: 'movy-cycle01-postgres-data',
      network: 'movy-cycle01-network',
    });
    expect(execute).toHaveBeenCalledWith(['--context', 'desktop-linux', 'network', 'inspect', 'movy-cycle01-network']);
  });

  it.each([
    ['wrong context', targetCommand({ context: 'default' })],
    ['remote endpoint', targetCommand({ endpoint: 'tcp://remote.example:2376' })],
    ['container absent', targetCommand({ containers: [] })],
    ['container stopped', targetCommand({ containers: [{ ...container, State: { Running: false, Status: 'exited', Health: { Status: 'starting' } } }] })],
    ['container unhealthy', targetCommand({ containers: [{ ...container, State: { Running: true, Status: 'running', Health: { Status: 'unhealthy' } } }] })],
    [
      'healthcheck does not invoke pg_isready as configured',
      targetCommand({
        containers: [{
          ...container,
          Config: {
            ...container.Config,
            Healthcheck: { Test: ['CMD-SHELL', 'echo pg_isready'] },
          },
        }],
      }),
    ],
    ['database configuration mismatch', targetCommand({ containers: [{ ...container, Config: { ...container.Config, Env: ['POSTGRES_DB=other', 'POSTGRES_USER=movy_test'] } }] })],
    ['database user configuration mismatch', targetCommand({ containers: [{ ...container, Config: { ...container.Config, Env: ['POSTGRES_DB=movy_test', 'POSTGRES_USER=postgres'] } }] })],
    ['wrong host binding', targetCommand({ containers: [{ ...container, HostConfig: { ...container.HostConfig, PortBindings: { '5432/tcp': [{ HostIp: '0.0.0.0', HostPort: '55433' }] } } }] })],
    ['network-side external publication', targetCommand({ containers: [{ ...container, NetworkSettings: { ...container.NetworkSettings, Ports: { '5432/tcp': [{ HostIp: '0.0.0.0', HostPort: '55433' }] } } }] })],
    ['wrong network-side port binding', targetCommand({ containers: [{ ...container, NetworkSettings: { ...container.NetworkSettings, Ports: { '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: '55432' }] } } }] })],
    ['volume absent', targetCommand({ volumes: [] })],
    ['volume labels are not exclusive', targetCommand({ volumes: [{ ...volume, Labels: { ...volume.Labels, 'com.movy.project': 'movy-local' } }] })],
    ['volume attached to another container', targetCommand({ volumeUsers: containerId + '\n' + otherContainerId })],
    ['network absent', targetCommand({ networks: [] })],
    ['network has another attached container', targetCommand({ networks: [{ ...network, Containers: { [containerId]: {}, [otherContainerId]: {} } }] })],
    ['network identity diverges', targetCommand({ networks: [{ ...network, Name: 'movy-local_default' }] })],
    ['network labels are not exclusive', targetCommand({ networks: [{ ...network, Labels: { ...network.Labels, 'com.movy.project': 'movy-local' } }] })],
  ])('rejects %s', async (_label, execute) => {
    await expect(assertCycle01DockerTarget({}, execute)).rejects.toThrow();
  });

  it('rejects Docker endpoint overrides before invoking the command', async () => {
    const execute = targetCommand();
    await expect(assertCycle01DockerTarget({ DOCKER_CONTEXT: 'desktop-linux' }, execute)).rejects.toThrow();
    expect(execute).not.toHaveBeenCalled();
  });

  it('fails preflight when Docker resources are absent only if the local image or loopback port is unavailable', async () => {
    const execute = preflightCommand();
    const checkPort: Cycle01PortAvailabilityCheck = jest.fn(async (host, port) => {
      expect(host).toBe('127.0.0.1');
      expect(port).toBe(55433);
    });
    await expect(assertCycle01DockerResourcesAvailable({}, execute, checkPort)).resolves.toBeUndefined();
    expect(checkPort).toHaveBeenCalledTimes(1);
    expect(execute).toHaveBeenCalledWith(['--context', 'desktop-linux', 'image', 'inspect', '--format', '{{.Id}}', 'postgis/postgis:18-3.7']);
  });

  it.each([
    ['container name', 'name=movy-cycle01-postgres'],
    ['project container label', 'label=com.movy.project=movy-cycle01'],
    ['published port', 'publish=55433'],
    ['named volume', 'name=movy-cycle01-postgres-data'],
    ['project volume label', 'volume ls --quiet --filter label=com.movy.project=movy-cycle01'],
    ['named network', 'name=movy-cycle01-network'],
    ['project network label', 'network ls --quiet --filter label=com.movy.project=movy-cycle01'],
  ])('rejects an existing %s conflict before Compose creation', async (_label, conflict) => {
    const execute = preflightCommand({ conflict });
    const checkPort: Cycle01PortAvailabilityCheck = jest.fn(async () => undefined);
    await expect(assertCycle01DockerResourcesAvailable({}, execute, checkPort)).rejects.toThrow();
    expect(checkPort).not.toHaveBeenCalled();
    expect(execute.mock.calls.some(([args]) => args.includes('image'))).toBe(false);
  });

  it('rejects an occupied loopback port and a missing local image', async () => {
    const portConflict = preflightCommand();
    await expect(assertCycle01DockerResourcesAvailable({}, portConflict, async () => {
      throw new Error('port busy');
    })).rejects.toThrow(/port/i);

    const missingImage = preflightCommand({ image: '' });
    const portProbe = jest.fn(async () => undefined);
    await expect(assertCycle01DockerResourcesAvailable({}, missingImage, portProbe)).rejects.toThrow(/image/i);
    expect(portProbe).not.toHaveBeenCalled();
  });

  it('rejects Docker endpoint overrides during preflight before command execution', async () => {
    const execute = preflightCommand();
    const checkPort: Cycle01PortAvailabilityCheck = jest.fn(async () => undefined);
    await expect(assertCycle01DockerResourcesAvailable({ DOCKER_HOST: '' }, execute, checkPort)).rejects.toThrow();
    expect(execute).not.toHaveBeenCalled();
    expect(checkPort).not.toHaveBeenCalled();
  });

  it('defines the dedicated Compose project, service, healthcheck, loopback port, volume and network without credentials or other services', () => {
    const compose = readFileSync(new URL('../../../../../infrastructure/compose.cycle01.yaml', import.meta.url), 'utf8');
    const interpolationFile = readFileSync(new URL('../../../../../infrastructure/compose.cycle01.env.example', import.meta.url), 'utf8');
    expect(compose).toContain('name: movy-cycle01');
    expect(compose).toContain('image: postgis/postgis:18-3.7');
    expect(compose).toContain('pull_policy: never');
    expect(compose).toContain('container_name: movy-cycle01-postgres');
    expect(compose).toContain('127.0.0.1:55433:5432');
    expect(compose).toContain('POSTGRES_DB: movy_test');
    expect(compose).toContain('POSTGRES_USER: movy_test');
    expect(compose).toContain('MOVY_CYCLE01_POSTGRES_PASSWORD:?');
    expect(compose).toContain('pg_isready');
    expect(compose).toContain('restart: "no"');
    expect(compose).toContain('name: movy-cycle01-postgres-data');
    expect(compose).toContain('name: movy-cycle01-network');
    expect(compose).toContain('com.movy.project: movy-cycle01');
    expect(compose).toContain('com.movy.purpose: cycle01-synthetic-postgres');
    expect(compose).not.toMatch(/^\s+redis:/im);
    expect(compose).not.toContain('0.0.0.0');
    expect(compose).not.toMatch(/migration:run|synchronize:/i);
    const passwordInterpolation = compose.match(/^[ \t]*POSTGRES_PASSWORD:[ \t]*(.*)$/m)?.[1];
    expect(passwordInterpolation).toBe('${MOVY_CYCLE01_POSTGRES_PASSWORD:?Set MOVY_CYCLE01_POSTGRES_PASSWORD in the current process}');
    expect(interpolationFile).not.toMatch(/^\s*[A-Za-z_][A-Za-z0-9_]*\s*=/m);
  });

  it('keeps the Docker proof in the authorization harness before DataSource creation or initialization', () => {
    const harnessSource = readFileSync(
      new URL('../../../test/cycle01-authorization.harness.ts', import.meta.url),
      'utf8',
    );
    const dockerPreflight = harnessSource.indexOf('await assertCycle01DockerTarget(process.env);');
    const dataSourceCreation = harnessSource.indexOf('dataSource = new DataSource(options);');
    const dataSourceInitialization = harnessSource.indexOf('await initializeCycle01DataSource(dataSource');
    expect(dockerPreflight).toBeGreaterThanOrEqual(0);
    expect(dockerPreflight).toBeLessThan(dataSourceCreation);
    expect(dockerPreflight).toBeLessThan(dataSourceInitialization);
  });
});
