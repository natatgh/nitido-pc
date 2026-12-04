import { win32 } from 'node:path';
import { runPowerShell } from './powershell.js';

// Read only: takes the picture Windows itself shows for a local program or icon file.
const script = `
$ErrorActionPreference = 'SilentlyContinue'
$ask = [Console]::In.ReadLine() | ConvertFrom-Json
Add-Type -AssemblyName System.Drawing
foreach ($item in $ask.items) {
  foreach ($path in $item.paths) {
    try {
      if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { continue }
      # Also for .ico files: reading them directly garbles the ones stored as PNG.
      $icon = [Drawing.Icon]::ExtractAssociatedIcon($path)
      $stream = New-Object IO.MemoryStream
      $icon.ToBitmap().Save($stream, [Drawing.Imaging.ImageFormat]::Png)
      [Console]::Out.WriteLine((ConvertTo-Json -Compress @{ id = $item.id; png = [Convert]::ToBase64String($stream.ToArray()) }))
      break
    } catch { }
  }
}
`;

// Read only: where the shortcuts of the Start menu point to.
const shortcutScript = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
$shell = New-Object -ComObject WScript.Shell
foreach ($place in @([Environment]::GetFolderPath('CommonPrograms'), [Environment]::GetFolderPath('Programs'))) {
  foreach ($file in Get-ChildItem -LiteralPath $place -Filter *.lnk -Recurse) {
    $target = $shell.CreateShortcut($file.FullName).TargetPath
    if ($target -like '*.exe') { [Console]::Out.WriteLine((ConvertTo-Json -Compress @{ name = $file.BaseName; target = $target })) }
  }
}
`;

export async function readShortcuts(run = runPowerShell) {
  return process.platform === 'win32' ? run(shortcutScript, {}, { timeout: 30000 }).catch(() => []) : [];
}

const uninstaller = /unins|uninst|setup|remove/i;

/** Adds, after what the program registers, the target of a Start menu shortcut with its name. */
export function withShortcut(paths, name, shortcuts, id = '') {
  const usable = shortcuts.filter((item) => !uninstaller.test(item.name) && !uninstaller.test(item.target.split('\\').pop()));
  const found = matchInstalled(name, id, usable);
  return found ? [...paths, ...iconPaths({ icon: found.target })] : paths;
}

// Read only: apps from the Microsoft Store keep their pictures inside their own package. Names come
// from the Start menu; each logo is redrawn small.
const storeScript = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
Add-Type -AssemblyName System.Drawing
$packages = @{}
foreach ($package in Get-AppxPackage) { $packages[$package.PackageFamilyName] = $package.InstallLocation }
foreach ($app in Get-StartApps) {
  try {
    $family, $id = ([string]$app.AppID) -split '!', 2
    if (-not $id -or -not $packages[$family]) { continue }
    $root = $packages[$family]
    [xml]$manifest = Get-Content -LiteralPath (Join-Path $root 'AppxManifest.xml') -Raw -Encoding UTF8
    $entry = @($manifest.Package.Applications.Application) | Where-Object { $_.Id -eq $id } | Select-Object -First 1
    $logo = [string]$entry.VisualElements.Square44x44Logo
    if (-not $logo -or $logo.Contains('..') -or [IO.Path]::IsPathRooted($logo)) { continue }
    $full = Join-Path $root $logo
    $base = [IO.Path]::GetFileNameWithoutExtension($full)
    $files = @(Get-ChildItem -LiteralPath ([IO.Path]::GetDirectoryName($full)) -Filter ($base + '*.png') -File)
    $file = $null
    foreach ($wanted in @('targetsize-32_altform-unplated', 'targetsize-48_altform-unplated', 'targetsize-32', 'targetsize-48', 'scale-100', 'scale-200', '')) {
      $file = $files | Where-Object { $_.Name -like ('*' + $wanted + '*') -and $_.Name -notlike '*contrast*' -and $_.Name -notlike '*lightunplated*' } | Select-Object -First 1
      if ($file) { break }
    }
    if (-not $file) { continue }
    $image = [Drawing.Image]::FromFile($file.FullName)
    $small = New-Object Drawing.Bitmap 32, 32
    $canvas = [Drawing.Graphics]::FromImage($small)
    $canvas.InterpolationMode = 'HighQualityBicubic'
    $canvas.DrawImage($image, 0, 0, 32, 32)
    $stream = New-Object IO.MemoryStream
    $small.Save($stream, [Drawing.Imaging.ImageFormat]::Png)
    [Console]::Out.WriteLine((ConvertTo-Json -Compress @{ name = $app.Name; png = [Convert]::ToBase64String($stream.ToArray()) }))
    $canvas.Dispose(); $small.Dispose(); $image.Dispose()
  } catch { }
}
`;

export async function readStoreApps(run = runPowerShell) {
  return process.platform === 'win32' ? run(storeScript, {}, { timeout: 60000 }).catch(() => []) : [];
}

const largest = 40000;

const isPicture = (png) => typeof png === 'string' && png.length <= largest && /^[A-Za-z0-9+/=]+$/.test(png);
const address = (png) => 'data:image/png;base64,' + png;

/** Pictures of Store apps for the programs listed by winget that are still without one. */
export function storeIcons(wanted, apps) {
  const usable = apps.filter((app) => typeof app.name === 'string' && isPicture(app.png));
  return Object.fromEntries(wanted.map((item) => [item.id, matchInstalled(item.name, item.id, usable)])
    .filter(([, app]) => app).map(([id, app]) => [id, address(app.png)]));
}

/** Only files on a local drive letter: a network path is never opened just to draw a picture. */
export function iconPaths(entry, { env = process.env, command } = {}) {
  const expand = (value) => String(value || '').replace(/%([^%]+)%/g, (whole, name) => env[name] ?? whole);
  const shown = expand(entry.icon).trim().replace(/,\s*-?\d+$/, '').replace(/^"|"$/g, '');
  const own = command && !/msiexec\.exe$|winget\.exe$/i.test(command.file) ? command.file : '';
  return [shown, own].filter((path) => /^[a-z]:\\.*\.(ico|exe|dll)$/i.test(path) && !win32.normalize(path).startsWith('\\\\'));
}

const cache = new Map();

/** Pictures as data addresses, by id. Whatever has none is simply left out. */
export async function readIcons(items, run = runPowerShell) {
  const missing = items.filter((item) => item.paths.length && !cache.has(item.paths.join('|')));
  if (missing.length) {
    const lines = await run(script, { items: missing.map(({ id, paths }) => ({ id, paths })) }, { timeout: 60000 }).catch(() => null);
    if (lines) {
      const found = new Map(lines.map((line) => [line.id, line.png]));
      for (const item of missing) {
        const png = found.get(item.id);
        cache.set(item.paths.join('|'), isPicture(png) ? png : null);
      }
    }
  }
  return Object.fromEntries(items.map((item) => [item.id, cache.get(item.paths.join('|'))])
    .filter(([, png]) => png).map(([id, png]) => [id, address(png)]));
}

const plain = (value) => String(value || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/\(.*?\)/g, ' ').replace(/\bversion\b|\bversão\b|\bx64\b|\bx86\b|\b64-bit\b/g, ' ')
  .replace(/\bv?\d+(\.\d+)+\S*/g, ' ').replace(/[^a-z0-9+#]/g, '');

/** Finds the installed entry behind a name listed by winget, comparing names without versions. */
export function matchInstalled(name, id, entries) {
  const wanted = [plain(name), plain(String(id).split('.').slice(1).join(' '))].filter((value) => value.length >= 3);
  for (const value of wanted) {
    const same = entries.find((entry) => plain(entry.name) === value);
    if (same) return same;
  }
  for (const value of wanted.filter((item) => item.length >= 5)) {
    const near = entries.find((entry) => plain(entry.name).startsWith(value) || (plain(entry.name).length >= 5 && value.startsWith(plain(entry.name))));
    if (near) return near;
  }
  return null;
}
