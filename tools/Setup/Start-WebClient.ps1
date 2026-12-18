<#
.SYNOPSIS
    Start, stop or check the EvEJS browser client.

.DESCRIPTION
    Day-to-day companion to SetupWebClient.bat. Setup records how the client is
    meant to run (EVEJS_WEB_MODE in .env) and its optional EVE Online folder
    (EVEJS_CLIENT_ROOT), so this needs no arguments and no decisions.

    It re-detects whether the SERVER is native or in Docker every time, because
    that can change between sessions and it decides which compose files apply.

.EXAMPLE
    .\StartWebClient.bat
    .\StartWebClient.bat stop
    .\StartWebClient.bat check
#>
[CmdletBinding()]
param(
  [ValidateSet("start", "stop", "check")]
  [string]$Action = "start"
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version 1.0
. (Join-Path $PSScriptRoot "WebClient-Config.ps1")

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$WebEnvPath = Join-Path $RepoRoot ".env"
$ClientUrl = "http://127.0.0.1:26500"

function Write-Info { param([string]$T) Write-Host "  $T" -ForegroundColor Gray }
function Write-Good { param([string]$T) Write-Host "  $T" -ForegroundColor Green }
function Write-Warn { param([string]$T) Write-Host "  $T" -ForegroundColor Yellow }

# The built page (public/dist, git-ignored) is not rebuilt by `npm start`, so after an update it would go on serving
# the old page against the new BFF. Stale when it is missing or older than anything it is built from.
function Test-WebPageStale {
  $page = Join-Path $RepoRoot "public\dist\index.html"
  if (-not (Test-Path $page)) { return $true }
  $builtAt = (Get-Item -LiteralPath $page).LastWriteTimeUtc
  $sources = @(Get-ChildItem -LiteralPath (Join-Path $RepoRoot "web") -Recurse -File)
  foreach ($name in @("package-lock.json", "vite.config.ts", "tsconfig.json")) {
    $file = Join-Path $RepoRoot $name
    if (Test-Path $file) { $sources += Get-Item -LiteralPath $file }
  }
  foreach ($source in $sources) {
    if ($source.LastWriteTimeUtc -gt $builtAt) { return $true }
  }
  return $false
}

$env_ = Read-EnvFile $WebEnvPath
$clientMode = "native"
if ($env_.ContainsKey("EVEJS_WEB_MODE") -and $env_["EVEJS_WEB_MODE"] -eq "docker") { $clientMode = "docker" }

# Which compose files apply depends on where the SERVER is right now, not on
# anything setup recorded -- the server can move between sessions.
$serverInDocker = $false
if (Get-Command docker -ErrorAction SilentlyContinue) {
  $names = & docker ps --filter "name=evejs-server" --format "{{.Names}}" 2>$null
  if ($LASTEXITCODE -eq 0 -and $names) { $serverInDocker = $true }
}
$clientRoot = Get-SavedClientRoot $env_
if ($Action -eq "start" -and $clientMode -eq "docker" -and $clientRoot) {
  $clientPath = $clientRoot
  if (-not [System.IO.Path]::IsPathRooted($clientPath)) { $clientPath = Join-Path $RepoRoot $clientPath }
  if (-not (Test-Path -LiteralPath $clientPath -PathType Container -ErrorAction SilentlyContinue)) {
    Write-Warn "Saved EVE Online folder is unavailable ($clientPath). Starting without the client mount."
    $clientRoot = ""
  } else {
    # After an EVE update the saved folder holds a new build. Prepare it before the container starts.
    try {
      if (-not (Invoke-ClientDataPreparation $RepoRoot (Get-EveClientInstallation $clientPath))) {
        Write-Warn "The client data could not be prepared. Some windows will miss data."
      }
    } catch {
      Write-Warn "The client data was not prepared: $($_.Exception.Message)"
    }
  }
}
$composeArgs = Get-WebClientComposeArgs $RepoRoot $serverInDocker $clientRoot

Push-Location $RepoRoot
try {
  switch ($Action) {
    "stop" {
      if ($clientMode -eq "docker") {
        & docker compose @composeArgs down
        Write-Good "Stopped."
      } else {
        Write-Warn "The client runs in its own window -- close that window to stop it."
      }
    }

    "check" {
      if ($clientMode -eq "docker") {
        & docker compose @composeArgs exec -T bff node scripts/doctor.js
      } else {
        & npm run doctor --silent
      }
      exit $LASTEXITCODE
    }

    "start" {
      if ($clientMode -eq "docker") {
        & docker compose @composeArgs up --detach
        if ($LASTEXITCODE -ne 0) { throw "Could not start the client container." }
        Start-Sleep -Seconds 5
        & docker compose @composeArgs exec -T bff node scripts/doctor.js | Out-Null
        $connected = ($LASTEXITCODE -eq 0)
      } else {
        if (Test-WebPageStale) {
          Write-Info "Building the web page (it is older than its sources)..."
          & npm run build:web
          if ($LASTEXITCODE -ne 0) { throw "Building the web page failed." }
        }
        Start-Process -FilePath "cmd.exe" `
          -ArgumentList "/k", "cd /d ""$RepoRoot"" && npm start" `
          -WorkingDirectory $RepoRoot | Out-Null
        Start-Sleep -Seconds 6
        & npm run doctor --silent | Out-Null
        $connected = ($LASTEXITCODE -eq 0)
      }

      Write-Host ""
      if ($connected) {
        Write-Good "Ready. Open this in your browser:"
        Write-Host ""
        Write-Host "      $ClientUrl" -ForegroundColor White
        Write-Host ""
      } else {
        Write-Warn "The client started but could not reach the EvEJS server."
        Write-Host ""
        Write-Info "Is the server running? Then run:  StartWebClient.bat check"
        Write-Info "That names exactly what is wrong."
        Write-Host ""
        exit 1
      }
    }
  }
} finally {
  Pop-Location
}

exit 0
