$ErrorActionPreference = "Stop"

$projectRoot = $PSScriptRoot
$port = 8770
if ($env:YMM_PORT -and [int]::TryParse($env:YMM_PORT, [ref]$port)) {
  $port = [int]$env:YMM_PORT
}
$origin = "http://127.0.0.1:$port"
$startedServer = $null
$tunnelProtocol = if ($env:YMM_TUNNEL_PROTOCOL) { $env:YMM_TUNNEL_PROTOCOL.Trim().ToLowerInvariant() } else { "http2" }

# Reuse the data directory selected in the Electron settings when the BAT is
# launched outside Electron. An explicit YMM_DATA_DIR always has priority.
if (-not $env:YMM_DATA_DIR -and $env:APPDATA) {
  $preferenceFiles = @(
    (Join-Path $env:APPDATA "YMM Music\desktop-preferences.json"),
    (Join-Path $env:APPDATA "ymm-app\desktop-preferences.json")
  )
  foreach ($preferenceFile in $preferenceFiles) {
    if (-not (Test-Path -LiteralPath $preferenceFile)) { continue }
    try {
      $preference = Get-Content -LiteralPath $preferenceFile -Raw | ConvertFrom-Json
      if ($preference.dataDir -and (Test-Path -LiteralPath ([string]$preference.dataDir))) {
        $env:YMM_DATA_DIR = [string]$preference.dataDir
        break
      }
    } catch {}
  }
}
if (-not $env:YMM_HOST) { $env:YMM_HOST = "127.0.0.1" }

function Find-Cloudflared {
  $localCandidates = @(
    (Join-Path $projectRoot "cloudflared.exe"),
    (Join-Path $projectRoot "tools\cloudflared.exe")
  )
  foreach ($candidate in $localCandidates) {
    if (Test-Path -LiteralPath $candidate) { return $candidate }
  }
  $command = Get-Command cloudflared.exe -ErrorAction SilentlyContinue
  if ($command) { return $command.Source }
  return $null
}

function Install-Cloudflared {
  $toolsDir = Join-Path $projectRoot "tools"
  New-Item -ItemType Directory -Path $toolsDir -Force | Out-Null
  $target = Join-Path $toolsDir "cloudflared.exe"
  $temporary = Join-Path $toolsDir "cloudflared.download"
  $asset = if ($env:PROCESSOR_ARCHITECTURE -eq "ARM64") { "cloudflared-windows-arm64.exe" } else { "cloudflared-windows-amd64.exe" }
  $downloadUrl = "https://github.com/cloudflare/cloudflared/releases/latest/download/$asset"
  Write-Host "cloudflared is not installed. Downloading the official binary..." -ForegroundColor Yellow
  try {
    Invoke-WebRequest -UseBasicParsing -Uri $downloadUrl -OutFile $temporary
    Move-Item -LiteralPath $temporary -Destination $target -Force
  } finally {
    if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary -Force }
  }
  return $target
}

function Test-LocalPort([int]$localPort) {
  $client = [Net.Sockets.TcpClient]::new()
  try {
    $task = $client.ConnectAsync("127.0.0.1", $localPort)
    return $task.Wait(350) -and $client.Connected
  } catch {
    return $false
  } finally {
    $client.Dispose()
  }
}

try {
  if ($tunnelProtocol -notin @("auto", "http2", "quic")) {
    throw "YMM_TUNNEL_PROTOCOL must be auto, http2, or quic."
  }

  if (-not (Get-Command node.exe -ErrorAction SilentlyContinue)) {
    throw "Node.js was not found in PATH. Install Node.js and run the BAT again."
  }

  $cloudflared = Find-Cloudflared
  if (-not $cloudflared) { $cloudflared = Install-Cloudflared }

  if (Test-LocalPort $port) {
    Write-Host "YMM server is already listening on port $port." -ForegroundColor DarkGray
  } else {
    Write-Host "Starting YMM server on $origin ..." -ForegroundColor Cyan
    if ($env:YMM_DATA_DIR) { Write-Host "Data directory: $env:YMM_DATA_DIR" -ForegroundColor DarkGray }
    $stdout = Join-Path $projectRoot "server.stdout.log"
    $stderr = Join-Path $projectRoot "server.stderr.log"
    $startedServer = Start-Process -FilePath "node.exe" -ArgumentList "server.js" -WorkingDirectory $projectRoot -WindowStyle Hidden -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru
    $deadline = [DateTime]::UtcNow.AddSeconds(20)
    while ([DateTime]::UtcNow -lt $deadline -and -not (Test-LocalPort $port)) {
      if ($startedServer.HasExited) {
        $details = if (Test-Path -LiteralPath $stderr) { (Get-Content -LiteralPath $stderr -Tail 12) -join [Environment]::NewLine } else { "" }
        throw "The YMM server stopped during startup.`n$details"
      }
      Start-Sleep -Milliseconds 350
    }
    if (-not (Test-LocalPort $port)) { throw "The YMM server did not open port $port within 20 seconds." }
  }

  Write-Host ""
  Write-Host "Cloudflare Quick Tunnel is starting." -ForegroundColor Green
  Write-Host "Copy the https://...trycloudflare.com address printed below." -ForegroundColor Green
  Write-Host "Tunnel transport: $tunnelProtocol" -ForegroundColor DarkGray
  Write-Host "Keep this window open while listening remotely. Press Ctrl+C to stop." -ForegroundColor DarkGray
  Write-Host ""
  & $cloudflared tunnel --protocol $tunnelProtocol --url $origin
  exit $LASTEXITCODE
} catch {
  Write-Host ""
  Write-Host $_.Exception.Message -ForegroundColor Red
  exit 1
} finally {
  if ($startedServer -and -not $startedServer.HasExited) {
    Write-Host "Stopping the YMM server started by this script..." -ForegroundColor DarkGray
    Stop-Process -Id $startedServer.Id -Force -ErrorAction SilentlyContinue
  }
}
