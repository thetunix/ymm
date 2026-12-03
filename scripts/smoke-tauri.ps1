$ErrorActionPreference = 'Stop'
$setup = @(Get-ChildItem src-tauri/target/release/bundle/nsis -Filter '*.exe')
if ($setup.Count -ne 1) { throw 'Expected one installer' }
$install = Join-Path $env:RUNNER_TEMP 'YMM Smoke Install'
$diagnostics = Join-Path $env:RUNNER_TEMP 'ymm-startup-diagnostics'
New-Item $diagnostics -ItemType Directory -Force | Out-Null
$env:YMM_DATA_DIR = Join-Path $env:RUNNER_TEMP 'ymm-smoke-data'
$log = Join-Path $env:LOCALAPPDATA 'YMM-Rust-Preview/startup.log'
$apiLog = Join-Path $env:APPDATA 'su.ymm.rustpreview/api-error.log'
$app = $null
if (Test-Path $log) { Remove-Item $log -Force }
try {
    $installer = Start-Process -FilePath $setup[0].FullName -ArgumentList "/S /D=$install" -PassThru -Wait
    if ($installer.ExitCode -ne 0) { throw "Installer exit code $($installer.ExitCode)" }
    Get-ChildItem $install -Recurse | Select-Object -ExpandProperty FullName | Out-File "$diagnostics/installed-files.txt"
    $exe = @(Get-ChildItem $install -Filter 'ymm-rust.exe' -Recurse)
    if ($exe.Count -ne 1) { throw 'Installed executable missing' }
    $app = Start-Process -FilePath $exe[0].FullName -PassThru
    $deadline = (Get-Date).AddSeconds(75)
    $success = $false
    do {
        $app.Refresh()
        if ($app.HasExited) { throw "YMM exited: $($app.ExitCode)" }
        try {
            $health = Invoke-RestMethod 'http://127.0.0.1:18770/api/health' -TimeoutSec 2
            $page = Invoke-WebRequest 'http://127.0.0.1:18770/' -TimeoutSec 2
            $ready = (Test-Path $log) -and ((Get-Content $log -Raw) -match 'Frontend DOM ready; Rust IPC connected')
            if ($health.ok -and $page.StatusCode -eq 200 -and $ready -and $app.MainWindowHandle -ne 0) { $success = $true; break }
        } catch { }
        Start-Sleep -Seconds 1
    } while ((Get-Date) -lt $deadline)
    if (!$success) { throw 'Installed EXE did not open a window with a working API and frontend IPC' }
    Write-Host 'Installed YMM EXE started, frontend loaded and API healthy'
} finally {
    if (Test-Path $log) { Copy-Item $log $diagnostics; Get-Content $log }
    if (Test-Path $apiLog) { Copy-Item $apiLog $diagnostics; Get-Content $apiLog }
    $requestLog = Join-Path $env:APPDATA 'su.ymm.rustpreview/api.log'
    if (Test-Path $requestLog) { Copy-Item $requestLog $diagnostics; Get-Content $requestLog }
    if ($app -and !$app.HasExited) {
        $null = $app.CloseMainWindow()
        if (!$app.WaitForExit(5000)) { Stop-Process -Id $app.Id -Force -ErrorAction SilentlyContinue }
    }
}
