import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const apiRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const compiler = spawn(process.execPath, [
  resolve(apiRoot, '../../node_modules/typescript/bin/tsc'),
  '-p',
  resolve(apiRoot, 'tsconfig.build.json'),
  '--watch',
  '--pretty',
  'false',
], { cwd: apiRoot, stdio: ['ignore', 'pipe', 'pipe'] });

let server;
let stopping = false;
let compilerOutput = '';

function startServerAfterSuccessfulBuild(chunk) {
  compilerOutput = `${compilerOutput}${chunk}`.slice(-4096);
  if (server || !/Found 0 errors?\. Watching for file changes\./i.test(compilerOutput)) return;

  server = spawn(process.execPath, ['--watch', resolve(apiRoot, 'dist/main.js')], {
    cwd: apiRoot,
    env: process.env,
    stdio: 'inherit',
  });
  server.once('error', (error) => {
    process.stderr.write(`MOVY API dev process failed to start (${error.name}).\n`);
    shutdown();
  });
}

function shutdown() {
  if (stopping) return;
  stopping = true;
  compiler.kill();
  server?.kill();
}

compiler.stdout.on('data', (chunk) => {
  process.stdout.write(chunk);
  startServerAfterSuccessfulBuild(String(chunk));
});
compiler.stderr.pipe(process.stderr);
compiler.once('error', (error) => {
  process.stderr.write(`MOVY API TypeScript watcher failed (${error.name}).\n`);
  process.exitCode = 1;
  shutdown();
});
compiler.once('exit', (code) => {
  if (!stopping) {
    server?.kill();
    process.exitCode = code ?? 1;
  }
});

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
