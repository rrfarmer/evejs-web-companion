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
