$ErrorActionPreference = 'Stop'

function Assert-Cycle01PowerShellSession {
  $current = Get-CimInstance -ClassName Win32_Process -Filter ("ProcessId = " + $PID) -ErrorAction Stop
  if ($null -eq $current) {
    throw 'Current PowerShell process could not be verified.'
  }

  $currentName = [System.IO.Path]::GetFileNameWithoutExtension([string]$current.Name).ToLowerInvariant()
  if ($currentName -notin @('powershell', 'pwsh')) {
    throw 'Launcher must run directly in Windows PowerShell or PowerShell.'
  }
  if ([string]::IsNullOrWhiteSpace([string]$current.CommandLine) -or
    $current.CommandLine -notmatch '(?i)(?:^|\s)-NoProfile(?:\s|$)') {
    throw 'Launcher requires a PowerShell session started with -NoProfile.'
  }

  $allowedImmediateParents = @(
    'powershell',
    'pwsh',
    'windowsterminal',
    'openconsole',
    'conhost',
    'explorer'
  )
  $nodeRuntimes = @(
    'node',
    'npm',
    'pnpm',
    'npx',
    'corepack',
    'yarn',
    'bun',
    'deno',
    'tsx',
    'ts-node',
    'jest'
  )

  $parentId = [uint32]$current.ParentProcessId
  if ($parentId -eq 0 -or $parentId -eq 4) {
    throw 'Launcher parent process could not be verified.'
  }
  $parent = Get-CimInstance -ClassName Win32_Process -Filter ("ProcessId = " + $parentId) -ErrorAction Stop
  if ($null -eq $parent) {
    throw 'Launcher parent process could not be verified.'
  }

  $immediateParentName = [System.IO.Path]::GetFileNameWithoutExtension([string]$parent.Name).ToLowerInvariant()
  if ($immediateParentName -notin $allowedImmediateParents) {
    throw 'Launcher must be invoked directly from an approved PowerShell terminal.'
  }

  $ancestor = $parent
  for ($depth = 0; $depth -lt 16; $depth++) {
    $ancestorName = [System.IO.Path]::GetFileNameWithoutExtension([string]$ancestor.Name).ToLowerInvariant()
    if ($ancestorName -in $nodeRuntimes) {
      throw 'Launcher refuses invocation from pnpm, npm, Node.js, or another JavaScript runtime.'
    }

    $ancestorParentId = [uint32]$ancestor.ParentProcessId
    if ($ancestorParentId -eq 0 -or $ancestorParentId -eq 4) {
      return
    }
    $ancestor = Get-CimInstance -ClassName Win32_Process -Filter ("ProcessId = " + $ancestorParentId) -ErrorAction Stop
    if ($null -eq $ancestor) {
      # The immediate parent was verified; Windows may no longer expose an older ancestor.
      return
    }
  }

  throw 'Launcher process ancestry exceeded the verification limit.'
}

$bootstrapVariables = @(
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
  'MOVY_CYCLE01_LAUNCH_PIPE'
)
$previousValues = @{}
foreach ($name in $bootstrapVariables) {
  $previousValues[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
}
$nativePreferenceVariable = Get-Variable -Name 'PSNativeCommandUseErrorActionPreference' -Scope Script -ErrorAction SilentlyContinue
$hadNativePreference = $null -ne $nativePreferenceVariable
$previousNativePreference = if ($hadNativePreference) { $nativePreferenceVariable.Value } else { $null }
$exitCode = 1
$restoreFailed = $false
$proofServer = $null
$proofTask = $null

try {
  $databaseUrl = [Environment]::GetEnvironmentVariable('MOVY_CYCLE01_DATABASE_URL', 'Process')
  $cloneId = [Environment]::GetEnvironmentVariable('MOVY_CYCLE01_CLONE_ID', 'Process')
  if ([string]::IsNullOrWhiteSpace($databaseUrl)) {
    throw 'MOVY_CYCLE01_DATABASE_URL must be set explicitly in this PowerShell process.'
  }
  if ($cloneId -notmatch '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89a-fA-F][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$') {
    throw 'MOVY_CYCLE01_CLONE_ID must be a UUID assigned to the temporary clone.'
  }

  Assert-Cycle01PowerShellSession

  foreach ($name in $bootstrapVariables) {
    [Environment]::SetEnvironmentVariable($name, $null, 'Process')
  }

  $proofSource = @'
using System;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Threading.Tasks;

public static class MovyCycle01LaunchProofPipe
{
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetNamedPipeClientProcessId(IntPtr pipe, out uint clientProcessId);

    public static Task<bool> AcceptAsync(NamedPipeServerStream pipe, string expectedCloneId, string expectedChallenge)
    {
        return Task.Run(() =>
        {
            pipe.WaitForConnection();
            uint actualClientProcessId;
            if (!GetNamedPipeClientProcessId(pipe.SafePipeHandle.DangerousGetHandle(), out actualClientProcessId))
                return false;

            using (var reader = new StreamReader(pipe, new UTF8Encoding(false), false, 1024, true))
            using (var writer = new StreamWriter(pipe, new UTF8Encoding(false), 1024, true))
            {
                writer.WriteLine("CHALLENGE|" + expectedChallenge);
                writer.Flush();
                var request = reader.ReadLine();
                if (request == null) return false;
                var fields = request.Split('|');
                uint claimedProcessId;
                if (fields.Length != 4
                    || fields[0] != "PROOF"
                    || !String.Equals(fields[1], expectedCloneId, StringComparison.OrdinalIgnoreCase)
                    || !UInt32.TryParse(fields[2], out claimedProcessId)
                    || claimedProcessId != actualClientProcessId
                    || !String.Equals(fields[3], expectedChallenge, StringComparison.OrdinalIgnoreCase))
                    return false;

                writer.WriteLine("ACCEPTED");
                writer.Flush();
                return true;
            }
        });
    }
}
'@
  if (-not ('MovyCycle01LaunchProofPipe' -as [type])) {
    Add-Type -TypeDefinition $proofSource -Language CSharp -ErrorAction Stop
  }

  $pipeName = 'movy-cycle01-' + [Guid]::NewGuid().ToString('N')
  $proofChallenge = [Guid]::NewGuid().ToString('N')
  $proofServer = [System.IO.Pipes.NamedPipeServerStream]::new(
    $pipeName,
    [System.IO.Pipes.PipeDirection]::InOut,
    1,
    [System.IO.Pipes.PipeTransmissionMode]::Byte,
    [System.IO.Pipes.PipeOptions]::Asynchronous
  )
  $proofTask = [MovyCycle01LaunchProofPipe]::AcceptAsync($proofServer, $cloneId, $proofChallenge)
  [Environment]::SetEnvironmentVariable('MOVY_CYCLE01_LAUNCH_PIPE', $pipeName, 'Process')
  Set-Variable -Name 'PSNativeCommandUseErrorActionPreference' -Scope Script -Value $false -Force

  $runner = Join-Path $PSScriptRoot 'run-cycle01-authorization.cjs'
  & node $runner
  if ($null -ne $LASTEXITCODE) {
    $exitCode = [int]$LASTEXITCODE
  }

  $proofAccepted = $false
  try {
    if ($null -ne $proofTask -and $proofTask.Wait(5000)) {
      $proofAccepted = [bool]$proofTask.GetAwaiter().GetResult()
    }
  } catch {
    $proofAccepted = $false
  }

  if (-not $proofAccepted) {
    if ($exitCode -eq 0) {
      $exitCode = 1
    }
    [Console]::Error.WriteLine('Cycle 01 launcher could not confirm its one-use process and clone proof.')
  }
} catch {
  $safeReasons = @(
    'MOVY_CYCLE01_DATABASE_URL must be set explicitly in this PowerShell process.'
    'MOVY_CYCLE01_CLONE_ID must be a UUID assigned to the temporary clone.'
    'Current PowerShell process could not be verified.'
    'Launcher must run directly in Windows PowerShell or PowerShell.'
    'Launcher requires a PowerShell session started with -NoProfile.'
    'Launcher parent process could not be verified.'
    'Launcher must be invoked directly from an approved PowerShell terminal.'
    'Launcher refuses invocation from pnpm, npm, Node.js, or another JavaScript runtime.'
    'Launcher process ancestry could not be verified.'
    'Launcher process ancestry exceeded the verification limit.'
  )
  if ($safeReasons -contains $_.Exception.Message) {
    [Console]::Error.WriteLine('Cycle 01 launcher rejected the environment or process context: ' + $_.Exception.Message)
  } else {
    [Console]::Error.WriteLine('Cycle 01 launcher rejected the environment or process context; no connection data was printed.')
  }
  $exitCode = 1
} finally {
  if ($null -ne $proofServer) {
    try { $proofServer.Dispose() } catch { $restoreFailed = $true }
  }
  if ($null -ne $proofTask -and -not $proofTask.IsCompleted) {
    try { [void]$proofTask.Wait(250) } catch {}
  }

  foreach ($name in $bootstrapVariables) {
    try {
      [Environment]::SetEnvironmentVariable($name, $previousValues[$name], 'Process')
    } catch {
      $restoreFailed = $true
    }
  }

  try {
    if ($hadNativePreference) {
      Set-Variable -Name 'PSNativeCommandUseErrorActionPreference' -Scope Script -Value $previousNativePreference -Force
    } else {
      Remove-Variable -Name 'PSNativeCommandUseErrorActionPreference' -Scope Script -Force -ErrorAction SilentlyContinue
    }
  } catch {
    $restoreFailed = $true
  }

  if ($restoreFailed) {
    [Console]::Error.WriteLine('Cycle 01 launcher could not restore the caller environment.')
    if ($exitCode -eq 0) { $exitCode = 1 }
  }
}

exit $exitCode