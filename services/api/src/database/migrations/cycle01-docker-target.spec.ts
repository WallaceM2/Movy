import { readFileSync } from 'node:fs';
import { describe, expect, it, jest } from '@jest/globals';
import {
  assertCycle01DockerTarget,
  CYCLE01_DOCKER_TARGET,
  type Cycle01DockerCommand,
} from './cycle01-docker-target.js';

const container = {
  Id: 'a'.repeat(64),
  Name: '/movy-cycle01-postgres',
  Config: { Image: 'postgis/postgis:18-3.7' },
  State: { Running: true, Status: 'running' },
  HostConfig: { PortBindings: { '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: '55433' }] } },
  NetworkSettings: { Ports: { '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: '55433' }] } },
};
const wrongPortContainer = {
  ...container,
  HostConfig: { PortBindings: { '5432/tcp': [{ HostIp: '0.0.0.0', HostPort: '55432' }] } },
};
function command(overrides: {
  context?: string;
  endpoint?: string;
  inspected?: unknown;
} = {}): Cycle01DockerCommand {
  return jest.fn(async (args: readonly string[]) => {
    if (args.includes('show')) return overrides.context ?? 'desktop-linux';
    if (args.includes('context') && args.includes('inspect')) {
      return JSON.stringify([{ Endpoints: { docker: { Host: overrides.endpoint ?? 'npipe:////./pipe/dockerDesktopLinuxEngine' } } }]);
    }
    return JSON.stringify(overrides.inspected ?? [container]);
  });
}

describe('Cycle 01 Docker target proof', () => {
  it('requires the local desktop context and the dedicated container loopback publication', async () => {
    const execute = command();
    await expect(assertCycle01DockerTarget({}, execute)).resolves.toBeUndefined();
    expect(execute).toHaveBeenCalledTimes(3);
    expect(execute).toHaveBeenLastCalledWith(['--context', 'desktop-linux', 'inspect', '--type', 'container', 'movy-cycle01-postgres']);
    expect(CYCLE01_DOCKER_TARGET).toMatchObject({ host: '127.0.0.1', hostPort: 55433, containerPort: 5432 });
  });

  it.each([
    ['wrong context', command({ context: 'default' })],
    ['remote endpoint', command({ endpoint: 'tcp://remote.example:2376' })],
    ['container absent', command({ inspected: [] })],
    ['wrong port binding', command({ inspected: [wrongPortContainer] })],
    ['wrong container', command({ inspected: [{ ...container, Name: '/movy-local-postgres-1' }] })],
    ['stopped container', command({ inspected: [{ ...container, State: { Running: false, Status: 'exited' } }] })],
    ['multiple containers', command({ inspected: [container, container] })],
  ])('rejects %s', async (_label, execute) => {
    await expect(assertCycle01DockerTarget({}, execute)).rejects.toThrow();
  });

  it('rejects Docker endpoint overrides before invoking the command', async () => {
    const execute = command();
    await expect(assertCycle01DockerTarget({ DOCKER_CONTEXT: 'desktop-linux' }, execute)).rejects.toThrow();
    expect(execute).not.toHaveBeenCalled();
  });

  it('executes the mocked Docker proof in the authorization harness before DataSource creation or initialization', () => {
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
