$ErrorActionPreference = 'Stop'

function Test-IsWithinPath([string]$candidate, [string]$root) {
  $candidateFull = [System.IO.Path]::GetFullPath($candidate).TrimEnd([System.IO.Path]::DirectorySeparatorChar)
  $rootFull = [System.IO.Path]::GetFullPath($root).TrimEnd([System.IO.Path]::DirectorySeparatorChar)
  return $candidateFull.Equals($rootFull, [System.StringComparison]::OrdinalIgnoreCase) -or
    $candidateFull.StartsWith($rootFull + [System.IO.Path]::DirectorySeparatorChar, [System.StringComparison]::OrdinalIgnoreCase)
}

try {
  $localAppData = [System.Environment]::GetFolderPath([System.Environment+SpecialFolder]::LocalApplicationData)
  if ([string]::IsNullOrWhiteSpace($localAppData) -or -not [System.IO.Path]::IsPathRooted($localAppData)) {
    throw 'Known local application data folder is unavailable.'
  }

  $leaseDirectory = [System.IO.Path]::GetFullPath((Join-Path $localAppData 'MOVY-Cycle01-AuthorizationLeases'))
  $temporaryRoots = @(
    [System.IO.Path]::GetTempPath(),
    [System.Environment]::GetEnvironmentVariable('TEMP', 'Process'),
    [System.Environment]::GetEnvironmentVariable('TMP', 'Process')
  ) | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }

  foreach ($temporaryRoot in $temporaryRoots) {
    if (Test-IsWithinPath $leaseDirectory $temporaryRoot) {
      throw 'Persistent lease directory resolves inside a temporary location.'
    }
  }

  $userSid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
  if ($null -eq $userSid) {
    throw 'Current Windows user SID is unavailable.'
  }
  $systemSid = [System.Security.Principal.SecurityIdentifier]::new('S-1-5-18')
  $expectedSids = @($userSid.Value, $systemSid.Value)

  if (-not [System.IO.Directory]::Exists($leaseDirectory)) {
    $security = [System.Security.AccessControl.DirectorySecurity]::new()
    $security.SetAccessRuleProtection($true, $false)
    $security.SetOwner($userSid)
    $inheritance = [System.Security.AccessControl.InheritanceFlags]::ContainerInherit -bor [System.Security.AccessControl.InheritanceFlags]::ObjectInherit
    foreach ($sid in @($userSid, $systemSid)) {
      $rule = [System.Security.AccessControl.FileSystemAccessRule]::new(
        $sid,
        [System.Security.AccessControl.FileSystemRights]::FullControl,
        $inheritance,
        [System.Security.AccessControl.PropagationFlags]::None,
        [System.Security.AccessControl.AccessControlType]::Allow
      )
      [void]$security.AddAccessRule($rule)
    }
    [void][System.IO.Directory]::CreateDirectory($leaseDirectory, $security)
  }

  $directoryInfo = [System.IO.DirectoryInfo]::new($leaseDirectory)
  $directoryInfo.Refresh()
  if (-not $directoryInfo.Exists -or
      ($directoryInfo.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
    throw 'Persistent lease directory is missing or redirected.'
  }

  $directoryAcl = Get-Acl -LiteralPath $leaseDirectory
  if (-not $directoryAcl.AreAccessRulesProtected -or
      $directoryAcl.GetOwner([System.Security.Principal.SecurityIdentifier]).Value -ne $userSid.Value) {
    throw 'Persistent lease directory ownership or ACL is incompatible.'
  }
  $directoryRules = $directoryAcl.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier])
  if ($directoryRules.Count -ne 2) {
    throw 'Persistent lease directory contains unexpected ACL entries.'
  }
  foreach ($rule in $directoryRules) {
    if ($rule.AccessControlType -ne [System.Security.AccessControl.AccessControlType]::Allow -or
        $rule.FileSystemRights -ne [System.Security.AccessControl.FileSystemRights]::FullControl -or
        $rule.IdentityReference.Value -notin $expectedSids) {
      throw 'Persistent lease directory contains an unexpected ACL rule.'
    }
  }
  if (@($directoryRules | ForEach-Object { $_.IdentityReference.Value } | Sort-Object -Unique).Count -ne 2) {
    throw 'Persistent lease directory ACL does not match the current user and SYSTEM.'
  }

  foreach ($entry in Get-ChildItem -Force -LiteralPath $leaseDirectory) {
    if ($entry.PSIsContainer -or
        ($entry.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0 -or
        $entry.Name -notmatch '^[0-9a-f]{64}\.(active|blocked|completed)$') {
      throw 'Persistent lease directory contains an invalid entry.'
    }

    if ($entry.Length -gt 64) {
      throw 'Persistent lease file is unexpectedly large.'
    }

    $fileAcl = Get-Acl -LiteralPath $entry.FullName
    if ($fileAcl.GetOwner([System.Security.Principal.SecurityIdentifier]).Value -ne $userSid.Value) {
      throw 'Persistent lease file ownership is incompatible.'
    }
    $fileRules = $fileAcl.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier])
    if ($fileRules.Count -ne 2) {
      throw 'Persistent lease file contains unexpected ACL entries.'
    }
    foreach ($rule in $fileRules) {
      if ($rule.AccessControlType -ne [System.Security.AccessControl.AccessControlType]::Allow -or
          $rule.FileSystemRights -ne [System.Security.AccessControl.FileSystemRights]::FullControl -or
          $rule.IdentityReference.Value -notin $expectedSids) {
        throw 'Persistent lease file contains an unexpected ACL rule.'
      }
    }
    if (@($fileRules | ForEach-Object { $_.IdentityReference.Value } | Sort-Object -Unique).Count -ne 2) {
      throw 'Persistent lease file ACL does not match the current user and SYSTEM.'
    }

    $content = [System.IO.File]::ReadAllText($entry.FullName).Trim()
    switch ([System.IO.Path]::GetExtension($entry.Name)) {
      '.active' {
        if ($content -notin @('', 'in-progress')) { throw 'Active lease contents are invalid.' }
      }
      '.blocked' {
        if ($content -ne 'blocked') { throw 'Blocked lease contents are invalid.' }
      }
      '.completed' {
        if ($content -ne 'completed-clean') { throw 'Completed lease contents are invalid.' }
      }
      default { throw 'Lease file type is invalid.' }
    }
  }

  [Console]::Out.WriteLine($leaseDirectory)
  exit 0
} catch {
  [Console]::Error.WriteLine('Cycle 01 persistent lease directory or state could not be validated.')
  exit 1
}