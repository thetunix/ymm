$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$logDir = Join-Path $PSScriptRoot 'logs'
New-Item -ItemType Directory -Path $logDir -Force | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$launchLog = Join-Path $logDir "connect-$stamp.log"
$sshLog = Join-Path $logDir "ssh-$stamp.log"
function Write-Status([string]$Message) {
    $line = "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] $Message"
    Write-Host $line
    Add-Content -LiteralPath $launchLog -Value $line -Encoding UTF8
}
function Test-App {
    try {
        $response = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$env:LOCAL_APP_PORT/api/health" -TimeoutSec 2
        return $response.StatusCode -eq 200
    } catch { return $false }
}
try {
    foreach ($name in @('SSH_USER','SERVER_IP','SSH_PORT','LOCAL_APP_PORT','REMOTE_TUNNEL_PORT','RECONNECT_DELAY')) {
        if ([string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($name))) { throw "Missing setting: $name (tunnel-settings.bat)" }
    }
    foreach ($name in @('SSH_PORT','LOCAL_APP_PORT','REMOTE_TUNNEL_PORT')) {
        $portNumber = 0
        if (-not [int]::TryParse([Environment]::GetEnvironmentVariable($name), [ref]$portNumber) -or $portNumber -lt 1 -or $portNumber -gt 65535) { throw "Invalid port: $name" }
    }
    $retryDelay = 0
    if (-not [int]::TryParse($env:RECONNECT_DELAY, [ref]$retryDelay) -or $retryDelay -lt 1) { throw 'RECONNECT_DELAY must be a positive number.' }
    $ssh = (Get-Command ssh.exe -ErrorAction Stop).Source
    Write-Status "Target: $env:SSH_USER@$env:SERVER_IP`:$env:SSH_PORT"
    Write-Status "Logs: $launchLog ; $sshLog"
    if (-not (Test-App)) {
        $listener = Get-NetTCPConnection -State Listen -LocalPort ([int]$env:LOCAL_APP_PORT) -ErrorAction SilentlyContinue
        if ($listener) { throw "Port $env:LOCAL_APP_PORT is occupied but /api/health failed." }
        $nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue
        $nodePath = if ($nodeCommand) { $nodeCommand.Source } else { Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe' }
        if (-not (Test-Path -LiteralPath $nodePath)) { throw 'Node.js was not found. Install Node.js or launch YMM Music first.' }
        $env:YMM_PORT = $env:LOCAL_APP_PORT
        $serverOut = Join-Path $logDir "server-$stamp.stdout.log"
        $serverErr = Join-Path $logDir "server-$stamp.stderr.log"
        $serverProcess = Start-Process -FilePath $nodePath -ArgumentList ('"' + (Join-Path $PSScriptRoot 'server.js') + '"') -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -RedirectStandardOutput $serverOut -RedirectStandardError $serverErr -PassThru
        Write-Status "Starting local server PID=$($serverProcess.Id). Logs: $serverOut ; $serverErr"
        $ready = $false
        for ($attempt = 0; $attempt -lt 20; $attempt++) {
            if (Test-App) { $ready = $true; break }
            $serverProcess.Refresh()
            if ($serverProcess.HasExited) { throw "Local server exited ($($serverProcess.ExitCode)). See $serverErr" }
            Start-Sleep -Milliseconds 500
        }
        if (-not $ready) { throw "Local server did not become ready. See $serverErr" }
    }
    Write-Status "Local server ready: http://127.0.0.1:$env:LOCAL_APP_PORT"
    Write-Status 'SSH may ask for the server password or host-key confirmation. Ctrl+C stops the tunnel.'
    Write-Status 'Password characters are hidden. Type the password and press Enter. Success prints: TUNNEL CONNECTED.'
    Write-Status "Remote endpoint: 127.0.0.1:$env:REMOTE_TUNNEL_PORT on the server. External access requires the server proxy to use that port."
    while ($true) {
        Write-Status 'Connecting SSH tunnel...'
        & $ssh -v -E $sshLog -T -p $env:SSH_PORT -o ConnectTimeout=15 -o ServerAliveInterval=30 -o ServerAliveCountMax=3 -o ExitOnForwardFailure=yes -R "127.0.0.1:$($env:REMOTE_TUNNEL_PORT):127.0.0.1:$($env:LOCAL_APP_PORT)" "$($env:SSH_USER)@$($env:SERVER_IP)" 'echo "TUNNEL CONNECTED - password accepted, port forwarding active. Keep this window open. Ctrl+C to stop."; exec sleep infinity'
        Write-Status "SSH exited with code $LASTEXITCODE. Details: $sshLog . Retry in $retryDelay seconds."
        Start-Sleep -Seconds $retryDelay
    }
} catch {
    Write-Status "ERROR: $($_.Exception.Message)"
    exit 1
}
