# Read the settings the launchers use from a hand-editable .env file.
function Read-EnvFile {
  param([string]$Path)
  $map = @{}
  if (-not (Test-Path -LiteralPath $Path)) { return $map }
  foreach ($line in (Get-Content -LiteralPath $Path -Encoding UTF8)) {
    $trimmed = $line.Trim()
    if (-not $trimmed -or $trimmed.StartsWith("#")) { continue }
    $split = $trimmed.IndexOf("=")
    if ($split -lt 1) { continue }
    $map[$trimmed.Substring(0, $split).Trim()] = $trimmed.Substring($split + 1).Trim()
  }
  return $map
}

function Get-SavedClientRoot {
  param([hashtable]$Settings)
  $value = $Settings["EVEJS_CLIENT_ROOT"]
  if (-not $value) { return "" }
  if ($value -match '^"([^"]*)"\s*(?:#.*)?$') { return $Matches[1] }
  if ($value -match "^'((?:\\'|[^'])*)'\s*(?:#.*)?$") { return $Matches[1].Replace("\'", "'") }
  return ($value -replace '(?:^|\s+)#.*$', '').TrimEnd()
}

function Get-WebClientComposeArgs {
  param([string]$RepoRoot, [bool]$ServerInDocker, [string]$ClientRoot)
  $composeArgs = @("-f", (Join-Path $RepoRoot "compose.yaml"))
  if ($ServerInDocker) { $composeArgs += @("-f", (Join-Path $RepoRoot "compose.evejs-docker.yaml")) }
  if ($ClientRoot) { $composeArgs += @("-f", (Join-Path $RepoRoot "compose.eve-client.yaml")) }
  return $composeArgs
}

function Get-EveClientInstallation {
  param([string]$Path)
  $folder = Get-Item -LiteralPath $Path
  if ($folder.PSProvider.Name -ne "FileSystem" -or -not $folder.PSIsContainer) {
    throw "Choose the folder containing tq and ResFiles."
  }
  $requiredFiles = @("tq/start.ini", "tq/resfileindex.txt", "tq/bin64/staticdata/mapObjects.db")
  $missing = @(foreach ($file in $requiredFiles) {
    if (-not (Test-Path -LiteralPath (Join-Path $folder.FullName $file) -PathType Leaf)) { $file }
  })
  if (-not (Test-Path -LiteralPath (Join-Path $folder.FullName "ResFiles") -PathType Container)) {
    $missing += "ResFiles/"
  }
  if ($missing.Count) { throw "Missing required client files or folders ($($missing -join ', '))." }

  $startIni = [string](Get-Content -LiteralPath (Join-Path $folder.FullName "tq/start.ini") -Raw -Encoding UTF8)
  $version = [regex]::Match($startIni, '(?im)^[ \t]*version[ \t]*=[ \t]*([^#;\r\n]+)').Groups[1].Value.Trim()
  $build = [regex]::Match($startIni, '(?im)^[ \t]*build[ \t]*=[ \t]*([0-9]+)[ \t]*\r?$').Groups[1].Value
  if (-not $version -or -not $build) {
    throw "tq/start.ini must contain the EVE client version and numeric build."
  }
  return [pscustomobject]@{ Root = $folder.FullName; Version = $version; Build = $build }
}

# The layout of _local\client-tables\<build> (src/clientData/preparedClientData.js reads it and has the same number).
$ClientDataFormat = 1

# Whether Prepare-ClientData.ps1 has prepared this client build.
function Test-ClientDataPrepared {
  param([string]$Root, [string]$Build)
  $file = Join-Path (Join-Path $Root $Build) "manifest.json"
  if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { return $false }
  try { $manifest = [System.IO.File]::ReadAllText($file) | ConvertFrom-Json } catch { return $false }
  return ($manifest.format -eq $ClientDataFormat -and [string]$manifest.build -eq $Build)
}

# The client build the EvEJS server's own data is of, or "" when it does not say. A server in Docker keeps its data in
# its own volume, so it is asked: the checkout's copy can be of an older build.
function Get-EveServerBuild {
  param([string]$EveRoot)
  try {
    if (Get-Command docker -ErrorAction SilentlyContinue) {
      $name = @(& docker ps --filter "name=evejs-server" --format "{{.Names}}" 2>$null)[0]
      if ($LASTEXITCODE -eq 0 -and $name) {
        $said = & docker exec $name cat /var/lib/evejs/gameStore/manifest.json 2>$null | Out-String
        if ($LASTEXITCODE -eq 0 -and $said) { return [string]($said | ConvertFrom-Json).build }
        return ""
      }
    }
    if (-not $EveRoot) { return "" }
    $file = Join-Path $EveRoot "_local\gameStore\manifest.json"
    return [string]([System.IO.File]::ReadAllText($file) | ConvertFrom-Json).build
  } catch {
    return ""
  }
}

# A container cannot run the client's own modules, so what only they can read is decoded here first. Once for each
# client build: after that this returns at once. The web client still starts without it.
function Invoke-ClientDataPreparation {
  param([string]$RepoRoot, $Install)
  if (Test-ClientDataPrepared (Join-Path $RepoRoot "_local\client-tables") $Install.Build) { return $true }
  # In a process of its own: it loads the client's python27.dll, which stays loaded until the process ends.
  $powershell = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
  & $powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "Prepare-ClientData.ps1") -ClientRoot $Install.Root -NonInteractive | Out-Host
  return ($LASTEXITCODE -eq 0)
}
