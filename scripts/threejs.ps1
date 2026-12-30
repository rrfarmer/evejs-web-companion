#requires -Version 7.0
# Windows development world. All generated state and credentials stay outside Git.
[CmdletBinding()]
param(
    [ValidateSet('init', 'wing', 'scout', 'up', 'status', 'login', 'down', 'dev', 'build', 'doctor', 'prepare', 'assets', 'test', 'audit')]
    [string] $Action = 'up',
    [string] $ServerRoot = $env:EVESHARPER_ROOT,
    [string] $ClientSource = $env:EVE_CLIENT_SOURCE,
    [switch] $Wing,
    [switch] $Scout
)
$ErrorActionPreference = 'Stop'
if (!$IsWindows) { throw 'This script uses Windows credential protection. Run it in PowerShell 7 on Windows.' }
$web = Split-Path $PSScriptRoot -Parent
if (!$ServerRoot) { $ServerRoot = Join-Path $web '..\EveSharper' }
$root = (Resolve-Path -LiteralPath $ServerRoot).Path
$tools = Join-Path $env:LOCALAPPDATA 'EveSharper\ThreeJS-Dev'
if (Test-Path "$tools\dotnet\dotnet.exe") {
    $env:DOTNET_ROOT = "$tools\dotnet"
    $env:PATH = "$env:DOTNET_ROOT;$env:PATH"
}
if (Test-Path "$tools\node-v24.22.3-win-x64\node.exe") { $env:PATH = "$tools\node-v24.22.3-win-x64;$env:PATH" }
if (Test-Path "$tools\python\python.exe") { $env:PATH = "$tools\python;$env:PATH" }
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:EVESHARPER_ROOT = $root
$env:EVE_LOCAL_FLIGHT = '1'
$env:NODE_USE_ENV_PROXY = '0'
$local = "$root\_local\threejs"
$cache = "$root\_local\cached-static-3724492\static.evescache"
$sde = "$root\_local\sde\eve-online-static-data-3720952-jsonl"
$world = "$local\player.store"
if ($Wing -and $Scout) { throw 'Choose one pilot for this login.' }
if (($Wing -or $Scout) -and $Action -ne 'login') { throw 'Use wing or scout to create a pilot. Use login -Wing or login -Scout to see a login.' }
$login = if ($Wing -or $Action -eq 'wing') { "$local\wing-login.xml" }
         elseif ($Scout -or $Action -eq 'scout') { "$local\scout-login.xml" }
         else { "$local\login.xml" }
$hostDll = 'src\EveSharper.Host\bin\Debug\net10.0\EveSharper.Host.dll'
$toolDll = 'src\EveSharper.Tools\bin\Debug\net10.0\EveSharper.Tools.dll'
$site = 'http://127.0.0.1:26500'
$pipe = 'EveSharper.ThreeJS.' + [guid]::NewGuid().ToString('N')
New-Item -ItemType Directory -Force -Path $local | Out-Null

function Invoke-WorldTool {
    & dotnet $toolDll @args
    if ($LASTEXITCODE) { throw "EveSharper.Tools $($args[0]) failed." }
}

function New-DevelopmentPilot([string] $UserName, [string] $Email, [string] $PilotName) {
    if (!(Test-Path -LiteralPath $login)) {
        $secret = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(12)) + 'a!5'
        $credential = [pscredential]::new($UserName, (ConvertTo-SecureString $secret -AsPlainText -Force))
        $credential | Export-Clixml -LiteralPath $login -NoClobber
    }
    $credential = Import-Clixml -LiteralPath $login
    if ($credential.UserName -cne $UserName) { throw "Unexpected account in $login." }
    $saved = $env:EVESHARPER_PASSWORD
    try {
        $env:EVESHARPER_PASSWORD = $credential.GetNetworkCredential().Password
        Invoke-WorldTool create-account $world $Email $UserName
    } finally {
        $env:EVESHARPER_PASSWORD = $saved
    }
    Invoke-WorldTool set-identity-operator $world $Email grant
    Invoke-WorldTool add-roster-pilot $world $UserName $PilotName $cache 0 1373 1 1 1000009 60008494 601
    Invoke-WorldTool list-world-roster $world
}

function Get-ManagedService([string] $Name) {
    $file = "$local\$Name.json"
    if (!(Test-Path -LiteralPath $file)) { return }
    $record = Get-Content -LiteralPath $file -Raw | ConvertFrom-Json
    $process = Get-Process -Id $record.id -ErrorAction SilentlyContinue
    if ($process -and $process.StartTime.ToFileTimeUtc() -eq $record.started) { return $process }
}

function Start-ManagedService([string] $Name, [string] $Program, [string] $Directory, [string[]] $Arguments) {
    $process = Start-Process -FilePath $Program -WorkingDirectory $Directory -ArgumentList $Arguments -WindowStyle Hidden -PassThru -RedirectStandardOutput "$local\$Name.log" -RedirectStandardError "$local\$Name.err.log"
    $record = @{ id = $process.Id; started = $process.StartTime.ToFileTimeUtc(); pipe = $pipe }
    $record | ConvertTo-Json | Set-Content "$local\$Name.json"
    Write-Host "Started $Name (PID $($process.Id)). Logs in $local"
}

function Test-LocalPort([int] $Port) {
    $tcp = [Net.Sockets.TcpClient]::new()
    try { $tcp.Connect('127.0.0.1', $Port); return $true } catch { return $false } finally { $tcp.Dispose() }
}

function Test-Flight {
    $listeners = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
    foreach ($port in 5222, 26000, 26001, 26003, 26500, 55432) {
        $endpoints = @($listeners | Where-Object Port -eq $port)
        if (!$endpoints.Count) { throw "Missing local listener on port $port." }
        foreach ($endpoint in $endpoints) {
            if (!$endpoint.Address.Equals([Net.IPAddress]::Loopback)) { throw "Expected only 127.0.0.1 on port $port." }
        }
    }
    $health = Invoke-RestMethod "$site/api/health" -NoProxy -MaximumRedirection 0 -TimeoutSec 10
    $game = $health.gateway.gamePort
    if (!$health.gateway.ready -or $health.gateway.backend -ne 'evesharper' -or $game.host -ne '127.0.0.1' -or $game.port -ne 26000) {
        throw 'The web service could not verify the local EveSharper game port.'
    }
    $page = Invoke-WebRequest "$site/fly" -NoProxy -MaximumRedirection 0 -TimeoutSec 10
    $policy = [string]$page.Headers['Content-Security-Policy']
    if ($policy -notmatch 'ws://127\.0\.0\.1:26500' -or $page.Content -notmatch 'id="app"') { throw 'Offline /fly build unavailable.' }
    Write-Host "EveSharper and Three.js ready at $site/fly"
}

Push-Location $root
try {
    if ($Action -eq 'audit') {
        if (!$ClientSource -or !(Test-Path -LiteralPath "$ClientSource\eve\client\script\ui\eveCommands.py")) {
            throw 'Set -ClientSource to the matching decompiled python directory.'
        }
        if (!(Test-Path -LiteralPath $hostDll)) { throw 'Build the server first with prepare.' }
        # Inspect RPC metadata without starting the world or executing the decompile.
        $dir = Split-Path -Parent (Resolve-Path -LiteralPath $hostDll).Path
        $assembly = [Reflection.Assembly]::LoadFrom("$dir\EveSharper.Services.dll")
        $services = $assembly.GetTypes() | Where-Object { !$_.IsAbstract -and $_.BaseType.Name -in ('RpcService', 'RpcTarget') }
        $info = foreach ($type in $services) {
            $owner = $type
            while ($owner.DeclaringType) { $owner = $owner.DeclaringType }
            $attr = $owner.GetCustomAttributes($false) | Where-Object { $_.GetType().Name -eq 'RpcServiceAttribute' } | Select-Object -First 1
            $calls = @(foreach ($method in $type.GetMethods([Reflection.BindingFlags]'Instance,NonPublic,Public,Static,DeclaredOnly')) {
                $rpc = $method.GetCustomAttributesData() | Where-Object { $_.AttributeType.Name -eq 'RpcMethodAttribute' } | Select-Object -First 1
                if ($rpc) {
                    if ($rpc.ConstructorArguments[0].Value) { $rpc.ConstructorArguments[0].Value } else { $method.Name }
                }
            })
            if ($attr) {
                [pscustomobject]@{ owner = $owner.Name; name = $attr.Name; aliases = $attr.Aliases; calls = $calls }
            }
        }
        $info | ConvertTo-Json -Depth 5 -Compress | & node.exe "$web\scripts\audit-flight.js" $ClientSource "$local\parity-index.json" "$root\src\EveSharper.Services"
        if ($LASTEXITCODE) { throw 'Could not build the flight parity index.' }
        return
    }
    if ($Action -eq 'login') {
        if (!(Test-Path $login)) { throw 'No local credential yet. Create the corresponding pilot with init, wing or scout.' }
        $credential = Import-Clixml $login
        Write-Host $credential.UserName
        Write-Host $credential.GetNetworkCredential().Password
        return
    }
    if ($Action -eq 'down') {
        $bridge = Get-ManagedService 'web'
        if ($bridge) { Stop-Process -InputObject $bridge; $bridge.WaitForExit() }
        $server = Get-ManagedService 'world'
        if ($server) {
            $channel = (Get-Content "$local\world.json" -Raw | ConvertFrom-Json).pipe
            $client = [IO.Pipes.NamedPipeClientStream]::new('.', $channel, [IO.Pipes.PipeDirection]::Out)
            try { $client.Connect(5000) } finally { $client.Dispose() }
            if (!$server.WaitForExit(60000)) { throw "Waiting for the world to save. Check $local\world.log." }
        }
        Write-Host 'Stopped the local web and world processes. The shared database stays up.'
        return
    }
    if ($Action -eq 'status') {
        & "$root\tools\postgres.ps1" status
        Test-Flight
        return
    }
    if ($Action -eq 'assets') {
        Set-Location $web
        & node.exe --env-file-if-exists=.env scripts/flight-assets.js
        if ($LASTEXITCODE) { throw 'Could not prepare local resources.' }
        return
    }
    if ($Action -eq 'prepare') {
        if (Get-ManagedService 'world') { throw 'Stop the world with down before rebuilding the server.' }
        & dotnet build
        if ($LASTEXITCODE) { throw 'EveSharper build failed.' }
        Set-Location $web
        & npm.cmd ci --no-audit --no-fund
        if ($LASTEXITCODE) { throw 'Installing locked web dependencies failed.' }
    }
    if ($Action -in 'build', 'prepare', 'doctor', 'dev', 'test') {
        if ($Action -eq 'dev') { Test-Flight }
        Set-Location $web
        $task = switch ($Action) {
            'dev' { 'dev:web' }
            'doctor' { 'doctor' }
            'test' { 'test:flight' }
            default { 'build:web' }
        }
        & npm.cmd run $task
        if ($LASTEXITCODE) { throw "npm run $task failed." }
        return
    }
    if (!(Test-Path $cache) -or !(Test-Path "$sde\_sde.jsonl")) { throw 'Prepare the matching static cache and JSONL export first. See docs/local-flight.md.' }
    if (!(Test-Path $hostDll) -or !(Test-Path $toolDll)) { throw 'Build EveSharper with prepare first.' }
    & "$root\tools\postgres.ps1" up
    if ($Action -eq 'init') {
        if (Test-Path $world) { throw "World already exists at $world. Use up." }
        New-DevelopmentPilot 'local-pilot' 'pilot@example.invalid' 'Local Pilot'
        return
    }
    if (!(Test-Path $world)) { throw 'Create a development world with init first.' }
    if ($Action -in 'wing', 'scout') {
        if (Get-ManagedService 'world') { throw 'Use down before adding another pilot.' }
        $roster = @(Invoke-WorldTool list-world-roster $world | ConvertFrom-Json)
        if ('local-pilot' -cnotin $roster.Username) { throw 'Expected the local-pilot development world.' }
        $role = if ($Action -eq 'scout') { 'Scout' } else { 'Wing' }
        $suffix = $role.ToLowerInvariant()
        if ("local-$suffix" -cin $roster.Username) { throw "The $suffix account already exists. Use login -$role." }
        New-DevelopmentPilot "local-$suffix" "$suffix@example.invalid" "Local $role"
        return
    }
    if (!(Test-Path "$web\public\dist\index.html")) { throw 'Run build first.' }
    if (!(Get-ManagedService 'world')) {
        if (Test-LocalPort 26000) { throw 'Another game server owns port 26000.' }
        Start-ManagedService 'world' 'dotnet.exe' $root @(
            $hostDll, '--EveSharper:StorePath=_local/threejs/player.store',
            '--EveSharper:StaticCachePath=_local/cached-static-3724492/static.evescache',
            '--EveSharper:UseTls=false', '--EveSharper:ServeImages=true', '--EveSharper:ChatConnectHost=127.0.0.1',
            '--EveSharper:GameBindHost=127.0.0.1', '--EveSharper:ChatBindHost=127.0.0.1',
            '--EveSharper:GatewayBindHost=127.0.0.1', '--EveSharper:ImageBindHost=127.0.0.1',
            '--EveSharper:SignInBindHost=127.0.0.1', '--EveSharper:ExternalPlayerListener:Enabled=false',
            '--EveSharper:AccountSite:Enabled=false', '--EveSharper:LocalDevPlay=false',
            "--EveSharper:PlayShutdownPipe=$pipe"
        )
    }
    $limit = [DateTime]::UtcNow.AddMinutes(10)
    while (!(Test-LocalPort 26000)) {
        if (!(Get-ManagedService 'world') -or [DateTime]::UtcNow -gt $limit) { throw "World did not start. Check $local\world.log and world.err.log." }
        Start-Sleep -Seconds 1
    }
    if (!(Get-ManagedService 'web')) {
        if (Test-LocalPort 26500) { throw 'Another service owns port 26500.' }
        Start-ManagedService 'web' 'node.exe' $web @('--env-file-if-exists=.env', 'src/server.js')
    }
    $limit = [DateTime]::UtcNow.AddSeconds(60)
    while (!(Test-LocalPort 26500)) {
        if (!(Get-ManagedService 'web') -or [DateTime]::UtcNow -gt $limit) { throw "Web service did not start. Check $local\web.err.log." }
        Start-Sleep -Milliseconds 250
    }
    Test-Flight
} finally { Pop-Location }
