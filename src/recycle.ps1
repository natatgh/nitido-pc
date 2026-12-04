# Recycle Bin work: moves files to it, restores them, measures it and, only on request, deletes
# for good. Input: JSON on stdin. When moving, a file is only deleted if the shell confirms it
# will be recycled.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
$request = [Console]::In.ReadToEnd() | ConvertFrom-Json

function Write-Answer($answer) {
  [Console]::Out.WriteLine((ConvertTo-Json -InputObject $answer -Compress))
  [Console]::Out.Flush()
}

# Paths are compared character by character: -eq would treat different Unicode forms as equal.
function Test-Same($first, $second) { return [string]::Equals($first, $second, [StringComparison]::OrdinalIgnoreCase) }

# Every folder from the file up to the allowed root must be a real folder, not a redirection.
function Test-PlainChain($path, $root) {
  $folder = [IO.Path]::GetDirectoryName($path)
  while ($folder -and $folder.Length -ge $root.Length) {
    if (Test-Path -LiteralPath $folder) {
      if ((Get-Item -LiteralPath $folder -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { return $false }
    }
    if (Test-Same $folder $root) { return $true }
    $folder = [IO.Path]::GetDirectoryName($folder)
  }
  return $false
}

# .NET and the shell rewrite some names (trailing dots, for one) and would hit a neighbour.
function Test-Literal($path) {
  return $path -notmatch '[. ](\\|$)' -and [string]::Equals([IO.Path]::GetFullPath($path), $path, [StringComparison]::Ordinal)
}

function Get-Modified($file) {
  $epoch = New-Object DateTime 1970, 1, 1, 0, 0, 0, ([DateTimeKind]::Utc)
  return ($file.LastWriteTimeUtc - $epoch).TotalMilliseconds
}

# Opens the copy that must stay, so that nobody can delete or change it during the move.
function Open-Keeper($keeper, $removal, $root) {
  if (-not (Test-Literal $keeper.path) -or (Test-Same $keeper.path $removal) -or -not (Test-PlainChain $keeper.path $root)) { return $null }
  try { $handle = [IO.File]::Open($keeper.path, 'Open', 'Read', 'Read') } catch { return $null }
  $file = Get-Item -LiteralPath $keeper.path -Force
  if (($file.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $file.Length -ne $keeper.bytes -or
      [Math]::Abs((Get-Modified $file) - $keeper.mtimeMs) -gt 2) {
    $handle.Close()
    return $null
  }
  return $handle
}

# Where the bin will really restore an item, read from its $I record.
function Get-OriginalPath($binPath) {
  $name = [IO.Path]::GetFileName($binPath)
  if (-not $name.StartsWith('$R')) { return $null }
  $record = [IO.Path]::Combine([IO.Path]::GetDirectoryName($binPath), '$I' + $name.Substring(2))
  $data = [IO.File]::ReadAllBytes($record)
  if ($data.Length -lt 28) { return $null }
  if ([BitConverter]::ToInt64($data, 0) -eq 2) {
    $text = [Text.Encoding]::Unicode.GetString($data, 28, $data.Length - 28)
  } else {
    $text = [Text.Encoding]::Unicode.GetString($data, 24, $data.Length - 24)
  }
  return $text.Split([char]0)[0]
}

if ($request.action -eq 'restore') {
  $shell = New-Object -ComObject Shell.Application
  # The bin is listed once: reading it again for every item would be too slow.
  $found = New-Object 'Collections.Generic.Dictionary[string,object]' ([StringComparer]::OrdinalIgnoreCase)
  foreach ($candidate in @($shell.NameSpace(10).Items())) { $found[$candidate.Path] = $candidate }
  foreach ($item in $request.items) {
    $ok = $false
    try {
      $entry = $null
      if ($found.ContainsKey($item.binPath)) { $entry = $found[$item.binPath] }
      $recorded = $null
      if ($null -ne $entry) { $recorded = Get-OriginalPath $entry.Path }
      if ($null -ne $recorded -and (Test-Same $recorded $item.originalPath) -and (Test-Literal $item.originalPath) -and
          -not (Test-Path -LiteralPath $item.originalPath) -and (Test-PlainChain $item.originalPath $item.root)) {
        $entry.InvokeVerb('undelete')
        $limit = (Get-Date).AddSeconds(15)
        while (-not (Test-Path -LiteralPath $item.originalPath) -and (Get-Date) -lt $limit) {
          Start-Sleep -Milliseconds 150
        }
        $ok = Test-Path -LiteralPath $item.originalPath
      }
    } catch { }
    Write-Answer @{ id = $item.id; ok = [bool]$ok }
  }
  exit 0
}

# True only for a file directly inside this user's folder of a drive's Recycle Bin.
function Test-InBin($path) {
  if (-not (Test-Literal $path) -or -not [IO.Path]::GetFileName($path).StartsWith('$R')) { return $false }
  $mine = [IO.Path]::GetDirectoryName($path)
  $top = [IO.Path]::GetDirectoryName($mine)
  if (-not $top -or -not (Test-Same ([IO.Path]::GetFileName($mine)) ([Security.Principal.WindowsIdentity]::GetCurrent().User.Value))) { return $false }
  if (-not (Test-Same $top ([IO.Path]::Combine([IO.Path]::GetPathRoot($path), '$Recycle.Bin')))) { return $false }
  foreach ($folder in @($mine, $top)) {
    if ((Get-Item -LiteralPath $folder -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { return $false }
  }
  return $true
}

# Deletes for good, one named item at a time, only when the bin's own record agrees with the history.
if ($request.action -eq 'purge') {
  foreach ($item in $request.items) {
    $ok = $false
    try {
      if (Test-InBin $item.binPath) {
        $file = Get-Item -LiteralPath $item.binPath -Force
        $recorded = Get-OriginalPath $item.binPath
        if (-not $file.PSIsContainer -and -not ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) -and
            $file.Length -eq $item.bytes -and $null -ne $recorded -and (Test-Same $recorded $item.originalPath)) {
          [IO.File]::SetAttributes($item.binPath, [IO.FileAttributes]::Normal)
          [IO.File]::Delete($item.binPath)
          $ok = -not (Test-Path -LiteralPath $item.binPath)
          if ($ok) {
            $record = [IO.Path]::Combine([IO.Path]::GetDirectoryName($item.binPath), '$I' + [IO.Path]::GetFileName($item.binPath).Substring(2))
            try { [IO.File]::Delete($record) } catch { }
          }
        }
      }
    } catch { }
    Write-Answer @{ id = $item.id; ok = [bool]$ok }
  }
  exit 0
}

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

namespace Nitido {
  [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IShellItem {
    void BindToHandler(IntPtr pbc, ref Guid bhid, ref Guid riid, out IntPtr ppv);
    void GetParent(out IShellItem ppsi);
    void GetDisplayName(uint sigdn, out IntPtr name);
    void GetAttributes(uint mask, out uint attributes);
    void Compare(IShellItem other, uint hint, out int order);
  }

  [ComImport, Guid("04b0f1a7-9490-44bc-96e1-4296a31252e2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IProgressSink {
    [PreserveSig] int StartOperations();
    [PreserveSig] int FinishOperations(int hr);
    [PreserveSig] int PreRenameItem(uint f, IShellItem i, IntPtr n);
    [PreserveSig] int PostRenameItem(uint f, IShellItem i, IntPtr n, int hr, IShellItem c);
    [PreserveSig] int PreMoveItem(uint f, IShellItem i, IShellItem d, IntPtr n);
    [PreserveSig] int PostMoveItem(uint f, IShellItem i, IShellItem d, IntPtr n, int hr, IShellItem c);
    [PreserveSig] int PreCopyItem(uint f, IShellItem i, IShellItem d, IntPtr n);
    [PreserveSig] int PostCopyItem(uint f, IShellItem i, IShellItem d, IntPtr n, int hr, IShellItem c);
    [PreserveSig] int PreDeleteItem(uint flags, IShellItem item);
    [PreserveSig] int PostDeleteItem(uint flags, IShellItem item, int hr, IShellItem created);
    [PreserveSig] int PreNewItem(uint f, IShellItem d, IntPtr n);
    [PreserveSig] int PostNewItem(uint f, IShellItem d, IntPtr n, IntPtr t, uint a, int hr, IShellItem c);
    [PreserveSig] int UpdateProgress(uint total, uint done);
    [PreserveSig] int ResetTimer();
    [PreserveSig] int PauseTimer();
    [PreserveSig] int ResumeTimer();
  }

  [ComImport, Guid("947aab5f-0a5c-4c13-b4d6-4bf7836fc9f8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IFileOperation {
    void Advise(IProgressSink sink, out uint cookie);
    void Unadvise(uint cookie);
    void SetOperationFlags(uint flags);
    void SetProgressMessage([MarshalAs(UnmanagedType.LPWStr)] string message);
    void SetProgressDialog(IntPtr dialog);
    void SetProperties(IntPtr properties);
    void SetOwnerWindow(IntPtr window);
    void ApplyPropertiesToItem(IShellItem item);
    void ApplyPropertiesToItems(IntPtr items);
    void RenameItem(IShellItem item, IntPtr name, IProgressSink sink);
    void RenameItems(IntPtr items, IntPtr name);
    void MoveItem(IShellItem item, IShellItem folder, IntPtr name, IProgressSink sink);
    void MoveItems(IntPtr items, IShellItem folder);
    void CopyItem(IShellItem item, IShellItem folder, IntPtr name, IProgressSink sink);
    void CopyItems(IntPtr items, IShellItem folder);
    void DeleteItem(IShellItem item, IProgressSink sink);
    void DeleteItems(IntPtr items);
    void NewItem(IShellItem folder, uint attributes, IntPtr name, IntPtr template, IProgressSink sink);
    [PreserveSig] int PerformOperations();
    void GetAnyOperationsAborted([MarshalAs(UnmanagedType.Bool)] out bool aborted);
  }

  public class Sink : IProgressSink {
    public bool Refused;
    public string BinPath;
    public int StartOperations() { return 0; }
    public int FinishOperations(int hr) { return 0; }
    public int PreRenameItem(uint f, IShellItem i, IntPtr n) { return 0; }
    public int PostRenameItem(uint f, IShellItem i, IntPtr n, int hr, IShellItem c) { return 0; }
    public int PreMoveItem(uint f, IShellItem i, IShellItem d, IntPtr n) { return 0; }
    public int PostMoveItem(uint f, IShellItem i, IShellItem d, IntPtr n, int hr, IShellItem c) { return 0; }
    public int PreCopyItem(uint f, IShellItem i, IShellItem d, IntPtr n) { return 0; }
    public int PostCopyItem(uint f, IShellItem i, IShellItem d, IntPtr n, int hr, IShellItem c) { return 0; }
    public int PreDeleteItem(uint flags, IShellItem item) {
      // TSF_DELETE_RECYCLE_IF_POSSIBLE: without it the delete would be permanent.
      if ((flags & 0x80) != 0) return 0;
      Refused = true;
      return unchecked((int)0x80004004);
    }
    public int PostDeleteItem(uint flags, IShellItem item, int hr, IShellItem created) {
      if (hr >= 0 && created != null) {
        IntPtr name;
        created.GetDisplayName(0x80058000, out name);
        BinPath = Marshal.PtrToStringUni(name);
        Marshal.FreeCoTaskMem(name);
      }
      return 0;
    }
    public int PreNewItem(uint f, IShellItem d, IntPtr n) { return 0; }
    public int PostNewItem(uint f, IShellItem d, IntPtr n, IntPtr t, uint a, int hr, IShellItem c) { return 0; }
    public int UpdateProgress(uint total, uint done) { return 0; }
    public int ResetTimer() { return 0; }
    public int PauseTimer() { return 0; }
    public int ResumeTimer() { return 0; }
  }

  public static class Bin {
    [StructLayout(LayoutKind.Sequential)]
    struct QueryInfo { public int Size; public long Bytes; public long Items; }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    static extern int SHQueryRecycleBin(string root, ref QueryInfo info);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool GetVolumeNameForVolumeMountPoint(string mount, System.Text.StringBuilder name, int length);

    static QueryInfo Query(string root) {
      QueryInfo info = new QueryInfo();
      info.Size = Marshal.SizeOf(typeof(QueryInfo));
      int hr = SHQueryRecycleBin(root, ref info);
      if (hr < 0) Marshal.ThrowExceptionForHR(hr);
      return info;
    }

    public static long Used(string root) { return Query(root).Bytes; }

    // Without a drive, Windows answers for all of them.
    public static long Items() { return Query(null).Items; }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    static extern int SHEmptyRecycleBin(IntPtr owner, string root, uint flags);

    // No confirmation, progress or sound: the panel has already asked.
    public static int Empty() { return SHEmptyRecycleBin(IntPtr.Zero, null, 7); }

    public static string VolumeName(string root) {
      System.Text.StringBuilder name = new System.Text.StringBuilder(64);
      return GetVolumeNameForVolumeMountPoint(root, name, name.Capacity) ? name.ToString() : null;
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    static extern void SHCreateItemFromParsingName(string path, IntPtr pbc, ref Guid riid, out IShellItem item);

    public static Sink Move(string path) {
      Guid iid = typeof(IShellItem).GUID;
      IShellItem item;
      SHCreateItemFromParsingName(path, IntPtr.Zero, ref iid, out item);
      Type type = Type.GetTypeFromCLSID(new Guid("3ad05575-8857-4850-9277-11b85bdb8e09"));
      IFileOperation operation = (IFileOperation)Activator.CreateInstance(type);
      Sink sink = new Sink();
      try {
        // silent, no UI, allow undo, recycle on delete, stop at first failure, no connected files
        operation.SetOperationFlags(0x4 | 0x10 | 0x400 | 0x40 | 0x80000 | 0x100000 | 0x2000);
        operation.DeleteItem(item, sink);
        operation.PerformOperations();
      } finally {
        Marshal.FinalReleaseComObject(operation);
        Marshal.FinalReleaseComObject(item);
      }
      return sink;
    }
  }
}
'@

if ($request.action -eq 'info') {
  Write-Answer @{ bytes = [Nitido.Bin]::Used($null); items = [Nitido.Bin]::Items() }
  exit 0
}

if ($request.action -eq 'empty') {
  Write-Answer @{ ok = ([Nitido.Bin]::Empty() -ge 0) }
  exit 0
}

# Windows purges old items when the bin overflows, so the free room is checked first.
$room = @{}
function Get-Room($drive) {
  $name = $drive.Name
  if (-not $room.ContainsKey($name)) {
    # Conservative default when the limit is not recorded: 5% of the volume.
    $quota = [long]($drive.TotalSize * 0.05)
    $volume = [Nitido.Bin]::VolumeName($name)
    if ($volume -match '\{[0-9a-fA-F-]+\}') {
      $key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\BitBucket\Volume\' + $Matches[0]
      $setting = Get-ItemProperty -LiteralPath $key -ErrorAction SilentlyContinue
      if ($null -ne $setting.MaxCapacity) { $quota = [long]$setting.MaxCapacity * 1MB }
    }
    if ($null -ne $request.quotaLimit) { $quota = [Math]::Min($quota, [long]$request.quotaLimit) }
    $room[$name] = $quota - [Nitido.Bin]::Used($name)
  }
  return $room[$name]
}

foreach ($entry in $request.entries) {
  $answer = @{ id = $entry.id; ok = $false; reason = 'failed' }
  $held = $null
  try {
    if (-not (Test-Literal $entry.path)) {
      $answer.reason = 'redirected'
      Write-Answer $answer
      continue
    }
    if ($null -ne $entry.keeper) {
      $held = Open-Keeper $entry.keeper $entry.path $entry.root
      if ($null -eq $held) {
        $answer.reason = 'no-twin'
        Write-Answer $answer
        continue
      }
    }
    $file = Get-Item -LiteralPath $entry.path -Force
    $modified = Get-Modified $file
    $drive = New-Object IO.DriveInfo ([IO.Path]::GetPathRoot($file.FullName))
    if (($file.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not (Test-PlainChain $entry.path $entry.root)) {
      $answer.reason = 'redirected'
    } elseif ($file.PSIsContainer -or $file.Length -ne $entry.bytes -or [Math]::Abs($modified - $entry.mtimeMs) -gt 2) {
      $answer.reason = 'changed'
    } elseif ($drive.DriveType -ne [IO.DriveType]::Fixed) {
      $answer.reason = 'no-recycle'
    } elseif ($file.Length -gt (Get-Room $drive)) {
      $answer.reason = 'bin-full'
    } else {
      try {
        [IO.File]::Open($file.FullName, 'Open', 'Read', 'None').Close()
        $sink = [Nitido.Bin]::Move($file.FullName)
        if ($sink.BinPath) {
          $room[$drive.Name] -= $entry.bytes
          $answer = @{ id = $entry.id; ok = $true; binPath = $sink.BinPath }
        } elseif (-not (Test-Path -LiteralPath $entry.path)) {
          $answer.reason = 'vanished'
        } elseif ($sink.Refused) {
          $answer.reason = 'no-recycle'
        }
      } catch [IO.IOException], [UnauthorizedAccessException] {
        $answer.reason = 'in-use'
      }
    }
  } catch {
    $answer.reason = 'failed'
  } finally {
    if ($null -ne $held) { $held.Close() }
  }
  Write-Answer $answer
}
