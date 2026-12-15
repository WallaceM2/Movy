'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const {
  BOOTSTRAP_KEYS,
  CYCLE01_CHILD_DEADLINE_MS,
  LAUNCH_PIPE_KEY,
  LEASE_DIRECTORY_SCRIPT,
  acquireCloneLease,
  buildJestInvocation,
  cloneLeasePaths,
  consumeCycle01LaunchProof,
  finalizeCloneLease,
  requireAuthorizedCycle01PowerShellParent,
  requireCycle01CloneId,
  requireCycle01LaunchPipeName,
  requireCycle01Url,
  requireNoSharedConnectionEnvironment,
  requireSafeBootstrapEnvironment,
  resolvePersistentCloneStateDirectory,
  runCycle01Authorization,
  verifyAuthorizedCycle01PowerShellParent,
  withIsolatedCycle01Environment,
} = require('./run-cycle01-authorization.cjs');

const apiRoot = path.resolve(__dirname, '..');
const launcherPath = path.join(__dirname, 'run-cycle01-authorization.ps1');
const syntheticCloneId = '3a96b0c2-9ce7-4d11-86af-44d6b45f2c08';
const syntheticUrl = 'postgresql://movy_test:synthetic@127.0.0.1:55433/movy_test';

function pipeName(index = 1) {
  return 'movy-cycle01-' + index.toString(16).padStart(32, '0');
}

function validEnvironment(overrides = {}) {
  return {
    MOVY_CYCLE01_DATABASE_URL: syntheticUrl,
    MOVY_CYCLE01_CLONE_ID: syntheticCloneId,
    [LAUNCH_PIPE_KEY]: pipeName(),
    ...overrides,
  };
}

function temporaryDirectory() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'movy-cycle01-runner-test-'));
}

function fakeProofConnection(challenge = 'b6a5e164cb7c4c3f95b845cbebdf02d1', answer = 'ACCEPTED') {
  let requestLine;
  return {
    get requestLine() { return requestLine; },
    connect: () => {
      const socket = new EventEmitter();
      socket.setEncoding = () => undefined;
      socket.setTimeout = () => undefined;
      socket.destroy = () => undefined;
      socket.write = (value) => {
        requestLine = String(value);
        queueMicrotask(() => socket.emit('data', answer + '\n'));
        return true;
      };
      queueMicrotask(() => socket.emit('data', 'CHALLENGE|' + challenge + '\n'));
      return socket;
    },
  };
}

test('requires dedicated URL and clone UUID without echoing either value', () => {
  assert.throws(() => requireCycle01Url({}), /MOVY_CYCLE01_DATABASE_URL/);
  assert.doesNotThrow(() => requireCycle01Url(validEnvironment()));
  assert.throws(() => requireCycle01CloneId({}), /MOVY_CYCLE01_CLONE_ID/);
  assert.throws(() => requireCycle01CloneId({ MOVY_CYCLE01_CLONE_ID: 'shared-marker' }), /MOVY_CYCLE01_CLONE_ID/);
  assert.doesNotThrow(() => requireCycle01CloneId(validEnvironment()));
  assert.doesNotThrow(() => requireCycle01LaunchPipeName(validEnvironment()));
  assert.throws(() => requireCycle01LaunchPipeName({ [LAUNCH_PIPE_KEY]: 'forged-context' }), /one-use PowerShell launch channel/);
});

test('refuses each Node preload, dotenv configuration, and module-path override', () => {
  for (const key of BOOTSTRAP_KEYS) {
    assert.throws(
      () => requireSafeBootstrapEnvironment({ [key]: 'unsafe-setting' }),
      /preloads, module-path overrides, and dotenv configuration/,
    );
  }
});

test('refuses shared PostgreSQL, Redis, and libpq variables before Jest starts', () => {
  for (const key of [
    'DATABASE_URL',
    'MOVY_TEST_DATABASE_URL',
    'MOVY_TEST_REDIS_URL',
    'REDIS_URL',
    'REDIS_HOST',
    'PGHOST',
    'PGPASSWORD',
    'PGSERVICE',
  ]) {
    assert.throws(
      () => requireNoSharedConnectionEnvironment({ [key]: 'shared-setting' }),
      /shared database, Redis, or libpq/,
    );
  }
  assert.doesNotThrow(() => requireNoSharedConnectionEnvironment({}));
});

test('refuses direct CJS execution even when the former environment context is forged', async () => {
  let spawnCalled = false;
  const diagnostics = [];
  const environment = {
    MOVY_CYCLE01_DATABASE_URL: syntheticUrl,
    MOVY_CYCLE01_CLONE_ID: syntheticCloneId,
    MOVY_CYCLE01_LAUNCH_CONTEXT: 'c562c58e-a4c8-48d4-a107-34e632a50b57',
  };
  const result = await runCycle01Authorization({
    environment,
    writeError: (message) => diagnostics.push(message),
    spawn: () => { spawnCalled = true; return { status: 0 }; },
  });

  assert.equal(result, 2);
  assert.equal(spawnCalled, false);
  assert.match(diagnostics.join(''), /one-use PowerShell launch proof/);
  assert.equal(diagnostics.join('').includes(syntheticUrl), false);
  assert.equal(diagnostics.join('').includes(syntheticCloneId), false);
});

test('rejects missing, invalid, failed, and reused launch proofs before Jest', async () => {
  let spawnCalled = false;
  const missing = await runCycle01Authorization({
    environment: { MOVY_CYCLE01_DATABASE_URL: syntheticUrl, MOVY_CYCLE01_CLONE_ID: syntheticCloneId },
    authorizeParent: () => undefined,
    writeError: () => undefined,
    spawn: () => { spawnCalled = true; return { status: 0 }; },
  });
  assert.equal(missing, 2);

  const invalid = await runCycle01Authorization({
    environment: validEnvironment({ [LAUNCH_PIPE_KEY]: 'not-a-pipe-name' }),
    authorizeParent: () => undefined,
    writeError: () => undefined,
    spawn: () => { spawnCalled = true; return { status: 0 }; },
  });
  assert.equal(invalid, 2);

  const pipe = fakeProofConnection();
  const environment = validEnvironment({ [LAUNCH_PIPE_KEY]: pipeName(2) });
  await consumeCycle01LaunchProof({
    environment,
    platform: 'win32',
    connect: pipe.connect,
  });
  assert.match(pipe.requestLine, new RegExp('^PROOF\\|' + syntheticCloneId + '\\|' + process.pid + '\\|'));

  await assert.rejects(
    consumeCycle01LaunchProof({
      environment,
      platform: 'win32',
      connect: pipe.connect,
    }),
    /already consumed/,
  );
  assert.equal(spawnCalled, false);
});

test('rejects a launch channel response not approved for the clone', async () => {
  const environment = validEnvironment({ [LAUNCH_PIPE_KEY]: pipeName(3) });
  const pipe = fakeProofConnection('118b8ecfe88c45de83b83c35a822ed58', 'DENIED');
  await assert.rejects(
    consumeCycle01LaunchProof({
      environment,
      platform: 'win32',
      connect: pipe.connect,
    }),
    /missing, invalid, reused, or incompatible/,
  );
});

test('accepts only the direct PowerShell -NoProfile process running the exact authorization launcher', () => {
  const authorizedLauncher = 'C:\\MOVY Worktree\\services\\api\\scripts\\run-cycle01-authorization.ps1';
  assert.doesNotThrow(() => requireAuthorizedCycle01PowerShellParent({
    name: 'pwsh.exe',
    commandLine: 'pwsh.exe -NoProfile -NonInteractive -File "C:\\MOVY Worktree\\services\\api\\scripts\\run-cycle01-authorization.ps1"',
  }, authorizedLauncher));
  assert.throws(() => requireAuthorizedCycle01PowerShellParent({
    name: 'node.exe',
    commandLine: 'node.exe runner.cjs',
  }, authorizedLauncher), /direct child of the PowerShell -NoProfile authorization launcher/);
  assert.throws(() => requireAuthorizedCycle01PowerShellParent({
    name: 'powershell.exe',
    commandLine: 'powershell.exe -NoProfile -Command "node run-cycle01-authorization.cjs"',
  }, authorizedLauncher), /direct child of the PowerShell -NoProfile authorization launcher/);
  assert.throws(() => requireAuthorizedCycle01PowerShellParent({
    name: 'powershell.exe',
    commandLine: 'powershell.exe -NoProfile -File "C:\\MOVY Worktree\\services\\api\\scripts\\other.ps1"',
  }, authorizedLauncher), /direct child of the PowerShell -NoProfile authorization launcher/);
});

test('verifies the parent through a PowerShell probe with a minimal environment', () => {
  let observed;
  const result = verifyAuthorizedCycle01PowerShellParent({
    processId: 1234,
    environment: {
      SystemRoot: 'C:\\Windows',
      PATH: 'C:\\Windows\\System32',
      MOVY_CYCLE01_DATABASE_URL: syntheticUrl,
      MOVY_CYCLE01_CLONE_ID: syntheticCloneId,
      TEMP: 'C:\\volatile-a',
      TMP: 'C:\\volatile-b',
    },
    spawn: (command, args, options) => {
      observed = { command, args, options };
      return { status: 0, stdout: 'MOVY_CYCLE01_PARENT_OK\n' };
    },
  });

  assert.equal(result, undefined);
  assert.equal(observed.command, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  assert.ok(observed.args.includes('-NoProfile'));
  assert.equal(observed.options.env.MOVY_CYCLE01_DATABASE_URL, undefined);
  assert.equal(observed.options.env.MOVY_CYCLE01_CLONE_ID, undefined);
  assert.equal(observed.options.timeout, 5_000);
  assert.match(observed.args[3], /run-cycle01-authorization\.ps1/);
  assert.match(observed.args[3], /-File/);
  assert.throws(() => verifyAuthorizedCycle01PowerShellParent({
    processId: 1234,
    environment: { SystemRoot: 'C:\\Windows' },
    spawn: () => ({ status: 12, stdout: '' }),
  }), /could not confirm its direct PowerShell/);
});

test('isolates the Jest child and restores caller environment including launch pipe', () => {
  const environment = validEnvironment({
    DATABASE_URL: 'shared-database-placeholder',
    MOVY_TEST_DATABASE_URL: 'shared-test-placeholder',
    MOVY_TEST_REDIS_URL: 'shared-redis-placeholder',
    PGHOST: 'remote-host',
    PGHOSTADDR: '203.0.113.4',
    PGPASSFILE: 'unrelated-passfile',
    REDIS_URL: 'redis://remote.invalid',
    NODE_OPTIONS: '--require dotenv/config',
    NODE_PATH: 'unsafe-modules',
    DOTENV_CONFIG_PATH: 'unsafe-dotenv-path',
    NODE_ENV: 'development',
    MOVY_CYCLE01_RUN_HTTP: 'previous',
  });
  const before = { ...environment };

  const result = withIsolatedCycle01Environment(() => {
    for (const key of [
      'DATABASE_URL',
      'MOVY_TEST_DATABASE_URL',
      'MOVY_TEST_REDIS_URL',
      'REDIS_URL',
      'PGHOST',
      'PGHOSTADDR',
      'PGPASSFILE',
      'NODE_OPTIONS',
      'NODE_PATH',
      'DOTENV_CONFIG_PATH',
      'MOVY_CYCLE01_LAUNCH_CONTEXT',
      LAUNCH_PIPE_KEY,
    ]) {
      assert.equal(environment[key], undefined, key + ' must not reach Jest');
    }
    assert.equal(environment.MOVY_CYCLE01_DATABASE_URL, syntheticUrl);
    assert.equal(environment.MOVY_CYCLE01_CLONE_ID, syntheticCloneId);
    assert.equal(environment.NODE_ENV, 'test');
    assert.equal(environment.MOVY_CYCLE01_RUN_HTTP, '1');
    return 'child-result';
  }, environment);

  assert.equal(result, 'child-result');
  assert.deepEqual(environment, before);
});

test('restores caller environment when child creation throws', () => {
  const environment = validEnvironment({
    DATABASE_URL: 'shared-placeholder',
    NODE_ENV: 'development',
  });
  const before = { ...environment };

  assert.throws(() => withIsolatedCycle01Environment(() => {
    throw new Error('synthetic spawn failure');
  }, environment), /synthetic spawn failure/);
  assert.deepEqual(environment, before);
});

test('persistent state resolver uses the Windows known folder, not TEMP or TMP', () => {
  for (const [temp, tmp] of [['D:\\ephemeral-one', 'E:\\ephemeral-two'], ['F:\\another-temp', 'G:\\other-temp']]) {
    const result = resolvePersistentCloneStateDirectory({
      environment: { SystemRoot: 'C:\\Windows', TEMP: temp, TMP: tmp },
      spawn: (command, args, options) => {
        assert.equal(command, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
        assert.ok(args.includes(LEASE_DIRECTORY_SCRIPT));
        assert.equal(options.timeout, 5_000);
        return { status: 0, stdout: 'C:\\Users\\Test\\AppData\\Local\\MOVY-Cycle01-AuthorizationLeases\n' };
      },
    });
    assert.equal(result, 'C:\\Users\\Test\\AppData\\Local\\MOVY-Cycle01-AuthorizationLeases');
  }

  const script = fs.readFileSync(LEASE_DIRECTORY_SCRIPT, 'utf8');
  assert.match(script, /GetFolderPath\(\[System\.Environment\+SpecialFolder\]::LocalApplicationData\)/);
  assert.match(script, /SetAccessRuleProtection\(\$true,\s*\$false\)/);
  assert.match(script, /ReparsePoint/);
  assert.match(script, /TEMP/);
  assert.match(script, /TMP/);
});

test('fails closed when persistent state preparation, validation, or permissions fail', async () => {
  const stateDirectory = temporaryDirectory();
  try {
    assert.throws(() => resolvePersistentCloneStateDirectory({
      environment: { SystemRoot: 'C:\\Windows' },
      spawn: () => ({ status: 1, stdout: '', stderr: 'sensitive-path' }),
    }), /could not be prepared or validated/);

    const paths = cloneLeasePaths(syntheticCloneId, stateDirectory);
    assert.throws(() => acquireCloneLease(syntheticCloneId, stateDirectory, {
      validateDirectory: () => false,
    }), /could not be validated/);
    assert.equal(fs.existsSync(paths.activePath), false);

    assert.throws(() => acquireCloneLease(syntheticCloneId, stateDirectory, {
      fileSystem: { ...fs, openSync: () => { throw new Error('private path'); } },
    }), /persistent lease could not be written/);
  } finally {
    fs.rmSync(stateDirectory, { recursive: true, force: true });
  }
});

test('leaves a blocking active lease when file writing fails after atomic creation', () => {
  const stateDirectory = temporaryDirectory();
  try {
    const paths = cloneLeasePaths(syntheticCloneId, stateDirectory);
    const fileSystem = {
      ...fs,
      writeSync: () => { throw new Error('synthetic write failure'); },
    };
    assert.throws(() => acquireCloneLease(syntheticCloneId, stateDirectory, { fileSystem }), /persistent lease could not be written/);
    assert.equal(fs.existsSync(paths.activePath), true);
    assert.throws(() => acquireCloneLease(syntheticCloneId, stateDirectory), /already in use/);
  } finally {
    fs.rmSync(stateDirectory, { recursive: true, force: true });
  }
});

test('targets only the dedicated authorization harness and never loads dotenv', () => {
  const invocation = buildJestInvocation(apiRoot);
  assert.equal(invocation.command, process.execPath);
  assert.ok(invocation.args.includes(path.resolve(apiRoot, 'jest.cycle01-authorization.config.cjs')));
  assert.ok(invocation.args.includes(path.resolve(apiRoot, 'test/cycle01-authorization.harness.ts')));
  assert.ok(!invocation.args.includes('./jest.integration.config.cjs'));

  const apiPackage = JSON.parse(fs.readFileSync(path.join(apiRoot, 'package.json'), 'utf8'));
  assert.equal(apiPackage.scripts['test:authorization:cycle01'], undefined);

  const config = require('../jest.cycle01-authorization.config.cjs');
  assert.deepEqual(config.setupFiles, []);
  assert.deepEqual(config.setupFilesAfterEnv, []);
  assert.deepEqual(config.testMatch, ['**/cycle01-authorization.harness.ts']);

  const runnerSource = fs.readFileSync(path.join(__dirname, 'run-cycle01-authorization.cjs'), 'utf8');
  const safetySource = fs.readFileSync(path.join(apiRoot, 'src/database/migrations/cycle01-authorization-safety.ts'), 'utf8');
  const harnessSource = fs.readFileSync(path.join(apiRoot, 'test/cycle01-authorization.harness.ts'), 'utf8');
  assert.doesNotMatch(runnerSource, /environment\.cjs|dotenv\/config|setup-integration-environment/);
  assert.doesNotMatch(safetySource, /MigrationExecutor|executeMigration|runMigrations/);
  assert.doesNotMatch(harnessSource, /MigrationExecutor|executeMigration|runMigrations/);
  assert.match(safetySource, /migrationsRun:\s*false/);
  assert.match(safetySource, /synchronize:\s*false/);
  assert.match(runnerSource, /if\s*\(require\.main\s*===\s*module\)/);
  assert.match(runnerSource, /await verifyLaunchProof/);
});

test('passes Jest exit code zero and persists a one-run completion marker', async () => {
  const stateDirectory = temporaryDirectory();
  try {
    const environment = validEnvironment({ NODE_ENV: 'development' });
    const before = { ...environment };
    let observedOptions;
    const result = await runCycle01Authorization({
      environment,
      authorizeParent: () => undefined,
      verifyLaunchProof: async () => undefined,
      writeError: () => undefined,
      stateDirectory,
      validateDirectory: () => true,
      spawn: (_command, _args, options) => {
        observedOptions = options;
        assert.equal(options.env.MOVY_CYCLE01_DATABASE_URL, syntheticUrl);
        assert.equal(options.env.MOVY_CYCLE01_CLONE_ID, syntheticCloneId);
        assert.equal(options.env[LAUNCH_PIPE_KEY], undefined);
        assert.equal(options.env.NODE_ENV, 'test');
        assert.equal(options.env.MOVY_CYCLE01_RUN_HTTP, '1');
        return { status: 0 };
      },
    });

    assert.equal(result, 0);
    assert.equal(observedOptions.timeout, CYCLE01_CHILD_DEADLINE_MS);
    assert.equal(observedOptions.killSignal, 'SIGTERM');
    assert.deepEqual(environment, before);
    const paths = cloneLeasePaths(syntheticCloneId, stateDirectory);
    assert.equal(fs.existsSync(paths.activePath), false);
    assert.equal(fs.existsSync(paths.blockedPath), false);
    assert.equal(fs.readFileSync(paths.completedPath, 'utf8'), 'completed-clean\n');

    const secondRun = await runCycle01Authorization({
      environment: validEnvironment(),
      authorizeParent: () => undefined,
      verifyLaunchProof: async () => undefined,
      writeError: () => undefined,
      stateDirectory,
      validateDirectory: () => true,
      spawn: () => { throw new Error('Jest must not run a second time for one clone.'); },
    });
    assert.equal(secondRun, 2);
  } finally {
    fs.rmSync(stateDirectory, { recursive: true, force: true });
  }
});

test('passes Jest exit code 23 unchanged and leaves a permanent block marker', async () => {
  const stateDirectory = temporaryDirectory();
  try {
    let spawnCount = 0;
    const spawn = () => {
      spawnCount += 1;
      return { status: 23 };
    };

    assert.equal(await runCycle01Authorization({
      environment: validEnvironment(),
      authorizeParent: () => undefined,
      verifyLaunchProof: async () => undefined,
      writeError: () => undefined,
      spawn,
      stateDirectory,
      validateDirectory: () => true,
    }), 23);

    const paths = cloneLeasePaths(syntheticCloneId, stateDirectory);
    assert.equal(fs.existsSync(paths.blockedPath), true);
    assert.equal(fs.existsSync(paths.activePath), false);
    assert.equal(fs.readFileSync(paths.blockedPath, 'utf8'), 'blocked\n');
    assert.equal(path.basename(paths.blockedPath).includes(syntheticCloneId), false);

    assert.equal(await runCycle01Authorization({
      environment: validEnvironment(),
      authorizeParent: () => undefined,
      verifyLaunchProof: async () => undefined,
      writeError: () => undefined,
      spawn,
      stateDirectory,
      validateDirectory: () => true,
    }), 2);
    assert.equal(spawnCount, 1);
  } finally {
    fs.rmSync(stateDirectory, { recursive: true, force: true });
  }
});

test('preserves the active lease if writing the block marker fails', () => {
  const stateDirectory = temporaryDirectory();
  try {
    const lease = acquireCloneLease(syntheticCloneId, stateDirectory);
    const result = finalizeCloneLease(lease, 23, {
      validateDirectory: () => true,
      fileSystem: {
        ...fs,
        openSync: (filePath, flags, mode) => {
          if (filePath === lease.blockedPath) throw new Error('synthetic disk failure');
          return fs.openSync(filePath, flags, mode);
        },
      },
    });
    assert.equal(result, false);
    assert.equal(fs.existsSync(lease.activePath), true);
    assert.equal(fs.existsSync(lease.blockedPath), false);
  } finally {
    fs.rmSync(stateDirectory, { recursive: true, force: true });
  }
});

test('blocks clone reuse after timeout and leaves a permanent marker', async () => {
  const stateDirectory = temporaryDirectory();
  try {
    let spawnCount = 0;
    const timedOut = await runCycle01Authorization({
      environment: validEnvironment(),
      authorizeParent: () => undefined,
      verifyLaunchProof: async () => undefined,
      writeError: () => undefined,
      stateDirectory,
      validateDirectory: () => true,
      spawn: () => {
        spawnCount += 1;
        return { error: Object.assign(new Error('synthetic timeout'), { code: 'ETIMEDOUT' }), status: null };
      },
    });

    assert.equal(timedOut, 1);
    const paths = cloneLeasePaths(syntheticCloneId, stateDirectory);
    assert.equal(fs.existsSync(paths.blockedPath), true);
    assert.equal(fs.existsSync(paths.activePath), false);

    assert.equal(await runCycle01Authorization({
      environment: validEnvironment(),
      authorizeParent: () => undefined,
      verifyLaunchProof: async () => undefined,
      writeError: () => undefined,
      stateDirectory,
      validateDirectory: () => true,
      spawn: () => {
        spawnCount += 1;
        return { status: 0 };
      },
    }), 2);
    assert.equal(spawnCount, 1);
  } finally {
    fs.rmSync(stateDirectory, { recursive: true, force: true });
  }
});

test('an unfinalized active lease blocks after simulated abrupt process termination', () => {
  const stateDirectory = temporaryDirectory();
  try {
    const firstProcessLease = acquireCloneLease(syntheticCloneId, stateDirectory);
    assert.equal(fs.existsSync(firstProcessLease.activePath), true);
    assert.throws(() => acquireCloneLease(syntheticCloneId, stateDirectory), /already in use/);
  } finally {
    fs.rmSync(stateDirectory, { recursive: true, force: true });
  }
});

test('refuses invalid state entries rather than clearing or reusing them', () => {
  const stateDirectory = temporaryDirectory();
  try {
    const paths = cloneLeasePaths(syntheticCloneId, stateDirectory);
    fs.writeFileSync(paths.blockedPath, 'invalid\n', { flag: 'wx' });
    assert.throws(() => acquireCloneLease(syntheticCloneId, stateDirectory), /blocked or has already completed/);
    assert.equal(fs.readFileSync(paths.blockedPath, 'utf8'), 'invalid\n');
  } finally {
    fs.rmSync(stateDirectory, { recursive: true, force: true });
  }
});

test('refuses concurrent clone lease acquisition atomically', () => {
  const stateDirectory = temporaryDirectory();
  try {
    const first = acquireCloneLease(syntheticCloneId, stateDirectory);
    assert.throws(() => acquireCloneLease(syntheticCloneId, stateDirectory), /already in use/);
    assert.equal(fs.existsSync(first.activePath), true);
  } finally {
    fs.rmSync(stateDirectory, { recursive: true, force: true });
  }
});

test('rejects Node or pnpm ancestry before starting the runner', { skip: process.platform !== 'win32' }, () => {
  const result = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', launcherPath],
    {
      env: {
        ...process.env,
        MOVY_CYCLE01_DATABASE_URL: syntheticUrl,
        MOVY_CYCLE01_CLONE_ID: syntheticCloneId,
      },
      encoding: 'utf8',
      timeout: 10_000,
      windowsHide: true,
    },
  );
  assert.notEqual(result.status, 0);
  const output = (result.stdout || '') + (result.stderr || '');
  assert.equal(output.includes(syntheticCloneId), false);
  assert.equal(output.includes(syntheticUrl), false);
});

test('launcher source cleans bootstrap before Node, restores it, and documents the supported invocation', () => {
  const launcher = fs.readFileSync(launcherPath, 'utf8');
  const documentation = fs.readFileSync(path.join(apiRoot, '../../docs/phase2-cycle01.md'), 'utf8');

  assert.match(launcher, /-NoProfile/);
  assert.match(launcher, /Win32_Process/);
  assert.match(launcher, /allowedImmediateParents/);
  assert.match(launcher, /nodeRuntimes/);
  assert.match(launcher, /NamedPipeServerStream/);
  assert.match(launcher, /GetNamedPipeClientProcessId/);
  assert.match(launcher, /MOVY_CYCLE01_LAUNCH_PIPE/);
  assert.match(launcher, /finally\s*\{[\s\S]*SetEnvironmentVariable\(\$name, \$previousValues\[\$name\], 'Process'\)/);
  assert.match(launcher, /if\s*\(\$null\s*-ne\s*\$LASTEXITCODE\)\s*\{\s*\$exitCode\s*=\s*\[int\]\$LASTEXITCODE/);
  assert.match(launcher, /exit \$exitCode\s*$/);
  assert.doesNotMatch(launcher, /Get-Content[^\r\n]*\.env|dotenv\/config|\&\s+pnpm(?:\s|$)|\&\s+npm(?:\s|$)/);
  assert.match(documentation, /powershell\.exe -NoProfile/);
  assert.match(documentation, /directly|direta/i);
  assert.match(documentation, /perfil|profile/i);
});

test('a failed PowerShell proof handshake cannot be treated as a successful launch', () => {
  const launcher = fs.readFileSync(launcherPath, 'utf8');
  assert.match(launcher, /if\s*\(-not\s*\$proofAccepted\)/);
  assert.match(launcher, /if\s*\(\$exitCode\s*-eq\s*0\)\s*\{\s*\$exitCode\s*=\s*1/);
});
