<#
.SYNOPSIS
    Decode the parts of the installed EVE Online client that only Windows can read.

.DESCRIPTION
    Most of the client's files can be read anywhere, and the browser client reads
    them where they are. Some cannot: the .fsdbinary tables have no description of
    their own layout, and a few lists exist only in the client's code. The client's
    own Windows modules read both. A Linux container cannot load those modules.

    So this runs them here, once for each client build, and writes what they read
    to _local\client-tables\<build>. The container reads that folder.

    It needs no Python and no Node.js: it uses the client's own python27.dll. It
    only reads the client. The output is CCP's data, is git-ignored, and stays on
    this PC.

    Run it again after a client update. It does nothing when the build is already
    prepared.

.EXAMPLE
    .\PrepareClientData.bat
    .\PrepareClientData.bat -ClientRoot "C:\EVE Online"
    .\PrepareClientData.bat -Force
#>
[CmdletBinding()]
param(
  # Installed EVE Online folder containing tq and ResFiles. The saved one when omitted.
  [string]$ClientRoot = "",

  # Where the prepared builds are kept.
  [string]$OutRoot = "",

  # Prepare again, even when this build is already prepared.
  [switch]$Force,

  # Never prompt.
  [switch]$NonInteractive
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version 1.0
. (Join-Path $PSScriptRoot "WebClient-Config.ps1")

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$Scripts = Join-Path $RepoRoot "scripts"
if (-not $OutRoot) { $OutRoot = Join-Path $RepoRoot "_local\client-tables" }

function Write-Line { param([string]$Text, [string]$Color = "Gray") Write-Host "  $Text" -ForegroundColor $Color }

# -- Which client
$settings = Read-EnvFile (Join-Path $RepoRoot ".env")
$chosen = $ClientRoot
if (-not $chosen) { $chosen = Get-SavedClientRoot $settings }
$install = $null
while (-not $install) {
  if (-not $chosen) {
    if ($NonInteractive) { Write-Line "No EVE Online folder is set. Use -ClientRoot." "Yellow"; exit 1 }
    $chosen = ([string](Read-Host "  EVE Online folder (the one with tq and ResFiles)")).Trim().Trim('"')
    if (-not $chosen) { exit 1 }
  }
  if (-not [System.IO.Path]::IsPathRooted($chosen)) { $chosen = Join-Path $RepoRoot $chosen }
  try {
    $install = Get-EveClientInstallation $chosen
  } catch {
    Write-Line "Invalid EVE Online installation ($chosen)" "Yellow"
    Write-Line $_.Exception.Message "Yellow"
    if ($NonInteractive -or $ClientRoot) { exit 1 }
    $chosen = ""
  }
}
Write-Line "EVE Online $($install.Version), build $($install.Build)" "White"

$serverBuild = Get-EveServerBuild ([string]$settings["EVEJS_ROOT"])
if ($serverBuild -and $serverBuild -ne $install.Build) {
  Write-Line "Your EvEJS server has the data of build $serverBuild. Use the client of the same build." "Yellow"
}

$destination = Join-Path $OutRoot $install.Build
if (-not $Force -and (Test-ClientDataPrepared $OutRoot $install.Build)) {
  Write-Line "Client data is already prepared for this build." "Green"
  exit 0
}
if (-not [Environment]::Is64BitProcess) {
  Write-Line "Run this in 64-bit Windows PowerShell. The client's modules are 64-bit." "Yellow"
  exit 1
}

# -- The client's own Python 2.7, in this process
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class ClientPython
{
    [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool SetDllDirectory(string path);
    [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr LoadLibraryEx(string path, IntPtr file, uint flags);
    [DllImport("kernel32", CharSet = CharSet.Ansi, SetLastError = true)] static extern IntPtr GetProcAddress(IntPtr module, string name);

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate void InitializeEx(int signals);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate IntPtr NewInterpreter();
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int RunSimpleString(byte[] source);

    static IntPtr module;

    static T Function<T>(string name) where T : class
    {
        IntPtr address = GetProcAddress(module, name);
        if (address == IntPtr.Zero) throw new Exception("python27.dll has no " + name + ".");
        return Marshal.GetDelegateForFunctionPointer(address, typeof(T)) as T;
    }

    public static void Start(string folder)
    {
        SetDllDirectory(folder);
        module = LoadLibraryEx(System.IO.Path.Combine(folder, "python27.dll"), IntPtr.Zero, 8);
        if (module == IntPtr.Zero) throw new Exception("python27.dll could not be loaded: Windows error " + Marshal.GetLastWin32Error());
        foreach (string flag in new[] { "Py_NoSiteFlag", "Py_IgnoreEnvironmentFlag", "Py_DontWriteBytecodeFlag" })
        {
            IntPtr address = GetProcAddress(module, flag);
            if (address == IntPtr.Zero) throw new Exception("python27.dll has no " + flag + ".");
            Marshal.WriteInt32(address, 1);
        }
        Function<InitializeEx>("Py_InitializeEx")(0);
    }

    // The client's modules are run among stand-ins for the rest of its code, so each run of them starts clean.
    public static void Fresh()
    {
        if (Function<NewInterpreter>("Py_NewInterpreter")() == IntPtr.Zero) throw new Exception("No new Python interpreter.");
    }

    public static int Run(byte[] source) { return Function<RunSimpleString>("PyRun_SimpleString")(source); }
}
'@

# Python 2.7 source for a string: its UTF-8 bytes, written out so that no character of a path needs quoting.
function ConvertTo-PythonText {
  param([string]$Text)
  $hex = -join ([System.Text.Encoding]::UTF8.GetBytes($Text) | ForEach-Object { '\x{0:x2}' -f $_ })
  return "'$hex'"
}
# A path, as the Unicode text Python 2.7 opens a file by.
function ConvertTo-PythonPath { param([string]$Path) return "__path($(ConvertTo-PythonText $Path.Replace('\', '/')))" }
function ConvertTo-PythonList { param([string[]]$Items) return "[$(@($Items) -join ', ')]" }

# The Python 2.7 source a script keeps in `NAME = r'''...'''`: the same source the scripts run on Windows.
function Get-PythonSource {
  param([string]$Script, [string]$Name)
  $text = [System.IO.File]::ReadAllText((Join-Path $Scripts $Script))
  $found = [regex]::Match($text, "(?ms)^$Name = r'''(.*?)'''\r?$")
  if (-not $found.Success) { throw "$Script has no $Name." }
  return $found.Groups[1].Value.Replace("`r", "")
}

$Prelude = @'
import _codecs, sys
def __path(utf8):
    return _codecs.utf_8_decode(utf8)[0]
'@.Replace("`r", "")

$script:work = ""
$link = ""
# Runs Python 2.7 source; throws what it raised.
function Invoke-ClientPython {
  param([string]$Source)
  $said = Join-Path $script:work "error.txt"
  if (Test-Path -LiteralPath $said) { Remove-Item -LiteralPath $said }
  $wrapped = "$Prelude`ntry:`n    exec __source in globals()`nexcept BaseException, __error:`n" +
    "    __said = open($(ConvertTo-PythonPath $said), 'wb'); __said.write('%s: %s' % (type(__error).__name__, __error)); __said.close()`n    raise`n"
  $program = "__source = $(ConvertTo-PythonText $Source)`n$wrapped"
  $status = [ClientPython]::Run([System.Text.Encoding]::ASCII.GetBytes($program + "`0"))
  if ($status -ne 0) {
    $reason = "the client's Python stopped"
    if (Test-Path -LiteralPath $said) { $reason = [System.IO.File]::ReadAllText($said) }
    throw $reason
  }
}

# -- The client's code archive
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
# One compiled module, without its 8-byte header: what marshal.loads reads.
function Export-ClientModule {
  param($Entry, [string]$File)
  $packed = $Entry.Open()
  try {
    # zlib: two bytes of header, then deflate.
    [void]$packed.ReadByte(); [void]$packed.ReadByte()
    $plain = New-Object System.IO.Compression.DeflateStream($packed, [System.IO.Compression.CompressionMode]::Decompress)
    $buffer = New-Object System.IO.MemoryStream
    $plain.CopyTo($buffer)
    $bytes = $buffer.ToArray()
    $stream = [System.IO.File]::Create($File)
    try { $stream.Write($bytes, 8, $bytes.Length - 8) } finally { $stream.Dispose() }
  } finally { $packed.Dispose() }
}

# -- Run
$scratch = Join-Path $OutRoot (".preparing-" + [Guid]::NewGuid().ToString("N"))
$script:work = Join-Path $scratch "work"
$ready = Join-Path $scratch "ready"
foreach ($folder in @($script:work, (Join-Path $ready "tables"), (Join-Path $ready "constants"))) {
  New-Item -ItemType Directory -Force -Path $folder | Out-Null
}
$failed = New-Object System.Collections.ArrayList
$clock = [System.Diagnostics.Stopwatch]::StartNew()
try {
  # The client's importer and loaders take no Unicode: a folder such as "C:\Users\J?rgen\EVE" is read through a link.
  $root = $install.Root
  if ($root -match '[^\x20-\x7E]') {
    $link = Join-Path $env:ProgramData ("evejs-client-" + [Guid]::NewGuid().ToString("N"))
    New-Item -ItemType Junction -Path $link -Target ([WildcardPattern]::Escape($root)) | Out-Null
    $root = $link
  }
  $bin = Join-Path $root "tq\bin64"
  [ClientPython]::Start($bin)

  # 1. Every table the client has a loader for. One row a line, so that a reader can take one row out of a large table.
  $resources = @{}
  foreach ($line in [System.IO.File]::ReadLines((Join-Path $install.Root "tq\resfileindex.txt"))) {
    $parts = $line.Split(",")
    if ($parts.Length -gt 1 -and $parts[0] -match '^res:/staticdata/(\w+)\.fsdbinary$') { $resources[$Matches[1].ToLowerInvariant()] = $parts[1] }
  }
  $loaders = @(Get-ChildItem -LiteralPath $bin -Filter "*Loader.pyd" | ForEach-Object { $_.BaseName } | Sort-Object)
  Write-Line "Decoding $($loaders.Count) tables. This takes one to two minutes..."
  Invoke-ClientPython (Get-PythonSource "client-built-data.py" "WALKER")
  $read = @'
sys.path[:] = [BIN]
__data = __import__(LOADER).load(DATA)
__out = open(OUT, 'wb')
if hasattr(__data, 'iteritems'):
    __out.write('{\n')
    __first = True
    for __key, __row in __data.iteritems():
        if not __first:
            __out.write(',\n')
        __first = False
        __out.write(text(str(__key)) + ':' + walk(__row, 1))
    __out.write('\n}\n')
else:
    __out.write(walk(__data, 0))
__out.close()
__data = __row = None
'@.Replace("`r", "")
  $done = 0
  foreach ($loader in $loaders) {
    $done++
    Write-Progress -Activity "Decoding the client's tables" -Status $loader -PercentComplete (100 * $done / $loaders.Count)
    $blob = $resources[$loader.Substring(0, $loader.Length - "Loader".Length).ToLowerInvariant()]
    $out = Join-Path $ready "tables\$loader.json"
    try {
      if (-not $blob) { throw "the client has no data file for it" }
      Invoke-ClientPython ("BIN = $(ConvertTo-PythonText $bin.Replace('\', '/'))`nLOADER = '$loader'`nDATA = $(ConvertTo-PythonText "$($root.Replace('\', '/'))/ResFiles/$blob")`nOUT = $(ConvertTo-PythonPath $out)`n" + $read)
    } catch {
      [void]$failed.Add("${loader}: $($_.Exception.Message)")
      if (Test-Path -LiteralPath $out) { Remove-Item -LiteralPath $out -ErrorAction SilentlyContinue }
    }
  }
  Write-Progress -Activity "Decoding the client's tables" -Completed

  # 2. The lists that are in the client's code (scripts/client-constants.py, scripts/client-notification-formats.py).
  Write-Line "Reading the lists in the client's code..."
  $archive = [System.IO.Compression.ZipFile]::OpenRead((Join-Path $install.Root "tq\code.ccp"))
  try {
    $modules = @{}
    foreach ($entry in $archive.Entries) { $modules[$entry.FullName.Replace("\", "/")] = $entry }
    $script:moduleFiles = @{}
    function Get-ModuleFile {
      param([string]$Ending)
      if (-not $script:moduleFiles[$Ending]) {
        $names = @($modules.Keys | Where-Object { $_ -eq $Ending -or $_.EndsWith("/$Ending", [StringComparison]::Ordinal) })
        if ($names.Count -ne 1) { throw "expected one $Ending in the client's code, found $($names.Count)" }
        $file = Join-Path $script:work "$($script:moduleFiles.Count).marshal"
        Export-ClientModule $modules[$names[0]] $file
        $script:moduleFiles[$Ending] = $file
      }
      return $script:moduleFiles[$Ending]
    }

    $run = Get-PythonSource "client-constants.py" "RUN"
    $wanted = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot "client-constants.json")) | ConvertFrom-Json
    foreach ($set in $wanted) {
      $out = Join-Path $ready "constants\$($set.set).json"
      try {
        $given = @($set.given | ForEach-Object { "($(ConvertTo-PythonText $_.name), $(ConvertTo-PythonPath (Get-ModuleFile $_.module)))" })
        $source = "CODE = $(ConvertTo-PythonPath (Get-ModuleFile $set.module))`nWITH = $(ConvertTo-PythonList $given)`n" +
          "STUBS = $(ConvertTo-PythonList @($set.stubs | ForEach-Object { ConvertTo-PythonText $_ }))`n" +
          "EMPTY = $(ConvertTo-PythonList @($set.empty | ForEach-Object { ConvertTo-PythonText $_ }))`n" +
          "NAMES = $(ConvertTo-PythonList @($set.names | ForEach-Object { ConvertTo-PythonText $_ }))`nOUT = $(ConvertTo-PythonPath $out)`n"
        [ClientPython]::Fresh()
        Invoke-ClientPython ($source + $run)
      } catch { [void]$failed.Add("constants $($set.set): $($_.Exception.Message)") }
    }

    try {
      $real = @(); $packages = @()
      foreach ($name in ($modules.Keys | Sort-Object)) {
        if ($name -notin @("eve/common/script/util/notificationconst.pyj", "eve/common/script/util/notificationUtil.pyj") -and
            -not ($name.StartsWith("notifications/common/") -and $name.EndsWith(".pyj"))) { continue }
        $stem = $name.Substring(0, $name.Length - ".pyj".Length)
        if ($stem.EndsWith("/__init__")) {
          $stem = $stem.Substring(0, $stem.Length - "/__init__".Length)
          $packages += ConvertTo-PythonText $stem.Replace("/", ".")
        }
        $file = Join-Path $script:work "notification-$($real.Count).marshal"
        Export-ClientModule $modules[$name] $file
        $real += "($(ConvertTo-PythonText $stem.Replace('/', '.')), $(ConvertTo-PythonPath $file))"
      }
      $source = "REAL = dict($(ConvertTo-PythonList $real))`nPACKAGES = $(ConvertTo-PythonList $packages)`n" +
        "OUT = $(ConvertTo-PythonPath (Join-Path $ready 'notificationFormats.json'))`n"
      [ClientPython]::Fresh()
      Invoke-ClientPython ($source + (Get-PythonSource "client-notification-formats.py" "RUN"))
    } catch { [void]$failed.Add("notification formats: $($_.Exception.Message)") }
  } finally { $archive.Dispose() }

  $tables = @(Get-ChildItem -LiteralPath (Join-Path $ready "tables") -Filter "*.json")
  if ($tables.Count -eq 0) { throw "No table could be decoded. First reason: $($failed[0])" }

  # 3. Put it in place whole: a run that stops half-way leaves the old data as it was.
  $manifest = [ordered]@{ format = $ClientDataFormat; build = $install.Build; tables = $tables.Count; failed = @($failed) }
  [System.IO.File]::WriteAllText((Join-Path $ready "manifest.json"), ($manifest | ConvertTo-Json))
  if (Test-Path -LiteralPath $destination) { Remove-Item -LiteralPath $destination -Recurse -Force }
  Move-Item -LiteralPath $ready -Destination $destination
  $size = ($tables | Measure-Object -Property Length -Sum).Sum / 1MB
  Write-Line ("Prepared {0} tables ({1:N0} MB) in {2:N0} seconds." -f $tables.Count, $size, $clock.Elapsed.TotalSeconds) "Green"
  Write-Line $destination "DarkGray"
  foreach ($line in $failed) { Write-Line "Not read: $line" "Yellow" }
} catch {
  Write-Line "The client data could not be prepared: $($_.Exception.Message)" "Yellow"
  exit 1
} finally {
  # The link only: this does not follow it.
  if ($link -and (Test-Path -LiteralPath $link)) { [System.IO.Directory]::Delete($link) }
  if (Test-Path -LiteralPath $scratch) { Remove-Item -LiteralPath $scratch -Recurse -Force -ErrorAction SilentlyContinue }
}
exit 0
