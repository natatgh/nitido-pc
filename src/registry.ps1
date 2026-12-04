# Reads or writes values of the current user only. Input: JSON on stdin.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
$request = [Console]::In.ReadToEnd() | ConvertFrom-Json

function Write-Answer($answer) {
  [Console]::Out.WriteLine((ConvertTo-Json -InputObject $answer -Compress -Depth 4))
  [Console]::Out.Flush()
}

function Get-Path($key) {
  if ($key -notmatch '^(Software|Control Panel)\\' -or $key -match '\\\\|\\$') { throw 'chave fora do permitido' }
  if ($request.prefix) { return $request.prefix + '\' + $key }
  return $key
}

function Read-Value($value) {
  $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey((Get-Path $value.key))
  if ($null -eq $key) { return @{ exists = $false } }
  try {
    if (@($key.GetValueNames()) -notcontains $value.name) { return @{ exists = $false } }
    $kind = $key.GetValueKind($value.name).ToString()
    $data = $key.GetValue($value.name, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
    switch ($kind) {
      'String' { $data = [string]$data }
      'ExpandString' { $data = [string]$data }
      'DWord' { $data = [int]$data }
      # Sent as text: JavaScript numbers cannot hold every 64-bit value.
      'QWord' { $data = ([long]$data).ToString() }
      'Binary' { $data = [Convert]::ToBase64String([byte[]]$data) }
      'MultiString' { $data = [string[]]$data }
      default { throw 'tipo sem suporte' }
    }
    return @{ exists = $true; type = $kind; data = $data }
  } finally {
    $key.Close()
  }
}

function Write-Value($value) {
  $path = Get-Path $value.key
  if ($value.remove) {
    $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($path, $true)
    if ($null -ne $key) {
      try { $key.DeleteValue($value.name, $false) } finally { $key.Close() }
    }
    return
  }
  switch ($value.type) {
    'String' { $data = [string]$value.data }
    'ExpandString' { $data = [string]$value.data }
    'DWord' { $data = [int]$value.data }
    'QWord' { $data = [long]::Parse($value.data) }
    'Binary' { $data = [Convert]::FromBase64String($value.data) }
    'MultiString' { $data = [string[]]@($value.data) }
    default { throw 'tipo sem suporte' }
  }
  $key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($path)
  try { $key.SetValue($value.name, $data, [Microsoft.Win32.RegistryValueKind]$value.type) } finally { $key.Close() }
}

foreach ($value in $request.values) {
  if ($request.action -eq 'read') {
    try { Write-Answer (Read-Value $value) } catch { Write-Answer @{ error = $true } }
  } elseif ($request.action -eq 'write') {
    try {
      Write-Value $value
      Write-Answer @{ ok = $true }
    } catch {
      Write-Answer @{ ok = $false }
    }
  }
}
Write-Answer @{ done = $true }
