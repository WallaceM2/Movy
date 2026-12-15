$ErrorActionPreference = 'Stop'

$launcherPath = Join-Path $PSScriptRoot 'run-cycle01-authorization.ps1'
$tempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('movy-cycle01-launcher-test-' + [Guid]::NewGuid().ToString('N'))
$shimDirectory = Join-Path $tempRoot 'bin'
$fakeNodePath = Join-Path $shimDirectory 'node.cmd'
$proofClientPath = Join-Path $tempRoot 'proof-client.cjs'
$testUrl = 'postgresql://movy_test:synthetic@127.0.0.1:55433/movy_test'
$testCloneId = '3a96b0c2-9ce7-4d11-86af-44d6b45f2c08'
$nativeProcessPath = (Get-Process -Id $PID).Path
$proofClient = @'
'use strict';
const net = require('node:net');
const pipeName = process.env.MOVY_CYCLE01_LAUNCH_PIPE;
const cloneId = process.env.MOVY_CYCLE01_CLONE_ID;
if (!/^movy-cycle01-[0-9a-f]{32}$/i.test(pipeName || '') || !cloneId) process.exit(90);
const socket = net.createConnection('\\\\.\\pipe\\' + pipeName);
socket.setEncoding('utf8');
let buffer = '';
let stage = 0;
const timer = setTimeout(() => { socket.destroy(); process.exit(91); }, 3000);
socket.on('data', (chunk) => {
  buffer += chunk;
  while (buffer.includes('\n')) {
    const index = buffer.indexOf('\n');
    const line = buffer.slice(0, index).replace(/\r$/, '');
    buffer = buffer.slice(index + 1);
    if (stage === 0) {
      const match = /^CHALLENGE\|([0-9a-f]{32})$/i.exec(line);
      if (!match) { clearTimeout(timer); socket.destroy(); process.exit(92); }
      stage = 1;
      socket.write(['PROOF', cloneId.toLowerCase(), String(process.pid), match[1].toLowerCase()].join('|') + '\n');
    } else if (stage === 1 && line === 'ACCEPTED') {
      clearTimeout(timer);
      socket.end();
      process.exit(0);
    } else {
      clearTimeout(timer);
      socket.destroy();
      process.exit(93);
    }
  }
});
socket.on('error', (error) => { clearTimeout(timer); console.error(error.code || 'IPC_ERROR'); process.exit(94); });
'@
$fakeNode = [string]::Join([Environment]::NewLine, @(
  '@echo off',
  'if not "%NODE_OPTIONS%"=="" exit /b 81',
  'if not "%NODE_PATH%"=="" exit /b 82',
  'if not "%DOTENV_CONFIG_PATH%"=="" exit /b 83',
  'if not "%DOTENV_CONFIG_OVERRIDE%"=="" exit /b 84',
  'if not "%DOTENV_CONFIG_ENCODING%"=="" exit /b 86',
  'if not "%DOTENV_CONFIG_DEBUG%"=="" exit /b 87',
  'if not "%DOTENV_CONFIG_QUIET%"=="" exit /b 88',
  'if not "%DOTENV_CONFIG%"=="" exit /b 89',
  'if not "%DOTENV_KEY%"=="" exit /b 90',
  'if not "%DOTENV_PRIVATE_KEY%"=="" exit /b 91',
  'if not "%MOVY_CYCLE01_LAUNCH_CONTEXT%"=="" exit /b 95',
  'if "%MOVY_CYCLE01_LAUNCH_PIPE%"=="" exit /b 85',
  'node.exe "%MOVY_CYCLE01_TEST_CLIENT_SCRIPT%"',
  'if errorlevel 1 exit /b %errorlevel%',
  'exit /b %MOVY_CYCLE01_TEST_NODE_EXIT_CODE%'
))

try {
  New-Item -Path $shimDirectory -ItemType Directory -Force | Out-Null
  [System.IO.File]::WriteAllText($fakeNodePath, $fakeNode, [System.Text.Encoding]::ASCII)
  [System.IO.File]::WriteAllText($proofClientPath, $proofClient, [System.Text.Encoding]::ASCII)
  $originalPath = [Environment]::GetEnvironmentVariable('PATH', 'Process')
  foreach ($expectedExitCode in @(0, 23)) {
    $startInfo = New-Object System.Diagnostics.ProcessStartInfo
    $startInfo.FileName = $nativeProcessPath
    $startInfo.Arguments = '-NoProfile -ExecutionPolicy Bypass -File "' + $launcherPath + '"'
    $startInfo.UseShellExecute = $false
    $startInfo.CreateNoWindow = $true
    $startInfo.RedirectStandardOutput = $true
    $startInfo.RedirectStandardError = $true
    $startInfo.EnvironmentVariables['PATH'] = $shimDirectory + ';' + $originalPath
    $startInfo.EnvironmentVariables['PATHEXT'] = '.CMD;.BAT'
    $startInfo.EnvironmentVariables['MOVY_CYCLE01_DATABASE_URL'] = $testUrl
    $startInfo.EnvironmentVariables['MOVY_CYCLE01_CLONE_ID'] = $testCloneId
    $startInfo.EnvironmentVariables['MOVY_CYCLE01_TEST_NODE_EXIT_CODE'] = [string]$expectedExitCode
    $startInfo.EnvironmentVariables['MOVY_CYCLE01_TEST_CLIENT_SCRIPT'] = $proofClientPath
    $startInfo.EnvironmentVariables['NODE_OPTIONS'] = '--require dotenv/config'
    $startInfo.EnvironmentVariables['NODE_PATH'] = 'synthetic-module-path'
    $startInfo.EnvironmentVariables['DOTENV_CONFIG_PATH'] = 'synthetic-dotenv-path'
    $startInfo.EnvironmentVariables['DOTENV_CONFIG_OVERRIDE'] = 'true'
    $startInfo.EnvironmentVariables['DOTENV_CONFIG_ENCODING'] = 'synthetic-dotenv-encoding'
    $startInfo.EnvironmentVariables['DOTENV_CONFIG_DEBUG'] = 'synthetic-dotenv-debug'
    $startInfo.EnvironmentVariables['DOTENV_CONFIG_QUIET'] = 'synthetic-dotenv-quiet'
    $startInfo.EnvironmentVariables['DOTENV_CONFIG'] = 'synthetic-dotenv-config'
    $startInfo.EnvironmentVariables['DOTENV_KEY'] = 'synthetic-dotenv-key'
    $startInfo.EnvironmentVariables['DOTENV_PRIVATE_KEY'] = 'synthetic-dotenv-private-key'
    $startInfo.EnvironmentVariables['MOVY_CYCLE01_LAUNCH_PIPE'] = 'old-pipe-name'
    $startInfo.EnvironmentVariables['MOVY_CYCLE01_LAUNCH_CONTEXT'] = 'old-context'

    $process = New-Object System.Diagnostics.Process
    $process.StartInfo = $startInfo
    if (-not $process.Start()) {
      throw 'Could not start the isolated PowerShell launcher test process.'
    }

    $stdoutTask = $process.StandardOutput.ReadToEndAsync()
    $stderrTask = $process.StandardError.ReadToEndAsync()
    if (-not $process.WaitForExit(15000)) {
      $process.Kill()
      throw 'PowerShell launcher test exceeded its bounded test deadline.'
    }
    $process.WaitForExit()
    $output = $stdoutTask.Result + $stderrTask.Result
    if ($output.Contains($testUrl) -or $output.Contains($testCloneId) -or $output.Contains('old-pipe-name')) {
      throw 'Launcher output exposed a synthetic connection value or launch proof.'
    }
    if ($process.ExitCode -ne $expectedExitCode) {
      throw ('Expected launcher exit code ' + $expectedExitCode + ' but received ' + $process.ExitCode + '. Sanitized output: ' + $output)
    }
    $process.Dispose()
  }

  $failureInfo = New-Object System.Diagnostics.ProcessStartInfo
  $failureInfo.FileName = $nativeProcessPath
  $failureInfo.Arguments = '-NoProfile -ExecutionPolicy Bypass -File "' + $launcherPath + '"'
  $failureInfo.UseShellExecute = $false
  $failureInfo.CreateNoWindow = $true
  $failureInfo.RedirectStandardOutput = $true
  $failureInfo.RedirectStandardError = $true
  $failureInfo.EnvironmentVariables.Remove('MOVY_CYCLE01_DATABASE_URL')
  $failureInfo.EnvironmentVariables.Remove('MOVY_CYCLE01_CLONE_ID')
  $failureProcess = New-Object System.Diagnostics.Process
  $failureProcess.StartInfo = $failureInfo
  if (-not $failureProcess.Start()) {
    throw 'Could not start the launcher failure-path test process.'
  }
  $failureStdout = $failureProcess.StandardOutput.ReadToEndAsync()
  $failureStderr = $failureProcess.StandardError.ReadToEndAsync()
  if (-not $failureProcess.WaitForExit(10000)) {
    $failureProcess.Kill()
    throw 'Launcher failure-path test exceeded its bounded deadline.'
  }
  $failureProcess.WaitForExit()
  $failureOutput = $failureStdout.Result + $failureStderr.Result
  if ($failureProcess.ExitCode -ne 1) {
    throw ('Expected the launcher validation failure to return 1; received ' + $failureProcess.ExitCode + '.')
  }
  if ($failureOutput.Contains($testUrl) -or $failureOutput.Contains($testCloneId)) {
    throw 'Launcher failure output exposed synthetic connection data.'
  }
  $failureProcess.Dispose()

  Write-Output 'PASS: PowerShell launcher performed a one-use pipe proof, cleared bootstrap variables, propagated exit codes 0 and 23, and returned 1 for its own validation failure.'
} finally {
  $fullTempRoot = [System.IO.Path]::GetFullPath($tempRoot)
  $fullTempBase = [System.IO.Path]::GetFullPath([System.IO.Path]::GetTempPath()).TrimEnd([System.IO.Path]::DirectorySeparatorChar) + [System.IO.Path]::DirectorySeparatorChar
  if ($fullTempRoot.StartsWith($fullTempBase, [System.StringComparison]::OrdinalIgnoreCase) -and
    (Test-Path -LiteralPath $fullTempRoot)) {
    Remove-Item -LiteralPath $fullTempRoot -Recurse -Force
  }
}