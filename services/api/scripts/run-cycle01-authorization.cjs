'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SHARED_CONNECTION_KEYS = [
  'DATABASE_URL',
  'MOVY_TEST_DATABASE_URL',
  'MOVY_TEST_REDIS_URL',
  'REDIS_URL',
  'REDIS_HOST',
  'REDIS_PORT',
  'REDIS_DB',
  'PGHOST',
  'PGHOSTADDR',
  'PGPORT',
  'PGAPPNAME',
  'PGCONNECT_TIMEOUT',
  'PGDATABASE',
  'PGUSER',
  'PGPASSWORD',
  'PGPASSFILE',
  'PGSSLMODE',
  'PGSSLCERT',
  'PGSSLKEY',
  'PGSSLROOTCERT',
  'PGSSLCRL',
  'PGCHANNELBINDING',
  'PGTARGETSESSIONATTRS',
  'PGSERVICE',
  'PGSERVICEFILE',
  'PGOPTIONS',
];
const BOOTSTRAP_KEYS = [
  'NODE_OPTIONS',
  'NODE_PATH',
  'DOTENV_CONFIG_PATH',
  'DOTENV_CONFIG_ENCODING',
  'DOTENV_CONFIG_DEBUG',
  'DOTENV_CONFIG_OVERRIDE',
  'DOTENV_CONFIG_QUIET',
  'DOTENV_CONFIG',
  'DOTENV_KEY',
  'DOTENV_PRIVATE_KEY',
  'MOVY_CYCLE01_LAUNCH_CONTEXT',
];
const LAUNCH_PIPE_KEY = 'MOVY_CYCLE01_LAUNCH_PIPE';
const CHILD_ONLY_KEYS = [
  ...SHARED_CONNECTION_KEYS,
  ...BOOTSTRAP_KEYS,
  'NODE_ENV',
  'MOVY_CYCLE01_RUN_HTTP',
  LAUNCH_PIPE_KEY,
];
const CYCLE01_CLONE_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CYCLE01_LAUNCH_PIPE_PATTERN = /^movy-cycle01-[0-9a-f]{32}$/i;
const CYCLE01_LAUNCH_PROOF_TIMEOUT_MS = 5_000;
const CYCLE01_CHILD_DEADLINE_MS = 30_000;
const CYCLE01_LAUNCHER_PATH = path.resolve(__dirname, 'run-cycle01-authorization.ps1');
const LEASE_DIRECTORY_SCRIPT = path.resolve(__dirname, 'prepare-cycle01-lease-directory.ps1');
const consumedLaunchPipes = new Set();

function hasValue(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function requireSafeBootstrapEnvironment(environment) {
  if (BOOTSTRAP_KEYS.some((key) => hasValue(environment[key]))) {
    throw new Error('Cycle 01 runner refuses Node preloads, module-path overrides, and dotenv configuration.');
  }
}

function requireNoSharedConnectionEnvironment(environment) {
  if (SHARED_CONNECTION_KEYS.some((key) => hasValue(environment[key]))) {
    throw new Error('Cycle 01 runner refuses shared database, Redis, or libpq environment variables.');
  }
}

function requireCycle01Url(environment) {
  if (!hasValue(environment.MOVY_CYCLE01_DATABASE_URL)) {
    throw new Error('MOVY_CYCLE01_DATABASE_URL must be provided in the current PowerShell process.');
  }
}

function requireCycle01CloneId(environment) {
  if (typeof environment.MOVY_CYCLE01_CLONE_ID !== 'string'
    || !CYCLE01_CLONE_ID_PATTERN.test(environment.MOVY_CYCLE01_CLONE_ID)) {
    throw new Error('MOVY_CYCLE01_CLONE_ID must be the UUID assigned to the temporary clone.');
  }
}

function requireCycle01LaunchPipeName(environment) {
  const pipeName = environment[LAUNCH_PIPE_KEY];
  if (typeof pipeName !== 'string' || !CYCLE01_LAUNCH_PIPE_PATTERN.test(pipeName)) {
    throw new Error('Cycle 01 runner requires its one-use PowerShell launch channel.');
  }
  return pipeName.toLowerCase();
}

function requireAuthorizedCycle01PowerShellParent(parent, launcherPath = CYCLE01_LAUNCHER_PATH) {
  const executableName = typeof parent?.name === 'string'
    ? path.basename(parent.name).replace(/\.exe$/i, '').toLowerCase()
    : '';
  const commandLine = typeof parent?.commandLine === 'string' ? parent.commandLine : '';
  const launcherArgument = /(?:^|\s)-File\s+(?:"([^"]+)"|'([^']+)'|([^\s]+))/i.exec(commandLine);
  const observedLauncher = launcherArgument?.[1] ?? launcherArgument?.[2] ?? launcherArgument?.[3];
  const runsAuthorizedLauncher = typeof observedLauncher === 'string'
    && path.win32.normalize(observedLauncher).toLowerCase() === path.win32.normalize(launcherPath).toLowerCase();
  if (!['powershell', 'pwsh'].includes(executableName)
    || !/(?:^|\s)-NoProfile(?:\s|$)/i.test(commandLine)
    || !runsAuthorizedLauncher) {
    throw new Error('Cycle 01 runner must be the direct child of the PowerShell -NoProfile authorization launcher.');
  }
}

function minimalWindowsEnvironment(environment) {
  const minimalEnvironment = {};
  for (const key of [
    'SystemRoot',
    'WINDIR',
    'PATH',
    'PATHEXT',
    'PSModulePath',
    'TEMP',
    'TMP',
    'USERPROFILE',
  ]) {
    if (typeof environment[key] === 'string') minimalEnvironment[key] = environment[key];
  }
  return minimalEnvironment;
}

function powershellExecutable(environment) {
  const systemRoot = environment.SystemRoot || environment.WINDIR;
  if (typeof systemRoot !== 'string' || !path.win32.isAbsolute(systemRoot)) {
    throw new Error('Windows PowerShell executable could not be resolved.');
  }
  return path.win32.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

function verifyAuthorizedCycle01PowerShellParent({
  spawn = spawnSync,
  processId = process.pid,
  environment = process.env,
} = {}) {
  const query = [
    "$node=Get-CimInstance -ClassName Win32_Process -Filter 'ProcessId = " + Number(processId) + "'",
    'if($null -eq $node){exit 10}',
    '$parent=Get-CimInstance -ClassName Win32_Process -Filter ("ProcessId = " + $node.ParentProcessId)',
    'if($null -eq $parent){exit 11}',
    "$expectedLauncher='" + CYCLE01_LAUNCHER_PATH.replace(/'/g, "''") + "'",
    "$launcherPattern='(?i)(?:^|\\s)-File\\s+(?:\"' + [regex]::Escape($expectedLauncher) + '\"|' + [regex]::Escape($expectedLauncher) + ')(?:\\s|$)'",
    '$runsAuthorizedLauncher=[regex]::IsMatch([string]$parent.CommandLine,$launcherPattern)',
    '$name=[System.IO.Path]::GetFileNameWithoutExtension([string]$parent.Name)',
    "if(($name -in @('powershell','pwsh')) -and ($parent.CommandLine -match '(?i)(?:^|\\s)-NoProfile(?:\\s|$)') -and $runsAuthorizedLauncher){[Console]::Out.WriteLine('MOVY_CYCLE01_PARENT_OK');exit 0}",
    'exit 12',
  ].join('; ');

  const result = spawn(
    powershellExecutable(environment),
    ['-NoProfile', '-NonInteractive', '-Command', query],
    {
      encoding: 'utf8',
      env: minimalWindowsEnvironment(environment),
      timeout: 5_000,
      windowsHide: true,
    },
  );
  if (result.error || result.status !== 0
    || !String(result.stdout ?? '').includes('MOVY_CYCLE01_PARENT_OK')) {
    throw new Error('Cycle 01 runner could not confirm its direct PowerShell -NoProfile parent.');
  }
}

function consumeCycle01LaunchProof({
  environment = process.env,
  connect = net.createConnection,
  platform = process.platform,
  timeoutMs = CYCLE01_LAUNCH_PROOF_TIMEOUT_MS,
} = {}) {
  const pipeName = requireCycle01LaunchPipeName(environment);
  requireCycle01CloneId(environment);
  if (platform !== 'win32') {
    return Promise.reject(new Error('Cycle 01 launch proof is available only through the Windows launcher.'));
  }
  if (consumedLaunchPipes.has(pipeName)) {
    return Promise.reject(new Error('Cycle 01 launch proof was already consumed.'));
  }
  consumedLaunchPipes.add(pipeName);

  return new Promise((resolve, reject) => {
    let settled = false;
    let stage = 0;
    let buffer = '';
    let timer;

    const finish = (approved) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      try { socket.destroy(); } catch {}
      if (approved) resolve();
      else reject(new Error('Cycle 01 launch proof was missing, invalid, reused, or incompatible.'));
    };

    let socket;
    try {
      socket = connect('\\\\.\\pipe\\' + pipeName);
      socket.setEncoding('utf8');
      socket.setTimeout(timeoutMs);
      timer = setTimeout(() => finish(false), timeoutMs);
    } catch {
      finish(false);
      return;
    }

    socket.on('data', (chunk) => {
      buffer += chunk;
      while (buffer.includes('\n') && !settled) {
        const newline = buffer.indexOf('\n');
        const line = buffer.slice(0, newline).replace(/\r$/, '');
        buffer = buffer.slice(newline + 1);

        if (stage === 0) {
          const challenge = /^CHALLENGE\|([0-9a-f]{32})$/i.exec(line);
          if (!challenge) {
            finish(false);
            return;
          }
          stage = 1;
          const response = [
            'PROOF',
            environment.MOVY_CYCLE01_CLONE_ID.toLowerCase(),
            String(process.pid),
            challenge[1].toLowerCase(),
          ].join('|') + '\n';
          try {
            socket.write(response);
          } catch {
            finish(false);
            return;
          }
        } else if (stage === 1 && line === 'ACCEPTED') {
          stage = 2;
          finish(true);
        } else {
          finish(false);
          return;
        }
      }
    });
    socket.on('error', () => finish(false));
    socket.on('timeout', () => finish(false));
    socket.on('end', () => { if (!settled) finish(false); });
  });
}

function withIsolatedCycle01Environment(callback, environment = process.env) {
  const previousValues = new Map(
    CHILD_ONLY_KEYS.map((key) => [key, environment[key]]),
  );

  try {
    for (const key of CHILD_ONLY_KEYS) delete environment[key];
    environment.NODE_ENV = 'test';
    environment.MOVY_CYCLE01_RUN_HTTP = '1';
    return callback();
  } finally {
    for (const [key, value] of previousValues) {
      if (value === undefined) delete environment[key];
      else environment[key] = value;
    }
  }
}

function buildJestInvocation(apiRoot) {
  const jestBin = path.resolve(apiRoot, '../../node_modules/jest/bin/jest.js');
  const configPath = path.resolve(apiRoot, 'jest.cycle01-authorization.config.cjs');
  const testPath = path.resolve(apiRoot, 'test/cycle01-authorization.harness.ts');

  return {
    command: process.execPath,
    args: [
      '--experimental-vm-modules',
      jestBin,
      '--config',
      configPath,
      '--runInBand',
      '--runTestsByPath',
      testPath,
    ],
  };
}

function cloneLeasePaths(cloneId, stateDirectory) {
  if (typeof cloneId !== 'string' || !CYCLE01_CLONE_ID_PATTERN.test(cloneId)) {
    throw new Error('Cycle 01 clone identifier is invalid.');
  }
  if (typeof stateDirectory !== 'string' || !path.isAbsolute(stateDirectory)) {
    throw new Error('Cycle 01 persistent lease directory is invalid.');
  }
  const digest = crypto.createHash('sha256').update(cloneId.toLowerCase(), 'utf8').digest('hex');
  const prefix = path.join(stateDirectory, digest);
  return {
    activePath: prefix + '.active',
    blockedPath: prefix + '.blocked',
    completedPath: prefix + '.completed',
    stateDirectory,
  };
}

function validateLeaseDirectory(stateDirectory, validateDirectory = () => true) {
  if (typeof stateDirectory !== 'string' || !path.isAbsolute(stateDirectory)) {
    throw new Error('Cycle 01 persistent lease directory is invalid.');
  }
  let valid = false;
  try {
    valid = validateDirectory(stateDirectory) !== false;
    const stat = fs.lstatSync(stateDirectory);
    valid = valid && stat.isDirectory() && !stat.isSymbolicLink();
  } catch {
    valid = false;
  }
  if (!valid) throw new Error('Cycle 01 persistent lease directory could not be validated.');
}

function acquireCloneLease(cloneId, stateDirectory, {
  validateDirectory = () => true,
  fileSystem = fs,
} = {}) {
  const lease = cloneLeasePaths(cloneId, stateDirectory);
  validateLeaseDirectory(lease.stateDirectory, validateDirectory);

  if (fileSystem.existsSync(lease.blockedPath) || fileSystem.existsSync(lease.completedPath)) {
    throw new Error('This Cycle 01 clone is blocked or has already completed its one permitted run.');
  }

  let descriptor;
  let failed = false;
  try {
    descriptor = fileSystem.openSync(lease.activePath, 'wx', 0o600);
    fileSystem.writeSync(descriptor, 'in-progress\n', undefined, 'utf8');
    fileSystem.fsyncSync(descriptor);
  } catch {
    failed = true;
  } finally {
    if (descriptor !== undefined) {
      try { fileSystem.closeSync(descriptor); } catch { failed = true; }
    }
  }
  if (failed) {
    throw new Error('This Cycle 01 clone is already in use or its persistent lease could not be written.');
  }

  validateLeaseDirectory(lease.stateDirectory, validateDirectory);
  return lease;
}

function finalizeCloneLease(lease, exitCode, {
  validateDirectory = () => true,
  fileSystem = fs,
} = {}) {
  try {
    if (exitCode !== 0) {
      if (!fileSystem.existsSync(lease.blockedPath)) {
        const fd = fileSystem.openSync(lease.blockedPath, 'wx', 0o600);
        try {
          fileSystem.writeSync(fd, 'blocked\n', undefined, 'utf8');
          fileSystem.fsyncSync(fd);
        } finally {
          fileSystem.closeSync(fd);
        }
      }
    } else if (!fileSystem.existsSync(lease.completedPath)) {
      const fd = fileSystem.openSync(lease.completedPath, 'wx', 0o600);
      try {
        fileSystem.writeSync(fd, 'completed-clean\n', undefined, 'utf8');
        fileSystem.fsyncSync(fd);
      } finally {
        fileSystem.closeSync(fd);
      }
    }

    validateLeaseDirectory(lease.stateDirectory, validateDirectory);
    if (fileSystem.existsSync(lease.activePath)) fileSystem.unlinkSync(lease.activePath);
    validateLeaseDirectory(lease.stateDirectory, validateDirectory);
    return true;
  } catch {
    // Leave the active lease in place whenever the persistent state is uncertain.
    return false;
  }
}

function resolvePersistentCloneStateDirectory({
  spawn = spawnSync,
  environment = process.env,
  scriptPath = LEASE_DIRECTORY_SCRIPT,
} = {}) {
  const result = spawn(
    powershellExecutable(environment),
    ['-NoProfile', '-NonInteractive', '-File', scriptPath],
    {
      encoding: 'utf8',
      env: minimalWindowsEnvironment(environment),
      timeout: 5_000,
      windowsHide: true,
    },
  );
  if (result.error || result.status !== 0) {
    throw new Error('Cycle 01 persistent clone state could not be prepared or validated.');
  }

  const output = String(result.stdout ?? '').trim();
  if (!output || output.includes('\n') || !path.win32.isAbsolute(output)) {
    throw new Error('Cycle 01 persistent clone state could not be prepared or validated.');
  }
  return output;
}

function validatePersistentCloneStateDirectory(stateDirectory, {
  spawn = spawnSync,
  environment = process.env,
  scriptPath = LEASE_DIRECTORY_SCRIPT,
} = {}) {
  const resolved = resolvePersistentCloneStateDirectory({ spawn, environment, scriptPath });
  if (path.win32.normalize(resolved).toLowerCase() !== path.win32.normalize(stateDirectory).toLowerCase()) {
    throw new Error('Cycle 01 persistent clone state location changed unexpectedly.');
  }
  return true;
}

function runCycle01Authorization({
  environment = process.env,
  spawn = spawnSync,
  authorizeParent = verifyAuthorizedCycle01PowerShellParent,
  verifyLaunchProof = consumeCycle01LaunchProof,
  resolveStateDirectory = resolvePersistentCloneStateDirectory,
  validateDirectory,
  writeError = (message) => process.stderr.write(message),
  apiRoot = path.resolve(__dirname, '..'),
  stateDirectory,
} = {}) {
  return runCycle01AuthorizationAsync({
    environment,
    spawn,
    authorizeParent,
    verifyLaunchProof,
    resolveStateDirectory,
    validateDirectory,
    writeError,
    apiRoot,
    stateDirectory,
  });
}

async function runCycle01AuthorizationAsync({
  environment,
  spawn,
  authorizeParent,
  verifyLaunchProof,
  resolveStateDirectory,
  validateDirectory,
  writeError,
  apiRoot,
  stateDirectory,
}) {
  try {
    requireSafeBootstrapEnvironment(environment);
    requireCycle01Url(environment);
    requireCycle01CloneId(environment);
    requireCycle01LaunchPipeName(environment);
    requireNoSharedConnectionEnvironment(environment);
    authorizeParent();
    await verifyLaunchProof({ environment });
  } catch {
    writeError('Cycle 01 runner rejected its environment or one-use PowerShell launch proof; no connection data was printed.\n');
    return 2;
  }

  let leaseDirectory = stateDirectory;
  try {
    if (!leaseDirectory) leaseDirectory = resolveStateDirectory({ environment });
    validateLeaseDirectory(leaseDirectory, validateDirectory
      ?? ((directory) => validatePersistentCloneStateDirectory(directory, { environment })));
  } catch {
    writeError('Cycle 01 persistent clone lease could not be prepared or validated; no test was started.\n');
    return 2;
  }

  let lease;
  const stateValidation = validateDirectory
    ?? ((directory) => validatePersistentCloneStateDirectory(directory, { environment }));
  try {
    lease = acquireCloneLease(environment.MOVY_CYCLE01_CLONE_ID, leaseDirectory, {
      validateDirectory: stateValidation,
    });
  } catch {
    writeError('This Cycle 01 clone is already leased, blocked, completed, or its persistent state is invalid.\n');
    return 2;
  }

  const invocation = buildJestInvocation(apiRoot);
  let result;
  try {
    result = withIsolatedCycle01Environment(
      () => spawn(invocation.command, invocation.args, {
        cwd: apiRoot,
        env: environment,
        stdio: 'inherit',
        windowsHide: true,
        timeout: CYCLE01_CHILD_DEADLINE_MS,
        killSignal: 'SIGTERM',
      }),
      environment,
    );
  } catch {
    finalizeCloneLease(lease, 1, { validateDirectory: stateValidation });
    writeError('Cycle 01 Jest could not be started; the clone remains blocked.\n');
    return 1;
  }

  if (result?.error || typeof result?.status !== 'number') {
    finalizeCloneLease(lease, 1, { validateDirectory: stateValidation });
    writeError('Cycle 01 Jest did not finish within its process deadline or could not start; the clone remains blocked.\n');
    return 1;
  }

  const exitCode = result.status;
  if (exitCode !== 0) {
    finalizeCloneLease(lease, exitCode, { validateDirectory: stateValidation });
    return exitCode;
  }

  if (!finalizeCloneLease(lease, 0, { validateDirectory: stateValidation })) {
    writeError('Cycle 01 cleanup state could not be confirmed; the clone must not be reused.\n');
    return 1;
  }

  return 0;
}

if (require.main === module) {
  runCycle01Authorization().then(
    (exitCode) => { process.exitCode = exitCode; },
    () => { process.exitCode = 1; },
  );
}

module.exports = {
  BOOTSTRAP_KEYS,
  CHILD_ONLY_KEYS,
  CYCLE01_CHILD_DEADLINE_MS,
  CYCLE01_LAUNCH_PROOF_TIMEOUT_MS,
  LAUNCH_PIPE_KEY,
  LEASE_DIRECTORY_SCRIPT,
  SHARED_CONNECTION_KEYS,
  acquireCloneLease,
  buildJestInvocation,
  cloneLeasePaths,
  consumeCycle01LaunchProof,
  finalizeCloneLease,
  minimalWindowsEnvironment,
  powershellExecutable,
  requireAuthorizedCycle01PowerShellParent,
  requireCycle01CloneId,
  requireCycle01LaunchPipeName,
  requireCycle01Url,
  requireNoSharedConnectionEnvironment,
  requireSafeBootstrapEnvironment,
  resolvePersistentCloneStateDirectory,
  runCycle01Authorization,
  validateLeaseDirectory,
  validatePersistentCloneStateDirectory,
  verifyAuthorizedCycle01PowerShellParent,
  withIsolatedCycle01Environment,
};
